import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};

const pu = await import(pathToFileURL(path.join(root, 'phone-use.js')).href);

const limitHit = pu.detectRoutineBlocker({
  pkg: 'com.coloros.digitalwellbeing',
  w: 1080,
  h: 2400,
  nodes: [
    { idx: 0, text: '已达到今日使用限额', cx: 540, cy: 900 },
    { idx: 1, text: '延时使用', c: 1, cx: 540, cy: 1420, b: [300, 1360, 780, 1480] }
  ]
});
assert.equal(limitHit?.kind, 'app_limit');
assert.equal(limitHit?.requiresUser, true, 'App usage limit must pause for user instead of bypassing automatically');
assert.equal(limitHit?.x, 540);
assert.equal(limitHit?.y, 1420);

const permHit = pu.detectRoutineBlocker({
  pkg: 'com.google.android.permissioncontroller',
  w: 1080,
  h: 2400,
  nodes: [
    { idx: 0, text: '是否允许访问位置信息？', cx: 540, cy: 900 },
    { idx: 1, text: '仅在使用该应用时允许', c: 1, cx: 540, cy: 1500 }
  ]
});
assert.equal(permHit?.kind, 'permission');
assert.equal(permHit?.requiresUser, true, 'System permission dialog must pause for user instead of auto-allowing');

const adHit = pu.detectRoutineBlocker({
  pkg: 'com.MobileTicket',
  w: 1080,
  h: 2400,
  nodes: [
    { idx: 0, text: '广告详情', cx: 540, cy: 1200 },
    { idx: 1, text: '跳过 5s', c: 1, cx: 960, cy: 140, b: [860, 100, 1040, 180] }
  ]
});
assert.equal(adHit?.kind, 'splash_ad');
assert.equal(adHit?.x, 960);

const teenHit = pu.detectRoutineBlocker({
  pkg: 'com.ss.android.ugc.aweme',
  w: 1080,
  h: 2400,
  nodes: [
    { idx: 0, text: '青少年模式提醒', cx: 540, cy: 1000 },
    { idx: 1, text: '我知道了', c: 1, cx: 540, cy: 1400 }
  ]
});
assert.equal(teenHit?.kind, 'routine_modal');

const normalScreen = pu.detectRoutineBlocker({
  pkg: 'com.MobileTicket',
  w: 1080,
  h: 2400,
  nodes: [
    { idx: 0, text: '车票预订', cx: 540, cy: 200 },
    { idx: 1, text: '目的地', e: 1, cx: 540, cy: 500 },
    { idx: 2, text: '查询车票', c: 1, cx: 540, cy: 700 }
  ]
});
assert.equal(normalScreen, null);

assert.equal(pu.isDangerousStep({ action: 'tap', x: 540, y: 1420 }, [{ text: '延时使用', cx: 540, cy: 1420 }]), '');
assert.ok(pu.isDangerousStep({ action: 'tap', x: 540, y: 1420 }, [{ text: '提交订单', cx: 540, cy: 1420 }]).includes('提交订单'));
assert.ok(pu.isDangerousStep({ action: 'tap', x: 540, y: 1420 }, [{ text: '删除', cx: 540, cy: 1420 }]).includes('删除'));
assert.equal(pu.isDangerousStep({ action: 'defer_checkpoint', deferTitle: '立即支付 553元' }, []), '');
assert.ok(pu.isDangerousStep({ action: 'tap', x: 540, y: 1420 }, [{ text: '立即支付 ¥553', cx: 540, cy: 1420 }]).includes('立即支付'));

