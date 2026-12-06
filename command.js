import { aiConfigured, complete, transcribeAudio } from './ai.js';

const WAKE_KEY = 'rr-voice-wake';
const WAKE_RE = /^(?:hey\s+|hi\s+|你好\s*)?(?:z\s*bot|z\s*boat|小\s*z|zone|小域|小雨|小玉|小宇|小余|宗)[，,、。\s]*(.*)$/i;
const RESERVED_OPEN = /^(?:目录|书签|星海|星图|知识|笔记|摘录|护眼|深色|浅色|夜间|日间|双语|对照|翻译|语音|唤醒|立体|全图|设置|整理|搜索|AI|左手|左撇子|右手|右撇子|墨水屏|竖排|横排|舒眼|休息|朗读|听书)/i;

const SpeechRec = typeof window !== 'undefined'
  ? (window.SpeechRecognition || window.webkitSpeechRecognition || null)
  : null;

const nativeVoice = () => (typeof window !== 'undefined' ? window.Capacitor?.Plugins?.ZoneVoice || null : null);

export const speechSupported = () => !!(nativeVoice() || SpeechRec);

export function fuzzyScore(candidate, rawQuery) {
  const clean = s => String(s || '').toLowerCase()
    .replace(/[《》「」『』“”"'·•—\-_,，。！？!?\s:：()（）\[\]【】]/g, '');
  const cand = clean(candidate);
  let q = clean(rawQuery)
    .replace(/^(?:那本|这本|一本|关于|叫|名为)/, '')
    .replace(/(?:的(?:传记|再记|传|专辑|自传|小说|原著|电子书|书|那本书|这本书)|这本书|那本书|的书|一下|吧)$/, '');
  if (!cand || !q) return 0;
  if (cand === q) return 1000;
  if (cand.includes(q)) return 400 + q.length * 14 - Math.min(40, cand.length - q.length);
  if (q.includes(cand) && cand.length >= 2) return 320 + cand.length * 12;

  let biHits = 0;
  for (let i = 0; i < q.length - 1; i++) {
    if (cand.includes(q.slice(i, i + 2))) biHits++;
  }
  let lcs = 0, ci = 0;
  const candSet = new Set(cand);
  let charHits = 0;
  for (const ch of q) {
    if (candSet.has(ch)) charHits++;
    const idx = cand.indexOf(ch, ci);
    if (idx >= 0) { lcs++; ci = idx + 1; }
  }
  const ratio = charHits / q.length;
  const candRatio = charHits / Math.max(1, cand.length);
  if (biHits === 0 && (charHits < 2 || ratio < 0.5)) return 0;
  if (biHits === 0 && q.length >= 4 && ratio < 0.6) return 0;
  return biHits * 68 + lcs * 24 + ratio * 80 + candRatio * 45;
}

const CN_DIGIT = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function parseCnNum(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  let total = 0, cur = 0;
  for (const ch of s) {
    if (ch in CN_DIGIT) cur = CN_DIGIT[ch];
    else if (ch === '十') { total += (cur || 1) * 10; cur = 0; }
    else if (ch === '百') { total += (cur || 1) * 100; cur = 0; }
    else if (ch === '千') { total += (cur || 1) * 1000; cur = 0; }
    else return null;
  }
  const n = total + cur;
  return n > 0 ? n : null;
}

function splitClauses(raw) {
  const s = String(raw || '').trim().replace(/[。！？!?]+$/g, '').trim();
  if (!s) return [];
  if (/^(?:帮我|请)?(?:记一条?笔记|写一条?笔记|记笔记|记一下|记下来|我有?个?想法|写一条?想法|写个?想法|想法|灵感|批注|记录)[：:，,\s]+/.test(s)
    || /(?:卡片堆|建堆|合并.{0,8}堆)/.test(s)
    || /^(?:帮我|请)?(?:问一下?AI|问AI|让AI|叫AI|AI帮我|改界面|定制样式|修改界面|改造界面)/i.test(s)) {
    return [s];
  }
  const parts = [];
  let buf = '', depth = 0;
  const OPEN = new Set(['「', '『', '“', '《']);
  const CLOSE = new Set(['」', '』', '”', '》']);
  let inAsciiQuote = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') { inAsciiQuote = !inAsciiQuote; buf += ch; continue; }
    if (OPEN.has(ch)) { depth++; buf += ch; continue; }
    if (CLOSE.has(ch)) { depth = Math.max(0, depth - 1); buf += ch; continue; }
    if (depth === 0 && !inAsciiQuote && /[，,；;。]/.test(ch)) {
      if (buf.trim()) parts.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());

  const out = [];
  const connRe = /\s*(?:并且|然后|接着|顺便|同时|以及|and\s+then|\bthen\b|并(?=(?:帮我|给我|打开|翻开|阅读|看|去|调|改|换|关|开|把|给|记一条|记笔记|记一下|记下来|写|搜|找|跳|翻|导入|探索|放大|缩小))|再(?=(?:帮我|给我|打开|翻开|阅读|看|去|调|改|换|关|开|把|给|记一条|记笔记|记一下|记下来|写|搜|找|跳|翻|导入|探索|放大|缩小)))\s*/i;
  for (const part of parts) {
    if (/(?:划线|高亮|标记|摘抄|摘录).{0,6}(?:批注|想法|备注|笔记)[：:\s]/.test(part) ||
        /^(?:帮我|请)?(?:记一条?笔记|写一条?笔记|记笔记|记一下|记下来|我有?个?想法|写一条?想法|写个?想法|想法|灵感|批注|记录)[：:\s]/.test(part)) {
      out.push(part);
      continue;
    }
    for (const sub of part.split(connRe)) {
      const clean = sub.trim();
      if (clean) out.push(clean);
    }
  }
  return out;
}

function parseSingleClause(rawClause, ctx = {}) {
  const text = String(rawClause || '').trim()
    .replace(/^(?:请|麻烦|帮我|给我|先|再|然后|并且|并|接着|顺便|同时)\s*/g, '')
    .replace(/^(?:帮我|给我|请)\s*/g, '')
    .trim();
  if (!text) return [];
  const ops = [];
  const reading = !!ctx.reading;
  const inGraph = !reading && ctx.pane === 'graph';

  if (/^(?:撤销|撤回|恢复刚才|恢复原样|改回去|还原刚才|退回上一步|算了|undo|revert)$/i.test(text)) {
    return [{ op: 'undo' }];
  }
  if (/^(?:恢复默认界面|重置界面|清除自定义样式|还原界面)$/.test(text)) {
    return [{ op: 'resetUi' }];
  }

  if (/(?:放到(?:手机)?桌面|钉到桌面|固定到桌面|建(?:立|一个)?桌面快捷方式|生成桌面图标)/.test(text)) {
    const target = text.replace(/(?:把|将)?(.+?)(?:放到(?:手机)?桌面|钉到桌面|固定到桌面|建(?:立|一个)?桌面快捷方式|生成桌面图标).*/, '$1').trim();
    return [{ op: 'pinShortcut', target: target && target !== text ? target : '' }];
  }
  const craftM = text.match(/^(?:做一个|做个|生成一个|写一个|打造一个|帮我做(?:一个)?)\s*(.+?)(?:小工具|微应用|应用|软件|工具|页面)?$/);
  if (craftM && /(?:小工具|微应用|番茄钟|计算器|换算|打卡|复盘|清单|计时|倒计时|日历|工具|应用)/.test(text)) {
    return [{ op: 'craftApp', prompt: craftM[1].trim() || text }];
  }
  const cuBind = text.match(/^(?:connect\s+computer|bind\s+computer|连接电脑|绑定电脑)(?:\s+bridge)?\s*(https?:\/\/\S+?)(?:\s+(ZBOT-[A-Za-z0-9]{6}))?$/i);
  if (cuBind) return [{ op: 'setComputerBridge', url: cuBind[1].trim(), pairingCode: (cuBind[2] || '').toUpperCase() }];
  const devRetry = text.match(/^(?:重试任务|retry\s*task)[：:\s]+(dtk_[a-z0-9]+)$/i);
  if (devRetry) return [{ op: 'deviceTaskRetry', taskId: devRetry[1] }];
  const devTask = text.match(/^(?:task|research|任务|研究|调研)[：:，,\s]+([\s\S]+)$/i);
  if (devTask && devTask[1].trim()) return [{ op: 'deviceTask', goal: devTask[1].trim() }];
  const hostTask = text.match(/^(?:host\s*task|电脑任务|交给电脑)[：:，,\s]+([\s\S]+)$/i);
  if (hostTask && hostTask[1].trim()) return [{ op: 'hostTask', goal: hostTask[1].trim() }];
  const cuRun = text.match(/^(?:computer[\s-]*use|遥控电脑|控制电脑|在电脑上)[：:，,\s]*(.+)$/i);
  if (cuRun && cuRun[1].trim()) return [{ op: 'computerUse', goal: cuRun[1].trim() }];
  if (/(?:定时任务|自动化任务|信息推送设置)/i.test(text)) {
    return [{ op: 'openBotStudio', tab: 'automations' }];
  }
  if (/(?:插件开关|打开插件|管理插件|安装插件|技能开关|插件库|主题插件)/i.test(text)) {
    return [{ op: 'openBotStudio', tab: 'plugins' }];
  }
  if (/(?:Bot\s*工坊|打开\s*Bot|管理\s*Bot|创建\s*Bot|新建\s*Bot|切换\s*Bot|机器人(?:工坊|列表|规则|设置))/i.test(text)) {
    return [{ op: 'openBotStudio', tab: 'bots' }];
  }
  if (/^(?:enable\s+|open\s+|setup\s+|开启|打开|设置|配置)?(?:phone[\s-]*use|accessibility|无障碍权限|无障碍服务)$/i.test(text)) {
    return [{ op: 'phoneUseSetup' }];
  }
  const phoneUseM = text.match(/^(?:phone[\s-]*use|操作手机|用手机|替我操作|帮我操作手机|跨应用)[：:，,\s]*(.+)$/i);
  if (phoneUseM && phoneUseM[1].trim()) {
    return [{ op: 'phoneUse', goal: phoneUseM[1].trim() }];
  }
  if (/^(?:打开|去|进)(?:微信|小红书|抖音|B站|哔哩哔哩|知乎|微博|淘宝|支付宝|高德|美团|WPS|Notion|Obsidian|谷歌浏览器|Chrome|系统设置)/i.test(text)) {
    return [{ op: 'phoneUse', goal: text }];
  }

  const styleM = text.match(/^(?:改界面|修改界面|改造界面|定制界面|定制样式|调整样式)[：:，,\s]*(.+)$/);
  if (styleM && styleM[1].trim()) {
    return [{ op: 'styleUi', prompt: styleM[1].trim() }];
  }

  const askAiM = text.match(/^(?:问一下?\s*AI|问\s*AI|让\s*AI|叫\s*AI|AI\s*帮我|AI\s*请)[：:，,\s]*(.+)$/i);
  if (askAiM && askAiM[1].trim()) {
    return [{ op: 'askAi', question: askAiM[1].trim() }];
  }

  if (/(?:卡片堆|建堆)/.test(text)) {
    if (/合并/.test(text)) {
      const nums = [...text.matchAll(/(?:第|卡片堆\s*)([0-9一二两三四五六七八九十百]+)/g)].map(m => parseCnNum(m[1])).filter(Boolean);
      if (nums.length >= 2) return [{ op: 'stackMerge', a: nums[0], b: nums[1] }];
    }
    if (/(?:解散|散开|拆开)/.test(text)) {
      const m = text.match(/(?:第|卡片堆\s*)([0-9一二两三四五六七八九十百]+)/);
      return [{ op: 'stackDissolve', stackIndex: m ? parseCnNum(m[1]) : 1 }];
    }
    if (/(?:拿出|移出|取出来?|删掉|踢出)/.test(text)) {
      const sm = text.match(/(?:第|卡片堆\s*)([0-9一二两三四五六七八九十百]+)\s*(?:个|号)?\s*(?:卡片堆|堆)/);
      const bm = text.match(/第\s*([0-9一二两三四五六七八九十百]+)\s*(?:本|项|张|个)/g);
      const stackIndex = sm ? parseCnNum(sm[1]) : 1;
      const lastBm = bm && bm.length ? bm[bm.length - 1].match(/([0-9一二两三四五六七八九十百]+)/) : null;
      const itemIndex = lastBm ? parseCnNum(lastBm[1]) : 1;
      return [{ op: 'stackRemove', stackIndex, itemIndex }];
    }
    const ords = [...text.matchAll(/第\s*([0-9一二两三四五六七八九十百]+)\s*(?:本|项|张)/g)]
      .map(m => parseCnNum(m[1])).filter(Boolean);
    if (ords.length >= 2) {
      const nameM = text.match(/(?:叫|名为|命名为?|起名)\s*[《「]?([^，。！？,!?》」]{1,20})[》」]?$/);
      return [{ op: 'stackCreate', ordinals: [...new Set(ords)], name: nameM ? nameM[1].trim() : '' }];
    }
  }

  if (/(?:开|打开|开启|启动).{0,3}(?:语音)?唤醒/.test(text)) { ops.push({ op: 'wake', on: true }); return ops; }
  if (/(?:关|关闭|关掉|停止|取消).{0,3}(?:语音)?唤醒/.test(text)) { ops.push({ op: 'wake', on: false }); return ops; }

  const markVerbRe = /(?:划线|高亮|标记|摘抄|摘录|标出来)/;
  if (markVerbRe.test(text) && !/^(?:看划线|打开划线|看摘录|打开摘录|我的摘录|本章划线|本书划线)$/.test(text)) {
    const kind = /(?:批注|想法|评论)/.test(text) ? 'annotation' : /(?:摘抄|摘录)/.test(text) ? 'excerpt' : 'highlight';
    const notePart = text.match(/(?:并|加|写|记)?(?:批注|想法|备注|笔记)[：:\s]*(.+)$/);
    const note = notePart ? notePart[1].trim() : '';
    const quoted = text.match(/[「『“"《]([^」』”"》]{1,80})[」』”"》]/);
    const lineM = text.match(/第\s*([0-9一二两三四五六七八九十百]+)\s*(?:行|句)/);
    const paraM = text.match(/第\s*([0-9一二两三四五六七八九十百]+)\s*段/);
    const tailM = !quoted && !lineM && !paraM
      ? text.match(/(?:把|给|将)\s*([^，。！？,!?]{1,30}?)\s*(?:标记|划线|高亮|摘抄|摘录|标出来)/)
      : null;
    const targetQuery = quoted ? quoted[1].trim()
      : (tailM && !/^(?:这页|当前页|这段|这句|全部)$/.test(tailM[1].trim()) ? tailM[1].trim() : '');
    const line = lineM ? parseCnNum(lineM[1]) : null;
    const paragraph = paraM ? parseCnNum(paraM[1]) : null;
    const bookPrefix = text.match(/^(?:打开|去|翻开)\s*[《「]?([^，。！？,!?第》」]{1,28})[》」]?/);
    if (bookPrefix && bookPrefix[1].trim() && !RESERVED_OPEN.test(bookPrefix[1].trim())) {
      ops.push({ op: 'openBook', query: bookPrefix[1].trim() });
    }
    const pageM = text.match(/第\s*([0-9一二两三四五六七八九十百]+)\s*页/);
    const chapM = text.match(/第\s*([0-9一二两三四五六七八九十百]+)\s*(?:章|节|回)/);
    if (pageM) { const p = parseCnNum(pageM[1]); if (p) ops.push({ op: 'goPage', page: p }); }
    else if (chapM) { const c = parseCnNum(chapM[1]); if (c) ops.push({ op: 'goChapter', index: c }); }
    ops.push({ op: 'voiceMark', kind, query: targetQuery, line, paragraph, note });
    return ops;
  }

  const noteMatch = text.match(/^(?:记一条?笔记|写一条?笔记|记笔记|记一下|记下来|我有?个?想法|写一条?想法|写个?想法|想法|灵感|批注|记录)[：:，,\s]*(.*)$/);
  if (noteMatch) {
    ops.push({ op: 'createNote', text: noteMatch[1].trim() });
    return ops;
  }
  if (/(?:写判断|新建判断|做个?判断|决策笔记)/.test(text)) {
    ops.push({ op: 'newDecision' });
    return ops;
  }

  const allUrls = text.match(/https?:\/\/[^\s，,；;。]+/gi) || [];
  if (allUrls.length >= 2) {
    ops.push({ op: 'batchImport', urls: allUrls.map(u => u.trim()), titles: [] });
    return ops;
  }
  const urlOnly = text.match(/^(?:(?:导入|抓取|收藏|阅读)(?:网页|文章|链接)?\s*)?(https?:\/\/\S+)$/i);
  if (urlOnly) {
    ops.push({ op: 'importUrl', url: urlOnly[1].trim() });
    return ops;
  }
  const opdsSet = text.match(/^(?:配置|设置|绑定|添加|安装|自定义)(?:书源|OPDS|个人书库)\s*(https?:\/\/\S+)$/i);
  if (opdsSet) {
    ops.push({ op: 'setOpds', url: opdsSet[1].trim() });
    return ops;
  }
  const multiBookTitles = [...text.matchAll(/《([^》]{1,40})》/g)].map(m => m[1].trim()).filter(Boolean);
  if (/(?:批量导入|批量添加|导入多本|导入一批|多本导入|全部导入)/.test(text) || (multiBookTitles.length >= 2 && /(?:导入|找|搜|下载|添加)/.test(text))) {
    ops.push({ op: 'batchImport', urls: allUrls, titles: multiBookTitles });
    return ops;
  }
  const zlibM = text.match(/(?:z[\s-]?library|zlib).{0,10}?(?:找|搜|搜索|下载|导入)(?:一下|一本|这本)?\s*[《「]?([^，。！？,!?》」]{1,40})[》」]?/i);
  const findBookM = zlibM
    || text.match(/^(?:搜书|找书|帮我找|帮我搜|搜一下|找一本|下载一本?|导入一本?)\s*[《「]?([^，。！？,!?》」]{1,36})[》」]?$/)
    || text.match(/^(?:找|搜)\s*[《「]([^，。！？,!?》」]{1,36})[》」]$/);
  if (findBookM && findBookM[1].trim() && !/^(?:本地|文件|书|书籍|资料|电子书)$/.test(findBookM[1].trim())) {
    ops.push({ op: 'findBook', query: findBookM[1].trim() });
    return ops;
  }
  if (/(?:导入|传一本?|添加).{0,4}(?:书|书籍|文件|资料|电子书|本地)|^导入$/.test(text)) {
    ops.push({ op: 'importBooks' });
    return ops;
  }

  if (/(?:探索星海|带我逛星海|漫游星海|逛逛星海|随便看看|随机一颗星|随机探索)/.test(text)) {
    ops.push({ op: 'cosmosExplore', mode: 'tour' });
    return ops;
  }
  if (/(?:探索暗域|找孤立|孤立的?笔记|未连接|暗域|孤星)/.test(text)) {
    ops.push({ op: 'cosmosExplore', mode: 'frontier' });
    return ops;
  }
  if (/(?:展开关联|聚焦邻域|看看?航线|看看?关联|看相关|附近有啥|周围有什么)/.test(text)) {
    ops.push({ op: 'cosmosNeighbors' });
    return ops;
  }
  const linkM = text.match(/^(?:把这颗星|把它)?(?:连到|连接到|关联到?|和)\s*[《「]?([^，。！？,!?》」]{1,28})[》」]?(?:建立连接|连起来|关联)?$/);
  if (linkM && inGraph && linkM[1].trim()) {
    ops.push({ op: 'cosmosLink', target: linkM[1].trim() });
    return ops;
  }
  const flyM = text.match(/^(?:飞到|飞向|定位到?|看看关于|去看看?)\s*[《「]?([^，。！？,!?》」]{1,28})[》」]?(?:星域|那颗星|的星)?$/);
  if (flyM && (inGraph || /星/.test(text)) && flyM[1].trim() && !RESERVED_OPEN.test(flyM[1].trim())) {
    ops.push({ op: 'cosmosFocus', query: flyM[1].trim() });
    return ops;
  }
  if (inGraph && /^(?:下一颗|下一个|换一颗|继续探索|再看一颗)$/.test(text)) {
    ops.push({ op: 'cosmosExplore', mode: 'next' });
    return ops;
  }
  if ((inGraph || /星海|星图/.test(text)) && !/字/.test(text)) {
    if (/(?:放大|拉近|近一点)/.test(text)) { ops.push({ op: 'cosmosZoom', factor: 1.48 }); return ops; }
    if (/(?:缩小|拉远|远一点)/.test(text)) { ops.push({ op: 'cosmosZoom', factor: 0.68 }); return ops; }
  }

  const exactSize = text.match(/(?:字号|字体大小|字)\s*(?:调到|设为|改成|调成|设置成|为|到)?\s*(\d{2})\b/);
  if (exactSize) {
    ops.push({ op: 'fontSize', value: Math.max(12, Math.min(40, Number(exactSize[1]))) });
  } else if (/(?:默认字号|恢复字号|字号复原)/.test(text)) {
    ops.push({ op: 'fontSize', value: 19 });
  } else if (/(?:字.{0,3}(?:大|放大|增|加)|放大(?:字|一点)|字太小|看不清|larger\s*font|bigger\s*font)/i.test(text)) {
    ops.push({ op: 'fontSize', delta: /(?:很多|大大|两号|多一点)/.test(text) ? 4 : 2 });
  } else if (/(?:字.{0,3}(?:小|缩小|减)|缩小(?:字|一点)|字太大|smaller\s*font)/i.test(text)) {
    ops.push({ op: 'fontSize', delta: /(?:很多|小小|两号|多一点)/.test(text) ? -4 : -2 });
  }

  if (/(?:导入|安装|添加|下载).{0,3}字体/.test(text)) { ops.push({ op: 'importBooks' }); return ops; }
  if (/(?:自定义字体|我的字体|导入的字体)/.test(text)) ops.push({ op: 'font', value: 'custom' });
  else if (/(?:楷体|文楷|楷书|手写体)/.test(text)) ops.push({ op: 'font', value: 'kai' });
  else if (/(?:宋体|衬线|明体)/.test(text)) ops.push({ op: 'font', value: 'serif' });
  else if (/(?:黑体|无衬线)/.test(text)) ops.push({ op: 'font', value: 'sans' });
  else if (/(?:原书字体|原字体)/.test(text)) ops.push({ op: 'font', value: 'original' });

  if (/(?:行距.{0,3}(?:宽|松|大)|宽松|行间距大|松一点)/.test(text)) ops.push({ op: 'lineHeight', value: 2.1 });
  else if (/(?:行距.{0,3}(?:紧|小|窄|密)|紧凑|密一点)/.test(text)) ops.push({ op: 'lineHeight', value: 1.5 });
  else if (/(?:行距.{0,3}(?:适中|默认|正常))/.test(text)) ops.push({ op: 'lineHeight', value: 1.8 });

  if (/(?:关|关闭|关掉|取消|退出).{0,4}(?:墨水屏|电子墨水|水墨屏|电纸书|e-?ink)/i.test(text)) {
    ops.push({ op: 'eink', on: false });
  } else if (/(?:墨水屏|电子墨水|水墨屏|电纸书|e-?ink)/i.test(text)) {
    ops.push({ op: 'eink', on: true });
  }

  if (/(?:关|关闭|关掉|取消|退出).{0,4}(?:左手|左撇子)|(?:右手模式|右撇子|右手习惯|右手阅读|右手操作|恢复右手|切换右手|惯用右手|开右手)/.test(text)) {
    ops.push({ op: 'leftHand', on: false });
  } else if (/(?:左手模式|左撇子|左手习惯|左手阅读|左手操作|切换左手|开左手)/.test(text)) {
    ops.push({ op: 'leftHand', on: true });
  }

  if (/(?:眼睛累|看累了|视觉疲劳|缓解疲劳|舒眼模式|柔和一点|放松眼睛)/.test(text)) {
    ops.push({ op: 'eyeComfort' });
  }
  if (/(?:休息一下|护眼小憩|远眺休息|歇一会|歇一会儿)/.test(text)) {
    ops.push({ op: 'eyeRest' });
    return ops;
  }
  if (/(?:停止|关闭|关掉|取消|别|不要).{0,3}(?:朗读|听书|读了|语音阅读)/.test(text)) {
    ops.push({ op: 'tts', on: false });
    return ops;
  } else if (/(?:读给我听|开始朗读|朗读这一?页|朗读|听书模式|听书|帮我读)/.test(text)) {
    ops.push({ op: 'tts', on: true });
    return ops;
  }

  const toPaginatedRe = /(?:变成|变为|改成|改为|改到|换成|换为|换到|切换成|切换为|切换到|切换至|切成|切到|切回|切为|恢复成?|调成|调为|转成|转为|设成|设为|不要上下|不用上下).{0,10}(?:左右翻页|左右分页|横向翻页|分页模式?|分页阅读|左右滑动|左右)/;
  const toScrolledRe = /(?:变成|变为|改成|改为|改到|换成|换为|换到|切换成|切换为|切换到|切换至|切成|切到|切回|切为|恢复成?|调成|调为|转成|转为|设成|设为|不要左右|不用左右).{0,10}(?:上下翻页|上下滚动|竖向翻页|滚动阅读|滚动模式|上下滑动|上下)/;
  if (toPaginatedRe.test(text)) {
    ops.push({ op: 'flow', value: 'paginated' });
  } else if (toScrolledRe.test(text)) {
    ops.push({ op: 'flow', value: 'scrolled' });
  } else if (/^(?:切换翻页(?:方式|模式)?|换(?:一种|个)?翻页(?:方式|模式)?)$/.test(text)) {
    ops.push({ op: 'flow', value: ctx.flow === 'scrolled' ? 'paginated' : 'scrolled' });
  } else if (/(?:左右翻页|左右分页|横向翻页|分页模式|左右滑动|恢复分页)/.test(text) && !/(?:上下翻页|上下滚动|竖向翻页|滚动阅读|上下滑动)/.test(text)) {
    ops.push({ op: 'flow', value: 'paginated' });
  } else if (/(?:上下翻页|上下滚动|竖向翻页|滚动阅读|上下滑动)/.test(text)) {
    ops.push({ op: 'flow', value: 'scrolled' });
  }

  if (/(?:关|关闭|关掉|取消|退出|不要|别用|不用).{0,3}竖排|(?:横排|横向排版|恢复横排|从左往右)/.test(text)) {
    ops.push({ op: 'writing', value: 'horizontal' });
  } else if (/(?:竖排|竖向排版|台湾排版|台版|古籍排版|古代排版|繁体竖排|从右往左)/.test(text)) {
    ops.push({ op: 'writing', value: 'vertical-rl' });
  }

  const wantsOffSepia = /(?:关|关闭|关掉|取消|退出|不要|别用|不用).{0,4}(?:护眼|暖色|羊皮纸)/.test(text);
  const wantsSepia = !wantsOffSepia && /(?:护眼|暖色|泛黄|米黄|羊皮纸|sepia)/i.test(text);
  if (wantsOffSepia) {
    ops.push({ op: 'readTheme', value: 'paper' });
  } else if (wantsSepia) {
    ops.push({ op: 'readTheme', value: 'sepia' });
  } else if (/(?:纸张|纸色|自然纸)/.test(text)) {
    ops.push({ op: 'readTheme', value: 'paper' });
  } else if (/(?:纯白|白底|白色背景|白色模式)/.test(text)) {
    ops.push({ op: 'readTheme', value: 'white' });
  }

  const toDarkRe = /(?:变成|变为|改成|改为|换成|换为|切到|切回|切换到|切为|调成|转成).{0,6}(?:深色|暗色|夜间|黑夜|暗黑|黑色)/;
  const toLightRe = /(?:变成|变为|改成|改为|换成|换为|切到|切回|切换到|切为|调成|转成).{0,6}(?:浅色|亮色|日间|白天|护眼|暖色|纸张|纯白)/;
  const offDarkRe = /(?:关|关闭|关掉|取消|退出|不要|别用|不用).{0,4}(?:深色|暗色|夜间|黑夜|暗黑|黑色)/;
  const offLightRe = /(?:关|关闭|关掉|取消|退出|不要|别用|不用).{0,4}(?:浅色|亮色|日间|白天)/;

  if (wantsSepia) {
    if (offDarkRe.test(text) || /从.{0,4}(?:深色|暗色|夜间|黑夜|暗黑|黑色)/.test(text)) {
      ops.push({ op: 'appearance', value: 'light' });
    }
  } else if (toLightRe.test(text) || offDarkRe.test(text)) {
    ops.push({ op: 'appearance', value: 'light' });
    if (!ops.some(o => o.op === 'readTheme')) ops.push({ op: 'readTheme', value: 'paper' });
  } else if (toDarkRe.test(text) || offLightRe.test(text)) {
    ops.push({ op: 'appearance', value: 'dark' });
    if (reading || /(?:夜间阅读|暗夜阅读|关灯|阅读|黑色模式|深色模式)/.test(text)) ops.push({ op: 'readTheme', value: 'night' });
  } else if (/(?:深色|暗色|夜间|黑夜|暗黑|关灯|dark\s*mode)/i.test(text)) {
    ops.push({ op: 'appearance', value: 'dark' });
    if (reading || /(?:夜间阅读|暗夜阅读|关灯|阅读)/.test(text)) ops.push({ op: 'readTheme', value: 'night' });
  } else if (/(?:浅色|亮色|日间|白天模式|light\s*mode)/i.test(text)) {
    ops.push({ op: 'appearance', value: 'light' });
    if (reading && !ops.some(o => o.op === 'readTheme')) ops.push({ op: 'readTheme', value: 'paper' });
  } else if (/(?:跟随系统|自动外观|系统外观)/.test(text)) {
    ops.push({ op: 'appearance', value: 'system' });
  }

  if (/(?:关|关闭|关掉|取消|停止|只看原文).{0,4}(?:中英|对照|双语|自动?翻译|翻译)?/.test(text) && /(?:中英|对照|双语|翻译|只看原文)/.test(text)) {
    ops.push({ op: 'bilingual', on: false });
  } else if (/(?:自动翻译|中英对照|双语对照|开启?双语|打开翻译|帮我翻译|翻译一下)/.test(text) || /(?:开|打开|开启).{0,3}(?:中英|对照|双语|翻译)/.test(text)) {
    ops.push({ op: 'bilingual', on: true });
  }

  if (/(?:停止|关闭|关掉|取消|暂停).{0,4}(?:自动翻页|自动阅读|自动滚动|自动看)/.test(text)) {
    ops.push({ op: 'autoPace', on: false });
  } else if (/(?:自动翻页|自动阅读|按我的?(?:阅读)?速度|根据我的?(?:阅读)?速度|不要太快|别太快|适中速度)/.test(text)) {
    const speed = /(?:慢一点|稍慢|慢些)/.test(text) ? 'slower' : /(?:快一点|稍快|快些)/.test(text) ? 'faster' : 'auto';
    ops.push({ op: 'autoPace', on: true, speed });
  } else if (reading && /(?:翻页|阅读速度).{0,3}(?:慢一点|放慢|慢些)/.test(text)) {
    ops.push({ op: 'autoPace', on: true, speed: 'slower' });
  } else if (reading && /(?:翻页|阅读速度).{0,3}(?:快一点|加快|快些)/.test(text)) {
    ops.push({ op: 'autoPace', on: true, speed: 'faster' });
  }

  if (!ops.length) {
    const openCompound = text.match(/^(?:打开|阅读|继续看|继续读|想看|读一下|读|翻开|看)\s*[《「]?([^，。！？,!?》」]{1,36})[》」]?$/);
    if (openCompound && openCompound[1].trim()) {
      let rawTarget = openCompound[1].trim();
      let page = null, chapter = null;
      const pTail = rawTarget.match(/^(.*?)\s*(?:的)?第\s*([0-9一二两三四五六七八九十百]+)\s*页$/);
      const cTail = !pTail && rawTarget.match(/^(.*?)\s*(?:的)?第\s*([0-9一二两三四五六七八九十百]+)\s*(?:章|节|回)$/);
      if (pTail) { rawTarget = pTail[1].trim(); page = parseCnNum(pTail[2]); }
      else if (cTail) { rawTarget = cTail[1].trim(); chapter = parseCnNum(cTail[2]); }

      const revOrd = rawTarget.match(/^倒数第?\s*([0-9一二两三四五六七八九十百]+)\s*本?书?$/);
      const lastOrd = /^(?:最后一本|最后一本书|最下面那本|最底部那本|末尾那本)$/.test(rawTarget);
      const fwdOrd = !revOrd && rawTarget.match(/^第\s*([0-9一二两三四五六七八九十百]+)\s*本(?:书)?$/);
      if (lastOrd) {
        ops.push({ op: 'openBook', index: -1 });
      } else if (revOrd) {
        const n = parseCnNum(revOrd[1]);
        if (n) ops.push({ op: 'openBook', index: -n });
      } else if (fwdOrd) {
        const n = parseCnNum(fwdOrd[1]);
        if (n) ops.push({ op: 'openBook', index: n });
      } else if (/^(?:一本书|本书|随便一本书|任意一本书|最近(?:看|读)?的?书|上一本书)$/.test(rawTarget)) {
        ops.push({ op: 'openBook', query: '' });
      } else if (rawTarget && !RESERVED_OPEN.test(rawTarget)) {
        ops.push({ op: 'openBook', query: rawTarget });
      }
      if (ops.length) {
        if (page) ops.push({ op: 'goPage', page });
        if (chapter) ops.push({ op: 'goChapter', index: chapter });
        return ops;
      }
    }
  }

  const isFlowOrPace = ops.some(o => o.op === 'flow' || o.op === 'autoPace');
  if (!isFlowOrPace && /(?:下一页|往后翻|翻一页|向后翻|^翻页$|帮我翻页|next\s*page)/i.test(text)) ops.push({ op: 'turn', delta: 1 });
  else if (!isFlowOrPace && /(?:上一页|往前翻|回上一页|向前翻|prev\s*page)/i.test(text)) ops.push({ op: 'turn', delta: -1 });
  const pct = text.match(/(?:跳到|翻到|去|进度)?\s*第?\s*(\d{1,3})\s*%/);
  const goP = !pct && text.match(/(?:跳到|翻到|去|看|为|给)?\s*第\s*([0-9一二两三四五六七八九十百]+)\s*页/);
  const goC = !pct && !goP && text.match(/(?:跳到|翻到|去|看|为|给)?\s*第\s*([0-9一二两三四五六七八九十百]+)\s*(?:章|节|回)/);
  if (pct) ops.push({ op: 'seek', fraction: Math.max(0, Math.min(1, Number(pct[1]) / 100)) });
  else if (goP) { const p = parseCnNum(goP[1]); if (p) ops.push({ op: 'goPage', page: p }); }
  else if (goC) { const c = parseCnNum(goC[1]); if (c) ops.push({ op: 'goChapter', index: c }); }
  else if (/(?:回到开头|从头看|第一页)/.test(text)) ops.push({ op: 'seek', fraction: 0 });
  if (/(?:加书签|加个?书签|添加(?:一个?)?(?:书签|标签)|打个?(?:书签|标签)|收藏这页|记个?书签|加个?标签)/.test(text)) ops.push({ op: 'bookmark' });
  if (/(?:打开目录|看目录|显示目录|^目录$)/.test(text)) ops.push({ op: 'toc' });
  if (/(?:看书签|打开书签|书签列表)/.test(text)) ops.push({ op: 'bookmarks' });
  if (/(?:看划线|打开划线|本章划线|本书划线)/.test(text)) ops.push({ op: 'highlights' });
  if (/(?:退出阅读|关闭这?本书|返回列表|回到书单|不看了)/.test(text)) ops.push({ op: 'closeBook' });

  let graphHint = false;
  if (/(?:2\.5d|立体|三维|倾斜视角)/i.test(text)) { ops.push({ op: 'graphTilt', on: true }); graphHint = true; }
  else if (/(?:平视|平面视角|关闭立体|取消立体|二维)/.test(text)) { ops.push({ op: 'graphTilt', on: false }); graphHint = true; }
  if (/(?:适应全图|看全图|全图|复位星海|星海复位)/.test(text)) { ops.push({ op: 'graphFit' }); graphHint = true; }
  if (/(?:晨曦|印象日出|日出天色|清晨|早晨)/.test(text)) { ops.push({ op: 'graphMood', value: 'dawn' }); graphHint = true; }
  else if (/(?:晴蓝|晴空|睡莲|正午)/.test(text)) { ops.push({ op: 'graphMood', value: 'day' }); graphHint = true; }
  else if (/(?:暮色|黄昏|晚霞|日落)/.test(text)) { ops.push({ op: 'graphMood', value: 'dusk' }); graphHint = true; }
  else if (/(?:星夜|梵高|深夜天色)/.test(text)) { ops.push({ op: 'graphMood', value: 'night' }); graphHint = true; }
  else if (/(?:随时辰|随时间|自动天色|按时间变化)/.test(text)) { ops.push({ op: 'graphMood', value: 'auto' }); graphHint = true; }

  if (/(?:去星海|看星海|打开星海|星海|星图)/.test(text)) ops.push({ op: 'pane', value: 'graph' });
  else if (/(?:看知识|去知识|知识库|看笔记|笔记列表)/.test(text)) ops.push({ op: 'pane', value: 'knowledge' });
  else if (/(?:回到流|去流|回首页|看列表|看流)/.test(text)) ops.push({ op: 'pane', value: 'shelf' });
  else if (graphHint && !reading && ctx.pane !== 'graph') ops.unshift({ op: 'pane', value: 'graph' });

  if (/(?:打开排版|手动排版|排版设置|调排版)/.test(text)) ops.push({ op: 'openSettings' });
  if (/(?:进入整理|整理列表|多选|建堆)/.test(text)) ops.push({ op: 'selectMode' });
  if (/(?:看摘录|打开摘录|我的摘录)/.test(text)) ops.push({ op: 'excerpts' });
  if (/(?:退出|关闭|取消).{0,3}(?:小窗|迷你窗|摸鱼窗)/.test(text)) { ops.push({ op: 'miniWindow', on: false }); return ops; }
  if (/(?:小窗|迷你窗|摸鱼窗|伴读小窗)/.test(text)) { ops.push({ op: 'miniWindow', on: true }); return ops; }
  if (/(?:导出|同步).{0,4}(?:obsidian|notion|markdown|md|双向链接)/i.test(text)) { ops.push({ op: 'exportVault', target: /notion/i.test(text) ? 'notion' : 'obsidian' }); return ops; }
  if (/(?:导出|同步).{0,4}(?:word|wps|office|文档)/i.test(text)) { ops.push({ op: 'exportWord' }); return ops; }
  if (/(?:复制大纲|导出大纲|导出笔记)/.test(text)) ops.push({ op: 'exportOutline' });
  if (/(?:AI\s*设置|配置\s*AI|连接\s*AI|AI\s*账号)/i.test(text)) ops.push({ op: 'aiSettings' });

  if (!ops.length) {
    const findM = text.match(/^(?:搜索|查找|搜一下|搜|找一下|找)\s*(.+)$/);
    if (findM && findM[1].trim()) {
      ops.push({ op: 'search', query: findM[1].trim() });
    }
  }

  return ops;
}

export function parseNaturalCommands(raw, ctx = {}) {
  const clauses = splitClauses(raw);
  if (!clauses.length) return [];
  const all = [];
  const vCtx = { reading: !!ctx.reading, pane: ctx.pane || 'shelf' };
  for (const clause of clauses) {
    const part = parseSingleClause(clause, vCtx);
    for (const op of part) {
      all.push(op);
      if (op.op === 'openBook') vCtx.reading = true;
      else if (op.op === 'closeBook') vCtx.reading = false;
      else if (op.op === 'pane') { vCtx.reading = false; vCtx.pane = op.value; }
      else if (op.op === 'cosmosExplore' || op.op === 'cosmosFocus' || op.op === 'graphMood' || op.op === 'graphTilt') {
        vCtx.reading = false; vCtx.pane = 'graph';
      }
    }
  }
  return all;
}

const SAFE_OPS = new Set([
  'undo', 'wake', 'fontSize', 'font', 'lineHeight', 'readTheme', 'appearance',
  'eink', 'leftHand', 'flow', 'writing', 'eyeComfort', 'eyeRest', 'tts',
  'bilingual', 'autoPace', 'turn', 'seek', 'goPage', 'goChapter', 'voiceMark', 'bookmark', 'toc', 'bookmarks', 'highlights', 'closeBook', 'openSettings',
  'pane', 'graphTilt', 'graphFit', 'graphMood', 'openBook', 'createNote', 'search', 'exportOutline', 'importBooks', 'batchImport',
  'findBook', 'importUrl', 'setOpds', 'stackCreate', 'stackRemove', 'stackMerge', 'stackDissolve',
  'askAi', 'styleUi', 'resetUi', 'exportVault', 'exportWord',
  'phoneUse', 'phoneUseSetup', 'pinShortcut', 'craftApp', 'openBotStudio', 'setComputerBridge', 'computerUse', 'hostTask', 'deviceTask', 'deviceTaskRetry',
  'cosmosExplore', 'cosmosNeighbors', 'cosmosFocus', 'cosmosLink', 'cosmosZoom', 'aiSettings', 'newDecision', 'selectMode', 'excerpts'
]);

async function aiFallbackPlan(text, ctx, aiOverride = null) {
  if (!aiConfigured() && !aiOverride) return [{ op: 'askAi', question: text }];
  const sys = [
    'You are the Zbot real-time AI intent planner. Convert ANY user voice/text request into a JSON array of executable operations (output ONLY a JSON array, no prose).',
    'Operations:',
    '- Reading & layout: {"op":"fontSize","delta":2} or {"op":"fontSize","value":22} | {"op":"font","value":"serif"|"kai"|"sans"|"custom"|"original"} | {"op":"lineHeight","value":1.5|1.8|2.1} | {"op":"readTheme","value":"paper"|"white"|"sepia"|"night"} | {"op":"appearance","value":"light"|"dark"|"system"} | {"op":"eink","on":true|false} | {"op":"leftHand","on":true|false} | {"op":"flow","value":"scrolled"|"paginated"} | {"op":"writing","value":"vertical-rl"|"horizontal"}',
    '  (Warm/sepia eye-protection MUST be {"op":"readTheme","value":"sepia"}, never dark/night. For "switch from A to B", output only target B.)',
    '- Comfort & audio: {"op":"eyeComfort"} | {"op":"eyeRest"} | {"op":"tts","on":true|false} | {"op":"bilingual","on":true|false} | {"op":"autoPace","on":true|false,"speed":"auto"|"slower"|"faster"}',
    '- Navigation & marks: {"op":"turn","delta":1|-1} | {"op":"seek","fraction":0..1} | {"op":"goPage","page":12} | {"op":"goChapter","index":3} | {"op":"voiceMark","kind":"highlight"|"excerpt"|"annotation","query":"phrase","line":2,"paragraph":1,"note":"note"} | {"op":"bookmark"} | {"op":"toc"} | {"op":"closeBook"}',
    '- Library & stacks: {"op":"openBook","query":"title"} | {"op":"openBook","index":1} | {"op":"stackCreate","ordinals":[1,2],"name":"name"} | {"op":"stackRemove","stackIndex":1,"itemIndex":1} | {"op":"stackMerge","a":1,"b":2} | {"op":"stackDissolve","stackIndex":1} | {"op":"findBook","query":"title"} | {"op":"importUrl","url":"https://..."} | {"op":"importBooks"} | {"op":"search","query":"term"}',
    '- Knowledge & cosmos: {"op":"pane","value":"shelf"|"knowledge"|"graph"} | {"op":"createNote","text":"content"} | {"op":"exportVault"} | {"op":"exportWord"} | {"op":"cosmosExplore","mode":"tour"|"next"|"frontier"} | {"op":"cosmosFocus","query":"term"} | {"op":"graphMood","value":"auto"|"dawn"|"day"|"dusk"|"night"} | {"op":"graphTilt","on":true|false} | {"op":"undo"}',
    '- Agent actions: {"op":"phoneUse","goal":"goal"} | {"op":"computerUse","goal":"goal"} | {"op":"deviceTask","goal":"goal"} | {"op":"craftApp","prompt":"app description"} | {"op":"styleUi","prompt":"visual customization"} | {"op":"resetUi"} | {"op":"askAi","question":"open question or summary request"}',
    'Always map the user intent directly to concrete actions; use askAi or styleUi when the request goes beyond fixed reader controls. Never return an empty array.'
  ].join('\n');
  const stateDesc = [
    `View: ${ctx.reading ? 'reading' : ('library:' + (ctx.pane || 'shelf'))}`,
    ctx.bookTitle ? `Current book: ${ctx.bookTitle}` : '',
    ctx.flow ? `Page mode: ${ctx.flow}` : '',
    Array.isArray(ctx.tocLabels) && ctx.tocLabels.length ? `Chapters: ${ctx.tocLabels.slice(0, 20).join(' | ')}` : ''
  ].filter(Boolean).join('\n');
  try {
    const out = await complete([
      { role: 'system', content: sys },
      { role: 'user', content: `${stateDesc}\nUser request: ${text}` }
    ], aiOverride || undefined);
    const m = String(out || '').match(/\[[\s\S]*\]/);
    if (!m) return [{ op: 'askAi', question: text }];
    const parsed = JSON.parse(m[0]);
    const valid = Array.isArray(parsed) ? parsed.filter(a => a && SAFE_OPS.has(a.op)).slice(0, 8) : [];
    return valid.length ? valid : [{ op: 'askAi', question: text }];
  } catch {
    return [{ op: 'askAi', question: text }];
  }
}

export function createCommandController(host) {
  const undoStack = [];
  let wakeOn = false;
  let activeRec = null;
  let wakeRec = null;
  let wakeTimer = null;
  let listening = false;
  let nativeBound = false;
  let manualTyping = false;
  let dictationAnchor = { before: '', after: '', active: false };

  const setBarListening = on => {
    listening = !!on;
    document.getElementById('command-bar')?.classList.toggle('listening', listening);
    document.getElementById('spatial-bar')?.classList.toggle('listening', listening);
    document.getElementById('reader-cmd-bar')?.classList.toggle('listening', listening);
    const mic = document.getElementById('cmd-mic');
    if (mic) mic.setAttribute('aria-pressed', listening ? 'true' : 'false');
  };

  const captureDictationAnchor = () => {
    const inp = document.getElementById('cmd-input');
    if (!inp) {
      dictationAnchor = { before: '', after: '', active: true };
      return;
    }
    const val = String(inp.value || '');
    const s = typeof inp.selectionStart === 'number' ? inp.selectionStart : val.length;
    const e = typeof inp.selectionEnd === 'number' ? inp.selectionEnd : s;
    dictationAnchor = { before: val.slice(0, s), after: val.slice(e), active: true };
    manualTyping = false;
  };

  const applyDictationText = spoken => {
    if (manualTyping || !dictationAnchor.active) return '';
    const inp = document.getElementById('cmd-input');
    const piece = String(spoken || '').trim();
    if (!inp) return piece;
    const combined = dictationAnchor.before + piece + dictationAnchor.after;
    inp.value = combined;
    const caret = (dictationAnchor.before + piece).length;
    try { inp.setSelectionRange(caret, caret); } catch {}
    return combined;
  };

  const syncWakeUi = () => {
    const btn = document.getElementById('cmd-wake');
    if (btn) {
      btn.setAttribute('aria-pressed', wakeOn ? 'true' : 'false');
      btn.textContent = wakeOn ? '唤醒 · 开' : '唤醒';
    }
    document.getElementById('spatial-bar')?.classList.toggle('wake-on', wakeOn);
    document.getElementById('reader-cmd-bar')?.classList.toggle('wake-on', wakeOn);
  };

  const showVoiceError = code => {
    if (code === 'CANCELLED' || code === 'aborted' || manualTyping) return;
    const inp = document.getElementById('cmd-input');
    if (inp) inp.focus();
  };

  const bindNativeVoice = () => {
    const nv = nativeVoice();
    if (!nv || nativeBound || typeof nv.addListener !== 'function') return nv;
    nativeBound = true;
    nv.addListener('state', ev => setBarListening(!!ev?.listening));
    nv.addListener('partial', ev => {
      if (manualTyping || !listening) return;
      if (ev?.text) applyDictationText(ev.text);
    });
    nv.addListener('result', ev => {
      const said = String(ev?.text || '').trim();
      if (!said) return;
      if (ev.wake) {
        const m = said.match(WAKE_RE);
        if (!m) return;
        const rest = (m[1] || '').trim();
        if (rest) run(rest);
        else openBar({ listen: true });
      } else {
        if (manualTyping) return;
        const combined = applyDictationText(said) || said;
        dictationAnchor.active = false;
        const clean = combined.replace(WAKE_RE, '$1').trim() || combined;
        run(clean);
      }
    });
    nv.addListener('error', ev => {
      if (ev?.wake && (ev.code === 'NO_PERMISSION' || ev.code === 'NO_SPEECH_SERVICE')) {
        wakeOn = false;
        try { localStorage.setItem(WAKE_KEY, '0'); } catch {}
        syncWakeUi();
      }
      showVoiceError(ev?.code);
    });
    return nv;
  };

  function stopWake() {
    clearTimeout(wakeTimer);
    if (wakeRec) { try { wakeRec.onend = null; wakeRec.stop(); } catch {} wakeRec = null; }
  }

  function startWakeLoop() {
    if (nativeVoice()) return;
    if (!wakeOn || !SpeechRec || listening || document.hidden) return;
    stopWake();
    try {
      const rec = new SpeechRec();
      rec.lang = 'zh-CN';
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = e => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (!e.results[i].isFinal) continue;
          const said = (e.results[i][0]?.transcript || '').trim();
          const m = said.match(WAKE_RE);
          if (!m) continue;
          const rest = (m[1] || '').trim();
          if (rest) run(rest);
          else openBar({ listen: true });
          break;
        }
      };
      rec.onerror = err => {
        if (err?.error === 'not-allowed' || err?.error === 'service-not-allowed') {
          setWake(false, true);
          showVoiceError(err.error);
        }
      };
      rec.onend = () => {
        wakeRec = null;
        if (wakeOn && !listening && !document.hidden) {
          wakeTimer = setTimeout(startWakeLoop, 450);
        }
      };
      wakeRec = rec;
      rec.start();
    } catch {
      wakeRec = null;
    }
  }

  async function setWake(on, silent = false) {
    const nv = bindNativeVoice();
    if (nv) {
      try {
        const res = await nv.setWake({ on: !!on });
        wakeOn = !!res?.on;
        try { localStorage.setItem(WAKE_KEY, wakeOn ? '1' : '0'); } catch {}
        syncWakeUi();
        if (!wakeOn && on && !silent) showVoiceError(res?.code || 'NO_SPEECH_SERVICE');
        return wakeOn === !!on;
      } catch {
        wakeOn = false;
        syncWakeUi();
        if (on && !silent) showVoiceError('NO_SPEECH_SERVICE');
        return false;
      }
    }
    if (on && !SpeechRec) {
      wakeOn = false;
      syncWakeUi();
      return false;
    }
    wakeOn = !!on;
    try { localStorage.setItem(WAKE_KEY, wakeOn ? '1' : '0'); } catch {}
    syncWakeUi();
    if (wakeOn) startWakeLoop(); else stopWake();
    return true;
  }

  let nativeRecActive = false;

  async function stopListening({ abortOnly = false } = {}) {
    dictationAnchor.active = false;
    const nv = nativeVoice();
    if (nv) {
      if (nativeRecActive) {
        nativeRecActive = false;
        setBarListening(false);
        if (abortOnly) {
          try { await nv.stopRecording(); } catch {}
          return;
        }
        try {
          const rec = await nv.stopRecording();
          if (rec?.ok && rec.base64) {
            const said = await transcribeAudio(rec.base64, rec.mimeType || 'audio/mp4');
            if (said && !manualTyping) {
              dictationAnchor.active = true;
              const combined = applyDictationText(said) || said;
              dictationAnchor.active = false;
              const clean = combined.replace(WAKE_RE, '$1').trim() || combined;
              run(clean);
            }
          }
        } catch {}
        return;
      }
      try { nv.stopListening(); } catch {}
      setBarListening(false);
      return;
    }
    if (activeRec) {
      const r = activeRec;
      activeRec = null;
      try {
        if (abortOnly && typeof r.abort === 'function') r.abort();
        else r.stop();
      } catch {}
    }
    setBarListening(false);
    if (wakeOn) startWakeLoop();
  }

  async function startListening() {
    captureDictationAnchor();
    const nv = bindNativeVoice();
    if (nv) {
      if (listening || nativeRecActive) { await stopListening(); return false; }
      try {
        const res = await nv.startListening();
        if (res?.started) return true;
        if (res?.code === 'NO_SPEECH_SERVICE' && aiConfigured() && typeof nv.startRecording === 'function') {
          const rec = await nv.startRecording();
          if (rec?.started) {
            nativeRecActive = true;
            setBarListening(true);
            return true;
          }
        }
        setBarListening(false);
        showVoiceError(res?.code || 'NO_SPEECH_SERVICE');
        return false;
      } catch {
        setBarListening(false);
        showVoiceError('NO_SPEECH_SERVICE');
        return false;
      }
    }
    if (!SpeechRec) {
      document.getElementById('cmd-input')?.focus();
      return false;
    }
    stopWake();
    if (activeRec) { stopListening(); return false; }
    try {
      const rec = new SpeechRec();
      rec.lang = 'zh-CN';
      rec.continuous = false;
      rec.interimResults = true;
      rec.onstart = () => setBarListening(true);
      rec.onresult = e => {
        if (manualTyping) return;
        let interim = '', fin = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0]?.transcript || '';
          if (e.results[i].isFinal) fin += t; else interim += t;
        }
        const latest = (fin || interim).trim();
        const combined = latest ? applyDictationText(latest) : '';
        if (fin.trim()) {
          const target = (combined || fin).trim();
          const clean = target.replace(WAKE_RE, '$1').trim() || target;
          stopListening();
          run(clean);
        }
      };
      rec.onerror = err => {
        setBarListening(false);
        activeRec = null;
        showVoiceError(err?.error);
        if (wakeOn) startWakeLoop();
      };
      rec.onend = () => {
        activeRec = null;
        setBarListening(false);
        if (wakeOn) startWakeLoop();
      };
      activeRec = rec;
      rec.start();
      return true;
    } catch {
      setBarListening(false);
      return false;
    }
  }

  function openBar({ listen = false, prefill = '' } = {}) {
    const mask = document.getElementById('command-mask');
    const input = document.getElementById('cmd-input');
    if (!mask || !input) return;
    const wasOpen = !mask.classList.contains('hidden');
    host.closeMenus?.();
    mask.classList.remove('hidden');
    if (prefill) input.value = prefill;
    else if (!wasOpen && !listen) input.value = '';
    manualTyping = false;
    syncWakeUi();
    requestAnimationFrame(() => {
      if (document.activeElement !== input) input.focus({ preventScroll: true });
    });
  }

  function closeBar(refocus = false) {
    const mask = document.getElementById('command-mask');
    if (!mask || mask.classList.contains('hidden')) return false;
    stopListening({ abortOnly: true });
    mask.classList.add('hidden');
    if (refocus) document.getElementById('spatial-bar')?.focus();
    return true;
  }

  async function undoLast() {
    const fn = undoStack.pop();
    if (!fn) return false;
    await fn();
    return true;
  }

  async function run(raw) {
    const text = String(raw || '').trim();
    if (!text) return { ok: false, count: 0 };
    const ctx = host.context();
    const clauses = splitClauses(text);
    const parsedByClause = clauses.map(c => parseSingleClause(c, ctx));
    const hasUnparsedClause = clauses.length > 0 && parsedByClause.some(arr => arr.length === 0);
    let ops = hasUnparsedClause ? [] : parseNaturalCommands(text, ctx);
    const aiOverride = host.getAiOverride?.() || null;
    if (!ops.length) {
      if (aiConfigured() || aiOverride) {
        ops = await aiFallbackPlan(text, ctx, aiOverride);
      } else {
        ops = parseNaturalCommands(text, ctx);
        if (!ops.length) ops = [{ op: 'askAi', question: text }];
      }
    }
    if (!ops.length) return { ok: false, count: 0 };
    if (ops.length === 1 && ops[0].op === 'undo') {
      closeBar(false);
      const ok = await undoLast();
      return { ok, count: ok ? 1 : 0, ops };
    }

    document.getElementById('cmd-input')?.blur();
    closeBar(false);

    const snap = host.snapshot();
    const notes = [];
    let undoable = false;
    for (const a of ops) {
      if (a.op === 'wake') {
        const ok = await setWake(a.on);
        if (ok) notes.push(a.on ? 'wake-on' : 'wake-off');
        continue;
      }
      const res = await host.exec(a);
      if (res?.label) notes.push(res.label);
      if (res?.undoable) undoable = true;
    }
    if (undoable) {
      undoStack.push(() => host.restore(snap));
      if (undoStack.length > 16) undoStack.shift();
    }
    return { ok: notes.length > 0 || ops.length > 0, count: notes.length || ops.length, ops, labels: notes };
  }

  bindNativeVoice();
  const mask = document.getElementById('command-mask');
  const form = document.getElementById('command-form');
  const input = document.getElementById('cmd-input');
  if (input) {
    const cancelSpeechForTyping = () => {
      if (listening || activeRec || nativeRecActive) {
        manualTyping = true;
        stopListening({ abortOnly: true });
      }
    };
    input.addEventListener('pointerdown', cancelSpeechForTyping);
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== 'Escape') cancelSpeechForTyping();
    });
    input.addEventListener('beforeinput', cancelSpeechForTyping);
    input.addEventListener('compositionstart', cancelSpeechForTyping);
  }
  mask?.addEventListener('click', e => { if (e.target === mask) closeBar(true); });
  form?.addEventListener('submit', e => { e.preventDefault(); run(input?.value || ''); });
  document.getElementById('cmd-mic')?.addEventListener('click', () => {
    if (listening) stopListening(); else startListening();
  });
  document.getElementById('cmd-wake')?.addEventListener('click', async () => {
    await setWake(!wakeOn);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopWake();
    else if (wakeOn) startWakeLoop();
  });

  try {
    if (localStorage.getItem(WAKE_KEY) === '1') localStorage.removeItem(WAKE_KEY);
  } catch {}

  return { openBar, closeBar, run, undoLast, startListening, stopListening, setWake, isOpen: () => !mask?.classList.contains('hidden') };
}
