import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { browserArgs, browserPath } from './browser-support.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};

const sd = await import(pathToFileURL(path.join(root, 'self-drive.js')).href);
const pu = await import(pathToFileURL(path.join(root, 'phone-use.js')).href);

// =========================================================================
// 1. Unit Tests: self-drive.js deduplication, maxRounds & manual abort
// =========================================================================
assert.equal(sd.isDuplicateSelfMessage('打开微信给张三发你好', ['打开微信，给张三发“你好”！']), true, 'Exact/punct-normalized duplicate must be blocked');
assert.equal(sd.isDuplicateSelfMessage('在小红书检查刚才那篇笔记是否已经发布成功', ['在小红书检查刚才那篇笔记是否发布成功']), true, 'Near-duplicate (>=0.85 Dice) must be blocked');
assert.equal(sd.isDuplicateSelfMessage('在微信发一条消息通知我结果', ['打开小红书发布笔记']), false, 'Distinct next step must be allowed');

const ctrl = sd.createSelfDriveController();
const d1 = ctrl.validateNextDispatch({ botId: 'b1', rootGoal: '完成A和B', doneCriteria: 'A和B均已核验', maxRounds: 2, message: '先执行A' });
assert.equal(d1.ok, true);
assert.equal(d1.dispatch.round, 1);
assert.equal(d1.dispatch.maxRounds, 2);

const dDup = ctrl.validateNextDispatch({ botId: 'b1', message: '先执行A！' });
assert.equal(dDup.ok, false);
assert.equal(dDup.stopReason, 'duplicate');

const d2 = ctrl.validateNextDispatch({ botId: 'b1', message: '再执行B并确认完成' });
assert.equal(d2.ok, true);
assert.equal(d2.dispatch.round, 2);
assert.equal(d2.dispatch.maxRounds, 2, 'Omitted maxRounds on follow-up round must preserve initial explicit maxRounds');

const dCap = ctrl.validateNextDispatch({ botId: 'b1', message: '再做第3步' });
assert.equal(dCap.ok, false);
assert.equal(dCap.stopReason, 'max_rounds');

const genBeforeStop = ctrl.getGeneration();
assert.equal(ctrl.stop('user stop'), true);
assert.equal(ctrl.getSession(), null);

const lateRestart = ctrl.validateNextDispatch({ botId: 'b1', expectedGeneration: genBeforeStop, message: '迟到的自主续接' });
assert.equal(lateRestart.ok, false);
assert.equal(lateRestart.stopReason, 'aborted', 'Late async dispatch from stopped generation must never restart session');
assert.equal(ctrl.getSession(), null);

// Hard clamp check (> HARD_MAX_SELF_ROUNDS)
const clampCheck = ctrl.validateNextDispatch({ botId: 'b2', maxRounds: 99, message: '第一步' });
assert.equal(clampCheck.ok, true);
assert.equal(clampCheck.dispatch.maxRounds, sd.HARD_MAX_SELF_ROUNDS);
ctrl.finish('done');

// =========================================================================
// 2. Unit & Reflex Tests: phone-use.js self-drive routing & completion stop
// =========================================================================
assert.equal(pu.isDirectPhoneUseGoal('你自己给自己发消息去打开微信完成任务'), false, 'Self-drive instruction must route through agent harness');
assert.equal(pu.isDirectPhoneUseGoal('帮我打开微信给张三发你好'), true, 'Standard single-goal phone-use still routes fast directly');

assert.deepEqual(
  pu.detectCompletionEvidence({
    history: [{ step: 1, action: 'tap', label: '发送', ok: true }],
    lastDiff: { screenChanged: true, addedTexts: ['发送成功'], removedTexts: [] },
    workingTasks: []
  }),
  { likelyDone: true, evidence: '屏幕出现成功提示「发送成功」' }
);

