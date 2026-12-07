import { aiConfigured, complete } from './ai.js';
import { createNote } from './knowledge.js';

const DANGER_RE = /(确认支付|立即支付|确认付款|立即付款|免密支付|输入支付密码|确认转账|转账给|提交订单|确认下单|去结算|立即购买|彻底删除|清空|(?:^|[\s·「【])删除(?:$|[\s好友记录聊天订单笔记全部确认」】])|注销账号|恢复出厂|卸载应用|pay\s*now|confirm\s*payment|transfer\s*money|delete\s*account|factory\s*reset|uninstall)/i;
const MAX_STEPS = 24;
const MAX_FREE_REFLEXES = 12;
const MAX_BATCH_ACTIONS = 4;

const LIMIT_CTX_RE = /(使用限额|应用限额|屏幕时间|使用时间已到|今日可用时间|已暂停使用|达到.*限额|超时提醒|app\s*timer|screen\s*time|time\s*limit)/i;
const LIMIT_BTN_RE = /^(?:延时使用|延长使用|延长\s*\d+\s*分钟|再(?:用|使用)\s*\d+\s*分钟|忽略(?:今日|今天)?限[额制]|今天忽略|继续使用|临时使用|延长时间|extend|ignore\s*limit)$/i;
const SKIP_AD_RE = /^(?:跳过(?:广告)?(?:\s*\d+\s*[s秒]?)?|\d+\s*[s秒]?\s*跳过|跳过\s*\|?\s*\d+|关闭广告|skip(?:\s*ad)?(?:\s*\d+)?)$/i;
const MODAL_CTX_RE = /(青少年模式|未成年人模式|发现新版本|版本更新|开启消息通知|打开通知权限|个性化推荐|给个好评|五星好评)/i;
const MODAL_DISMISS_RE = /^(?:我知道了|暂不开启|以后再说|稍后再说|暂不升级|下次再说|暂不设置|跳过|关闭|残忍拒绝|不再提示)$/i;
const PERM_PKG_RE = /(permissioncontroller|lbe\.security|packageinstaller)/i;
const PERM_ALLOW_RE = /^(?:仅在使用(?:此应用|该应用)?(?:时|期间)允许|使用应用时允许|仅使用期间允许|本次运行允许|仅限这一次|while\s+using\s+the\s+app)$/i;
const AD_NODE_RE = /(广告|推广|赞助|立即下载|去下载|打开第三方应用|跳转至|摇一摇|sponsored)/i;
const APP_STORE_HIJACK_PKGS = new Set([
  'com.heytap.market',
  'com.oppo.market',
  'com.xiaomi.market',
  'com.huawei.appmarket',
  'com.vivo.appstore',
  'com.bbk.appstore',
  'com.sec.android.app.samsungapps',
  'com.tencent.android.qqdownloader',
  'com.wandoujia.phoenix2',
  'com.coolapk.market',
  'com.android.vending'
]);
const WANT_STORE_RE = /(应用商店|应用市场|软件商店|play\s*store|下载.*app|安装.*软件)/i;

const TARGET_APP_SPECS = [
  { name: '企业微信', pkg: 'com.tencent.wework', re: /企业微信|wework|wecom/gi },
  { name: '微信读书', pkg: 'com.tencent.weread', re: /微信读书|weread/gi },
  { name: '微信', pkg: 'com.tencent.mm', re: /微信|朋友圈|公众号|wechat/gi },
  { name: 'QQ音乐', pkg: 'com.tencent.qqmusic', re: /qq音乐/gi },
  { name: 'QQ邮箱', pkg: 'com.tencent.androidqqmail', re: /qq邮箱/gi },
  { name: 'QQ浏览器', pkg: 'com.tencent.mtt', re: /qq浏览器/gi },
  { name: 'QQ空间', pkg: 'com.qzone', re: /qq空间/gi },
  { name: 'TIM', pkg: 'com.tencent.tim', re: /腾讯tim|\btim\b/gi },
  { name: 'QQ', pkg: 'com.tencent.mobileqq', re: /手机qq|腾讯qq|(?<![a-z0-9])qq(?![a-z0-9])/gi },
  { name: '小红书', pkg: 'com.xingin.xhs', re: /小红书/gi },
  { name: '抖音极速版', pkg: 'com.ss.android.ugc.aweme.lite', re: /抖音极速版?/gi },
  { name: '抖音', pkg: 'com.ss.android.ugc.aweme', re: /抖音|douyin/gi },
  { name: '快手极速版', pkg: 'com.kuaishou.nebula', re: /快手极速版?/gi },
  { name: '快手', pkg: 'com.smile.gifmaker', re: /快手/gi },
  { name: 'B站', pkg: 'tv.danmaku.bili', re: /b站|哔哩哔哩|bilibili/gi },
  { name: '知乎', pkg: 'com.zhihu.android', re: /知乎/gi },
  { name: '微博', pkg: 'com.sina.weibo', re: /微博/gi },
  { name: '豆瓣', pkg: 'com.douban.frodo', re: /豆瓣/gi },
  { name: '美团外卖', pkg: 'com.sankuai.meituan.takeoutnew', re: /美团外卖/gi },
  { name: '美团', pkg: 'com.sankuai.meituan', re: /美团/gi },
  { name: '饿了么', pkg: 'me.ele', re: /饿了么/gi },
  { name: '大众点评', pkg: 'com.dianping.v1', re: /大众点评|点评/gi },
  { name: '高德地图', pkg: 'com.autonavi.minimap', re: /高德地图|高德/gi },
  { name: '百度地图', pkg: 'com.baidu.BaiduMap', re: /百度地图/gi },
  { name: '12306', pkg: 'com.MobileTicket', re: /铁路12306|12306/gi },
  { name: '携程', pkg: 'ctrip.android.view', re: /携程/gi },
  { name: '滴滴', pkg: 'com.sdu.didi.psnger', re: /滴滴出行|滴滴/gi },
  { name: '淘宝', pkg: 'com.taobao.taobao', re: /淘宝/gi },
  { name: '闲鱼', pkg: 'com.taobao.idlefish', re: /闲鱼/gi },
  { name: '京东', pkg: 'com.jingdong.app.mall', re: /京东/gi },
  { name: '拼多多', pkg: 'com.xunmeng.pinduoduo', re: /拼多多/gi },
  { name: '得物', pkg: 'com.shizhuang.duapp', re: /得物/gi },
  { name: '支付宝', pkg: 'com.eg.android.AlipayGphone', re: /支付宝/gi },
  { name: '飞书', pkg: 'com.ss.android.lark', re: /飞书/gi },
  { name: '钉钉', pkg: 'com.alibaba.android.rimet', re: /钉钉/gi },
  { name: '网易云音乐', pkg: 'com.netease.cloudmusic', re: /网易云音乐|网易云/gi },
  { name: '喜马拉雅', pkg: 'com.ximalaya.ting.android', re: /喜马拉雅/gi },
  { name: '腾讯视频', pkg: 'com.tencent.qqlive', re: /腾讯视频/gi },
  { name: '爱奇艺', pkg: 'com.qiyi.video', re: /爱奇艺/gi },
  { name: '优酷', pkg: 'com.youku.phone', re: /优酷/gi },
  { name: '夸克', pkg: 'com.quark.browser', re: /夸克/gi },
  { name: 'WPS', pkg: 'cn.wps.moffice_eng', re: /(?<![a-z])wps(?![a-z])/gi },
  { name: 'Chrome', pkg: 'com.android.chrome', re: /chrome|谷歌浏览器/gi },
  { name: '日历', pkg: 'calendar', re: /日历|日程表/gi },
  { name: '闹钟', pkg: 'clock', re: /闹钟|时钟|钟表/gi },
  { name: '系统设置', pkg: 'com.android.settings', re: /系统设置|手机设置/gi }
];