const screens = [
  {
    pkg: 'com.MobileTicket', w: 1080, h: 2400, uiHash: 'h2',
    nodes: [{ idx: 0, text: '跳过 3s', c: 1, cx: 960, cy: 140, b: [860, 100, 1040, 180] }]
  },
  {
    pkg: 'com.MobileTicket', w: 1080, h: 2400, uiHash: 'h3',
    nodes: [{ idx: 0, text: '车票查询', cx: 540, cy: 200 }, { idx: 1, text: '目的地', e: 1, cls: 'EditText', cx: 520, cy: 520 }]
  },
  {
    pkg: 'com.MobileTicket', w: 1080, h: 2400, uiHash: 'h4',
    nodes: [{ idx: 0, text: '待支付订单 G123 08:30 北京南-上海虹桥', cx: 540, cy: 400 }, { idx: 1, text: '立即支付 ¥553', c: 1, cx: 540, cy: 2100 }]
  },
  {
    pkg: 'com.android.calendar', w: 1080, h: 2400, uiHash: 'h5',
    nodes: [{ idx: 0, text: '明天无日程冲突', cx: 540, cy: 400 }]
  }
];
let screenPtr = 0;
const actionsTaken = [];
let confirmCalls = 0;

globalThis.window = {
  Capacitor: {
    Plugins: {
      ZonePhoneUse: {
        async getStatus() { return { available: true, enabled: true, running: true, systemEnabled: true, stopRequested: false }; },
        async resetStop() { return { ok: true }; },
        async setOverlay() { return { ok: true }; },
        async bringToFront() { return { ok: true }; },
        async dumpScreen() { return screens[Math.min(screenPtr, screens.length - 1)]; },
        async captureScreen() { return { ...screens[Math.min(screenPtr, screens.length - 1)], hasImage: false }; },
        async performAction(a) {
          actionsTaken.push(a);
          if (screenPtr < screens.length - 1) screenPtr++;
          return { ok: true };
        }
      }
    }
  }
};

let llmTurn = 0;
const srv = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  llmTurn++;
  let replyObj;
  if (llmTurn === 1) {
    replyObj = {
      plan: ['12306锁单明天去上海的车票', '切到日历检查明天日程冲突'],
      memo: '目标：明天北京去上海',
      thought: '点击目的地输入框输入上海并直接搜索',
      action: 'type',
      mark: 1,
      text: '上海',
      submit: true
    };
  } else if (llmTurn === 2) {
    replyObj = {
      memo: '已锁单 G123 08:30 北京南-上海虹桥 ¥553',
      thought: '已到达待支付页，先暂存待付款，继续检查日历',
      action: 'defer_checkpoint',
      deferTitle: '12306 G123 车票待付款（¥553）',
      deferDetail: '已停在待支付页，30分钟内完成付款即可'
    };
  } else if (llmTurn === 3) {
    replyObj = {
      thought: '打开日历核查明天行程',
      action: 'open_app',
      app: '日历'
    };
  } else {
    replyObj = {
      thought: '日历无冲突，汇报结果',
      action: 'done',
      summary: '已为你锁好明天 08:30 G123 车票，且已核对明天日历无日程冲突。'
    };
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(replyObj) } }] }));
});