// Scenario A: Duplicate Commit Blocker prevents tapping "发送" twice
{
  const taps = [];
  let ptr = 0;
  const mockScreens = [
    { pkg: 'com.tencent.mm', w: 1080, h: 2400, uiHash: 'mm1', nodes: [{ idx: 1, text: '输入框', e: 1, cx: 400, cy: 2100 }, { idx: 2, text: '发送', c: 1, cx: 960, cy: 2100 }] },
    { pkg: 'com.tencent.mm', w: 1080, h: 2400, uiHash: 'mm2', nodes: [{ idx: 0, text: '已发送给张三：你好', cx: 600, cy: 900 }, { idx: 2, text: '发送', c: 1, cx: 960, cy: 2100 }] }
  ];
  globalThis.window = {
    Capacitor: {
      Plugins: {
        ZonePhoneUse: {
          async getStatus() { return { available: true, enabled: true, running: true, systemEnabled: true, stopRequested: false }; },
          async resetStop() { return { ok: true }; },
          async setOverlay() { return { ok: true }; },
          async bringToFront() { return { ok: true }; },
          async dumpScreen() { return mockScreens[ptr]; },
          async captureScreen() { return { ...mockScreens[ptr], hasImage: false }; },
          async performAction(a) { taps.push(a); ptr = 1; return { ok: true }; }
        }
      }
    }
  };
  let calls = 0;
  const aiSrv = http.createServer(async (req, res) => {
    for await (const _ of req) {}
    calls++;
    const body = calls === 1
      ? { thought: '点击发送', action: 'tap', mark: 2, targetLabel: '发送' }
      : { thought: '再点一次发送', action: 'tap', mark: 2, targetLabel: '发送' }; // Foolish repeat!
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(body) } }] }));
  });
  await new Promise(r => aiSrv.listen(0, '127.0.0.1', r));
  const aiPort = aiSrv.address().port;
  try {
    const res = await pu.runPhoneUseTask('在微信点击发送', {
      aiConfig: { baseUrl: `http://127.0.0.1:${aiPort}/v1`, apiKey: 'test', model: 'mock-pu', proto: 'openai' },
      installedApps: [{ label: '微信', pkg: 'com.tencent.mm' }]
    });
    assert.equal(res.ok, true);
    assert.equal(taps.length, 1, 'Hard duplicate commit blocker must prevent 2nd 发送 tap');
    assert.ok(res.summary.includes('自动停止'), 'Summary should clearly report auto-stop: ' + res.summary);
  } finally {
    aiSrv.closeAllConnections();
    aiSrv.close();
  }
}

// Scenario B: Post-commit stagnation stops loop automatically after 2 static observations
{
  let calls = 0;
  const taps = [];
  const staticScreen = { pkg: 'com.tencent.mm', w: 1080, h: 2400, uiHash: 'mm_same', nodes: [{ idx: 1, text: '等待', cx: 400, cy: 1000 }, { idx: 2, text: '确定', c: 1, cx: 540, cy: 1900 }] };
  globalThis.window.Capacitor.Plugins.ZonePhoneUse = {
    async getStatus() { return { available: true, enabled: true, running: true, systemEnabled: true, stopRequested: false }; },
    async resetStop() { return { ok: true }; },
    async setOverlay() { return { ok: true }; },
    async bringToFront() { return { ok: true }; },
    async dumpScreen() { return staticScreen; },
    async captureScreen() { return { ...staticScreen, hasImage: false }; },
    async performAction(a) { taps.push(a); return { ok: true }; }
  };
  const aiSrv = http.createServer(async (req, res) => {
    for await (const _ of req) {}
    calls++;
    const body = calls === 1
      ? { thought: '点确定', action: 'tap', mark: 2, targetLabel: '确定' }
      : { thought: '等待界面', action: 'wait' };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(body) } }] }));
  });
  await new Promise(r => aiSrv.listen(0, '127.0.0.1', r));
  const aiPort = aiSrv.address().port;
  try {
    const res = await pu.runPhoneUseTask('点确定完成设置', {
      aiConfig: { baseUrl: `http://127.0.0.1:${aiPort}/v1`, apiKey: 'test', model: 'mock-pu', proto: 'openai' },
      installedApps: [{ label: '微信', pkg: 'com.tencent.mm' }]
    });
    assert.equal(res.ok, true);
    assert.ok(calls <= 3, `Post-commit stagnation must stop far before MAX_STEPS (calls=${calls})`);
    assert.ok(res.summary.includes('自动停止'), res.summary);
  } finally {
    aiSrv.closeAllConnections();
    aiSrv.close();
  }
}

