
import { getLang, t } from './i18n.js';
import { allModelOptions, getDefaultBinding } from './accounts.js';
import { deletePluginBundle, savePluginBundle } from './agent-surface.js';

const BOTS_KEY = 'zone-bots-v3';
const GROUPS_KEY = 'zone-groups-v1';
const ACTIVE_KEY = 'zone-active-bot-id';
const PRIMARY_KEY = 'zone-primary-bot-id';
const PLUGINS_KEY = 'zone-skill-plugins-v4';
const AUTO_KEY = 'zone-automations-v2';
const THEME_PLUG_KEY = 'zone-theme-plugin-v1';

const DEFAULT_BOTS = [];

const DEFAULT_AUTOMATIONS = [];

const BUILTIN_AGENT_CAPABILITIES = new Set(['phone-use', 'computer-use', 'mcp-bridge']);

const DEFAULT_PLUGINS = [];

const THEME_PLUGINS = [
  { id: 'apple-light', name: '纯净瓷白', bg: '#ffffff', accent: '#111111', css: '' },
  { id: 'warm-linen', name: '暖白亚麻', bg: '#f7f4ee', accent: '#9a5b2f', css: ':root{--app-bg:#f7f4ee;--app-elev:#fffdf9;--app-accent:#9a5b2f}' },
  { id: 'mist-sage', name: '雾绿工作室', bg: '#eef3ef', accent: '#2e7d52', css: ':root{--app-bg:#eef3ef;--app-elev:#f9fcf9;--app-accent:#2e7d52}' },
  { id: 'slate-pro', name: '冷灰工坊', bg: '#f2f3f5', accent: '#2563eb', css: ':root{--app-bg:#f2f3f5;--app-elev:#ffffff;--app-accent:#2563eb}' }
];

const SHAPES = [
  { id: 'sprite',        family: 'buddy', label: '薰衣草绒灵', flatLabel: '绒灵轮廓', nativeAccent: '#969CE4', flatAccent: '#6366F1', isDark: false, chromatic: true,  chromaticBaseId: 'sprite',        chromaticBaseHex: '#969CE4', flatPath: 'M50 14 C67 14 75 26 77 44 C84 48 89 56 87 63 C85 68 79 67 76 64 C76 74 75 83 66 85 C59 86 54 83 50 82 C46 83 41 86 34 85 C25 83 24 74 24 64 C21 67 15 68 13 63 C11 56 16 48 23 44 C25 26 33 14 50 14 Z' },
  { id: 'moss',          family: 'buddy', label: '苔绿小绒灵', flatLabel: '圆角方壳', nativeAccent: '#5D7556', flatAccent: '#10B981', isDark: false, chromatic: true,  chromaticBaseId: 'moss',          chromaticBaseHex: '#5D7556', flatPath: 'M27 14 H73 A15 15 0 0 1 88 29 V71 A15 15 0 0 1 73 86 H27 A15 15 0 0 1 12 71 V29 A15 15 0 0 1 27 14 Z' },
  { id: 'buddy',         family: 'buddy', label: '焦糖小绒灵', flatLabel: '有机鹅卵石', nativeAccent: '#CE8E5E', flatAccent: '#F97316', isDark: false, chromatic: true,  chromaticBaseId: 'buddy',         chromaticBaseHex: '#CE8E5E', flatPath: 'M53 15 C74 15 87 30 86 51 C85 71 69 85 48 85 C26 85 13 70 14 49 C15 28 32 15 53 15 Z' },
  { id: 'sage-spirit',   family: 'buddy', label: '燕麦奶绒灵', flatLabel: '软豆胶囊',   nativeAccent: '#E8DEC9', flatAccent: '#06B6D4', isDark: false, chromatic: false, chromaticBaseId: 'sprite',        chromaticBaseHex: '#969CE4', flatPath: 'M28 26 H72 A24 24 0 0 1 72 74 H28 A24 24 0 0 1 28 26 Z' },
  { id: 'soot',          family: 'soot',  label: '曜墨煤球',   flatLabel: '黑曜方匣', nativeAccent: '#1D2029', flatAccent: '#272B38', isDark: true,  chromatic: false, chromaticBaseId: 'acorn',         chromaticBaseHex: '#DE7D90', flatPath: 'M26 13 H74 A15 15 0 0 1 89 28 V72 A15 15 0 0 1 74 87 H26 A15 15 0 0 1 11 72 V28 A15 15 0 0 1 26 13 Z' },
  { id: 'acorn',         family: 'soot',  label: '樱莓煤球',   flatLabel: '圆润团子',   nativeAccent: '#DE7D90', flatAccent: '#F43F5E', isDark: false, chromatic: true,  chromaticBaseId: 'acorn',         chromaticBaseHex: '#DE7D90', flatPath: 'M50 13 A37 37 0 1 0 50 87 A37 37 0 1 0 50 13 Z' },
  { id: 'cobalt-pebble', family: 'soot',  label: '釉蓝煤球',   flatLabel: '六角棱镜',   nativeAccent: '#3C68CE', flatAccent: '#3B82F6', isDark: false, chromatic: true,  chromaticBaseId: 'cobalt-pebble', chromaticBaseHex: '#3C68CE', flatPath: 'M44 13 C48 10.5 52 10.5 56 13 L81 27.5 C85 30 87 34 87 38.5 V61.5 C87 66 85 70 81 72.5 L56 87 C52 89.5 48 89.5 44 87 L19 72.5 C15 70 13 66 13 61.5 V38.5 C13 34 15 30 19 27.5 Z' },
  { id: 'pebble',        family: 'soot',  label: '抹茶煤球',   flatLabel: '饭团三角',   nativeAccent: '#698D67', flatAccent: '#22C55E', isDark: false, chromatic: true,  chromaticBaseId: 'pebble',        chromaticBaseHex: '#698D67', flatPath: 'M42 17 C46 10 54 10 58 17 L85 67 C90 76 84 85 74 85 H26 C16 85 10 76 15 67 Z' },
  { id: 'butter-cloud',  family: 'cloud', label: '奶油绒云',   flatLabel: '三瓣云朵',   nativeAccent: '#F2CE74', flatAccent: '#8B5CF6', isDark: false, chromatic: true,  chromaticBaseId: 'butter-cloud',  chromaticBaseHex: '#F2CE74', flatPath: 'M27 74 C15 74 10 64 13 53 C15 45 22 40 29 39 C33 24 46 19 58 23 C66 26 71 33 73 40 C83 41 89 50 87 61 C85 69 77 74 68 74 Z' },
  { id: 'owl',           family: 'cloud', label: '晴空绒云',   flatLabel: '五角星芒',   nativeAccent: '#82B3E4', flatAccent: '#0EA5E9', isDark: false, chromatic: true,  chromaticBaseId: 'owl',           chromaticBaseHex: '#82B3E4', flatPath: 'M43 15 C47 11 53 11 57 15 L82 36 C86 40 87 45 86 50 L80 76 C78 82 73 86 67 86 H33 C27 86 22 82 20 76 L14 50 C13 45 14 40 18 36 Z' },
  { id: 'terra-cloud',   family: 'cloud', label: '珊瑚绒云',   flatLabel: '四叶幸运',   nativeAccent: '#EE7B5A', flatAccent: '#EE7B5A', isDark: false, chromatic: true,  chromaticBaseId: 'terra-cloud',   chromaticBaseHex: '#EE7B5A', flatPath: 'M50 24 C56 12 76 14 78 30 C90 36 88 58 74 64 C74 80 54 88 44 76 C30 86 14 72 20 56 C10 46 16 26 32 24 C36 14 46 16 50 24 Z' },
  { id: 'fox',           family: 'cloud', label: '芋泥绒云',   flatLabel: '柔和菱形',   nativeAccent: '#BC9FD9', flatAccent: '#EC4899', isDark: false, chromatic: true,  chromaticBaseId: 'fox',           chromaticBaseHex: '#BC9FD9', flatPath: 'M44 14 C48 10 52 10 56 14 L86 44 C90 48 90 52 86 56 L56 86 C52 90 48 90 44 86 L14 56 C10 52 10 48 14 44 Z' }
];

export const ALL_SHAPES = SHAPES;

export const EYE_STYLES = [
  { id: 'default',   label: '标准' },
  { id: 'happy-arc', label: '微笑' },
  { id: 'calm-line', label: '横杠' },
  { id: 'felt-dot',  label: '圆瞳' },
  { id: 'tilt-pill', label: '斜倾' },
  { id: 'soot-eyes', label: '亮环' }
];

const PLUSH_EYE_ANCHORS = {
  buddy: { cx1: 38.2, cx2: 61.4, cy: 41.2, rx: 5.5, ry: 6.5 },
  soot:  { cx1: 37.7, cx2: 62.3, cy: 47.4, rx: 10.6, ry: 10.6 },
  cloud: { cx1: 40.3, cx2: 59.5, cy: 58.0, rx: 5.2, ry: 5.8 }
};

const LEGACY_SHAPE_MAP = {
  onigiri: 'soot', cube: 'soot', zbot: 'soot', visor: 'soot', neko: 'soot', monolith: 'soot',
  heart: 'sprite', rover: 'sprite', bunny: 'sprite',
  orb: 'soot', eve: 'soot', studio: 'soot', halo: 'soot',
  bean: 'pebble', pocket: 'pebble', mochi: 'pebble', shield: 'pebble',
  house: 'acorn', capsule: 'acorn',
  cloud: 'terra-cloud', dome: 'terra-cloud',
  bloom: 'moss', frog: 'moss', clover: 'moss',
  splash: 'butter-cloud', antenna: 'butter-cloud', sprout: 'sage-spirit', drop: 'cobalt-pebble',
  hex: 'owl', cozmo: 'owl', prism: 'owl', star: 'fox', lynx: 'fox', bear: 'buddy'
};

const ACCENTS = [
  '#1D2029', '#6366F1', '#10B981', '#CE8E5E', '#06B6D4', '#F43F5E',
  '#3B82F6', '#22C55E', '#8B5CF6', '#0EA5E9', '#EE7B5A', '#BC9FD9',
  '#E85D75', '#F97316', '#969CE4', '#38A87D', '#2997A8', '#5263D8',
  '#7C52D8', '#EC4899', '#8C5E3C', '#586370', '#5D7556', '#F4A6B8'
];

const BANNED_2D_COLORS = new Set(['#e8dec9', '#f2ce74', '#e6b800']);

export function listBots() {
  try {
    const saved = JSON.parse(localStorage.getItem(BOTS_KEY) || 'null');
    if (Array.isArray(saved)) return saved;
  } catch {}
  return DEFAULT_BOTS.map(b => ({ ...b }));
}

function saveBots(list) {
  try { localStorage.setItem(BOTS_KEY, JSON.stringify(list)); } catch {}
  syncToAndroidWidget(list);
}