await new Promise(r => srv.listen(0, '127.0.0.1', r));
try {
  const port = srv.address().port;
  const out = await pu.runPhoneUseTask('帮我订明天去上海的车票先不付款，再查下日历有没有冲突', {
    aiConfig: { baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'test', model: 'mock-phone', proto: 'openai' },
    onConfirm: async () => { confirmCalls++; return true; }
  });
  assert.equal(out.ok, true);
  assert.equal(confirmCalls, 0, 'Zero needless confirmation interruptions during routine + deferred checkout flow');
  assert.equal(actionsTaken[0].action, 'tap');
  assert.equal(actionsTaken[0].x, 960, 'Auto-reflex skipped splash ad without LLM');
  assert.equal(actionsTaken[1].action, 'type');
  assert.equal(actionsTaken[1].x, 520);
  assert.equal(actionsTaken[1].submit, true, 'One-shot tap+type+submit executed');
  assert.equal(out.deferred.length, 1);
  assert.ok(out.summary.includes('待你最后亲自确认/付款') && out.summary.includes('G123'));

  // Scenario 2: Turbo Xiaohongshu Publish — Step-0 Instant App Launch + Compact UI + Multi-Action Batch + fastMode fallback
  assert.equal(pu.detectTargetAppFromGoal('打开小红书帮我发一条AI阅读笔记并点击发布'), '小红书');
  assert.equal(pu.isDirectPhoneUseGoal('打开小红书帮我发一条AI阅读笔记并点击发布'), true);
  assert.equal(pu.isDirectPhoneUseGoal('打开阅读器导入这本小红书运营书'), false);

  const xhsScreens = [
    { pkg: 'io.github.stroymind.myreader', w: 1080, h: 2400, uiHash: 'zbot0', nodes: [{ idx: 0, text: 'Zbot', cx: 540, cy: 120 }] },
    {
      pkg: 'com.xingin.xhs', w: 1080, h: 2400, uiHash: 'xhs1',
      nodes: [
        { idx: 0, text: '返回', c: 1, cx: 64, cy: 140 },
        { idx: 2, text: '发布', c: 1, id: 'publish_btn', cx: 980, cy: 140 },
        { idx: 4, text: '填写标题会有更多赞哦', e: 1, cls: 'EditText', cx: 540, cy: 420 },
        { idx: 6, text: '添加正文', e: 1, cls: 'EditText', cx: 540, cy: 720 },
        { idx: 8, text: '添加图片', c: 1, cx: 180, cy: 1040 }
      ]
    },
    {
      pkg: 'com.xingin.xhs', w: 1080, h: 2400, uiHash: 'xhs2',
      nodes: [
        { idx: 0, text: '发布成功', cx: 540, cy: 360 },
        { idx: 1, text: '首页', c: 1, cx: 180, cy: 2280 },
        { idx: 2, text: '查看笔记', c: 1, cx: 540, cy: 620 },
        { idx: 3, text: '分享', c: 1, cx: 920, cy: 140 }
      ]
    }
  ];
  const compactSample = pu.formatCompactScreen(xhsScreens[1]);
  assert.ok(compactSample.includes('App: 小红书 (com.xingin.xhs)'), `Compact UI missing human app identity: ${compactSample}`);
  assert.ok(compactSample.includes('[2] B "发布" (980,140)'), `Compact UI missing publish mark: ${compactSample}`);
  assert.ok(compactSample.includes('#publish_btn'), `Compact UI missing publish resource id: ${compactSample}`);
  assert.ok(compactSample.includes('[4] E "填写标题会有更多赞哦" (540,420)'), `Compact UI missing title input: ${compactSample}`);

  // Scenario 3 unit guards: exact QQ + 微信 separation (NEVER 企业微信), ad-store hijack auto-back, and [AD] tagging
  const dualTargets = pu.detectAllTargetAppsFromGoal('打开QQ发一条说说，再去微信发朋友圈');
  assert.deepEqual(dualTargets, [
    { name: 'QQ', pkg: 'com.tencent.mobileqq' },
    { name: '微信', pkg: 'com.tencent.mm' }
  ], 'Must open QQ first, then 微信, strictly in spoken order');
  assert.deepEqual(pu.detectAllTargetAppsFromGoal('打开企业微信审批一下'), [
    { name: '企业微信', pkg: 'com.tencent.wework' }
  ], 'Explicit 企业微信 must stay com.tencent.wework and NOT match 微信');
  const lookalikeFix = pu.detectWrongAppOrHijack({ pkg: 'com.tencent.wework', nodes: [] }, '帮我打开QQ和微信发消息', dualTargets);
  assert.equal(lookalikeFix?.kind, 'wrong_lookalike_app');
  assert.equal(lookalikeFix?.action, 'open_app');
  assert.equal(lookalikeFix?.app, 'com.tencent.mm', 'Auto-redirects out of 企业微信 straight into 微信 com.tencent.mm');
  const storeEscape = pu.detectWrongAppOrHijack({ pkg: 'com.heytap.market', nodes: [] }, '帮我打开QQ发说说', dualTargets);
  assert.equal(storeEscape?.kind, 'ad_store_hijack');
  assert.equal(storeEscape?.action, 'back', 'Auto-presses BACK when mis-tapping an ad into an App Store');
  const adScreenText = pu.formatCompactScreen({
    pkg: 'com.tencent.mobileqq', w: 1080, h: 2400,
    nodes: [
      { idx: 0, text: '发表', c: 1, cx: 980, cy: 140, b: [920, 100, 1040, 180] },
      { idx: 1, text: '广告 立即下载领红包', c: 1, cx: 540, cy: 960, b: [40, 740, 1040, 1180] }
    ]
  });
  assert.ok(adScreenText.includes('App: QQ (com.tencent.mobileqq)'));
  assert.ok(adScreenText.includes('120x80 top'), 'Toolbar button carries compact size + top zone');
  assert.ok(adScreenText.includes('1000x440 mid') && adScreenText.includes('[AD]'), 'Ad feed card flagged with [AD] and large mid-screen geometry');

  // Hard Pre-Click Grounding Guard assertions
  const adScreenObj = {
    pkg: 'com.tencent.mobileqq', w: 1080, h: 2400, uiHash: 'qq1',
    nodes: [
      { idx: 0, text: '发表', c: 1, cx: 980, cy: 140, b: [920, 100, 1040, 180] },
      { idx: 1, text: '广告 立即下载领红包', c: 1, cx: 540, cy: 960, b: [40, 740, 1040, 1180] },
      { idx: 2, text: '企业微信', c: 1, cx: 300, cy: 600, b: [200, 520, 400, 680] }
    ]
  };
  assert.equal(pu.verifyPreClickGrounding({ action: 'tap', mark: 99, targetLabel: '发表' }, adScreenObj, '发说说').ok, false, 'Blocks hallucinated mark');
  assert.equal(pu.verifyPreClickGrounding({ action: 'tap', mark: 1, targetLabel: '发表' }, adScreenObj, '发说说').ok, false, 'Blocks ad tap before finger touches screen');
  assert.equal(pu.verifyPreClickGrounding({ action: 'tap', mark: 2, targetLabel: '微信' }, adScreenObj, '打开微信').ok, false, 'Blocks tapping 企业微信 when agent meant 微信');
  assert.equal(pu.verifyPreClickGrounding({ action: 'tap', mark: 0, targetLabel: '发表' }, adScreenObj, '发说说').ok, true, 'Allows grounded exact target tap');

  // Post-Action Screen Diff assertion
  const diffCheck = pu.computeScreenDiff(xhsScreens[1], xhsScreens[2], 'tap([2] "发布")', '出现发布成功提示', true);
  assert.equal(diffCheck.screenChanged, true);
  assert.ok(diffCheck.addedTexts.includes('发布成功'), 'Screen diff surfaces exact NEW verification text');

  // Scenario 2: True Mobile AI Workflow — Grounded Installed Apps + Checklist + Pre-Click Ad Block + Batched Publish + Diff Verification
  const xhsScreensWithAd = [
    xhsScreens[0],
    {
      pkg: 'com.xingin.xhs', w: 1080, h: 2400, uiHash: 'xhs1',
      nodes: [
        ...xhsScreens[1].nodes,
        { idx: 9, text: '广告 推广立即下载', c: 1, cx: 540, cy: 1600, b: [60, 1400, 1020, 1800] }
      ]
    },
    xhsScreens[2]
  ];
  let xhsPtr = 0;
  const xhsActions = [];
  let xhsCaptures = 0;
  globalThis.window.Capacitor.Plugins.ZonePhoneUse = {
    async getStatus() { return { available: true, enabled: true, running: true, systemEnabled: true, stopRequested: false }; },
    async listInstalledApps() {
      return {
        apps: [
          { label: '小红书', pkg: 'com.xingin.xhs' },
          { label: '微信', pkg: 'com.tencent.mm' },
          { label: '企业微信', pkg: 'com.tencent.wework' },
          { label: 'QQ', pkg: 'com.tencent.mobileqq' }
        ]
      };
    },
    async resetStop() { return { ok: true }; },
    async setOverlay() { return { ok: true }; },
    async bringToFront() { return { ok: true }; },
    async dumpScreen() { return xhsScreensWithAd[Math.min(xhsPtr, xhsScreensWithAd.length - 1)]; },
    async captureScreen() { xhsCaptures++; return { ...xhsScreensWithAd[Math.min(xhsPtr, xhsScreensWithAd.length - 1)], hasImage: false }; },
    async performAction(a) {
      xhsActions.push(a);
      if (a.action === 'open_app' && a.app === 'com.xingin.xhs' && xhsPtr === 0) xhsPtr = 1;
      else if (a.action === 'tap' && a.text === '发布') xhsPtr = 2;
      return { ok: true };
    }
  };

  let xhsLlmCalls = 0;
  let sawInstalledAppsInPrompt = false;
  let sawBlockedFeedbackInPrompt = false;
  let sawPublishDiffInPrompt = false;
  let fastFallbackTriggered = false;
  const xhsSrv = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}');
    if (body.reasoning_effort && !fastFallbackTriggered) {
      fastFallbackTriggered = true;
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Unsupported parameter: reasoning_effort' } }));
      return;
    }
    const promptTxt = JSON.stringify(body.messages || []);
    if (promptTxt.includes('小红书=com.xingin.xhs') && promptTxt.includes('微信=com.tencent.mm')) sawInstalledAppsInPrompt = true;
    if (promptTxt.includes('AD-SHIELD BLOCKED')) sawBlockedFeedbackInPrompt = true;
    if (promptTxt.includes('发布成功') && promptTxt.includes('NEW on screen')) sawPublishDiffInPrompt = true;
    xhsLlmCalls++;
    let reply;
    if (xhsLlmCalls === 1) {
      reply = {
        tasks: [
          { id: 't1', title: '打开小红书(com.xingin.xhs)', status: 'in_progress' },
          { id: 't2', title: '填写标题和正文并点击发布', status: 'pending' }
        ],
        thought: '先通过真实包名打开小红书',
        expectedOutcome: '进入小红书编辑页',
        action: 'open_app',
        app: 'com.xingin.xhs'
      };
    } else if (xhsLlmCalls === 2) {
      // Simulate an accidental LLM click on ad mark [9] — MUST be blocked BEFORE touching screen!
      reply = {
        thought: '误选到9号卡片',
        action: 'tap',
        mark: 9,
        targetLabel: '发布'
      };
    } else if (xhsLlmCalls === 3) {
      reply = {
        tasks: [
          { id: 't1', title: '打开小红书(com.xingin.xhs)', status: 'done', evidence: '已进入com.xingin.xhs' },
          { id: 't2', title: '填写标题和正文并点击发布', status: 'in_progress' }
        ],
        diagnosis: '上一步误触广告已被拦截，改选真实标题/正文和顶部发布按钮',
        thought: '批量填写标题正文并点发布',
        expectedOutcome: '出现发布成功提示',
        actions: [
          { action: 'type', mark: 4, targetLabel: '填写标题会有更多赞哦', text: 'AI阅读效率翻倍' },
          { action: 'type', mark: 6, targetLabel: '添加正文', text: '用 Zbot 整理星海笔记真顺滑' },
          { action: 'tap', mark: 2, targetLabel: '发布' }
        ]
      };
    } else {
      reply = {
        tasks: [
          { id: 't1', title: '打开小红书(com.xingin.xhs)', status: 'done', evidence: '已进入com.xingin.xhs' },
          { id: 't2', title: '填写标题和正文并点击发布', status: 'done', evidence: '屏幕已确认出现「发布成功」' }
        ],
        verifyPrev: '屏幕Diff显示新增「发布成功」',
        thought: '全部任务核验完成',
        action: 'done',
        summary: '已在小红书完成标题、正文填写并核验发布成功。'
      };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
  });
  await new Promise(r => xhsSrv.listen(0, '127.0.0.1', r));
  try {
    const xhsPort = xhsSrv.address().port;
    const out2 = await pu.runPhoneUseTask('打开小红书帮我发一条AI阅读笔记并点击发布', {
      aiConfig: { baseUrl: `http://127.0.0.1:${xhsPort}/v1`, apiKey: 'test', model: 'gpt-5-mini', proto: 'openai' }
    });
    assert.equal(out2.ok, true);
    assert.equal(fastFallbackTriggered, true, 'Verified fastMode reasoning_effort graceful auto-fallback');
    assert.equal(sawInstalledAppsInPrompt, true, 'Agent prompt grounded in real installed apps from phone');
    assert.equal(sawBlockedFeedbackInPrompt, true, 'Pre-click ad-shield blocked accidental ad tap and fed diagnosis back to agent');
    assert.equal(sawPublishDiffInPrompt, true, 'Post-action Screen Diff delivered real "发布成功" verification evidence');
    assert.equal(xhsLlmCalls, 4);
    assert.equal(xhsActions.length, 4, 'Only 4 real native touches executed (blocked ad tap NEVER touched the screen!)');
    assert.equal(xhsActions[0].action, 'open_app');
    assert.equal(xhsActions[0].app, 'com.xingin.xhs');
    assert.equal(xhsActions[1].action, 'type');
    assert.equal(xhsActions[1].text, 'AI阅读效率翻倍');
    assert.equal(xhsActions[2].action, 'type');
    assert.equal(xhsActions[2].text, '用 Zbot 整理星海笔记真顺滑');
    assert.equal(xhsActions[3].action, 'tap');
    assert.equal(xhsActions[3].x, 980);
    assert.equal(xhsActions[3].text, '发布');
    assert.equal(out2.tasks.filter(t => t.status === 'done').length, 2, 'Workflow checklist tracks both tasks as verified done');

    // Scenario 3: Permission dialog pause, failed batch abort, & late-stop cancellation
    {
      let permNativeTaps = 0;
      const permScreen = {
        pkg: 'com.google.android.permissioncontroller', w: 1080, h: 2400, uiHash: 'perm1',
        nodes: [
          { idx: 0, text: '允许访问通讯录？', cx: 540, cy: 900 },
          { idx: 1, text: '仅在使用该应用时允许', c: 1, cx: 540, cy: 1500 }
        ]
      };
      globalThis.window.Capacitor.Plugins.ZonePhoneUse = {
        async getStatus() { return { available: true, enabled: true, running: true, systemEnabled: true, stopRequested: false }; },
        async resetStop() { return { ok: true }; },
        async setOverlay() { return { ok: true }; },
        async bringToFront() { return { ok: true }; },
        async dumpScreen() { return permScreen; },
        async captureScreen() { return { ...permScreen, hasImage: false }; },
        async performAction() { permNativeTaps++; return { ok: true }; }
      };
      const permRes = await pu.runPhoneUseTask('打开微信', { aiConfig: { baseUrl: `http://127.0.0.1:${xhsPort}/v1`, apiKey: 'test', model: 'mock', proto: 'openai' } });
      assert.equal(permRes.ok, false);
      assert.equal(permRes.reason, 'system-permission');
      assert.equal(permNativeTaps, 0, 'System permission dialog must NEVER be auto-clicked');
    }

    {
      const batchLog = [];
      let batchLlm = 0;
      const batchScreen = {
        pkg: 'com.tencent.mm', w: 1080, h: 2400, uiHash: 'b1',
        nodes: [
          { idx: 1, text: '输入框', e: 1, cx: 400, cy: 2000 },
          { idx: 2, text: '发送', c: 1, cx: 960, cy: 2000 }
        ]
      };
      globalThis.window.Capacitor.Plugins.ZonePhoneUse = {
        async getStatus() { return { available: true, enabled: true, running: true, systemEnabled: true, stopRequested: false }; },
        async resetStop() { return { ok: true }; },
        async setOverlay() { return { ok: true }; },
        async bringToFront() { return { ok: true }; },
        async dumpScreen() { return batchScreen; },
        async captureScreen() { return { ...batchScreen, hasImage: false }; },
        async performAction(a) {
          batchLog.push(a);
          if (a.action === 'type') return { ok: false };
          return { ok: true };
        }
      };
      const batchSrv = http.createServer(async (req, res) => {
        for await (const _ of req) {}
        batchLlm++;
        const rep = batchLlm === 1
          ? {
              thought: '输入并点击发送',
              actions: [
                { action: 'type', mark: 1, targetLabel: '输入框', text: '测试' },
                { action: 'tap', mark: 2, targetLabel: '发送' }
              ]
            }
          : { thought: '中止', action: 'ask_user', summary: '输入失败' };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(rep) } }] }));
      });
      await new Promise(r => batchSrv.listen(0, '127.0.0.1', r));
      try {
        const bp = batchSrv.address().port;
        const bRes = await pu.runPhoneUseTask('发微信消息', { aiConfig: { baseUrl: `http://127.0.0.1:${bp}/v1`, apiKey: 'test', model: 'mock', proto: 'openai' } });
        assert.equal(bRes.ok, false);
        assert.equal(batchLog.length, 1, 'Failed batch step must abort remaining batch actions before tap 发送');
        assert.equal(batchLog[0].action, 'type');
      } finally {
        batchSrv.closeAllConnections();
        batchSrv.close();
      }
    }

    {
      const stopTaps = [];
      const okScreen = { pkg: 'com.tencent.mm', w: 1080, h: 2400, uiHash: 's1', nodes: [{ idx: 1, text: '按钮', c: 1, cx: 500, cy: 500 }] };
      globalThis.window.Capacitor.Plugins.ZonePhoneUse = {
        async getStatus() { return { available: true, enabled: true, running: true, systemEnabled: true, stopRequested: false }; },
        async resetStop() { return { ok: true }; },
        async setOverlay() { return { ok: true }; },
        async bringToFront() { return { ok: true }; },
        async dumpScreen() { return okScreen; },
        async captureScreen() { return { ...okScreen, hasImage: false }; },
        async performAction(a) { stopTaps.push(a); return { ok: true }; }
      };
      const slowSrv = http.createServer(async (req, res) => {
        for await (const _ of req) {}
        await pu.stopPhoneUse();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ action: 'tap', mark: 1, targetLabel: '按钮' }) } }] }));
      });
      await new Promise(r => slowSrv.listen(0, '127.0.0.1', r));
      try {
        const sp = slowSrv.address().port;
        const sRes = await pu.runPhoneUseTask('点击按钮', { aiConfig: { baseUrl: `http://127.0.0.1:${sp}/v1`, apiKey: 'test', model: 'mock', proto: 'openai' } });
        assert.equal(sRes.ok, false);
        assert.equal(sRes.reason, 'cancelled');
        assert.equal(stopTaps.length, 0, 'Stop requested during LLM response must prevent index-0 batch tap');
      } finally {
        slowSrv.closeAllConnections();
        slowSrv.close();
      }
    }

    console.log(JSON.stringify({
      passed: true,
      scenario1: { llmTurns: llmTurn, actionsTakenCount: actionsTaken.length, confirmCalls },
      scenario2: {
        llmTurns: xhsLlmCalls,
        realTouches: xhsActions.length,
        sawInstalledAppsInPrompt,
        sawBlockedFeedbackInPrompt,
        sawPublishDiffInPrompt,
        doneTasks: out2.tasks.length,
        summary: out2.summary
      },
      scenario3: { permissionPaused: true, batchAbortedOnFail: true, stopPreventedFirstAction: true }
    }, null, 2));
  } finally {
    xhsSrv.close();
  }
} finally {
  srv.close();
}
