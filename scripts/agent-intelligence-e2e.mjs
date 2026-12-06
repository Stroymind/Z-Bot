import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { browserArgs, browserPath } from './browser-support.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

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

let lastSystemPrompt = '';
let llmTurn = 0;

const srv = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (req.method === 'GET' && (urlPath === '/v1/models' || urlPath === '/health')) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ object: 'list', server_name: 'Mock Agent Server', data: [{ id: 'mock:smart-agent', name: 'Smart Agent', owned_by: 'Zbot' }] }));
    return;
  }
  if (req.method === 'POST' && (urlPath === '/v1/chat/completions' || urlPath === '/chat/completions')) {
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}');
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    const sys = msgs.find(m => m.role === 'system')?.content || '';
    if (sys) lastSystemPrompt = String(sys);
    const lastUser = [...msgs].reverse().find(m => m.role === 'user')?.content || '';
    llmTurn++;

    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    if (llmTurn === 1) {
      await sleep(320);
      const stepJson = JSON.stringify({
        plan: ['核查已挂载的内置阅读器插件状态', '读取本地阅读器书库清单'],
        thought: '用户询问阅读器插件与书库，先调用内置工具 reader_list_library 获取真实数据。',
        tool: 'reader_list_library',
        arg: ''
      });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: '确认已挂载阅读器插件，准备查询本地书库。' } }] })}\n\n`);
      await sleep(160);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: stepJson } }] })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }

    assert.ok(String(lastUser).includes('Tool Observation'), 'Second autonomous turn must receive real tool observation');
    assert.ok(String(lastUser).includes('测试之芯'), 'Tool observation must contain real imported book');
    const finalText = '内置「阅读器」插件已经挂载并启用了！我刚帮你核查了本地书库，里面目前有 1 本书：《测试之芯》（TXT，0%）。需要我现在直接帮你打开阅读吗？';
    for (const chunk of [finalText.slice(0, 28), finalText.slice(28)]) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`);
      await sleep(90);
    }
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }

  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const fp = path.resolve(root, '.' + rel);
  if (fp.startsWith(root) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
    const ext = path.extname(fp).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

await new Promise(r => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const baseUrl = `http://127.0.0.1:${port}`;
let browser;
const report = { passed: false, errors: [], checks: [] };

try {
  browser = await puppeteer.launch({ headless: true, executablePath: browserPath(), args: browserArgs() });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  page.on('pageerror', e => report.errors.push('pageerror: ' + e.message));

  await page.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => !!window.__app);

  await page.click('#gate-lang-list [data-pick-lang="zh-CN"]');
  await page.click('#gate-lang-next');
  await page.waitForFunction(() => !document.querySelector('#gate-step-ai').classList.contains('hidden'));
  assert.equal(await page.$eval('#gate-step-account', el => el.classList.contains('hidden')), true, 'No fake email OTP step');

  const hasMultiWeb = await page.evaluate(() => ({
    trigger: !!document.querySelector('#gate-step-ai [data-sub-trigger]'),
    nanogpt: !!document.querySelector('#gate-step-ai [data-pick-sub="nanogpt"]'),
    huggingface: !!document.querySelector('#gate-step-ai [data-pick-sub="huggingface"]'),
    openrouter: !!document.querySelector('#gate-step-ai [data-pick-sub="openrouter"]'),
    desktop: !!document.querySelector('#gate-step-ai [data-pick-sub="desktop"]')
  }));
  assert.deepEqual(hasMultiWeb, { trigger: true, nanogpt: true, huggingface: true, openrouter: true, desktop: true });
  report.checks.push('Zero fake email OTP formalism; clean selectable subscription option picker rendered');

  await page.evaluate(async base => {
    const { connectDesktop } = await import('./accounts.js');
    const tok = 'zbot1.' + btoa(JSON.stringify({ h: base.replace(/^https?:\/\//, ''), t: 'loopback', n: 'Mock Agent Server' })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await connectDesktop(tok);
  }, baseUrl);
  await page.waitForFunction(() => !document.querySelector('#gate-ai-save')?.disabled, { timeout: 10000 });
  await page.evaluate(() => document.querySelector('#gate-ai-save')?.click());
  await page.waitForFunction(() => document.querySelector('#auth-gate').classList.contains('hidden'), { timeout: 10000 });

  await page.click('#btn-hub-newbot');
  await page.waitForSelector('#bot-f-name', { visible: true });
  await sleep(300);

  const shapeStyle = await page.evaluate(() => {
    const on = document.querySelector('#zone-bots-mask .cb-shape-btn.on');
    const cs = on ? getComputedStyle(on) : null;
    return { boxShadow: cs?.boxShadow || '', borderWidth: cs?.borderWidth || '' };
  });
  assert.equal(shapeStyle.boxShadow, 'none', 'Selected Bot character must have ZERO square box');
  await page.screenshot({ path: path.join(root, 'test-results', 'zbot-bot-creator-clean.png') });

  await page.click('#bot-f-submit');
  assert.equal(await page.$eval('#bot-f-name-err', el => !el.classList.contains('hidden')), true, 'Nameless Bot creation blocked');
  assert.equal(await page.$eval('#zone-bots-mask', el => !el.classList.contains('hidden')), true, 'Dialog stays open when name missing');
  await page.type('#bot-f-name', '智核');
  await page.click('#bot-f-submit');
  await page.waitForFunction(() => !document.querySelector('#zone-chat-modal').classList.contains('hidden'));
  report.checks.push('Zero square box on selected Bot character + nameless Bot creation blocked');

  await page.evaluate(async () => {
    const { getActiveBot, toggleBotPlugin } = await import('./bots.js');
    const { importBlob } = await import('./importer.js');
    const bot = getActiveBot();
    toggleBotPlugin(bot.id, 'reading-cosmos', true);
    const blob = new Blob(['第一章 测试之芯\n\n这是用来验证智能体自感知与工具执行的测试书籍。'], { type: 'text/plain' });
    await importBlob(blob, '测试之芯.txt');
  });

  await page.click('#zone-chat-input');
  await page.type('#zone-chat-input', '阅读器插件有了吗？帮我查一下书库');
  await sleep(220);
  const gazeWhenTyping = await page.evaluate(() => {
    const g = document.querySelector('#chat-head-av .bot-glyph');
    return { gx: g?.style.getPropertyValue('--gx') || '', gy: g?.style.getPropertyValue('--gy') || '' };
  });
  assert.ok(parseFloat(gazeWhenTyping.gy) > 0.1, `Bot eyes should look down toward chat input when user focuses/types, got ${JSON.stringify(gazeWhenTyping)}`);
  report.checks.push(`Live eye gaze tracks chat input focus & typing (gx=${gazeWhenTyping.gx}, gy=${gazeWhenTyping.gy})`);

  await page.evaluate(() => {
    window.__liveRowRemovals = 0;
    const list = document.querySelector('#zone-chat-messages');
    if (!list) return;
    window.__liveObs = new MutationObserver(muts => {
      for (const m of muts) {
        for (const n of m.removedNodes) {
          if (n.nodeType === 1 && n.getAttribute?.('data-live-row') === '1') {
            window.__liveRowRemovals++;
          }
        }
      }
    });
    window.__liveObs.observe(list, { childList: true });
  });
  await page.click('#zone-chat-send');
  await page.waitForFunction(() => !!document.querySelector('#zone-chat-messages .chat-agent-trace'), { timeout: 6000 });
  const liveAudit = await page.evaluate(() => {
    const deadDots = document.querySelectorAll('#zone-chat-messages .chat-typing-dots').length;
    const dotAnim = getComputedStyle(document.querySelector('#zone-chat-messages .chat-trace-dot')).animationName;
    const lblAnim = getComputedStyle(document.querySelector('#zone-chat-messages [data-live-status="1"]')).animationName;
    return { deadDots, dotAnim, lblAnim };
  });
  assert.equal(liveAudit.deadDots, 0, 'Zero dead gray dots bubble during thinking/planning');
  assert.equal(liveAudit.dotAnim, 'none', `Expected steady dot with zero pulse animation, got ${liveAudit.dotAnim}`);
  assert.equal(liveAudit.lblAnim, 'none', `Expected steady status label with zero shimmer animation, got ${liveAudit.lblAnim}`);

  await page.waitForFunction(() => !!document.querySelector('#zone-chat-messages details.chat-agent-trace.done'), { timeout: 10000 });
  const liveRemovals = await page.evaluate(() => {
    try { window.__liveObs?.disconnect(); } catch {}
    return window.__liveRowRemovals || 0;
  });
  assert.ok(liveRemovals <= 1, `Live thinking row must never flash/rebuild mid-turn (only 1 final swap at turn completion), got ${liveRemovals} removals`);
  const finalState = await page.evaluate(() => {
    const sum = document.querySelector('#zone-chat-messages details.chat-agent-trace.done summary')?.textContent || '';
    const txt = [...document.querySelectorAll('#zone-chat-messages .chat-row.bot .chat-bubble')].pop()?.textContent || '';
    return { sum, txt };
  });
  assert.ok(lastSystemPrompt.includes('reading-cosmos') && lastSystemPrompt.includes('测试之芯'), 'Runtime self-awareness injected mounted Reader plugin and real book into system prompt');
  assert.ok(finalState.sum.includes('Planning & Observing · 1 step'), `Expected completed collapsible trace summary, got: ${finalState.sum}`);
  assert.ok(finalState.txt.includes('测试之芯'), `Expected final reply to cite real library result, got: ${finalState.txt}`);
  await page.screenshot({ path: path.join(root, 'test-results', 'zbot-agent-trace-done.png') });
  report.checks.push(`Autonomous multi-step plan + zero-flash in-place live trace (removals=${liveRemovals}) + real Reader self-awareness verified`);

  assert.equal(report.errors.length, 0, 'Unexpected errors: ' + report.errors.join('; '));
  report.passed = true;
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (browser) await browser.close();
  srv.close();
}