// =========================================================================
// 3. Real Browser E2E: In-window self-typing + self-drive auto-stop + Stop btn
// =========================================================================
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
};

let e2eMode = 'auto-complete';
let turnInMode = 0;
let sawPromptBlockInRound1 = false;
let sawCapabilitiesInPrompt = false;

const e2eSrv = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (req.method === 'GET' && (urlPath === '/v1/models' || urlPath === '/health')) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ object: 'list', server_name: 'SelfDrive Mock AI', data: [{ id: 'mock:self-drive', name: 'SelfDrive Agent', owned_by: 'Zbot' }] }));
    return;
  }
  if (req.method === 'POST' && (urlPath === '/v1/chat/completions' || urlPath === '/chat/completions')) {
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}');
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    const sys = String(msgs.find(m => m.role === 'system')?.content || '');
    if (sys.includes('Self-Driving Autonomy') && sys.includes('self_message')) sawCapabilitiesInPrompt = true;
    if (sys.includes('[Autonomous Self-Drive Session — Round 1/3]') && sys.includes('CRITICAL STOP RULES')) sawPromptBlockInRound1 = true;

    turnInMode++;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    let content = '';
    if (e2eMode === 'auto-complete') {
      if (turnInMode === 1) {
        content = JSON.stringify({
          plan: ['给自己发送第一步执行指令', '完成后自动总结并停止'],
          thought: '先通过 self_message 在窗口里给自己发一条任务消息',
          tool: 'self_message',
          args: {
            message: '第一步：整理核心要点并核验完成',
            doneCriteria: '已给出核心要点总结',
            maxRounds: 3,
            delaySec: 0
          }
        });
      } else {
        content = '已根据你的要求整理完成：核心要点 1）自主发消息打字已正常发出；2）核验目标达成，现已自动停止。';
      }
    } else if (e2eMode === 'manual-stop') {
      if (turnInMode === 1) {
        content = JSON.stringify({
          thought: '排期10秒后给自己发下一条消息',
          tool: 'self_message',
          args: {
            message: '这条倒计时消息如果被停止就不该发出',
            doneCriteria: '手动停止取消',
            maxRounds: 3,
            delaySec: 10
          }
        });
      } else {
        content = 'UNEXPECTED_CONTINUATION';
      }
    }
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }

  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const fp = path.resolve(root, '.' + rel);
  if (fp.startsWith(root) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

await new Promise(r => e2eSrv.listen(0, '127.0.0.1', r));
const baseUrl = `http://127.0.0.1:${e2eSrv.address().port}`;
let browser;
try {
  browser = await puppeteer.launch({ headless: true, executablePath: browserPath(), args: browserArgs() });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => !!window.__app);

  // Connect mock AI account cleanly & finish onboarding
  await page.evaluate(async base => {
    localStorage.setItem('zone-lang', 'zh-CN');
    const { connectDesktop } = await import('./accounts.js');
    const tok = 'zbot1.' + btoa(JSON.stringify({ h: base.replace(/^https?:\/\//, ''), t: 'loopback', n: 'SelfDrive Mock' })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await connectDesktop(tok);
  }, baseUrl);
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.querySelector('#auth-gate').classList.contains('hidden'));

  // Create & open a Bot chat window
  await page.click('#btn-hub-newbot');
  await page.waitForSelector('#bot-f-name', { visible: true });
  await page.type('#bot-f-name', '小绿');
  await page.click('#bot-f-submit');
  await page.waitForFunction(() => !document.querySelector('#zone-chat-modal').classList.contains('hidden'));

  // Watch #zone-chat-input for visible programmatic self-typing before it clears & sends
  await page.evaluate(() => {
    window.__sawInputTyped = [];
    const inp = document.getElementById('zone-chat-input');
    const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(inp), 'value');
    Object.defineProperty(inp, 'value', {
      configurable: true,
      get() { return desc.get.call(this); },
      set(v) {
        if (v && v.includes('第一步')) window.__sawInputTyped.push(v);
        return desc.set.call(this, v);
      }
    });
  });

  // Case 1: Self-messaging round + Automatic completion stop
  await page.type('#zone-chat-input', '你自己给自己发消息，先整理要点再总结，做完就停');
  await page.click('#zone-chat-send');

  await page.waitForFunction(() => {
    const done = document.querySelector('.chat-self-done-pill')?.textContent || '';
    const barHidden = document.getElementById('zone-self-drive-bar')?.classList.contains('hidden');
    return done.includes('已完成并自动停止') && barHidden;
  }, { timeout: 12000 });

  const e2eSummary = await page.evaluate(() => ({
    sawTypedCount: (window.__sawInputTyped || []).length,
    selfTag: document.querySelector('.chat-row.user.self-driven .chat-self-tag')?.textContent || '',
    selfBubbleText: document.querySelector('.chat-row.user.self-driven')?.textContent || '',
    donePill: document.querySelector('.chat-self-done-pill')?.textContent || '',
    barHidden: document.getElementById('zone-self-drive-bar')?.classList.contains('hidden')
  }));

  assert.equal(sawCapabilitiesInPrompt, true, 'System prompt must announce self_message capability');
  assert.equal(sawPromptBlockInRound1, true, 'Round 1 prompt must inject [Autonomous Self-Drive Session — Round 1/3] & CRITICAL STOP RULES');
  assert.ok(e2eSummary.sawTypedCount >= 2, `Bot must visibly type into #zone-chat-input incrementally (saw ${e2eSummary.sawTypedCount} updates)`);
  assert.equal(e2eSummary.selfTag, '自主指令 · 1/3');
  assert.ok(e2eSummary.donePill.includes('已完成并自动停止'));
  assert.equal(e2eSummary.barHidden, true, 'Stop bar must auto-hide once self-drive finishes');

  await page.screenshot({ path: path.join(root, 'test-results', 'zbot-542-self-drive.png') });

  // Case 2: Delayed self-message interrupted by clicking Stop button
  e2eMode = 'manual-stop';
  turnInMode = 0;
  await page.type('#zone-chat-input', '10秒后再给自己发消息测试中断');
  await page.click('#zone-chat-send');

  await page.waitForFunction(() => {
    const bar = document.getElementById('zone-self-drive-bar');
    const txt = document.getElementById('zone-self-drive-text')?.textContent || '';
    return bar && !bar.classList.contains('hidden') && txt.includes('后发送');
  }, { timeout: 6000 });

  await page.click('#btn-self-drive-stop');
  await sleep(300);

  const stopCheck = await page.evaluate(() => ({
    barHidden: document.getElementById('zone-self-drive-bar')?.classList.contains('hidden'),
    pills: [...document.querySelectorAll('.chat-self-done-pill')].map(el => el.textContent),
    turnsAfterStop: null
  }));
  assert.equal(stopCheck.barHidden, true, 'Stop bar hides immediately after clicking 停止');
  assert.ok(stopCheck.pills.some(t => t.includes('已手动停止自主执行')), 'Manual stop status pill rendered');
  assert.equal(turnInMode, 1, 'Cancelled self-message must never trigger Turn 2');

  // Case 3: Pull-down top-corner artifact regression check on mobile AI Subscriptions sheet (.zg-sheet)
  await page.evaluate(async () => {
    localStorage.setItem('rr-appearance', 'dark');
    document.documentElement.classList.add('appearance-dark');
    const { openAccountsSheet } = await import('./ai-accounts-ui.js');
    openAccountsSheet();
  });
  await page.waitForSelector('.zg-sheet', { visible: true });
  await sleep(220);
  const sheetGeom = await page.evaluate(() => {
    const sh = document.querySelector('.zg-sheet');
    const mask = document.querySelector('.zg-sheet-mask');
    const cs = getComputedStyle(sh);
    const bodyCs = getComputedStyle(document.body);
    const r = sh.getBoundingClientRect();
    return {
      top: Math.round(r.top),
      height: Math.round(r.height),
      radiusTL: cs.borderTopLeftRadius,
      radiusTR: cs.borderTopRightRadius,
      sheetOverscroll: cs.overscrollBehavior,
      bodyOverscroll: bodyCs.overscrollBehavior,
      maskBg: getComputedStyle(mask).backgroundColor
    };
  });
  assert.equal(sheetGeom.top, 0, 'Mobile .zg-sheet must flush to top=0 with zero exposed background corners');
  assert.ok(sheetGeom.height >= 840, `Mobile .zg-sheet must fill full viewport height (got ${sheetGeom.height})`);
  assert.equal(sheetGeom.radiusTL, '0px', 'Zero top-left rounded corner artifact on mobile sheet');
  assert.equal(sheetGeom.radiusTR, '0px', 'Zero top-right rounded corner artifact on mobile sheet');
  assert.equal(sheetGeom.sheetOverscroll, 'none');
  assert.equal(sheetGeom.bodyOverscroll, 'none');
  await page.screenshot({ path: path.join(root, 'test-results', 'zbot-542-accounts-sheet.png') });

  // Case 4: Bot Home gesture isolation — horizontal swipe / Reader space indicators MUST NOT trigger outside Reader
  await page.evaluate(() => {
    document.querySelector('.zg-sheet-mask')?.remove();
    document.getElementById('zone-chat-modal')?.classList.add('hidden');
  });
  await sleep(150);
  await page.mouse.move(340, 420);
  await page.mouse.down();
  await page.mouse.move(40, 420, { steps: 6 });
  await page.mouse.up();
  await sleep(220);
  const botHomeIsolation = await page.evaluate(() => ({
    inReader: document.documentElement.classList.contains('in-bot-reader') || document.documentElement.classList.contains('legacy-reader-home'),
    whisperDisplay: getComputedStyle(document.getElementById('space-whisper')).display,
    dockDisplay: getComputedStyle(document.getElementById('spatial-dock')).display,
    shelfStillOn: document.getElementById('pane-shelf')?.classList.contains('on'),
    knowledgeOn: document.getElementById('pane-knowledge')?.classList.contains('on')
  }));
  assert.equal(botHomeIsolation.inReader, false);
  assert.equal(botHomeIsolation.whisperDisplay, 'none', '#space-whisper must stay hidden on Bot Home');
  assert.equal(botHomeIsolation.dockDisplay, 'none', '#spatial-dock must stay hidden on Bot Home');
  assert.equal(botHomeIsolation.shelfStillOn, true);
  assert.equal(botHomeIsolation.knowledgeOn, false, 'Swiping on Bot Home must never leak into Reader 知识 pane');

  // Case 5: Caret placement & mid-sentence insertion check in multi-line #zone-chat-input
  await page.evaluate(async () => {
    const bots = await import('./bots.js');
    window.__app.openBotConversation(bots.getActiveBot() || bots.getPrimaryBot());
  });
  await page.waitForFunction(() => !document.querySelector('#zone-chat-modal').classList.contains('hidden'));
  await page.type('#zone-chat-input', '帮我发消息');
  await page.evaluate(() => {
    const inp = document.getElementById('zone-chat-input');
    inp.focus();
    inp.setSelectionRange(2, 2);
  });
  await page.keyboard.type('打开微信');
  const caretCheck = await page.evaluate(() => {
    const inp = document.getElementById('zone-chat-input');
    const cs = getComputedStyle(inp);
    return {
      tagName: inp.tagName,
      value: inp.value,
      selectionStart: inp.selectionStart,
      userSelect: cs.userSelect || cs.webkitUserSelect,
      touchAction: cs.touchAction
    };
  });
  assert.equal(caretCheck.tagName, 'TEXTAREA');
  assert.equal(caretCheck.value, '帮我打开微信发消息', 'Mid-sentence insertion at caret must never snap to end');
  assert.equal(caretCheck.selectionStart, 6);
  assert.equal(caretCheck.userSelect, 'text');
  assert.equal(caretCheck.touchAction, 'auto');

  assert.deepEqual(pageErrors, [], 'No runtime pageerrors');

  console.log(JSON.stringify({
    passed: true,
    unit: 'self-drive deduplication + round cap + clamp passed',
    phoneUseAutoStop: 'duplicate commit blocker + post-commit stagnation passed',
    e2eSummary,
    stopCheck,
    sheetGeom,
    botHomeIsolation,
    caretCheck
  }, null, 2));
} finally {
  await browser?.close();
  e2eSrv.closeAllConnections();
  e2eSrv.close();
}