export function upsertImportedBots(items = []) {
  const incoming = Array.isArray(items) ? items : [];
  if (!incoming.length) return { created: [], updated: [], all: listBots() };
  const list = listBots();
  const created = [];
  const updated = [];
  const now = Date.now();
  for (let i = 0; i < incoming.length; i++) {
    const raw = incoming[i];
    const name = String(raw?.name || '').trim().slice(0, 32);
    if (!name) continue;
    const importKey = String(raw?.importKey || '').trim();
    const existIdx = list.findIndex(b => (
      (importKey && b.importKey && b.importKey === importKey) ||
      String(b.name || '').trim().toLowerCase() === name.toLowerCase()
    ));
    if (existIdx >= 0) {
      const prev = list[existIdx];
      const mergedPlugins = Array.from(new Set([...(Array.isArray(prev.plugins) ? prev.plugins : ['mcp-bridge']), ...(Array.isArray(raw.plugins) ? raw.plugins : [])]));
      const nextBot = {
        ...prev,
        name,
        role: String(raw.role || prev.role || '').slice(0, 36),
        rules: String(raw.rules || prev.rules || ''),
        ...(raw.ai ? { ai: { accountId: String(raw.ai.accountId), model: String(raw.ai.model) } } : {}),
        ...(importKey ? { importKey } : {}),
        ...(raw.importSource ? { importSource: String(raw.importSource) } : {}),
        plugins: mergedPlugins,
        updatedAt: now + i
      };
      list[existIdx] = nextBot;
      updated.push(nextBot);
    } else {
      const id = `bot-${(now + i).toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const nextBot = {
        id,
        name,
        role: String(raw.role || '').slice(0, 36),
        rules: String(raw.rules || ''),
        shape: raw.shape || SHAPES[i % SHAPES.length].id,
        accent: raw.accent || SHAPES[i % SHAPES.length].nativeAccent,
        styleMode: raw.styleMode === 'flat' ? 'flat' : 'plush',
        ...(raw.styleMode === 'flat' ? { flatDesign: raw.flatDesign || EYE_STYLES[i % EYE_STYLES.length].id, eyeStyle: raw.flatDesign || EYE_STYLES[i % EYE_STYLES.length].id } : {}),
        ai: raw.ai ? { accountId: String(raw.ai.accountId), model: String(raw.ai.model) } : null,
        plugins: Array.from(new Set(['mcp-bridge', ...(Array.isArray(raw.plugins) ? raw.plugins : [])])),
        notify: true,
        ...(importKey ? { importKey } : {}),
        ...(raw.importSource ? { importSource: String(raw.importSource) } : {}),
        createdAt: now + i,
        updatedAt: now + i
      };
      list.push(nextBot);
      created.push(nextBot);
    }
  }
  saveBots(list);
  const firstHit = created[0] || updated[0] || list[0];
  if (firstHit) {
    if (!getPrimaryBot()) setPrimaryBot(firstHit.id);
    setActiveBot(firstHit.id);
  }
  return { created, updated, all: list };
}

export function upsertImportedAutomations(items = []) {
  const incoming = Array.isArray(items) ? items : [];
  if (!incoming.length) return { added: 0, updated: 0, all: listAutomations() };
  const list = listAutomations();
  let added = 0;
  let updated = 0;
  const now = Date.now();
  for (let i = 0; i < incoming.length; i++) {
    const raw = incoming[i];
    const name = String(raw?.name || '').trim();
    const prompt = String(raw?.prompt || '').trim();
    if (!name || !prompt) continue;
    const key = String(raw.importKey || '').trim();
    const idx = list.findIndex(a => (
      (key && a.importKey && a.importKey === key) ||
      (String(a.name || '').trim() === name && String(a.botId || '') === String(raw.botId || ''))
    ));
    const entry = {
      id: idx >= 0 ? list[idx].id : `auto-${(now + i).toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      schedule: String(raw.schedule || '每天 08:00').trim(),
      prompt,
      enabled: raw.enabled !== false,
      ...(raw.botId ? { botId: String(raw.botId) } : {}),
      ...(raw.botName ? { botName: String(raw.botName) } : {}),
      ...(raw.timezone ? { timezone: String(raw.timezone) } : {}),
      ...(key ? { importKey: key } : {})
    };
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...entry };
      updated++;
    } else {
      list.push(entry);
      added++;
    }
  }
  saveAutomations(list);
  return { added, updated, all: list };
}

export function updateBotNotify(botId, enabled) {
  const list = listBots();
  const idx = list.findIndex(b => b.id === botId);
  if (idx < 0) return true;
  list[idx] = { ...list[idx], notify: !!enabled };
  saveBots(list);
  return !!enabled;
}

export function renameBotById(botId, newName) {
  const clean = String(newName || '').trim().slice(0, 32);
  if (!clean) return null;
  const list = listBots();
  const idx = list.findIndex(b => b.id === botId);
  if (idx < 0) return null;
  list[idx] = { ...list[idx], name: clean, updatedAt: Date.now() };
  saveBots(list);
  return list[idx];
}

export function updateBotAi(botId, aiBinding) {
  const list = listBots();
  const idx = list.findIndex(b => b.id === botId);
  if (idx < 0) return null;
  list[idx] = {
    ...list[idx],
    ai: aiBinding && aiBinding.accountId && aiBinding.model
      ? { accountId: String(aiBinding.accountId), model: String(aiBinding.model) }
      : null,
    updatedAt: Date.now()
  };
  saveBots(list);
  return list[idx];
}

export function deleteBotById(botId) {
  const list = listBots();
  if (!list.length) return false;
  const next = list.filter(b => b.id !== botId);
  saveBots(next);
  try {
    const d = JSON.parse(localStorage.getItem('zone-sync-deleted-v1') || '{}');
    const arr = Array.isArray(d.bots) ? d.bots : [];
    if (!arr.includes(botId)) arr.push(String(botId));
    d.bots = arr.slice(-80);
    localStorage.setItem('zone-sync-deleted-v1', JSON.stringify(d));
  } catch {}
  if (getActiveBot()?.id === botId || !next.length) {
    if (next.length) setActiveBot(next[0].id);
    else {
      try { localStorage.removeItem(ACTIVE_KEY); localStorage.removeItem(PRIMARY_KEY); } catch {}
    }
  }
  return true;
}

export function listGroups() {
  try {
    const saved = JSON.parse(localStorage.getItem(GROUPS_KEY) || 'null');
    if (Array.isArray(saved)) return saved;
  } catch {}
  return [];
}

function saveGroups(list) {
  try { localStorage.setItem(GROUPS_KEY, JSON.stringify(list)); } catch {}
}

export function createGroup({ name = '', memberIds = [] } = {}) {
  const bots = listBots();
  const cleanIds = Array.from(new Set(memberIds)).filter(id => bots.some(b => b.id === id));
  if (!cleanIds.length && bots.length) cleanIds.push(bots[0].id);
  const autoName = cleanIds.map(id => bots.find(b => b.id === id)?.name).filter(Boolean).slice(0, 3).join('、') || 'Bot 群聊';
  const group = {
    id: `grp-${Date.now().toString(36)}`,
    name: String(name || '').trim() || autoName,
    memberIds: cleanIds,
    createdAt: Date.now()
  };
  const next = [group, ...listGroups()];
  saveGroups(next);
  return group;
}

export function updateGroup(id, patch = {}) {
  const list = listGroups();
  const idx = list.findIndex(g => g.id === id);
  if (idx < 0) return null;
  list[idx] = { ...list[idx], ...patch };
  saveGroups(list);
  return list[idx];
}

export function deleteGroup(id) {
  const next = listGroups().filter(g => g.id !== id);
  saveGroups(next);
  return next;
}

export function renderGroupAvatarHtml(memberIds = []) {
  const bots = listBots();
  const members = (memberIds || []).map(id => bots.find(b => b.id === id)).filter(Boolean).slice(0, 4);
  if (!members.length && bots[0]) members.push(bots[0]);
  return `<div class="grp-av-grid grp-av-n${Math.min(4, members.length)}">${members.map(b => renderBotSvg(b.shape, b.accent, b.id)).join('')}</div>`;
}

export function listAutomations() {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTO_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch {}
  return DEFAULT_AUTOMATIONS.map(a => ({ ...a }));
}

function saveAutomations(list) {
  try { localStorage.setItem(AUTO_KEY, JSON.stringify(list)); } catch {}
}