const PKG_TO_HUMAN = Object.fromEntries([
  ...TARGET_APP_SPECS.map(s => [s.pkg, s.name]),
  ['io.github.stroymind.myreader', 'Zbot'],
  ['com.android.calendar', '日历'],
  ['com.heytap.market', '软件商店'],
  ['com.oppo.market', '软件商店'],
  ['com.xiaomi.market', '小米应用商店'],
  ['com.huawei.appmarket', '华为应用市场'],
  ['com.vivo.appstore', 'vivo应用商店'],
  ['com.bbk.appstore', 'vivo应用商店']
]);

const LOOKALIKE_REDIRECT = {
  'com.tencent.wework': 'com.tencent.mm',
  'com.tencent.weread': 'com.tencent.mm',
  'com.tencent.qqmusic': 'com.tencent.mobileqq',
  'com.tencent.androidqqmail': 'com.tencent.mobileqq',
  'com.tencent.mtt': 'com.tencent.mobileqq'
};

const INTERNAL_READER_RE = /(阅读器|书库|书架|卡片堆|星海|导入书籍|墨水屏|knowledge|obsidian|z-?lib)/i;
const ACTION_INTENT_RE = /(打开|去|进入|帮我|点击|点开|发布|发表|发一条|发个|发笔记|发说说|发动态|发朋友圈|发微博|发消息|搜索|搜一下|查一下|刷|点赞|收藏|评论|转发|买|订|抢票|点外卖|下单|规划|导航|打车|叫车|设闹钟|定闹钟|看日历|查日程|复制|粘贴|总结.*文章|读.*公众号)/i;
const SELF_DRIVE_INTENT_RE = /(给自己发消息|自己发消息|自己打字|自主模式|自主接力|自动发消息|自己给自己|发消息给自己|发给自己|操作当前窗口|操作\s*zbot)/i;
const COMMIT_LABEL_RE = /^(?:发送|发表|发布|提交|确定|确认|保存|完成|立即发布|发笔记|发微博|发动态|发说说|send|post|publish|submit|save|done)$/i;
const SUCCESS_CUE_RE = /(发送成功|发布成功|发表成功|保存成功|提交成功|设置成功|添加成功|创建成功|已发送|已发布|已发表|已保存|已添加|已设置|闹钟已设|日程已保存|sent successfully|published|posted)/i;

let jsStopRequested = false;
let activeRunToken = 0;

function plugin() {
  return window?.Capacitor?.Plugins?.ZonePhoneUse || null;
}

export async function stopPhoneUse() {
  jsStopRequested = true;
  activeRunToken++;
  const p = plugin();
  if (p) {
    try { await p.setOverlay({ visible: false, text: '' }); } catch {}
  }
  return true;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

export function humanAppName(pkg = '') {
  const p = String(pkg || '').trim();
  return PKG_TO_HUMAN[p] || p;
}

export async function listInstalledPhoneApps() {
  const p = plugin();
  if (!p || typeof p.listInstalledApps !== 'function') return [];
  try {
    const res = await p.listInstalledApps();
    return Array.isArray(res?.apps) ? res.apps : [];
  } catch {
    return [];
  }
}

export function detectAllTargetAppsFromGoal(goal = '') {
  const g = String(goal || '').trim();
  if (!g) return [];
  const rawHits = [];
  for (const spec of TARGET_APP_SPECS) {
    spec.re.lastIndex = 0;
    let m;
    while ((m = spec.re.exec(g)) !== null) {
      rawHits.push({ start: m.index, end: m.index + m[0].length, len: m[0].length, name: spec.name, pkg: spec.pkg });
    }
  }
  rawHits.sort((a, b) => (a.start - b.start) || (b.len - a.len));
  const chosenSpans = [];
  const seenPkgs = new Set();
  const out = [];
  for (const h of rawHits) {
    const overlaps = chosenSpans.some(s => h.start < s.end && h.end > s.start);
    if (overlaps) continue;
    chosenSpans.push(h);
    if (!seenPkgs.has(h.pkg)) {
      seenPkgs.add(h.pkg);
      out.push({ name: h.name, pkg: h.pkg });
    }
  }
  return out;
}

export function detectTargetAppFromGoal(goal = '') {
  const all = detectAllTargetAppsFromGoal(goal);
  return all.length ? all[0].name : '';
}

export function isDirectPhoneUseGoal(goal = '') {
  const g = String(goal || '').trim();
  if (!g || g.length > 420) return false;
  if (INTERNAL_READER_RE.test(g)) return false;
  if (SELF_DRIVE_INTENT_RE.test(g)) return false;
  const app = detectTargetAppFromGoal(g);
  if (!app) return false;
  return ACTION_INTENT_RE.test(g);
}

export async function getPhoneUseStatus() {
  const p = plugin();
  if (!p) return { available: false, enabled: false, running: false, systemEnabled: false, foregroundPkg: '', stopRequested: false };
  try {
    return await p.getStatus();
  } catch {
    return { available: false, enabled: false, running: false, systemEnabled: false, foregroundPkg: '', stopRequested: false };
  }
}

export async function openPhoneUseSettings() {
  const p = plugin();
  if (!p) return false;
  try {
    await p.openAccessibilitySettings();
    return true;
  } catch {
    return false;
  }
}

export function detectRoutineBlocker(screen) {
  const nodes = Array.isArray(screen?.nodes) ? screen.nodes : [];
  if (!nodes.length) return null;
  const pkg = String(screen?.pkg || '');
  const allText = nodes.map(n => `${n.text || ''} ${n.desc || ''}`).join(' ');

  if (LIMIT_CTX_RE.test(allText)) {
    const hit = nodes.find(n => {
      const label = String(n.text || n.desc || '').trim();
      return label && LIMIT_BTN_RE.test(label) && n.cx > 0 && n.cy > 0;
    });
    if (hit) {
      const lbl = String(hit.text || hit.desc || '延时使用').trim();
      return { requiresUser: true, kind: 'app_limit', label: `检测到系统使用限额弹窗（${lbl}），已暂停等待你亲自处理`, x: hit.cx, y: hit.cy, text: lbl, key: `limit:${pkg}:${lbl}` };
    }
  }

  if (PERM_PKG_RE.test(pkg)) {
    const permHit = nodes.find(n => {
      const label = String(n.text || n.desc || '').trim();
      return label && PERM_ALLOW_RE.test(label) && n.cx > 0 && n.cy > 0;
    });
    if (permHit) {
      const lbl = String(permHit.text || permHit.desc || '允许').trim();
      return { requiresUser: true, kind: 'permission', label: `检测到系统权限弹窗（${lbl}），已暂停等待你亲自授权`, x: permHit.cx, y: permHit.cy, text: lbl, key: `perm:${pkg}:${lbl}` };
    }
  }

  const sw = Number(screen?.w || 1080);
  const sh = Number(screen?.h || 2400);
  const skipHit = nodes.find(n => {
    const label = String(n.text || n.desc || '').trim();
    if (!label || !SKIP_AD_RE.test(label)) return false;
    const b = Array.isArray(n.b) ? n.b : null;
    if (b && (b[2] - b[0]) > sw * 0.48) return false;
    return n.cx > 0 && n.cy > 0 && n.cy < sh * 0.92;
  });
  if (skipHit) {
    const lbl = String(skipHit.text || skipHit.desc || '跳过').trim();
    return { kind: 'splash_ad', label: `自动跳过开屏广告（${lbl}）`, x: skipHit.cx, y: skipHit.cy, text: lbl, key: `ad:${pkg}:${lbl}` };
  }

  if (MODAL_CTX_RE.test(allText)) {
    const dismissHit = nodes.find(n => {
      const label = String(n.text || n.desc || '').trim();
      return label && MODAL_DISMISS_RE.test(label) && n.cx > 0 && n.cy > 0;
    });
    if (dismissHit) {
      const lbl = String(dismissHit.text || dismissHit.desc || '关闭').trim();
      return { kind: 'routine_modal', label: `自动关闭弹窗「${lbl}」`, x: dismissHit.cx, y: dismissHit.cy, text: lbl, key: `modal:${pkg}:${lbl}` };
    }
  }

  return null;
}

export function detectWrongAppOrHijack(screen, goal = '', targetApps = null) {
  const pkg = String(screen?.pkg || '').trim();
  if (!pkg || pkg === 'io.github.stroymind.myreader') return null;
  const targets = Array.isArray(targetApps) ? targetApps : detectAllTargetAppsFromGoal(goal);
  const targetPkgs = new Set(targets.map(t => t.pkg));

  if (APP_STORE_HIJACK_PKGS.has(pkg) && !WANT_STORE_RE.test(String(goal || ''))) {
    return {
      kind: 'ad_store_hijack',
      action: 'back',
      label: `检测到误触跳转「${humanAppName(pkg)}」，立即返回`,
      key: `hijack:${pkg}`
    };
  }

  const preferredPkg = LOOKALIKE_REDIRECT[pkg];
  if (preferredPkg && targetPkgs.has(preferredPkg) && !targetPkgs.has(pkg)) {
    const rightName = humanAppName(preferredPkg);
    const wrongName = humanAppName(pkg);
    return {
      kind: 'wrong_lookalike_app',
      action: 'open_app',
      app: preferredPkg,
      label: `当前误入了「${wrongName}」，立即切回真正的「${rightName}」`,
      key: `lookalike:${pkg}->${preferredPkg}`
    };
  }

  return null;
}

// Hard Pre-Click Grounding Guard: physically blocks hallucinated marks, [AD] mis-taps, and label-contradicting clicks BEFORE touching screen!
export function verifyPreClickGrounding(act, screen, goal = '') {
  if (!act || !['tap', 'long_press', 'type'].includes(act.action)) return { ok: true };
  const nodes = Array.isArray(screen?.nodes) ? screen.nodes : [];
  const hasMark = Number.isInteger(act.mark);
  const nodeHit = hasMark ? nodes.find(n => n.idx === act.mark) : null;

  if (hasMark && !nodeHit) {
    return {
      ok: false,
      reason: `Mark [${act.mark}] does NOT exist on the current screen. Pick a real [mark] from the UI list instead of guessing.`
    };
  }
  if (!hasMark && act.action === 'tap') {
    const x = Number(act.x || 0);
    const y = Number(act.y || 0);
    if (x <= 0 || y <= 0) {
      return { ok: false, reason: 'Tap refused: neither a valid [mark] nor positive (x,y) coordinates were provided.' };
    }
  }
  if (nodeHit) {
    const actualLabel = String(nodeHit.text || nodeHit.desc || '').replace(/\s+/g, ' ').trim();
    const userWantsAd = AD_NODE_RE.test(String(goal || ''));
    if (act.action === 'tap' && !userWantsAd && actualLabel && AD_NODE_RE.test(actualLabel) && !SKIP_AD_RE.test(actualLabel)) {
      return {
        ok: false,
        reason: `AD-SHIELD BLOCKED: Mark [${act.mark}] ("${actualLabel.slice(0, 32)}") is an advertisement/sponsored item. Do NOT tap ads.`
      };
    }
    const expectedLabel = String(act.targetLabel || '').replace(/\s+/g, ' ').trim();
    if (expectedLabel && actualLabel) {
      const expLow = expectedLabel.toLowerCase();
      const actLow = actualLabel.toLowerCase();
      // Reject clear sibling/wrong-target contradiction (e.g. wanted "微信" but mark is "企业微信", or completely disjoint short labels)
      if (expLow === '微信' && (actLow.includes('企业微信') || actLow.includes('微信读书'))) {
        return {
          ok: false,
          reason: `GROUNDING MISMATCH BLOCKED: You tried to tap [${act.mark}] expecting "微信", but [${act.mark}] is actually "${actualLabel}"! Use open_app("com.tencent.mm") instead.`
        };
      }
      if (expLow === 'qq' && /(?:qq音乐|qq邮箱|qq浏览器|qq空间)/i.test(actLow)) {
        return {
          ok: false,
          reason: `GROUNDING MISMATCH BLOCKED: You tried to tap [${act.mark}] expecting "QQ", but [${act.mark}] is actually "${actualLabel}"! Use open_app("com.tencent.mobileqq") instead.`
        };
      }
      const overlap = actLow.includes(expLow) || expLow.includes(actLow)
        || [...expLow].filter(ch => ch.trim() && actLow.includes(ch)).length >= Math.min(2, expLow.length);
      if (!overlap && expectedLabel.length <= 16 && actualLabel.length <= 28) {
        return {
          ok: false,
          reason: `GROUNDING MISMATCH BLOCKED: You declared targetLabel="${expectedLabel}" for mark [${act.mark}], but mark [${act.mark}] is actually "${actualLabel}". Re-read the UI list and choose the real mark.`
        };
      }
    }
  }
  return { ok: true, nodeHit };
}

// Post-Action Screen Diff: gives the agent hard observational evidence of what actually changed after every step
export function computeScreenDiff(prevScreen, curScreen, actionSummary = '', expectedOutcome = '', actionOk = true) {
  const prevPkg = String(prevScreen?.pkg || '');
  const curPkg = String(curScreen?.pkg || '');
  const pkgChanged = !!(prevPkg && curPkg && prevPkg !== curPkg);
  const screenChanged = pkgChanged || (prevScreen?.uiHash !== curScreen?.uiHash);
  const extractTexts = sc => {
    const s = new Set();
    for (const n of (sc?.nodes || [])) {
      const lbl = String(n.text || n.desc || '').replace(/\s+/g, ' ').trim();
      if (lbl) s.add(lbl.slice(0, 48));
    }
    return s;
  };
  const prevSet = extractTexts(prevScreen);
  const curSet = extractTexts(curScreen);
  const addedTexts = [...curSet].filter(t => !prevSet.has(t)).slice(0, 10);
  const removedTexts = [...prevSet].filter(t => !curSet.has(t)).slice(0, 6);
  const looksLikeAdDetour = addedTexts.some(t => AD_NODE_RE.test(t) && !SKIP_AD_RE.test(t));
  return {
    actionSummary,
    expectedOutcome,
    actionOk,
    screenChanged,
    pkgTransition: pkgChanged
      ? `${humanAppName(prevPkg)} (${prevPkg}) -> ${humanAppName(curPkg)} (${curPkg})`
      : `stayed in ${humanAppName(curPkg)} (${curPkg})`,
    addedTexts,
    removedTexts,
    looksLikeAdDetour
  };
}

export function detectCompletionEvidence({ goal = '', lastDiff = null, history = [], screen = null, workingTasks = [] } = {}) {
  const hasPendingTask = Array.isArray(workingTasks) && workingTasks.some(t => t.status === 'pending');
  if (hasPendingTask) return { likelyDone: false, evidence: '' };

  const realExecuted = (history || []).filter(h => h && h.action && h.ok !== false);
  if (!realExecuted.length) return { likelyDone: false, evidence: '' };

  const added = Array.isArray(lastDiff?.addedTexts) ? lastDiff.addedTexts : [];
  for (const txt of added) {
    const m = String(txt || '').match(SUCCESS_CUE_RE);
    if (m) return { likelyDone: true, evidence: `屏幕出现成功提示「${m[0]}」` };
  }

  const nodeTexts = (screen?.nodes || []).slice(0, 24).map(n => String(n.text || n.desc || '').trim()).filter(Boolean);
  for (const txt of nodeTexts) {
    const m = txt.match(SUCCESS_CUE_RE);
    if (m) return { likelyDone: true, evidence: `当前页面显示「${m[0]}」` };
  }

  const last = realExecuted[realExecuted.length - 1];
  const wasCommit = (last.action === 'tap' && COMMIT_LABEL_RE.test(String(last.label || '').trim()))
    || (last.action === 'type' && !!last.submit);
  if (wasCommit && lastDiff?.screenChanged) {
    const removed = Array.isArray(lastDiff.removedTexts) ? lastDiff.removedTexts : [];
    const commitDismissed = removed.some(t => COMMIT_LABEL_RE.test(String(t || '').trim()) || (last.text && String(t || '').includes(String(last.text).slice(0, 8))));
    if (commitDismissed || added.length > 0) {
      return { likelyDone: true, evidence: '刚已执行提交动作且界面已响应更新' };
    }
  }
  return { likelyDone: false, evidence: '' };
}

function parseAgentStep(raw) {
  const txt = String(raw || '').replace(/^<think>[\s\S]*?<\/think>\s*/i, '').trim();
  const m = txt.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

export function isDangerousStep(step, nodes) {
  if (!step) return '';
  if (['defer_checkpoint', 'done', 'save_screen_note', 'ask_user', 'vision'].includes(step.action)) return '';
  if (step.action === 'confirm' || step.dangerReason) return step.dangerReason || step.thought || '高风险操作';
  if (step.text && DANGER_RE.test(step.text)) return `即将输入敏感内容：${step.text.slice(0, 24)}`;
  if (step.action === 'tap' || step.action === 'long_press') {
    const x = Number(step.x || 0), y = Number(step.y || 0);
    const hit = Number.isInteger(step.mark)
      ? (nodes || []).find(n => n.idx === step.mark)
      : (nodes || []).find(n => Math.hypot((n.cx || 0) - x, (n.cy || 0) - y) < 64);
    const label = `${hit?.text || ''} ${hit?.desc || ''}`.trim();
    if (label && DANGER_RE.test(label)) return `即将点击「${label.slice(0, 24)}」`;
  }
  return '';
}

export function formatCompactScreen(screen) {
  const nodes = (screen?.nodes || []).slice(0, 96);
  const sw = Number(screen?.w || 1080);
  const sh = Number(screen?.h || 2400);
  const pkg = String(screen?.pkg || '');
  const appHuman = humanAppName(pkg);
  const appHead = appHuman && appHuman !== pkg ? `${appHuman} (${pkg})` : pkg;
  const header = `App: ${appHead} | Screen: ${sw}x${sh}`;
  if (!nodes.length) return `${header}\n(no nodes)`;
  const lines = [header];
  for (const n of nodes) {
    const tag = n.e ? 'E' : (n.c ? 'B' : (n.s ? 'S' : 'T'));
    const label = String(n.text || n.desc || '').replace(/\s+/g, ' ').trim().slice(0, 56);
    const extraDesc = n.desc && n.text && n.desc !== n.text ? ` (${String(n.desc).trim().slice(0, 24)})` : '';
    const idPart = n.id ? ` #${n.id}` : '';
    const clsPart = n.cls && n.cls !== 'Button' && n.cls !== 'EditText' ? ` <${n.cls}>` : '';
    let sizeZone = '';
    if (Array.isArray(n.b) && n.b.length === 4) {
      const w = Math.max(0, n.b[2] - n.b[0]);
      const h = Math.max(0, n.b[3] - n.b[1]);
      const zone = n.cy < sh * 0.14 ? 'top' : (n.cy > sh * 0.86 ? 'bot' : 'mid');
      sizeZone = ` ${w}x${h} ${zone}`;
    }
    const adFlag = AD_NODE_RE.test(`${label} ${n.desc || ''}`) && !SKIP_AD_RE.test(label) ? ' [AD]' : '';
    lines.push(`[${n.idx}] ${tag} ${label ? `"${label}"` : '""'}${extraDesc} (${n.cx},${n.cy})${sizeZone}${idPart}${clsPart}${adFlag}`);
  }
  return lines.join('\n');
}

function shouldCaptureVision(screen, { forceVision = false, stagnation = 0, pkgJustChanged = false } = {}) {
  if (forceVision || stagnation >= 1) return true;
  const nodes = screen?.nodes || [];
  if (nodes.length < 4) return true;
  if (nodes.some(n => n.cls === 'WebView')) return true;
  let labeledInteractive = 0;
  let unlabeledInteractive = 0;
  for (const n of nodes) {
    if (!n.c && !n.e) continue;
    if (n.text || n.desc) labeledInteractive++;
    else unlabeledInteractive++;
  }
  if (labeledInteractive < 3) return true;
  // On arriving in a new third-party app with unlabeled icon buttons, inspect visually so we never click blindly!
  if (pkgJustChanged && unlabeledInteractive >= 3) return true;
  return unlabeledInteractive >= 5 && unlabeledInteractive > labeledInteractive;
}

async function waitForScreenSettle(p, prevHash, prevPkg, { minMs = 130, maxMs = 700, expectPkgChange = false } = {}) {
  const start = Date.now();
  await sleep(minMs);
  let latest = await p.dumpScreen();
  while (Date.now() - start < maxMs) {
    const pkgChanged = prevPkg && latest?.pkg && latest.pkg !== prevPkg;
    const hashChanged = prevHash && latest?.uiHash && latest.uiHash !== prevHash;
    const hasNodes = Array.isArray(latest?.nodes) && latest.nodes.length > 0;
    if (expectPkgChange) {
      if (pkgChanged && hasNodes) {
        await sleep(140);
        return await p.dumpScreen();
      }
    } else if (pkgChanged || (hashChanged && hasNodes)) {
      await sleep(90);
      return await p.dumpScreen();
    }
    await sleep(120);
    latest = await p.dumpScreen();
  }
  return latest;
}

function resolveActionCoords(act, screen) {
  const sw = Number(screen?.w || 1080);
  const sh = Number(screen?.h || 2400);
  const out = { ...act };
  let nodeHit = null;
  if (Number.isInteger(out.mark)) {
    nodeHit = (screen?.nodes || []).find(n => n.idx === out.mark) || null;
    if (nodeHit) {
      out.x = nodeHit.cx;
      out.y = nodeHit.cy;
    }
  }
  if (out.action === 'scroll_down') {
    out.action = 'swipe';
    out.x = Math.round(sw * 0.5); out.y = Math.round(sh * 0.74);
    out.x2 = Math.round(sw * 0.5); out.y2 = Math.round(sh * 0.26);
  } else if (out.action === 'scroll_up') {
    out.action = 'swipe';
    out.x = Math.round(sw * 0.5); out.y = Math.round(sh * 0.28);
    out.x2 = Math.round(sw * 0.5); out.y2 = Math.round(sh * 0.76);
  }
  return { act: out, nodeHit };
}

function normalizeSubTasks(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  raw.slice(0, 8).forEach((t, i) => {
    if (typeof t === 'string' && t.trim()) {
      out.push({ id: `t${i + 1}`, title: t.trim(), status: i === 0 ? 'in_progress' : 'pending', evidence: '' });
    } else if (t && typeof t === 'object' && String(t.title || t.step || '').trim()) {
      const st = ['pending', 'in_progress', 'done', 'deferred', 'blocked'].includes(t.status) ? t.status : 'pending';
      out.push({
        id: String(t.id || `t${i + 1}`),
        title: String(t.title || t.step).trim(),
        status: st,
        evidence: String(t.evidence || '').trim().slice(0, 100)
      });
    }
  });
  return out;
}

export async function runPhoneUseTask(goal, {
  onStatus,
  onStep,
  onTasks,
  onConfirm,
  onNeedPermission,
  onNeedAi,
  onNoteSaved,
  aiConfig = null,
  handoffMemo = '',
  verifyCriteria = '',
  installedApps = null,
  signal = null
} = {}) {
  const p = plugin();
  if (!p) {
    const msg = '手机控屏功能需在安卓客户端内使用';
    onStatus?.(msg);
    return { ok: false, reason: 'not-native', summary: msg };
  }
  const st = await getPhoneUseStatus();
  if (!st.enabled) {
    const permHandler = onNeedPermission || onConfirm;
    const go = await permHandler?.(st);
    if (go) await openPhoneUseSettings();
    return {
      ok: false,
      reason: 'need-accessibility',
      openedSettings: !!go,
      systemEnabled: !!st.systemEnabled,
      summary: go
        ? '已打开系统无障碍设置，开启「Zone Phone Use」后切回 Zbot 将自动继续执行。'
        : '尚未开启系统无障碍服务，已取消跨应用控屏。'
    };
  }
  if (!aiConfigured() && !aiConfig?.apiKey) {
    onStatus?.('请先连接 AI 订阅账号');
    onNeedAi?.();
    return { ok: false, reason: 'need-ai', summary: '请先连接 AI 订阅账号' };
  }

  jsStopRequested = false;
  const myRunToken = ++activeRunToken;
  const isStoppedNow = curSt => !!(signal?.aborted || jsStopRequested || activeRunToken !== myRunToken || curSt?.stopRequested);
  await p.resetStop();
  await p.setOverlay({ visible: true, text: 'Planning · Tap to stop' });

  // Ground in real apps installed on THIS phone
  const realInstalled = Array.isArray(installedApps) && installedApps.length
    ? installedApps
    : await listInstalledPhoneApps();
  const targetApps = detectAllTargetAppsFromGoal(goal);
  const matchedInstalled = realInstalled.length
    ? realInstalled.filter(a => targetApps.some(t => t.pkg === a.pkg || a.label.includes(t.name)) || PKG_TO_HUMAN[a.pkg]).slice(0, 24)
    : [];

  const history = [];
  const failedAttempts = [];
  const deferredItems = [];
  let workingTasks = [];
  let scratchpad = String(handoffMemo || '').trim();
  let lastDiff = null;
  let prevUiHash = '';
  let prevPkg = '';
  let stagnation = 0;
  let forceVisionNext = false;
  let reflexCount = 0;
  let lastReflexKey = '';
  let finalSummary = '';
  let exitOk = false;
  let exitReason = 'max-steps';
  let commitCount = 0;
  let lastCommitSig = '';
  let typedSinceLastCommit = false;

  const fastAiCfg = { ...(aiConfig || {}), fastMode: true };

  try {
    let screen = await p.dumpScreen();
    let stepIdx = 0;
    while (stepIdx < MAX_STEPS) {
      const curSt = await p.getStatus();
      if (isStoppedNow(curSt)) {
        exitOk = false;
        exitReason = 'cancelled';
        finalSummary = '已按你的指示停止执行';
        break;
      }

      if (!screen) screen = await p.dumpScreen();

      // Environmental Reflex 1: Wrong lookalike app OR ad app-store hijack -> instant auto-recovery
      if (reflexCount < MAX_FREE_REFLEXES) {
        const detour = detectWrongAppOrHijack(screen, goal, targetApps);
        if (detour && detour.key !== lastReflexKey) {
          reflexCount++;
          lastReflexKey = detour.key;
          onStatus?.(detour.label);
          onStep?.({ id: `pu-r-${reflexCount}`, label: detour.label, done: false });
          await p.setOverlay({ visible: true, text: detour.label.slice(0, 14) });
          const beforeSc = screen;
          await p.performAction(detour.action === 'open_app' ? { action: 'open_app', app: detour.app } : { action: 'back' });
          onStep?.({ id: `pu-r-${reflexCount}`, label: detour.label, done: true, ok: true });
          history.push({ autoReflex: detour.kind, label: detour.label });
          screen = await waitForScreenSettle(p, beforeSc.uiHash || '', beforeSc.pkg || '', { minMs: 200, maxMs: 1200, expectPkgChange: true });
          lastDiff = computeScreenDiff(beforeSc, screen, detour.label, '回到正确应用/页面', true);
          continue;
        }
      }

      // Environmental Reflex 2: Splash ads & routine popups auto-dismiss; system permissions & usage limits pause safely for user
      if (reflexCount < MAX_FREE_REFLEXES) {
        const blocker = detectRoutineBlocker(screen);
        if (blocker && blocker.requiresUser) {
          onStep?.({ id: `pu-pause-${blocker.kind}`, label: blocker.label, done: true, ok: false });
          exitOk = false;
          exitReason = blocker.kind === 'permission' ? 'system-permission' : 'app-limit';
          finalSummary = blocker.label;
          break;
        }
        if (blocker && blocker.key !== lastReflexKey) {
          reflexCount++;
          lastReflexKey = blocker.key;
          onStatus?.(blocker.label);
          onStep?.({ id: `pu-r-${reflexCount}`, label: blocker.label, done: false });
          await p.setOverlay({ visible: true, text: blocker.label.slice(0, 14) });
          const beforeSc = screen;
          await p.performAction({ action: 'tap', x: blocker.x, y: blocker.y, text: blocker.text || '' });
          onStep?.({ id: `pu-r-${reflexCount}`, label: blocker.label, done: true, ok: true });
          history.push({ autoReflex: blocker.kind, label: blocker.label });
          screen = await waitForScreenSettle(p, beforeSc.uiHash || '', beforeSc.pkg || '', { minMs: 150, maxMs: 650 });
          lastDiff = computeScreenDiff(beforeSc, screen, blocker.label, '清除系统遮挡弹窗', true);
          continue;
        }
      }
      lastReflexKey = '';
      stepIdx++;

      const curHash = screen?.uiHash || '';
      const curPkg = screen?.pkg || '';
      const pkgJustChanged = !!(prevPkg && curPkg && curPkg !== prevPkg);
      prevPkg = curPkg;

      if (prevUiHash && curHash && curHash === prevUiHash) {
        stagnation++;
      } else {
        stagnation = 0;
      }
      prevUiHash = curHash;

      if (commitCount >= 1 && stagnation >= 2 && !workingTasks.some(t => t.status === 'pending')) {
        onStep?.({ id: `pu-auto-stop-${stepIdx}`, label: '提交后界面已稳定，自动停止', done: true, ok: true });
        exitOk = true;
        exitReason = 'auto-stopped';
        finalSummary = '已完成操作并自动停止（界面已稳定）。';
        break;
      }
      if (stagnation >= 4) {
        onStep?.({ id: `pu-stagnate-${stepIdx}`, label: '连续多步界面未变化，自动停止', done: true, ok: false });
        exitOk = false;
        exitReason = 'stagnated';
        finalSummary = '连续多次界面无变化，已自动停止，请查看当前页面状态。';
        break;
      }

      let screenImageUrl = '';
      const wantVision = shouldCaptureVision(screen, { forceVision: forceVisionNext, stagnation, pkgJustChanged });
      forceVisionNext = false;
      if (wantVision && typeof p.captureScreen === 'function') {
        try {
          const cap = await p.captureScreen();
          if (cap?.nodes) screen = cap;
          if (cap?.hasImage && cap?.dataUrl) screenImageUrl = cap.dataUrl;
        } catch {}
      }

      const compactUi = formatCompactScreen(screen);
      const completionHint = detectCompletionEvidence({ goal, lastDiff, history, screen, workingTasks });
      const completionBanner = completionHint.likelyDone
        ? `[COMPLETION SIGNAL DETECTED]: ${completionHint.evidence}. Verify against Current Screen UI — if the goal is already satisfied, emit {"thought":"verified done","action":"done","summary":"..."} IMMEDIATELY and STOP.`
        : '';
      const introspectionBlock = (stagnation >= 2 || failedAttempts.length >= 2)
        ? 'MANDATORY INTROSPECTION (2+ unproductive/blocked moves): STOP clicking the same area! Re-read the USER VERBATIM COMMAND carefully. Diagnose WHY the last attempts failed (wrong page? mis-tap into ad/someone else\'s post? wrong app? unclickable card?). Pivot strategy: press back, call open_app with exact verified pkg, call vision to inspect, or ask_user if genuinely ambiguous.'
        : (stagnation === 1 ? 'VERIFY CAREFULLY: The last step caused minimal screen change. Check Last Step Diff before acting.' : '');

      const installedLine = matchedInstalled.length
        ? `Verified Installed Apps on THIS Phone: ${matchedInstalled.map(a => `${a.label}=${a.pkg}`).join(', ')}`
        : (targetApps.length ? `Requested Target Apps (exact packages): ${targetApps.map(t => `${t.name}=${t.pkg}`).join(', ')}` : '');

      const diffBlock = lastDiff
        ? [
            `Last Step Verification Diff:`,
            `- Executed: ${lastDiff.actionSummary} (ok=${lastDiff.actionOk})`,
            lastDiff.expectedOutcome ? `- Expected: ${lastDiff.expectedOutcome}` : '',
            `- Actual: ${lastDiff.pkgTransition}; screenChanged=${lastDiff.screenChanged}`,
            lastDiff.addedTexts.length ? `- NEW on screen: ${JSON.stringify(lastDiff.addedTexts)}` : '',
            lastDiff.removedTexts.length ? `- GONE from screen: ${JSON.stringify(lastDiff.removedTexts)}` : '',
            lastDiff.looksLikeAdDetour ? `- WARNING: New texts look like an AD or unintended detour! Press "back" immediately if off-track.` : ''
          ].filter(Boolean).join('\n')
        : '';

      const userText = [
        `[USER VERBATIM COMMAND — OBEY STRICTLY, NEVER DRIFT]`,
        goal,
        verifyCriteria ? `Verification Criteria: ${verifyCriteria}` : '',
        installedLine,
        workingTasks.length ? `Current Task Checklist: ${JSON.stringify(workingTasks)}` : '',
        scratchpad ? `Working Memory (facts): ${scratchpad}` : '',
        deferredItems.length ? `Deferred for User Final Tap: ${JSON.stringify(deferredItems)}` : '',
        diffBlock,
        failedAttempts.length ? `Blocked/Failed Attempts (DO NOT REPEAT): ${JSON.stringify(failedAttempts.slice(-4))}` : '',
        history.length ? `Recent Steps: ${JSON.stringify(history.slice(-5))}` : '',
        completionBanner,
        introspectionBlock,
        `Current Screen UI (E=editable, B=clickable, S=scrollable, T=text, WxH top/mid/bot, [AD]=ad FORBIDDEN):\n${compactUi}`
      ].filter(Boolean).join('\n');

      const userContent = screenImageUrl
        ? [{ type: 'text', text: userText }, { type: 'image_url', image_url: { url: screenImageUrl } }]
        : userText;

      const prompt = [
        {
          role: 'system',
          content:
            'You are a fast, disciplined Mobile AI Agent (Planning -> Acting -> Observing -> Verifying).\n' +
            'Emit ONE compact JSON object ONLY:\n' +
            '{"thought":"<=10 words","action":"open_app|tap|long_press|swipe|scroll_down|scroll_up|type|press_enter|copy_text|paste|back|home|wait|vision|save_screen_note|defer_checkpoint|ask_user|confirm|done","mark":0,"targetLabel":"exact label","app":"exact pkg","x":0,"y":0,"x2":0,"y2":0,"text":"","submit":false,"deferTitle":"","deferDetail":"","summary":"","dangerReason":""}\n' +
            'Optional: include "tasks":[{"id":"t1","title":"...","status":"in_progress|done|pending|deferred|blocked"}] and "memo":"..." only for multi-app tasks, or "actions":[...] (2-4 verified actions already visible on the same screen, e.g. type + tap).\n' +
            'RULES:\n' +
            '1. Exact apps: 微信=com.tencent.mm (NEVER 企业微信), QQ=com.tencent.mobileqq (NEVER QQ音乐/QQ邮箱).\n' +
            '2. Always include exact "mark" & "targetLabel" for tap/type. Never tap [AD].\n' +
            '3. Check Last Step Verification Diff: if off-track or in an ad/unrelated post, emit action:"back".\n' +
            '4. Type & tap 发送/发表/发布/确定 yourself. Pause ONLY for payment/transfer/password/delete (defer_checkpoint) or genuine ambiguity (ask_user).\n' +
            '5. STOP IMMEDIATELY WHEN DONE: Before every action, check Recent Steps + Current Screen UI. If the user\'s goal is ALREADY achieved on screen (or [COMPLETION SIGNAL DETECTED] confirms it), emit action:"done" with a crisp Chinese "summary" IMMEDIATELY. NEVER repeat a completed tap/send/publish!'
        },
        { role: 'user', content: userContent }
      ];

      const phaseLabel = stepIdx === 1 ? 'Planning' : 'Observing';
      onStatus?.(`${phaseLabel}…`);
      onStep?.({ id: `pu-${stepIdx}`, label: phaseLabel, done: false });
      await p.setOverlay({ visible: true, text: `${phaseLabel} · Tap to stop` });
      const raw = await complete(prompt, fastAiCfg);
      const postAiSt = await p.getStatus();
      if (isStoppedNow(postAiSt)) {
        exitOk = false;
        exitReason = 'cancelled';
        finalSummary = '已按你的指示停止执行';
        break;
      }
      const step = parseAgentStep(raw);
      if (!step || (!step.action && !Array.isArray(step.actions))) {
        onStep?.({ id: `pu-${stepIdx}`, label: `第 ${stepIdx} 步：未能解析动作`, done: true, ok: false });
        exitOk = false;
        exitReason = 'parse-error';
        finalSummary = '工作流暂停：未能解析下一步操作';
        break;
      }

      const nextTasks = normalizeSubTasks(step.tasks || step.plan);
      if (nextTasks.length) {
        workingTasks = nextTasks;
        onTasks?.(workingTasks);
      }
      if (typeof step.memo === 'string' && step.memo.trim()) {
        scratchpad = step.memo.trim().slice(0, 1000);
      }

      const rawQueue = Array.isArray(step.actions) && step.actions.length
        ? step.actions.slice(0, MAX_BATCH_ACTIONS)
        : [step];

      let stopLoop = false;
      let skipWait = false;
      let lastExecutedAction = '';
      let lastActionDesc = '';
      let lastActionOk = true;
      const beforeBatchScreen = screen;
      const expectedOutcome = String(step.expectedOutcome || '').trim();

      for (let bi = 0; bi < rawQueue.length; bi++) {
        const sub = rawQueue[bi];
        if (!sub || !sub.action) continue;
        const stepId = rawQueue.length > 1 ? `pu-${stepIdx}-${bi + 1}` : `pu-${stepIdx}`;

        const midSt = await p.getStatus();
        if (isStoppedNow(midSt)) {
          exitOk = false;
          exitReason = 'cancelled';
          finalSummary = '已按你的指示停止执行';
          stopLoop = true;
          break;
        }

        if (sub.action === 'vision') {
          forceVisionNext = true;
          skipWait = true;
          onStep?.({ id: stepId, label: '截取清晰画面仔细核对', done: true, ok: true });
          break;
        }
        if (sub.action === 'ask_user') {
          const question = String(sub.summary || step.summary || sub.thought || step.thought || '请确认要选择的目标项').trim();
          onStep?.({ id: stepId, label: `等待你的确认：${question.slice(0, 24)}`, done: true, ok: false });
          exitOk = false;
          exitReason = 'ask-user';
          finalSummary = question;
          stopLoop = true;
          break;
        }
        if (sub.action === 'defer_checkpoint') {
          const dTitle = String(sub.deferTitle || step.deferTitle || sub.thought || step.thought || '待你最后确认/付款').trim();
          const dDetail = String(sub.deferDetail || step.deferDetail || '已为你准备好，稍后一键完成即可').trim();
          deferredItems.push({ title: dTitle, detail: dDetail });
          history.push({ step: stepIdx, action: 'defer_checkpoint', title: dTitle, detail: dDetail });
          onStep?.({ id: stepId, label: `已暂存待你确认：${dTitle.slice(0, 22)}`, done: true, ok: true });
          skipWait = true;
          continue;
        }
        if (sub.action === 'done') {
          onStep?.({ id: stepId, label: sub.thought || step.thought || '所有步骤已核验完成', done: true, ok: true });
          exitOk = true;
          exitReason = 'done';
          finalSummary = sub.summary || step.summary || sub.thought || step.thought || '任务已完成';
          stopLoop = true;
          break;
        }

        // HARD PRE-CLICK GROUNDING CHECK: physically block hallucinated marks, [AD] taps, or label mismatches!
        const groundCheck = verifyPreClickGrounding(sub, screen, goal);
        if (!groundCheck.ok) {
          failedAttempts.push({ step: stepIdx, action: sub.action, mark: sub.mark, targetLabel: sub.targetLabel || '', reason: groundCheck.reason });
          onStep?.({ id: stepId, label: `拦截误点：${groundCheck.reason.slice(0, 32)}`, done: true, ok: false });
          lastDiff = {
            actionSummary: `${sub.action}(mark=${sub.mark ?? 'none'}) BLOCKED before touch`,
            expectedOutcome,
            actionOk: false,
            screenChanged: false,
            pkgTransition: `stayed in ${humanAppName(screen?.pkg)} (${screen?.pkg || ''})`,
            addedTexts: [],
            removedTexts: [],
            looksLikeAdDetour: false
          };
          forceVisionNext = true;
          skipWait = true;
          break;
        }

        let resolved = resolveActionCoords(sub, screen);
        let act = resolved.act;
        let nodeHit = resolved.nodeHit;

        const candidateCommitLbl = String(nodeHit?.text || nodeHit?.desc || act.targetLabel || act.text || '').trim();
        const isCommitAct = (act.action === 'tap' && COMMIT_LABEL_RE.test(candidateCommitLbl)) || (act.action === 'type' && !!act.submit);
        const candCommitSig = `${curPkg}|${act.action}|${candidateCommitLbl || act.mark || ''}|${act.text || ''}`;
        const isDuplicateCommitTap = isCommitAct && !typedSinceLastCommit && lastCommitSig === candCommitSig;
        if (isDuplicateCommitTap) {
          onStep?.({ id: stepId, label: '已核验提交完成，自动停止避免重复点击', done: true, ok: true });
          exitOk = true;
          exitReason = 'auto-stopped';
          finalSummary = '已完成操作并自动停止（已核验无需重复提交）。';
          stopLoop = true;
          break;
        }

        if (act.action === 'save_screen_note') {
          const extracted = act.summary || step.summary || scratchpad || (screen?.nodes || []).map(n => n.text || n.desc).filter(Boolean).join('\n');
          const note = await createNote({
            title: `摘录 · ${goal.slice(0, 18)}`,
            body: extracted.slice(0, 8000),
            tags: ['Phone-Use', screen?.pkg || 'Android'].filter(Boolean)
          });
          onNoteSaved?.(note);
          onStep?.({ id: stepId, label: `已保存笔记「${note.title}」`, done: true, ok: true });
          history.push({ step: stepIdx, action: 'save_screen_note', title: note.title });
          if ((act.summary || step.summary) && !workingTasks.some(t => t.status === 'pending')) {
            exitOk = true;
            exitReason = 'done';
            finalSummary = `已整理并保存笔记「${note.title}」：\n${act.summary || step.summary}`;
            stopLoop = true;
            break;
          }
          skipWait = true;
          continue;
        }

        const danger = isDangerousStep(act, screen?.nodes);
        if (danger) {
          onStatus?.(`等待确认高风险操作：${danger}`);
          await p.setOverlay({ visible: true, text: '等待你的最终确认…' });
          await p.bringToFront();
          const ok = await onConfirm?.(`即将执行不可逆操作：${danger}。确认继续吗？`);
          const postConfirmSt = await p.getStatus();
          if (isStoppedNow(postConfirmSt)) {
            exitOk = false;
            exitReason = 'cancelled';
            finalSummary = '已按你的指示停止执行';
            stopLoop = true;
            break;
          }
          if (!ok) {
            onStep?.({ id: stepId, label: `已跳过高风险操作：${danger}`, done: true, ok: false });
            deferredItems.push({ title: danger, detail: '已停在该步骤前，等待你亲自确认执行' });
            exitOk = false;
            exitReason = 'needs-confirmation';
            finalSummary = `已停在「${danger}」前，其余前置准备已就绪。`;
            stopLoop = true;
            break;
          }
          if (act.action === 'confirm') {
            history.push({ step: stepIdx, action: 'confirmed', thought: danger });
            onStep?.({ id: stepId, label: `已确认：${danger}`, done: true, ok: true });
            skipWait = true;
            continue;
          }
          if (curPkg && curPkg !== 'io.github.stroymind.myreader') {
            await p.performAction({ action: 'open_app', app: curPkg });
            screen = await waitForScreenSettle(p, '', 'io.github.stroymind.myreader', { minMs: 220, maxMs: 1200, expectPkgChange: true });
          } else {
            screen = await p.dumpScreen();
          }
          const postReobserveSt = await p.getStatus();
          if (isStoppedNow(postReobserveSt)) {
            exitOk = false;
            exitReason = 'cancelled';
            finalSummary = '已按你的指示停止执行';
            stopLoop = true;
            break;
          }
          const recheckGround = verifyPreClickGrounding(sub, screen, goal);
          if (!recheckGround.ok || (curPkg && screen?.pkg && screen.pkg !== curPkg)) {
            onStep?.({ id: stepId, label: '返回目标页面后界面已变化，暂停以防误点', done: true, ok: false });
            exitOk = false;
            exitReason = 'screen-changed';
            finalSummary = '返回目标应用后页面已发生变化，已安全暂停，请重新确认。';
            stopLoop = true;
            break;
          }
          resolved = resolveActionCoords(sub, screen);
          act = resolved.act;
          nodeHit = resolved.nodeHit;
        }

        const nodeLabel = String(nodeHit?.text || nodeHit?.desc || '').trim();
        const actLabel = act.thought || (bi === 0 && step.thought) || `${act.action}${nodeLabel ? `「${nodeLabel.slice(0, 10)}」` : (act.app ? ` ${act.app}` : '')}`;
        onStatus?.(`第 ${stepIdx} 步 · ${actLabel.slice(0, 24)}`);
        onStep?.({ id: stepId, label: `第 ${stepIdx} 步：${actLabel.slice(0, 30)}`, done: false });
        await p.setOverlay({ visible: true, text: actLabel.slice(0, 14) });

        const execRes = await p.performAction({
          action: act.action,
          app: act.app || '',
          x: Number(act.x || 0),
          y: Number(act.y || 0),
          x2: Number(act.x2 || 0),
          y2: Number(act.y2 || 0),
          text: act.action === 'tap' ? (nodeLabel || act.targetLabel || act.text || '') : (act.text || ''),
          submit: !!act.submit,
          durationMs: Number(act.durationMs || 260)
        });
        const actOk = execRes?.ok !== false;
        if (actOk && act.action === 'type') {
          typedSinceLastCommit = true;
        }
        if (actOk && isCommitAct) {
          commitCount++;
          lastCommitSig = candCommitSig;
          typedSinceLastCommit = false;
        }
        lastActionOk = actOk;
        lastActionDesc = `${act.action}${act.app ? `(${act.app})` : (nodeLabel ? `([${act.mark}] "${nodeLabel.slice(0, 18)}")` : '')}${act.action === 'type' ? ` "${String(act.text || '').slice(0, 24)}"` : ''}`;
        onStep?.({ id: stepId, label: `第 ${stepIdx} 步：${actLabel.slice(0, 30)}`, done: true, ok: actOk });
        history.push({ step: stepIdx, action: act.action, mark: act.mark, label: nodeLabel || undefined, app: act.app, text: act.text, ok: actOk });
        if (!actOk) {
          failedAttempts.push({ step: stepIdx, action: act.action, mark: act.mark, label: nodeLabel || act.app || '', reason: 'Native action returned ok=false (blocked by ad-shield or target missing)' });
          lastExecutedAction = act.action;
          forceVisionNext = true;
          break;
        }
        lastExecutedAction = act.action;

        if (act.action === 'open_app' || act.action === 'back' || act.action === 'home' || act.action === 'swipe' || (act.action === 'type' && act.submit)) {
          break;
        }
        if (bi + 1 < rawQueue.length) {
          await sleep(150);
        }
      }

      if (stopLoop) break;
      if (skipWait && !lastExecutedAction) continue;

      if (lastExecutedAction === 'open_app') {
        screen = await waitForScreenSettle(p, beforeBatchScreen?.uiHash || '', beforeBatchScreen?.pkg || '', { minMs: 240, maxMs: 1450, expectPkgChange: true });
      } else if (lastExecutedAction === 'type') {
        screen = await waitForScreenSettle(p, beforeBatchScreen?.uiHash || '', beforeBatchScreen?.pkg || '', { minMs: 120, maxMs: 500 });
      } else {
        screen = await waitForScreenSettle(p, beforeBatchScreen?.uiHash || '', beforeBatchScreen?.pkg || '', { minMs: 130, maxMs: 650 });
      }
      lastDiff = computeScreenDiff(beforeBatchScreen, screen, lastActionDesc, expectedOutcome, lastActionOk);
    }
  } finally {
    await p.setOverlay({ visible: false, text: '' });
    await p.bringToFront();
  }

  let msg = finalSummary || `已完成 ${history.length} 步工作流操作`;
  if (deferredItems.length) {
    const pendingBlock = deferredItems.map((d, i) => `${i + 1}. ${d.title}（${d.detail}）`).join('\n');
    msg += `\n\n待你最后亲自确认/付款：\n${pendingBlock}`;
  }
  onStatus?.(msg);
  return {
    ok: exitOk,
    reason: exitReason,
    summary: msg,
    steps: history.length,
    tasks: workingTasks,
    memo: scratchpad,
    deferred: deferredItems
  };
}