export function listPlugins() {
  try {
    const saved = JSON.parse(localStorage.getItem(PLUGINS_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) {
      const filtered = saved.filter(p => p && p.id && !BUILTIN_AGENT_CAPABILITIES.has(p.id));
      const merged = filtered.map(p => {
        const def = DEFAULT_PLUGINS.find(d => d.id === p.id);
        return def ? { ...p, ...def, enabled: p.enabled !== undefined ? !!p.enabled : def.enabled } : p;
      });
      for (const def of DEFAULT_PLUGINS) {
        if (!merged.some(p => p.id === def.id)) merged.push({ ...def });
      }
      return merged;
    }
  } catch {}
  return DEFAULT_PLUGINS.map(p => ({ ...p }));
}

export function savePlugins(list) {
  const clean = (Array.isArray(list) ? list : []).filter(p => p && p.id && !BUILTIN_AGENT_CAPABILITIES.has(p.id));
  try { localStorage.setItem(PLUGINS_KEY, JSON.stringify(clean)); } catch {}
}

export function isPluginEnabled(id) {
  if (BUILTIN_AGENT_CAPABILITIES.has(id)) return true;
  const hit = listPlugins().find(p => p.id === id);
  return hit ? !!hit.enabled : true;
}

export function getBotPlugins(botId) {
  const bot = listBots().find(b => b.id === botId);
  const raw = Array.isArray(bot?.plugins) ? bot.plugins : [];
  return raw.filter(pid => !BUILTIN_AGENT_CAPABILITIES.has(pid) && isPluginEnabled(pid));
}

export function isPluginMountedOnBot(botId, pluginId) {
  if (BUILTIN_AGENT_CAPABILITIES.has(pluginId)) return true;
  return isPluginEnabled(pluginId) && getBotPlugins(botId).includes(pluginId);
}

export function toggleBotPlugin(botId, pluginId, forceVal) {
  const list = listBots();
  const idx = list.findIndex(b => b.id === botId);
  if (idx < 0) return false;
  const cur = Array.isArray(list[idx].plugins) ? [...list[idx].plugins] : ['mcp-bridge'];
  const exists = cur.includes(pluginId);
  const nextOn = typeof forceVal === 'boolean' ? forceVal : !exists;
  const nextIds = nextOn ? (exists ? cur : [...cur, pluginId]) : cur.filter(x => x !== pluginId);
  list[idx] = { ...list[idx], plugins: nextIds };
  saveBots(list);
  return nextOn;
}

export function setBotPlugins(botId, pluginIds) {
  const list = listBots();
  const idx = list.findIndex(b => b.id === botId);
  if (idx < 0) return [];
  const nextIds = Array.from(new Set(Array.isArray(pluginIds) ? pluginIds : []));
  list[idx] = { ...list[idx], plugins: nextIds };
  saveBots(list);
  return nextIds;
}

export function getActiveThemePlugin() {
  try { return localStorage.getItem(THEME_PLUG_KEY) || 'apple-light'; } catch { return 'apple-light'; }
}

export function applyThemePlugin(id) {
  const hit = THEME_PLUGINS.find(t => t.id === id) || THEME_PLUGINS[0];
  try { localStorage.setItem(THEME_PLUG_KEY, hit.id); } catch {}
  let tag = document.getElementById('zone-theme-plugin-style');
  if (!hit.css) { tag?.remove(); return hit; }
  if (!tag) {
    tag = document.createElement('style');
    tag.id = 'zone-theme-plugin-style';
    document.head.appendChild(tag);
  }
  tag.textContent = hit.css;
  return hit;
}

export function getPrimaryBot() {
  const list = listBots();
  if (!list.length) return null;
  const id = (() => { try { return localStorage.getItem(PRIMARY_KEY) || ''; } catch { return ''; } })();
  return list.find(b => b.id === id) || list[0] || null;
}

export function setPrimaryBot(id) {
  const list = listBots();
  const bot = list.find(b => b.id === id) || list[0] || null;
  try {
    if (bot?.id) localStorage.setItem(PRIMARY_KEY, bot.id);
    else localStorage.removeItem(PRIMARY_KEY);
  } catch {}
  return bot;
}

export function getActiveBot() {
  const list = listBots();
  if (!list.length) return null;
  const id = (() => { try { return localStorage.getItem(ACTIVE_KEY) || ''; } catch { return ''; } })();
  return list.find(b => b.id === id) || list[0] || null;
}

export function setActiveBot(id) {
  const list = listBots();
  if (!list.length) {
    try { localStorage.removeItem(ACTIVE_KEY); } catch {}
    syncToAndroidWidget([], 0);
    return null;
  }
  const idx = Math.max(0, list.findIndex(b => b.id === id));
  const bot = list[idx] || list[0];
  try { localStorage.setItem(ACTIVE_KEY, bot.id); } catch {}
  syncToAndroidWidget(list, idx);
  return bot;
}

export function syncToAndroidWidget(list = listBots(), activeIndex = -1) {
  const p = window?.Capacitor?.Plugins?.ZoneShortcut;
  if (!p?.syncWidgetBots) return;
  const activeId = getActiveBot()?.id || '';
  const idx = activeIndex >= 0 ? activeIndex : Math.max(0, list.findIndex(b => b.id === activeId));
  const slim = list.map(b => ({ id: b.id, name: b.name, role: b.role, shape: b.shape, accent: b.accent }));
  p.syncWidgetBots({ botsJson: JSON.stringify(slim), activeIndex: idx }).catch(() => {});
}

function animTimingFor(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const floatDur = (4.4 + ((h % 25) / 10)).toFixed(2);
  const floatDel = (((h >>> 5) % 58) / 10).toFixed(2);
  const eyeDur = (4.6 + (((h >>> 11) % 34) / 10)).toFixed(2);
  const eyeDel = (((h >>> 17) % 66) / 10).toFixed(2);
  return `--float-dur:${floatDur}s;--float-del:-${floatDel}s;--eye-dur:${eyeDur}s;--eye-del:-${eyeDel}s`;
}

const COALESCE_DROPS = [
  { sx: '24px', sy: '-22px', r: 7.4, del: '0s' },
  { sx: '18px', sy: '34px', r: 5.2, del: '.04s' },
  { sx: '-30px', sy: '-14px', r: 6.8, del: '.02s' },
  { sx: '-24px', sy: '26px', r: 5.8, del: '.06s' },
  { sx: '34px', sy: '6px', r: 4.8, del: '.08s' }
];

function hexLuminance(hex) {
  const m = String(hex || '').trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000;
}

function hexToHsl(hex) {
  const m = String(hex || '').trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return { h: 0, s: 0, l: 0.2 };
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (mx === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h, s, l };
}

function resolvePlushBaseAndTint(spec, accent, forceNative = false) {
  if (forceNative) return { imgId: spec.id, tint: '' };
  const cur = String(accent || '').trim().toLowerCase();
  const nat = String(spec.nativeAccent || '').trim().toLowerCase();
  if (!cur || cur === nat) return { imgId: spec.id, tint: '' };

  const exactSibling = SHAPES.find(s => s.family === spec.family && String(s.nativeAccent).toLowerCase() === cur);
  if (exactSibling) return { imgId: exactSibling.id, tint: '' };

  const a = hexToHsl(cur);
  if (a.l < 0.22 && a.s < 0.28) {
    if (spec.family === 'soot') return { imgId: 'soot', tint: '' };
    return { imgId: spec.chromaticBaseId || spec.id, tint: 'saturate(0.16) brightness(0.44) contrast(1.10)' };
  }

  const baseId = spec.chromatic ? spec.id : (spec.chromaticBaseId || spec.id);
  const baseHex = spec.chromatic ? spec.nativeAccent : (spec.chromaticBaseHex || spec.nativeAccent);
  const n = hexToHsl(baseHex);

  if (a.s < 0.14) {
    const briGray = Math.max(0.72, Math.min(1.22, a.l / Math.max(0.25, n.l)));
    return { imgId: baseId, tint: `saturate(0.14) brightness(${briGray.toFixed(2)})` };
  }
  let dh = Math.round(a.h - n.h);
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const sat = Math.max(0.68, Math.min(1.62, a.s / Math.max(0.22, n.s)));
  const bri = Math.max(0.78, Math.min(1.18, a.l / Math.max(0.28, n.l)));
  return { imgId: baseId, tint: `hue-rotate(${dh}deg) saturate(${sat.toFixed(2)}) brightness(${bri.toFixed(2)})` };
}

const EYE_ANCHORS_3D = {
  soot: { cx1: 35.95, cx2: 64.55, cy: 47.78 },
  buddy: { cx1: 38.29, cx2: 61.96, cy: 40.71 },
  cloud: { cx1: 39.02, cx2: 61.48, cy: 58.99 }
};

export const FLAT_DESIGNS = EYE_STYLES;

function flatDesignFor(bot, opts) {
  const raw = opts.eyeStyle || opts.flatDesign || bot?.eyeStyle || bot?.flatDesign || 'default';
  if (raw === 'capsule') return 'default';
  if (raw === 'square') return 'soot-eyes';
  return EYE_STYLES.some(d => d.id === raw) ? raw : 'default';
}

function renderFlatEyesMarkup(eyeId, cy, stroke) {
  const yTop = (cy - 7.5).toFixed(1);
  const yMid = cy.toFixed(1);
  if (eyeId === 'happy-arc') {
    const yArc = (cy + 2.2).toFixed(1);
    const yPeak = (cy - 5.2).toFixed(1);
    return `<path d="M35.2 ${yArc} Q40.4 ${yPeak} 45.6 ${yArc}" fill="none" stroke="${stroke}" stroke-width="2.8" stroke-linecap="round"/><path d="M54.4 ${yArc} Q59.6 ${yPeak} 64.8 ${yArc}" fill="none" stroke="${stroke}" stroke-width="2.8" stroke-linecap="round"/>`;
  }
  if (eyeId === 'calm-line') {
    return `<line x1="35.2" y1="${yMid}" x2="45.2" y2="${yMid}" stroke="${stroke}" stroke-width="2.8" stroke-linecap="round"/><line x1="54.8" y1="${yMid}" x2="64.8" y2="${yMid}" stroke="${stroke}" stroke-width="2.8" stroke-linecap="round"/>`;
  }
  if (eyeId === 'felt-dot') {
    return `<circle cx="40.4" cy="${yMid}" r="4.8" fill="none" stroke="${stroke}" stroke-width="2.7"/><circle cx="59.6" cy="${yMid}" r="4.8" fill="none" stroke="${stroke}" stroke-width="2.7"/>`;
  }
  if (eyeId === 'tilt-pill') {
    return `<rect x="36.8" y="${yTop}" width="7.2" height="15" rx="3.6" transform="rotate(-14 40.4 ${yMid})" fill="none" stroke="${stroke}" stroke-width="2.7"/><rect x="56" y="${yTop}" width="7.2" height="15" rx="3.6" transform="rotate(14 59.6 ${yMid})" fill="none" stroke="${stroke}" stroke-width="2.7"/>`;
  }
  if (eyeId === 'soot-eyes') {
    const ySq = (cy - 5.8).toFixed(1);
    return `<rect x="35.2" y="${ySq}" width="10.4" height="11.6" rx="3.2" fill="none" stroke="${stroke}" stroke-width="2.7"/><rect x="54.4" y="${ySq}" width="10.4" height="11.6" rx="3.2" fill="none" stroke="${stroke}" stroke-width="2.7"/>`;
  }
  return `<rect x="36.8" y="${yTop}" width="7.2" height="15.2" rx="3.6" fill="none" stroke="${stroke}" stroke-width="2.8"/><rect x="56" y="${yTop}" width="7.2" height="15.2" rx="3.6" fill="none" stroke="${stroke}" stroke-width="2.8"/>`;
}

function renderFlatSvg(spec, color, eyeId) {
  const cy = spec.family === 'cloud' ? 54 : (spec.family === 'buddy' ? 44.5 : 47.5);
  const stroke = hexLuminance(color) > 215 ? '#1D2029' : '#FFFFFF';
  const yArc = (cy + 2.2).toFixed(1);
  const yPeak = (cy - 5.2).toFixed(1);
  return `<svg class="zb-svg" viewBox="0 0 100 100" aria-hidden="true">
    <path class="zb-shell" d="${spec.flatPath}" fill="currentColor"/>
    <g class="zb-gaze"><g class="zb-lid" style="transform-origin:50px ${cy}px">
      <g class="zb-open">${renderFlatEyesMarkup(eyeId, cy, stroke)}</g>
      <g class="zb-happy"><path d="M35.2 ${yArc} Q40.4 ${yPeak} 45.6 ${yArc}" fill="none" stroke="${stroke}" stroke-width="2.8" stroke-linecap="round"/><path d="M54.4 ${yArc} Q59.6 ${yPeak} 64.8 ${yArc}" fill="none" stroke="${stroke}" stroke-width="2.8" stroke-linecap="round"/></g>
    </g></g>
  </svg>`;
}

export function renderBotSvg(shape = 'soot', accent = '', seed = '', opts = {}) {
  const mapped = LEGACY_SHAPE_MAP[shape] || shape;
  const spec = SHAPES.find(s => s.id === mapped) || SHAPES[0];
  let savedBot = null;
  if (seed && !opts.styleMode) {
    try { savedBot = listBots().find(b => b.id === seed) || null; } catch {}
  }
  const styleMode = opts.styleMode || savedBot?.styleMode || 'plush';
  const avatarState = opts.avatarState || document.documentElement?.dataset?.avatarState || 'idle';
  let color = accent || (styleMode === 'flat' ? spec.flatAccent : spec.nativeAccent) || '#3B82F6';
  if (styleMode === 'flat' && BANNED_2D_COLORS.has(String(color).trim().toLowerCase())) {
    color = spec.flatAccent || '#3B82F6';
  }
  const base = ['bot-glyph', 'zb-av', opts.coalesce ? 'bot-coalescing' : '', opts.static ? 'no-life' : ''];
  const botAttr = seed ? ` data-bot-id="${esc(seed)}"` : '';
  const animVars = seed && !opts.static ? `${animTimingFor(seed)};` : '';

  if (styleMode === 'flat') {
    const design = flatDesignFor(savedBot, opts);
    const isDarkBody = hexLuminance(color) < 52;
    const cls = [...base, 'zb-2d', 'bot-2d-flat'].filter(Boolean).join(' ');
    return `<span class="${cls}"${isDarkBody ? ' data-dark-body="1"' : ''}${botAttr} data-bot-shape="${spec.id}" data-style-mode="flat" data-design="${design}" data-avatar-state="${avatarState}" style="color:${color};${animVars}" aria-hidden="true"><span class="bot-body zb-body">${renderFlatSvg(spec, color, design)}</span></span>`;
  }

  const { imgId, tint } = resolvePlushBaseAndTint(spec, color, !!opts.nativeColor);
  const imgSpec = SHAPES.find(s => s.id === imgId) || spec;
  const a = EYE_ANCHORS_3D[imgSpec.family] || EYE_ANCHORS_3D.buddy;
  const isDarkBody = (imgId === 'soot' && !tint) || hexLuminance(color) < 52;
  const cls = [...base, 'zb-3d', 'bot-3d'].filter(Boolean).join(' ');
  const filterStyle = tint ? `--bot-tint:${tint};` : '';
  return `<span class="${cls}"${isDarkBody ? ' data-dark-body="1"' : ''}${botAttr} data-bot-shape="${spec.id}" data-style-mode="plush" data-avatar-state="${avatarState}" style="color:${color};${filterStyle}${animVars}--ecy:${a.cy}%" aria-hidden="true"><span class="bot-body zb-body"><img class="bot-3d-img zb-fur" src="icons/bots/${imgId}-body.webp" alt="" decoding="sync" draggable="false"/><span class="zb-gaze"><img class="zb-lid zb-eyes-img" src="icons/bots/${imgId}-eyes.webp" alt="" decoding="sync" draggable="false"/></span></span></span>`;
}

const LIFE = new WeakMap();
let lifeTimer = null;
let lastPointer = { x: 0, y: 0, at: 0 };
let activeInputEl = null;
let activeInputTypedAt = 0;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function lifeOf(el) {
  let s = LIFE.get(el);
  if (!s) {
    s = { gx: 0, gy: 0, nextBlink: Date.now() + rnd(900, 3200), nextGaze: Date.now() + rnd(600, 2400), holdUntil: 0, scanDir: 1, state: '' };
    LIFE.set(el, s);
  }
  return s;
}

function setGaze(el, s, gx, gy, { body = true } = {}) {
  s.gx = clamp(gx, -1, 1);
  s.gy = clamp(gy, -1, 1);
  el.style.setProperty('--gx', s.gx.toFixed(3));
  el.style.setProperty('--gy', s.gy.toFixed(3));
  if (body) {
    el.style.setProperty('--bx', (s.gx * 0.55).toFixed(3));
    el.style.setProperty('--by', (s.gy * 0.4).toFixed(3));
  }
}

export function triggerBotBlink(el, doubleBlink = false) {
  if (!el || el.classList.contains('bot-coalescing')) return;
  el.classList.add('zb-blink');
  clearTimeout(el._zbBlink);
  el._zbBlink = setTimeout(() => {
    el.classList.remove('zb-blink');
    if (doubleBlink) {
      el._zbBlink = setTimeout(() => {
        el.classList.add('zb-blink');
        el._zbBlink = setTimeout(() => el.classList.remove('zb-blink'), 120);
      }, 150);
    }
  }, 125);
}

export function triggerBotGaze(el, dx = 0, dy = 0, durationMs = 1500) {
  if (!el || el.classList.contains('no-life')) return;
  const s = lifeOf(el);
  setGaze(el, s, dx / 4.5, dy / 4);
  s.holdUntil = Date.now() + Math.max(300, durationMs);
  s.nextGaze = s.holdUntil;
}

const MOOD_CLASS = { laugh: 'zb-happy-now', hop: 'zb-hop', wink: 'zb-happy-now', curious: 'zb-curious', wiggle: 'zb-hop' };
export function triggerBotMood(el, mood = '') {
  if (!el || el.classList.contains('no-life') || el.classList.contains('bot-coalescing')) return;
  if (mood === 'blink') { triggerBotBlink(el, Math.random() < 0.25); return; }
  const cls = MOOD_CLASS[mood] || 'zb-curious';
  el.classList.remove('zb-happy-now', 'zb-hop', 'zb-curious');
  void el.getBoundingClientRect();
  el.classList.add(cls);
  if (cls === 'zb-happy-now') el.classList.add('zb-hop');
  clearTimeout(el._zbMood);
  el._zbMood = setTimeout(() => el.classList.remove('zb-happy-now', 'zb-hop', 'zb-curious'), 1300);
}

function pointTargetFor(el, tx, ty) {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height * 0.45;
  const scaleX = Math.max(110, Math.min(340, r.width * 3.4));
  const scaleY = Math.max(120, Math.min(380, r.height * 3.8));
  return { gx: clamp((tx - cx) / scaleX, -1, 1), gy: clamp((ty - cy) / scaleY, -0.85, 1) };
}

function pointerTarget(el) {
  if (Date.now() - lastPointer.at > 2600) return null;
  return pointTargetFor(el, lastPointer.x, lastPointer.y);
}

function inputFocusTarget(el) {
  if (!activeInputEl || !activeInputEl.isConnected || document.activeElement !== activeInputEl) return null;
  const ir = activeInputEl.getBoundingClientRect();
  if (!ir.width || !ir.height) return null;
  const len = String(activeInputEl.value || '').length;
  const ratio = clamp(0.14 + (len % 36) / 42, 0.14, 0.88);
  const tx = ir.left + ir.width * ratio;
  const ty = ir.top + ir.height * 0.5;
  return pointTargetFor(el, tx, ty);
}

function stepAvatar(el, now) {
  const s = lifeOf(el);
  const state = el.getAttribute('data-avatar-state') || 'idle';
  if (state !== s.state) {
    s.state = state;
    s.nextGaze = now;
    s.holdUntil = 0;
    if (state === 'brief_success') triggerBotMood(el, 'laugh');
    else if (state === 'thinking') triggerBotMood(el, 'curious');
  }
  const rect = el.getBoundingClientRect();
  const tiny = rect.width < 22;

  if (now >= s.nextBlink) {
    const slow = state === 'thinking' || state === 'focused' || state === 'executing';
    triggerBotBlink(el, Math.random() < 0.18);
    s.nextBlink = now + (slow ? rnd(3400, 6600) : rnd(2200, 5200));
  }
  if (tiny || now < s.holdUntil) return;

  const isPassive = !state || state === 'idle' || state === 'look_at_user' || state === 'attentive' || state === 'listening';
  if (isPassive) {
    const inpT = inputFocusTarget(el);
    if (inpT && (Date.now() - activeInputTypedAt < 4500 || Date.now() - lastPointer.at > 800)) {
      setGaze(el, s, inpT.gx, inpT.gy, { body: true });
      s.nextGaze = now + 180;
      return;
    }
    const pt = pointerTarget(el);
    if (pt) {
      setGaze(el, s, pt.gx, pt.gy, { body: true });
      s.nextGaze = now + 160;
      return;
    }
  }

  if (now < s.nextGaze) return;

  let gx = 0, gy = 0, hold = 1200, body = true;
  switch (state) {
    case 'listening':
      gx = rnd(-0.18, 0.18); gy = 0.62; hold = rnd(650, 1300);
      if (Math.random() < 0.32) triggerBotMood(el, 'curious');
      break;
    case 'thinking': {
      s.scanDir *= -1;
      gx = s.scanDir * rnd(0.32, 0.68); gy = rnd(-0.72, -0.36); hold = rnd(1800, 3000);
      break;
    }
    case 'executing':
    case 'focused':
      gx = s.gx + 0.34 * s.scanDir; gy = rnd(0.08, 0.36); hold = rnd(260, 480); body = true;
      if (Math.abs(gx) > 0.78) { s.scanDir *= -1; gx = clamp(gx, -0.78, 0.78); hold = rnd(420, 760); }
      break;
    case 'speaking':
      gx = s.gx + rnd(0.14, 0.32) * s.scanDir; gy = rnd(-0.04, 0.28); hold = rnd(240, 480); body = false;
      if (Math.abs(gx) > 0.62) { s.scanDir *= -1; gx = clamp(gx, -0.62, 0.62); }
      break;
    case 'look_at_user':
    case 'attentive':
      gx = rnd(-0.1, 0.1); gy = 0.18; hold = rnd(1400, 2400);
      break;
    case 'subtle_concern':
      gx = rnd(-0.52, -0.18); gy = rnd(0.38, 0.64); hold = rnd(1600, 2600);
      break;
    default: {
      const roll = Math.random();
      if (roll < 0.52) { gx = 0; gy = 0; hold = rnd(2000, 4600); }
      else { gx = rnd(-0.85, 0.85); gy = rnd(-0.55, 0.45); hold = rnd(700, 1600); }
    }
  }
  const jump = Math.hypot(gx - s.gx, gy - s.gy);
  const calmState = state === 'thinking' || state === 'executing' || state === 'speaking';
  if (!calmState && jump > 0.85 && Math.random() < 0.35) triggerBotBlink(el);
  setGaze(el, s, gx, gy, { body });
  s.nextGaze = now + hold;
}

export function startBotLifeEngine() {
  if (lifeTimer) return;
  const onPointer = e => {
    lastPointer = { x: e.clientX, y: e.clientY, at: Date.now() };
  };
  const onFocusIn = e => {
    const t = e.target;
    if (t && (t.id === 'zone-chat-input' || t.id === 'cmd-input' || t.id === 'bot-f-name' || t.id === 'bot-f-rules' || t.id === 'zone-bot-search')) {
      activeInputEl = t;
      activeInputTypedAt = Date.now();
      document.querySelectorAll('#chat-head-av .bot-glyph.zb-av, #zone-hero-glyph .bot-glyph.zb-av, .bots-preview .bot-glyph.zb-av').forEach(g => {
        triggerBotMood(g, 'curious');
      });
    }
  };
  const onFocusOut = e => {
    if (e.target === activeInputEl) activeInputEl = null;
  };
  const onInput = e => {
    if (e.target === activeInputEl) activeInputTypedAt = Date.now();
  };
  window.addEventListener('pointerdown', onPointer, { passive: true });
  window.addEventListener('pointermove', onPointer, { passive: true });
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('input', onInput, true);
  const reduce = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  lifeTimer = setInterval(() => {
    if (document.hidden) return;
    const now = Date.now();
    const glyphs = document.querySelectorAll('.bot-glyph.zb-av:not(.no-life):not(.bot-coalescing)');
    for (const el of glyphs) {
      if (!el.isConnected || el.closest('.hidden') || el.closest('.grp-av-grid')) continue;
      if (reduce()) {
        const s = lifeOf(el);
        if (now >= s.nextBlink) { triggerBotBlink(el); s.nextBlink = now + rnd(3000, 6000); }
        continue;
      }
      stepAvatar(el, now);
    }
  }, 90);
}

function openRulesFullEditor(value, onDone) {
  document.getElementById('zb-rules-full')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'zb-rules-full';
  wrap.className = 'zb-rules-full';
  wrap.innerHTML = `
    <div class="zb-rf-head">
      <strong>${esc(t('studio.rulesLabel'))}</strong>
      <button type="button" class="zb-rf-done">${esc(t('studio.rulesDone'))}</button>
    </div>
    <textarea class="zb-rf-text" spellcheck="false" placeholder="${esc(t('studio.rulesPlaceholder'))}"></textarea>`;
  document.body.appendChild(wrap);
  const ta = wrap.querySelector('textarea');
  ta.value = value;
  const fit = () => {
    const vv = window.visualViewport;
    wrap.style.height = vv ? `${Math.round(vv.height)}px` : '100%';
    wrap.style.top = vv ? `${Math.round(vv.offsetTop)}px` : '0';
  };
  fit();
  window.visualViewport?.addEventListener('resize', fit);
  window.visualViewport?.addEventListener('scroll', fit);
  const close = () => {
    window.visualViewport?.removeEventListener('resize', fit);
    window.visualViewport?.removeEventListener('scroll', fit);
    const v = ta.value;
    wrap.remove();
    onDone?.(v);
  };
  wrap.querySelector('.zb-rf-done').onclick = close;
  setTimeout(() => { ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch {} }, 60);
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function modelDotTone(opt) {
  const id = String(opt?.model || '');
  const prov = String(opt?.provider || '');
  if (id.startsWith('claude:')) return 'claude';
  if (id.startsWith('gemini:')) return 'gemini';
  if (id.startsWith('copilot:')) return 'copilot';
  if (prov === 'nanogpt') return 'nanogpt';
  if (prov === 'huggingface') return 'hf';
  if (prov === 'openrouter') return 'or';
  if (prov === 'poe') return 'poe';
  return 'chatgpt';
}

function modelGroupLabel(opt) {
  const id = String(opt?.model || '');
  if (id.startsWith('claude:')) return 'Claude 订阅';
  if (id.startsWith('gemini:')) return 'Gemini 订阅';
  if (id.startsWith('copilot:')) return 'GitHub Copilot 订阅';
  if (id.startsWith('codex:')) return 'ChatGPT 订阅';
  return opt?.accountLabel || '订阅模型';
}

function pickQuickModels(options, selected) {
  if (!Array.isArray(options) || options.length < 2) return [];
  const buckets = new Map();
  const bucketOf = o => {
    const id = String(o.model || '');
    if (id.startsWith('codex:') || o.provider === 'chatgpt') return 'chatgpt';
    if (id.startsWith('claude:')) return 'claude';
    if (id.startsWith('copilot:')) return 'copilot';
    if (id.startsWith('gemini:')) return 'gemini';
    return o.provider || o.accountId || 'other';
  };
  for (const o of options) {
    const k = bucketOf(o);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(o);
  }
  const picked = [];
  const seen = new Set();
  const add = o => {
    if (!o) return;
    const key = `${o.accountId}::${o.model}`;
    if (seen.has(key)) return;
    seen.add(key);
    picked.push(o);
  };
  if (selected) add(selected);
  for (const arr of buckets.values()) {
    if (picked.length >= 5) break;
    add(arr[0]);
  }
  for (const o of options) {
    if (picked.length >= 4) break;
    add(o);
  }
  return picked;
}

export function openBotStudio({ onConnectAi, onSelect, onSelectGroup, onStatus, onLaunchPlugin, onRunAutomation, onInspectPlugin, onImportPack, initialTab = 'bots', startNew = false, startNewGroup = false, editBotId = '', editGroupId = '', prefillName = '', initialShape = '', initialAccent = '', initialStyleMode = '', initialFlatDesign = '', initialAi = null } = {}) {
  let mask = document.getElementById('zone-bots-mask');
  if (!mask) {
    mask = document.createElement('div');
    mask.id = 'zone-bots-mask';
    mask.className = 'bots-mask hidden';
    document.body.appendChild(mask);
  }
  let tab = initialTab;
  const initShapeSpec = SHAPES.find(s => s.id === (LEGACY_SHAPE_MAP[initialShape] || initialShape)) || SHAPES.find(s => s.id === 'buddy') || SHAPES[0];
  const initMode = initialStyleMode === 'flat' ? 'flat' : 'plush';
  const initAccent = initialAccent || initShapeSpec.nativeAccent || '#CE8E5E';
  const initDesign = EYE_STYLES.some(d => d.id === initialFlatDesign) ? initialFlatDesign : 'default';
  const initAiBinding = initialAi && initialAi.accountId && initialAi.model ? { accountId: initialAi.accountId, model: initialAi.model } : null;
  let editing = startNew
    ? { isNew: true, name: String(prefillName || '').trim().slice(0, 32), role: '', rules: '', shape: initShapeSpec.id, accent: initAccent, styleMode: initMode, flatDesign: initDesign, ai: initAiBinding, plugins: ['mcp-bridge'] }
    : (editBotId ? (() => { const h = listBots().find(x => x.id === editBotId); return h ? { ...h, shape: LEGACY_SHAPE_MAP[h.shape] || h.shape || 'sprite', styleMode: h.styleMode || 'plush', flatDesign: flatDesignFor(h, {}), ai: h.ai && h.ai.accountId ? { ...h.ai } : null, plugins: Array.isArray(h.plugins) ? [...h.plugins] : ['mcp-bridge'], isNew: false } : null; })() : null);
  let editingGroup = startNewGroup
    ? { isNew: true, name: '', memberIds: listBots().slice(0, 3).map(b => b.id) }
    : (editGroupId ? (() => { const g = listGroups().find(x => x.id === editGroupId); return g ? { ...g, memberIds: [...(g.memberIds || [])], isNew: false } : null; })() : null);
  let addingAuto = false;
  let addingPlugin = false;

  const draw = () => {
    const list = listBots();
    const active = getActiveBot();
    const autos = listAutomations();
    const plugins = listPlugins();
    const curTheme = getActiveThemePlugin();

    if (editingGroup) {
      mask.innerHTML = `
        <div class="bots-sheet" role="dialog" aria-label="${editingGroup.isNew ? '创建 Bot 群聊' : '管理群聊'}">
          <div class="bots-head">
            <h3>${editingGroup.isNew ? '创建群聊' : '群聊管理'}</h3>
            <button type="button" class="bots-close" data-act="cancel-grp">返回</button>
          </div>
          ${editingGroup.isNew ? `
            <div class="bots-seg" role="tablist">
              <button type="button" role="tab" data-new-kind="bot">新建 Bot</button>
              <button type="button" role="tab" class="on" data-new-kind="group">创建群聊</button>
            </div>
          ` : ''}
          <div class="bots-form">
            <input id="grp-f-name" class="bot-name-inp" type="text" placeholder="群聊名称（留空自动按成员命名）" value="${esc(editingGroup.name)}">
            <div class="bots-list">
              ${list.map(b => {
                const picked = editingGroup.memberIds.includes(b.id);
                return `
                  <button type="button" class="bot-row ${picked ? 'active' : ''}" data-grp-mem="${esc(b.id)}">
                    <div class="bot-avatar">${renderBotSvg(b.shape, b.accent, b.id)}</div>
                    <div class="bot-meta">
                      <strong>${esc(b.name)}</strong>
                      <span>${esc(b.rules ? b.rules.slice(0, 28) : '可加入群聊协作')}</span>
                    </div>
                    <span class="grp-check ${picked ? 'on' : ''}">${picked ? '✓' : ''}</span>
                  </button>`;
              }).join('')}
            </div>
            ${list.length < 2 ? '<p class="sc-empty" style="padding:2px 0">提示：可先多建几个不同分工的 Bot，再拉入群聊一起协同。</p>' : ''}
            <button type="button" class="bots-primary" data-act="save-grp">${editingGroup.isNew ? `创建群聊（已选 ${editingGroup.memberIds.length} 个 Bot）` : '保存群聊'}</button>
            ${!editingGroup.isNew ? '<button type="button" class="bots-danger" data-act="del-grp">解散此群聊</button>' : ''}
          </div>
        </div>`;
      mask.onclick = e => { if (e.target === mask) mask.classList.add('hidden'); };
      mask.querySelector('[data-act="cancel-grp"]').onclick = () => {
        if (startNew || startNewGroup || editGroupId) { mask.classList.add('hidden'); return; }
        editingGroup = null; draw();
      };
      const swBot = mask.querySelector('[data-new-kind="bot"]');
      if (swBot) swBot.onclick = () => {
        editingGroup = null;
        editing = { isNew: true, name: '', role: '', rules: '', shape: 'buddy', accent: '#CE8E5E', styleMode: 'plush', flatDesign: 'default', ai: null, plugins: ['mcp-bridge'] };
        draw();
      };
      mask.querySelectorAll('[data-grp-mem]').forEach(btn => {
        btn.onclick = () => {
          editingGroup.name = mask.querySelector('#grp-f-name').value;
          const id = btn.dataset.grpMem;
          if (editingGroup.memberIds.includes(id)) {
            if (editingGroup.memberIds.length > 1) editingGroup.memberIds = editingGroup.memberIds.filter(x => x !== id);
          } else {
            editingGroup.memberIds.push(id);
          }
          draw();
        };
      });
      mask.querySelector('[data-act="save-grp"]').onclick = () => {
        const name = mask.querySelector('#grp-f-name').value.trim();
        if (!editingGroup.memberIds.length) return;
        if (editingGroup.isNew) {
          const grp = createGroup({ name, memberIds: editingGroup.memberIds });
          editingGroup = null;
          mask.classList.add('hidden');
          onSelectGroup?.(grp);
          onStatus?.('');
          return;
        }
        const grp = updateGroup(editingGroup.id, { name: name || editingGroup.name, memberIds: editingGroup.memberIds });
        editingGroup = null;
        mask.classList.add('hidden');
        if (grp) onSelectGroup?.(grp);
        onStatus?.('');
      };
      const delGrp = mask.querySelector('[data-act="del-grp"]');
      if (delGrp) delGrp.onclick = () => {
        deleteGroup(editingGroup.id);
        editingGroup = null;
        mask.classList.add('hidden');
        onStatus?.('已解散群聊');
      };
      return;
    }

    if (editing) {
      const curMode = editing.styleMode || 'plush';
      const curDesign = flatDesignFor(editing, {});
      const options = allModelOptions();
      if (!editing.ai && options.length) {
        const def = getDefaultBinding();
        editing.ai = def ? { accountId: def.accountId, model: def.model } : { accountId: options[0].accountId, model: options[0].model };
      }
      const selected = editing.ai ? options.find(o => o.accountId === editing.ai.accountId && o.model === editing.ai.model) : null;
      const staleBinding = editing.ai && !selected;
      const quickModels = pickQuickModels(options, selected);
      const q = String(editing.modelQuery || '').trim().toLowerCase();
      const filtered = q ? options.filter(o => `${o.name} ${o.model} ${modelGroupLabel(o)}`.toLowerCase().includes(q)) : options;
      const byGroup = new Map();
      for (const o of filtered.slice(0, 160)) {
        const gKey = modelGroupLabel(o);
        if (!byGroup.has(gKey)) byGroup.set(gKey, { label: gKey, items: [] });
        byGroup.get(gKey).items.push(o);
      }
      const modelListHtml = [...byGroup.values()].map(g => `
        <div class="cb-model-group">
          ${byGroup.size > 1 || options.length > 8 ? `<div class="cb-model-acc">${esc(g.label)}</div>` : ''}
          ${g.items.map(o => {
            const on = selected && o.accountId === selected.accountId && o.model === selected.model;
            return `<button type="button" class="cb-model-opt ${on ? 'on' : ''}" data-model-acc="${esc(o.accountId)}" data-model-id="${esc(o.model)}" role="option" aria-selected="${on}">
              <i class="cb-model-dot ${modelDotTone(o)}"></i>
              <span class="cb-model-name">${esc(o.name)}</span>${o.tag ? `<span class="cb-model-tag">${esc(o.tag)}</span>` : ''}
              ${on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>' : ''}
            </button>`;
          }).join('')}
        </div>`).join('');
      const quickChipsHtml = (!editing.modelOpen && quickModels.length >= 2)
        ? `<div class="cb-quick-models" role="group" aria-label="${getLang() === 'en' ? 'Quick switch model' : '快捷切换模型'}">
             ${quickModels.map(o => {
               const on = selected && o.accountId === selected.accountId && o.model === selected.model;
               return `<button type="button" class="cb-quick-chip ${on ? 'on' : ''}" data-quick-acc="${esc(o.accountId)}" data-quick-mod="${esc(o.model)}">
                 <i class="cb-model-dot ${modelDotTone(o)}"></i>
                 <span>${esc(o.name)}</span>
               </button>`;
             }).join('')}
           </div>`
        : '';
      const modelSection = !options.length
        ? `<button type="button" class="cb-model-row cb-model-empty" data-act="connect-ai">
             <span class="cb-model-k">${esc(t('studio.modelLabel'))}</span>
             <span class="cb-model-v">${esc(t('studio.modelConnect'))}</span>
             <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
           </button>`
        : `<button type="button" class="cb-model-row ${editing.modelOpen ? 'open' : ''}" data-act="toggle-models" aria-expanded="${!!editing.modelOpen}">
             <span class="cb-model-k">${esc(t('studio.modelLabel'))}</span>
             <span class="cb-model-v">${selected ? esc(selected.name) : esc(staleBinding ? t('studio.modelUnavailable', { model: editing.ai.model }) : t('studio.modelPick'))}</span>
             <span class="cb-model-sub">${selected ? esc(modelGroupLabel(selected)) : ''}</span>
             <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
           </button>
           ${quickChipsHtml}
           ${editing.modelOpen ? `
             <div class="cb-model-pop" role="listbox">
               ${options.length > 6 ? `<input id="bot-f-model-q" class="cb-model-q" type="search" placeholder="${esc(t('studio.modelSearch'))}" value="${esc(editing.modelQuery || '')}">` : ''}
               <div class="cb-model-list">${modelListHtml || `<div class="cb-model-none">${esc(t('studio.modelNoMatch'))}</div>`}</div>
               <button type="button" class="cb-model-add" data-act="connect-ai">${esc(t('studio.modelAddAccount'))}</button>
             </div>` : ''}`;
      const appearance = curMode === 'flat'
        ? `<div class="cb-shape-grid">
             ${SHAPES.map(s => `<button type="button" class="cb-shape-btn ${editing.shape === s.id ? 'on' : ''}" data-shape="${s.id}" aria-label="${esc(s.flatLabel || s.label)}" aria-pressed="${editing.shape === s.id}">${renderBotSvg(s.id, editing.shape === s.id ? editing.accent : (s.flatAccent || s.nativeAccent), '', { static: true, styleMode: 'flat', flatDesign: curDesign })}</button>`).join('')}
           </div>
           <div class="cb-design-grid cb-design-grid-6">
             ${EYE_STYLES.map(d => `<button type="button" class="cb-design-btn ${curDesign === d.id ? 'on' : ''}" data-design="${d.id}" aria-label="${esc(d.label)}" aria-pressed="${curDesign === d.id}">${renderBotSvg(editing.shape, editing.accent, '', { static: true, styleMode: 'flat', flatDesign: d.id })}</button>`).join('')}
           </div>`
        : `<div class="cb-shape-grid">
             ${SHAPES.map(s => `<button type="button" class="cb-shape-btn ${editing.shape === s.id ? 'on' : ''}" data-shape="${s.id}" aria-label="${esc(s.label)}" aria-pressed="${editing.shape === s.id}">${renderBotSvg(s.id, s.nativeAccent, '', { static: true, nativeColor: true, styleMode: 'plush' })}</button>`).join('')}
           </div>`;
      const canSaveBot = !!selected && !!String(editing.name || '').trim();
      const canClickSubmit = !!selected;
      const rulesLen = String(editing.rules || '').length;
      const isEn = getLang() === 'en';
      mask.innerHTML = `
        <div class="bots-sheet create-bot-full" role="dialog" aria-label="${esc(editing.isNew ? t('studio.newTitle') : t('studio.editTitle'))}">
          <div class="cb-head">
            <div class="cb-head-l">
              <button type="button" class="cb-close-btn" data-act="cancel" aria-label="${esc(t('settings.close'))}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>
              </button>
              <h3>${esc(editing.isNew ? t('studio.newTitle') : t('studio.editTitle'))}</h3>
            </div>
            <div class="cb-head-r">
              ${editing.isNew && onImportPack ? `<button type="button" class="cb-grp-btn cb-import-btn" data-act="import-pack">${isEn ? 'Import' : '导入'}</button>` : ''}
              ${editing.isNew && list.length > 0 ? `<button type="button" class="cb-grp-btn" data-act="manage-bots">${isEn ? 'Manage' : '管理'}</button>` : ''}
              ${editing.isNew && list.length > 1 ? `<button type="button" class="cb-grp-btn" data-new-kind="group">${isEn ? 'Group' : '群聊'}</button>` : ''}
            </div>
          </div>
          <div class="cb-scroll">
            <div class="cb-studio-grid">
              <div class="cb-col-visual">
                <div class="cb-id-card">
                  <div class="bots-preview cb-preview ${editing.isNew || editing.justPicked ? 'bot-born' : ''}">${renderBotSvg(editing.shape, editing.accent, '', { coalesce: !!(editing.isNew || editing.justPicked), styleMode: curMode, flatDesign: curDesign, avatarState: 'look_at_user' })}</div>
                  <div class="cb-id-fields">
                    <input id="bot-f-name" class="cb-name-inp" type="text" maxlength="32" placeholder="${esc(t('studio.namePlaceholder'))}" value="${esc(editing.name)}">
                    <p id="bot-f-name-err" class="cb-name-err hidden" role="alert"></p>
                    <button type="button" class="cb-live-model-pill" data-act="focus-models" title="${isEn ? 'Change Bot model' : '点击切换此机器人的模型'}">
                      <i class="cb-model-dot ${selected ? modelDotTone(selected) : 'none'}"></i>
                      <span>${esc(selected ? selected.name : t('studio.modelConnect'))}</span>
                    </button>
                  </div>
                </div>
                <section class="cb-sec cb-sec-look">
                  <div class="cb-style-row">
                    <div class="cb-style-seg" role="tablist" aria-label="${esc(t('studio.styleLabel'))}">
                      <button type="button" role="tab" class="${curMode === 'plush' ? 'on' : ''}" data-style-mode="plush" aria-selected="${curMode === 'plush'}">3D</button>
                      <button type="button" role="tab" class="${curMode === 'flat' ? 'on' : ''}" data-style-mode="flat" aria-selected="${curMode === 'flat'}">2D</button>
                    </div>
                    <button type="button" class="cb-shuffle-btn" data-act="shuffle-bot" aria-label="${esc(t('studio.shuffle'))}">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>
                    </button>
                  </div>
                  ${appearance}
                  <div class="cb-color-grid">
                    ${ACCENTS.map(c => `<button type="button" class="cb-dot ${String(editing.accent).toLowerCase() === c.toLowerCase() ? 'on' : ''}" style="background:${c}" data-accent="${c}" aria-label="${c}"></button>`).join('')}
                    <label class="cb-dot cb-custom-wheel ${!ACCENTS.some(c => c.toLowerCase() === String(editing.accent).toLowerCase()) ? 'on' : ''}" aria-label="${esc(t('studio.colorLabel'))}">
                      <input type="color" id="bot-f-custom-color" value="${esc(editing.accent || '#969CE4')}">
                    </label>
                  </div>
                </section>
              </div>
              <div class="cb-col-brain">
                <section class="cb-sec cb-sec-model">${modelSection}</section>
                <section class="cb-sec cb-rules-sec">
                  <div class="cb-rules-head">
                    <label for="bot-f-rules">${esc(t('studio.rulesLabel'))}</label>
                    <button type="button" class="cb-rules-expand" data-act="expand-rules" aria-label="${esc(t('studio.rulesExpand'))}">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>
                    </button>
                  </div>
                  <textarea id="bot-f-rules" class="cb-rules-inp" rows="8" spellcheck="false" placeholder="${esc(t('studio.rulesPlaceholder'))}">${esc(editing.rules)}</textarea>
                  <div class="cb-rules-meta"><span id="bot-f-rules-count">${rulesLen ? rulesLen : ''}</span></div>
                </section>
              </div>
            </div>
          </div>
          <div class="cb-foot">
            <button type="button" id="bot-f-submit" class="cb-submit ${canSaveBot ? 'ready' : ''}" data-act="save" ${canClickSubmit ? '' : 'disabled'}>${esc(editing.isNew ? t('studio.createBtn') : t('studio.saveBtn'))}</button>
            ${!editing.isNew && getPrimaryBot() && editing.id !== getPrimaryBot().id ? `<button type="button" class="bots-secondary" data-act="pin-primary">${esc(t('studio.pinPrimary'))}</button>` : ''}
            ${!editing.isNew && list.length >= 1 ? `<button type="button" class="bots-danger" data-act="del">${esc(t('studio.deleteBtn'))}</button>` : ''}
          </div>
        </div>`;
      mask.onclick = e => { if (e.target === mask) mask.classList.add('hidden'); };
      const nameInp = mask.querySelector('#bot-f-name');
      const rulesInp = mask.querySelector('#bot-f-rules');
      const capture = () => {
        if (nameInp) editing.name = nameInp.value;
        if (rulesInp) editing.rules = rulesInp.value;
      };
      const redraw = () => { capture(); draw(); };
      if (rulesInp) {
        const grow = () => {
          const isWide = window.innerWidth >= 760;
          if (isWide) {
            rulesInp.style.height = '';
            return;
          }
          rulesInp.style.height = 'auto';
          rulesInp.style.height = `${Math.min(Math.max(rulesInp.scrollHeight + 2, 184), Math.round(window.innerHeight * 0.48))}px`;
        };
        const counter = mask.querySelector('#bot-f-rules-count');
        rulesInp.addEventListener('input', () => {
          editing.rules = rulesInp.value;
          if (counter) counter.textContent = rulesInp.value.length ? String(rulesInp.value.length) : '';
          grow();
        });
        const keepVisible = () => setTimeout(() => {
          if (document.activeElement === rulesInp) rulesInp.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }, 260);
        rulesInp.addEventListener('focus', keepVisible);
        if (window.visualViewport) {
          const onVv = () => { if (document.activeElement === rulesInp) keepVisible(); };
          window.visualViewport.addEventListener('resize', onVv);
          mask._zbVvCleanup?.();
          mask._zbVvCleanup = () => window.visualViewport.removeEventListener('resize', onVv);
        }
        requestAnimationFrame(grow);
      }
      const nameErrEl = mask.querySelector('#bot-f-name-err');
      const submitBtn = mask.querySelector('#bot-f-submit');
      if (nameInp) nameInp.addEventListener('input', () => {
        editing.name = nameInp.value;
        const okName = !!String(editing.name || '').trim();
        if (okName) {
          nameInp.classList.remove('invalid');
          nameErrEl?.classList.add('hidden');
        }
        if (submitBtn) submitBtn.classList.toggle('ready', !!selected && okName);
      });
      const prevEl = mask.querySelector('.bots-preview');
      if (prevEl) {
        prevEl.onclick = () => {
          const g = prevEl.querySelector('.bot-glyph');
          if (g) { g.classList.remove('bot-coalescing'); triggerBotMood(g, 'laugh'); }
        };
        setTimeout(() => prevEl.querySelector('.bot-glyph')?.classList.remove('bot-coalescing'), 420);
      }
      mask.querySelector('[data-act="cancel"]').onclick = () => {
        if (startNew || editBotId) { mask.classList.add('hidden'); return; }
        editing = null; draw();
      };
      const importBtn = mask.querySelector('[data-act="import-pack"]');
      if (importBtn) importBtn.onclick = () => {
        mask._zbVvCleanup?.();
        mask.classList.add('hidden');
        onImportPack?.({ defaultStyleMode: editing?.styleMode || 'plush' });
      };
      const focusModelsBtn = mask.querySelector('[data-act="focus-models"]');
      if (focusModelsBtn) focusModelsBtn.onclick = () => {
        if (!options.length) {
          capture();
          onConnectAi?.(() => { if (!mask.classList.contains('hidden')) { editing.modelOpen = true; draw(); } });
          return;
        }
        editing.modelOpen = !editing.modelOpen;
        redraw();
        mask.querySelector('.cb-sec-model')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };
      const manageBtn = mask.querySelector('[data-act="manage-bots"]');
      if (manageBtn) manageBtn.onclick = () => { editing = null; tab = 'bots'; draw(); };
      const swGrp = mask.querySelector('[data-new-kind="group"]');
      if (swGrp) swGrp.onclick = () => {
        editing = null;
        editingGroup = { isNew: true, name: '', memberIds: list.slice(0, 3).map(b => b.id) };
        draw();
      };
      mask.querySelectorAll('[data-act="connect-ai"]').forEach(btn => {
        btn.onclick = () => {
          capture();
          onConnectAi?.(() => { if (!mask.classList.contains('hidden')) { editing.modelOpen = true; draw(); } });
        };
      });
      const toggleModels = mask.querySelector('[data-act="toggle-models"]');
      if (toggleModels) toggleModels.onclick = () => { editing.modelOpen = !editing.modelOpen; redraw(); };
      mask.querySelectorAll('[data-quick-acc]').forEach(btn => {
        btn.onclick = () => {
          editing.ai = { accountId: btn.dataset.quickAcc, model: btn.dataset.quickMod };
          editing.modelOpen = false;
          editing.modelQuery = '';
          redraw();
        };
      });
      const modelQ = mask.querySelector('#bot-f-model-q');
      if (modelQ) {
        modelQ.oninput = () => {
          editing.modelQuery = modelQ.value;
          const pos = modelQ.selectionStart;
          redraw();
          const again = mask.querySelector('#bot-f-model-q');
          if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch {} }
        };
      }
      mask.querySelectorAll('[data-model-acc]').forEach(btn => {
        btn.onclick = () => {
          editing.ai = { accountId: btn.dataset.modelAcc, model: btn.dataset.modelId };
          editing.modelOpen = false;
          editing.modelQuery = '';
          redraw();
        };
      });
      const expandBtn = mask.querySelector('[data-act="expand-rules"]');
      if (expandBtn) expandBtn.onclick = () => {
        capture();
        openRulesFullEditor(editing.rules || '', val => { editing.rules = val; draw(); });
      };
      const pinBtn = mask.querySelector('[data-act="pin-primary"]');
      if (pinBtn) pinBtn.onclick = () => {
        setPrimaryBot(editing.id);
        editing = null;
        mask.classList.add('hidden');
        onStatus?.(t('studio.pinnedToast'));
      };
      const delBtn = mask.querySelector('[data-act="del"]');
      if (delBtn) delBtn.onclick = () => {
        deleteBotById(editing.id);
        editing = null;
        onStatus?.(t('studio.deletedToast'));
        if (!listBots().length) { mask.classList.add('hidden'); return; }
        draw();
      };
      mask.querySelectorAll('button[data-style-mode]').forEach(b => {
        b.onclick = () => {
          const nextMode = b.dataset.styleMode;
          const sp = SHAPES.find(x => x.id === editing.shape);
          editing.styleMode = nextMode;
          if (nextMode === 'flat' && sp) {
            const cur = String(editing.accent || '').toLowerCase();
            if (!cur || cur === sp.nativeAccent.toLowerCase() || BANNED_2D_COLORS.has(cur)) {
              editing.accent = sp.flatAccent || sp.nativeAccent;
            }
          } else if (nextMode === 'plush' && sp && String(editing.accent || '').toLowerCase() === String(sp.flatAccent || '').toLowerCase()) {
            editing.accent = sp.nativeAccent;
          }
          editing.justPicked = true;
          redraw();
        };
      });
      const shufBtn = mask.querySelector('[data-act="shuffle-bot"]');
      if (shufBtn) shufBtn.onclick = () => {
        const s = SHAPES[Math.floor(Math.random() * SHAPES.length)];
        editing.shape = s.id;
        editing.accent = (editing.styleMode || 'plush') === 'flat'
          ? (s.flatAccent || ACCENTS[Math.floor(Math.random() * ACCENTS.length)])
          : s.nativeAccent;
        if ((editing.styleMode || 'plush') === 'flat') {
          editing.flatDesign = EYE_STYLES[Math.floor(Math.random() * EYE_STYLES.length)].id;
        }
        editing.justPicked = true;
        redraw();
      };
      mask.querySelectorAll('button[data-shape]').forEach(b => {
        b.onclick = () => {
          editing.shape = b.dataset.shape;
          const sp = SHAPES.find(x => x.id === editing.shape);
          if (sp) {
            editing.accent = (editing.styleMode || 'plush') === 'flat'
              ? (sp.flatAccent || sp.nativeAccent)
              : sp.nativeAccent;
          }
          editing.justPicked = true;
          redraw();
        };
      });
      mask.querySelectorAll('button[data-design]').forEach(b => {
        b.onclick = () => { editing.flatDesign = b.dataset.design; editing.justPicked = true; redraw(); };
      });
      mask.querySelectorAll('[data-accent]').forEach(b => {
        b.onclick = () => { editing.accent = b.dataset.accent; editing.justPicked = true; redraw(); };
      });
      const customColInp = mask.querySelector('#bot-f-custom-color');
      if (customColInp) customColInp.onchange = () => { editing.accent = customColInp.value; editing.justPicked = true; redraw(); };
      mask.querySelector('[data-act="save"]').onclick = () => {
        capture();
        const validOpt = (editing.ai && options.find(o => o.accountId === editing.ai.accountId && o.model === editing.ai.model))
          || (() => { const d = getDefaultBinding(); return d ? options.find(o => o.accountId === d.accountId && o.model === d.model) : null; })()
          || options[0]
          || null;
        if (!validOpt) {
          onConnectAi?.(() => { if (!mask.classList.contains('hidden')) { editing.modelOpen = true; draw(); } });
          return;
        }
        const name = String(editing.name || '').trim();
        if (!name) {
          if (nameInp) {
            nameInp.classList.remove('invalid');
            void nameInp.offsetWidth;
            nameInp.classList.add('invalid');
            nameInp.scrollIntoView({ block: 'center', behavior: 'smooth' });
            nameInp.focus();
          }
          if (nameErrEl) {
            nameErrEl.textContent = getLang() === 'en' ? 'Please give your Bot a name first' : '请先给你的 Bot 起个名字';
            nameErrEl.classList.remove('hidden');
          }
          return;
        }
        const rules = String(editing.rules || '').replace(/\s+$/, '');
        const role = rules ? rules.trim().slice(0, 26) : '';
        const ai = { accountId: validOpt.accountId, model: validOpt.model };
        const look = {
          shape: editing.shape,
          accent: editing.accent,
          styleMode: editing.styleMode || 'plush',
          flatDesign: (editing.styleMode || 'plush') === 'flat' ? flatDesignFor(editing, {}) : (editing.flatDesign || undefined),
          eyeStyle: (editing.styleMode || 'plush') === 'flat' ? flatDesignFor(editing, {}) : undefined
        };
        const nextList = listBots();
        mask._zbVvCleanup?.();
        if (editing.isNew) {
          const item = { id: `bot-${Date.now().toString(36)}`, name, role, rules, ...look, ai, plugins: Array.isArray(editing.plugins) ? [...editing.plugins] : ['mcp-bridge'], notify: true, createdAt: Date.now(), updatedAt: Date.now() };
          nextList.push(item);
          saveBots(nextList);
          if (nextList.length === 1) setPrimaryBot(item.id);
          setActiveBot(item.id);
          editing = null;
          mask.classList.add('hidden');
          onSelect?.(item, { created: true });
          onStatus?.('');
          return;
        }
        const idx = nextList.findIndex(x => x.id === editing.id);
        if (idx >= 0) nextList[idx] = { ...nextList[idx], name, role, rules, ...look, ai, updatedAt: Date.now() };
        saveBots(nextList);
        editing = null;
        mask.classList.add('hidden');
        onStatus?.('');
      };
      return;
    }

    if (addingAuto) {
      mask.innerHTML = `
        <div class="bots-sheet" role="dialog" aria-label="新建定时任务">
          <div class="bots-head">
            <h3>新建定时任务</h3>
            <button type="button" class="bots-close" data-act="cancel-auto">返回</button>
          </div>
          <div class="bots-form">
            <input id="auto-f-name" type="text" placeholder="任务名（如：盯 GitHub 新项目 / 行业早报）">
            <input id="auto-f-sched" type="text" placeholder="执行周期（如：每天 08:00 / 每周一 09:00）" value="每天 08:30">
            <textarea id="auto-f-prompt" rows="4" placeholder="由你定义每次定时触发要抓取、分析并推送什么内容"></textarea>
            <button type="button" class="bots-primary" data-act="save-auto">创建并启用定时任务</button>
          </div>
        </div>`;
      mask.querySelector('[data-act="cancel-auto"]').onclick = () => { addingAuto = false; draw(); };
      mask.querySelector('[data-act="save-auto"]').onclick = () => {
        const name = mask.querySelector('#auto-f-name').value.trim();
        const schedule = mask.querySelector('#auto-f-sched').value.trim() || '每天 08:30';
        const prompt = mask.querySelector('#auto-f-prompt').value.trim();
        if (!name || !prompt) return;
        const next = listAutomations();
        next.push({ id: `auto-${Date.now().toString(36)}`, name, schedule, prompt, enabled: true });
        saveAutomations(next);
        addingAuto = false;
        onStatus?.(`已创建定时任务「${name}」`);
        draw();
      };
      return;
    }

    if (addingPlugin) {
      mask.innerHTML = `
        <div class="bots-sheet" role="dialog" aria-label="导入独立插件包">
          <div class="bots-head">
            <div>
              <h3>导入独立插件包</h3>
              <p>选择外部插件安装包（.zip）即可离线载入并按需挂载到机器人。</p>
            </div>
            <button type="button" class="bots-close" data-act="cancel-plug">返回</button>
          </div>
          <div class="bots-form">
            <input id="studio-plug-file" type="file" accept=".zip,.json" hidden>
            <p id="plug-f-err" class="sc-empty hidden" style="padding:6px 2px;color:var(--app-danger);text-align:left"></p>
            <button type="button" class="bots-primary" data-act="pick-plug">选择插件安装包 (.zip)</button>
          </div>
        </div>`;
      mask.querySelector('[data-act="cancel-plug"]').onclick = () => { addingPlugin = false; draw(); };
      const pFile = mask.querySelector('#studio-plug-file');
      mask.querySelector('[data-act="pick-plug"]').onclick = () => pFile?.click();
      if (pFile) {
        pFile.onchange = async () => {
          const f = pFile.files?.[0];
          const errEl = mask.querySelector('#plug-f-err');
          pFile.value = '';
          if (!f) return;
          try {
            let manifest = null;
            let entryHtml = '';
            if (/\.zip$/i.test(f.name) && window.JSZip) {
              const z = await window.JSZip.loadAsync(await f.arrayBuffer());
              const mEntry = z.file('manifest.json') || z.file(/(?:^|\/)manifest\.json$/i)?.[0];
              if (mEntry) manifest = JSON.parse(await mEntry.async('string'));
              const entryName = manifest?.entry || 'index.html';
              const hEntry = z.file(entryName) || z.file(/(?:^|\/)index\.html$/i)?.[0];
              if (hEntry) entryHtml = await hEntry.async('string');
            } else {
              manifest = JSON.parse(await f.text());
            }
            if (!manifest?.id || !manifest?.name) {
              errEl.textContent = '未识别到有效的插件包';
              errEl.classList.remove('hidden');
              return;
            }
            const pid = String(manifest.id);
            if (entryHtml && pid !== 'reading-cosmos') {
              await savePluginBundle(pid, { title: String(manifest.name), html: entryHtml });
            }
            const next = listPlugins().filter(p => p.id !== pid);
            next.push({
              id: pid,
              name: String(manifest.name),
              short: String(manifest.short || manifest.name).slice(0, 10),
              desc: String(manifest.desc || '独立插件包'),
              enabled: true,
              launchable: manifest.launchable !== false || !!entryHtml,
              hasBundle: !!(entryHtml && pid !== 'reading-cosmos'),
              importedPkg: true,
              instructions: String(manifest.instructions || ''),
              builtinAction: manifest.builtinAction || (entryHtml && pid !== 'reading-cosmos' ? 'bundle' : '')
            });
            savePlugins(next);
            const activeBot = getActiveBot();
            if (activeBot?.id) toggleBotPlugin(activeBot.id, pid, true);
            addingPlugin = false;
            onStatus?.('');
            draw();
          } catch (err) {
            errEl.textContent = err?.message || '插件包格式错误';
            errEl.classList.remove('hidden');
          }
        };
      }
      return;
    }

    const subtitle = tab === 'bots'
      ? '选择或定制你的专属 Bot'
      : tab === 'automations'
        ? '周期采集与自动推送'
        : '全局插件开关与外观主题（在各 Bot 资料页按需挂载）';

    mask.innerHTML = `
      <div class="bots-sheet" role="dialog" aria-label="Zbot 控制台">
        <div class="bots-head">
          <div>
            <h3>Zbot</h3>
            <p>${subtitle}</p>
          </div>
          <button type="button" class="bots-close" data-act="close">完成</button>
        </div>
        <div class="bots-seg bots-seg-3" role="tablist">
          <button type="button" role="tab" class="${tab === 'bots' ? 'on' : ''}" data-tab="bots">Bot 形象</button>
          <button type="button" role="tab" class="${tab === 'automations' ? 'on' : ''}" data-tab="automations">定时任务</button>
          <button type="button" role="tab" class="${tab === 'plugins' ? 'on' : ''}" data-tab="plugins">插件主题</button>
        </div>
        ${tab === 'bots' ? `
          <div class="bots-list">
            ${list.map(b => `
              <div class="bot-row ${b.id === active.id ? 'active' : ''}" data-pick="${esc(b.id)}">
                <div class="bot-avatar">${renderBotSvg(b.shape, b.accent, b.id)}</div>
                <div class="bot-meta">
                  <strong>${b.name ? esc(b.name) : ''}${b.id === active.id ? (b.name ? ' · 当前' : '当前使用') : ''}</strong>
                  <span>${esc(b.rules ? b.rules.slice(0, 32) : '点「修改」定制形象与规则')}</span>
                </div>
                <button type="button" class="bot-edit" data-edit="${esc(b.id)}">修改</button>
              </div>
            `).join('')}
          </div>
          <button type="button" class="bots-primary" data-act="new">+ 新建 Bot</button>
          ${onImportPack ? '<button type="button" class="bots-secondary" data-act="import-pack-tab">一键导入其他 Bot（.zip / .json）</button>' : ''}
        ` : tab === 'automations' ? `
          <div class="bots-list">
            ${autos.map(a => `
              <div class="plugin-row" data-run-auto="${esc(a.id)}">
                <div class="bot-meta">
                  <strong>${esc(a.name)}</strong>
                  <span>${esc(a.schedule)} · 点此立即运行</span>
                </div>
                <label class="ios-switch" aria-label="开关 ${esc(a.name)}">
                  <input type="checkbox" data-toggle-auto="${esc(a.id)}" ${a.enabled ? 'checked' : ''}>
                  <span></span>
                </label>
              </div>
            `).join('')}
          </div>
          <button type="button" class="bots-primary" data-act="add-auto">+ 新建定时任务 / 信息推送</button>
        ` : `
          <div class="bots-list">
            ${plugins.map(pl => `
              <div class="plugin-card">
                <div class="plugin-row" data-launch="${pl.launchable ? esc(pl.id) : ''}">
                  <div class="bot-meta">
                    <strong>${esc(pl.name)}</strong>
                    <span>${esc(pl.desc)}</span>
                  </div>
                  ${pl.id.startsWith('ext-') || pl.importedPkg ? `<button type="button" class="plugin-bot-chip" style="color:var(--app-danger);margin-right:4px" data-remove-plug="${esc(pl.id)}">卸载</button>` : ''}
                  <label class="ios-switch" aria-label="开关 ${esc(pl.name)}">
                    <input type="checkbox" data-toggle="${esc(pl.id)}" ${pl.enabled ? 'checked' : ''}>
                    <span></span>
                  </label>
                </div>
              </div>`).join('')}
          </div>
          <div class="theme-plug-bar">
            <span class="theme-plug-lbl">主题插件</span>
            <div class="theme-plug-list">
              ${THEME_PLUGINS.map(t => `<button type="button" class="theme-plug-chip ${curTheme === t.id ? 'on' : ''}" data-theme-plug="${t.id}"><i style="background:${t.accent}"></i>${t.name}</button>`).join('')}
            </div>
          </div>
          <button type="button" class="bots-primary" data-act="add-plug">+ 导入独立插件包 (.zip)</button>
        `}
      </div>`;

    mask.querySelector('[data-act="close"]').onclick = () => mask.classList.add('hidden');
    mask.onclick = e => { if (e.target === mask) mask.classList.add('hidden'); };
    mask.querySelectorAll('[data-tab]').forEach(t => {
      t.onclick = () => { tab = t.dataset.tab; draw(); };
    });

    if (tab === 'bots') {
      mask.querySelector('[data-act="new"]').onclick = () => {
        editing = { isNew: true, name: '', role: '', rules: '', shape: 'buddy', accent: '#CE8E5E', styleMode: 'plush', flatDesign: 'default', ai: null, plugins: ['mcp-bridge'] };
        draw();
      };
      const impTabBtn = mask.querySelector('[data-act="import-pack-tab"]');
      if (impTabBtn) impTabBtn.onclick = () => {
        mask.classList.add('hidden');
        onImportPack?.({});
      };
      mask.querySelectorAll('[data-pick]').forEach(row => {
        row.onclick = e => {
          if (e.target.closest('[data-edit]')) return;
          const b = setActiveBot(row.dataset.pick);
          onSelect?.(b);
          onStatus?.('');
          mask.classList.add('hidden');
        };
      });
      mask.querySelectorAll('[data-edit]').forEach(btn => {
        btn.onclick = () => {
          const hit = listBots().find(x => x.id === btn.dataset.edit);
          if (hit) { editing = { ...hit, isNew: false }; draw(); }
        };
      });
    } else if (tab === 'automations') {
      mask.querySelector('[data-act="add-auto"]').onclick = () => { addingAuto = true; draw(); };
      mask.querySelectorAll('[data-toggle-auto]').forEach(chk => {
        chk.onchange = () => {
          const next = listAutomations();
          const hit = next.find(x => x.id === chk.dataset.toggleAuto);
          if (hit) {
            hit.enabled = chk.checked;
            saveAutomations(next);
            onStatus?.(`定时任务「${hit.name}」已${hit.enabled ? '启用，正在拉取最新推送…' : '关闭'}`);
            if (hit.enabled && onRunAutomation) {
              mask.classList.add('hidden');
              onRunAutomation(hit, { fromToggle: true });
            } else if (!hit.enabled && onRunAutomation) {
              onRunAutomation(hit, { disabled: true });
            }
          }
        };
      });
      mask.querySelectorAll('[data-run-auto]').forEach(row => {
        row.onclick = e => {
          if (e.target.closest('.ios-switch')) return;
          const hit = listAutomations().find(x => x.id === row.dataset.runAuto);
          if (!hit) return;
          mask.classList.add('hidden');
          onRunAutomation?.(hit);
        };
      });
    } else {
      mask.querySelector('[data-act="add-plug"]').onclick = () => { addingPlugin = true; draw(); };
      mask.querySelectorAll('[data-theme-plug]').forEach(btn => {
        btn.onclick = () => {
          const th = applyThemePlugin(btn.dataset.themePlug);
          onStatus?.(`已切换主题插件「${th.name}」`);
          draw();
        };
      });
      mask.querySelectorAll('[data-toggle]').forEach(chk => {
        chk.onchange = () => {
          const id = chk.dataset.toggle;
          const next = listPlugins();
          const hit = next.find(x => x.id === id);
          if (hit) {
            hit.enabled = chk.checked;
            savePlugins(next);
            onStatus?.(`${hit.name}已${hit.enabled ? '开启（可在下方选定展示的 Bot）' : '关闭'}`);
            draw();
          }
        };
      });
      mask.querySelectorAll('[data-assign-bot]').forEach(btn => {
        btn.onclick = e => {
          e.stopPropagation();
          const bid = btn.dataset.assignBot;
          const pid = btn.dataset.assignPlug;
          const botObj = listBots().find(x => x.id === bid);
          const plugObj = listPlugins().find(x => x.id === pid);
          const nowOn = toggleBotPlugin(bid, pid);
          onStatus?.(nowOn
            ? `已将「${plugObj?.short || plugObj?.name || pid}」加载到「${botObj?.name || 'Bot'}」对话`
            : `已从「${botObj?.name || 'Bot'}」对话移除「${plugObj?.short || plugObj?.name || pid}」`);
          draw();
        };
      });
      mask.querySelectorAll('[data-remove-plug]').forEach(btn => {
        btn.onclick = async e => {
          e.stopPropagation();
          const pid = btn.dataset.removePlug;
          await deletePluginBundle(pid);
          savePlugins(listPlugins().filter(p => p.id !== pid));
          onStatus?.('');
          draw();
        };
      });
      mask.querySelectorAll('[data-launch]').forEach(row => {
        const id = row.dataset.launch;
        if (!id) return;
        row.onclick = e => {
          if (e.target.closest('.ios-switch')) return;
          const pl = listPlugins().find(p => p.id === id);
          if (!isPluginEnabled(id)) { onStatus?.('请先打开右侧开关启用此插件'); return; }
          const mountedBots = listBots().filter(b => getBotPlugins(b.id).includes(id));
          if (!mountedBots.length) {
            onStatus?.(`请在目标 Bot 资料页的「插件」中为它开启「${pl?.name || id}」`);
            return;
          }
          const curBot = getActiveBot();
          const targetBot = mountedBots.find(b => b.id === curBot?.id) || mountedBots[0];
          mask.classList.add('hidden');
          onSelect?.(targetBot);
          onStatus?.(`已进入「${targetBot.name}」对话，点输入框上方「${pl?.short || pl?.name || id}」即可打开`);
        };
      });
    }
  };

  draw();
  mask.classList.remove('hidden');
}

export function closeBotStudio() {
  const mask = document.getElementById('zone-bots-mask');
  if (!mask || mask.classList.contains('hidden')) return false;
  mask.classList.add('hidden');
  return true;
}
