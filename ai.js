import { CLOUD_API } from './app-config.js';

const KEY = 'rr-ai';
const USAGE_KEY = 'zone-ai-usage-v2';
const DEFAULTS = { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-4-neon', apiKey: '' };
const CLOUD_FALLBACK_DEFAULT = CLOUD_API;

export const AI_PRESETS = [
  { id: 'gemini', label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-4-neon' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.2-sol' },
  { id: 'codex', label: 'OpenAI Flagship', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.2-astra' },
  { id: 'claude', label: 'Claude', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5' },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro' },
  { id: 'deepseek-flash', label: 'DeepSeek Flash', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash' },
  { id: 'moonshot', label: 'Kimi / Moonshot', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k3.1-pro' },
  { id: 'qwen', label: '通义千问 Qwen', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen4-max' },
  { id: 'zhipu', label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-5.3' },
  { id: 'doubao', label: '豆包 / 火山方舟', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2.1-pro' },
  { id: 'minimax', label: 'MiniMax', baseUrl: 'https://api.minimax.chat/v1', model: 'MiniMax-M4' },
  { id: 'siliconflow', label: 'SiliconFlow 硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V4' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-sonnet-5-5' },
  { id: 'grok', label: 'Grok (xAI)', baseUrl: 'https://api.x.ai/v1', model: 'grok-4.7' },
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  { id: 'ollama', label: 'Ollama 本地模型', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen4-35b-a3b' },
  { id: 'codex-cli', label: 'ChatGPT 订阅服务', baseUrl: 'http://127.0.0.1:8787/v1', model: 'codex-cli', localBridge: true },
  { id: 'gemini-cli', label: 'Gemini 订阅服务', baseUrl: 'http://127.0.0.1:8787/v1', model: 'gemini-cli', localBridge: true },
  { id: 'claude-cli', label: 'Claude 订阅服务', baseUrl: 'http://127.0.0.1:8787/v1', model: 'claude-cli', localBridge: true }
];

const NEEDS_V1_RE = /^https?:\/\/(api\.openai\.com|api\.deepseek\.com|api\.siliconflow\.cn|api\.moonshot\.cn|api\.x\.ai|openrouter\.ai\/api|api\.groq\.com\/openai|dashscope\.aliyuncs\.com\/compatible-mode|api\.mistral\.ai|api\.together\.xyz|api\.cerebras\.ai|api\.minimax\.chat|api\.minimaxi\.com|api\.stepfun\.com|api\.fireworks\.ai\/inference)$/i;
const NO_TEMP_MODEL_RE = /(?:^|\/)(?:o\d+|gpt-(?:[5-9]|\d{2,})|codex)/i;
const FAST_REASONING_RE = /(?:^|\/)(?:o\d+|gpt-(?:[5-9]|\d{2,})|codex|gemini-(?:2\.5|[3-9]|\d{2,})|claude-(?:fable|[5-9]|\d{2,})|deepseek-(?:r|v[4-9]))/i;
const RESPONSES_ONLY_MODEL_RE = /(?:^|\/).*codex/i;
const unsupportedFastParamCache = new Set();

export function resolveChatEndpoint(rawBase, model = '') {
  let base = String(rawBase || '').replace(/[\s\u200b-\u200d\ufeff]+/g, '').replace(/\/+$/, '');
  if (!base) base = DEFAULTS.baseUrl;
  if (!/^https?:\/\//i.test(base)) {
    const isLan = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(base);
    base = (isLan ? 'http://' : 'https://') + base;
  }
  const low = base.toLowerCase();
  if (low.includes('api.anthropic.com')) {
    if (low.endsWith('/messages')) return { url: base, proto: 'anthropic', base };
    if (low.endsWith('/v1')) return { url: `${base}/messages`, proto: 'anthropic', base };
    return { url: `${base}/v1/messages`, proto: 'anthropic', base };
  }
  if (low.includes('generativelanguage.googleapis.com')) {
    if (low.endsWith('/chat/completions')) return { url: base, proto: 'openai', base: base.replace(/\/chat\/completions$/i, '') };
    if (low.endsWith('/openai')) return { url: `${base}/chat/completions`, proto: 'openai', base };
    if (low.endsWith('/v1beta') || low.endsWith('/v1')) return { url: `${base}/openai/chat/completions`, proto: 'openai', base: `${base}/openai` };
    return { url: `${base}/v1beta/openai/chat/completions`, proto: 'openai', base: `${base}/v1beta/openai` };
  }
  if (low.endsWith('/responses')) {
    return { url: base, proto: 'openai-responses', base: base.replace(/\/responses$/i, '') };
  }
  if (low.includes('api.openai.com') && RESPONSES_ONLY_MODEL_RE.test(String(model || ''))) {
    const rootBase = low.endsWith('/chat/completions') ? base.replace(/\/chat\/completions$/i, '') : (low.endsWith('/v1') ? base : `${base}/v1`);
    return { url: `${rootBase}/responses`, proto: 'openai-responses', base: rootBase };
  }
  if (low.endsWith('/chat/completions')) return { url: base, proto: 'openai', base: base.replace(/\/chat\/completions$/i, '') };
  if (NEEDS_V1_RE.test(base)) return { url: `${base}/v1/chat/completions`, proto: 'openai', base: `${base}/v1` };
  return { url: `${base}/chat/completions`, proto: 'openai', base };
}

function isPrivateHostUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'localhost' || host === '0.0.0.0' || host.endsWith('.local')
      || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  } catch { return false; }
}

const TRANSIENT_NET_RE = /(unable to resolve host|unknownhost|no address associated|failed to fetch|network\s*error|econnreset|etimedout|connection reset|socket|broken pipe|timeout|timed out|eof)/i;

function isTransientNetError(err) {
  if (!err || err.isHttpApiError) return false;
  if (err.name === 'AbortError') return true;
  return TRANSIENT_NET_RE.test(String(err.message || err));
}

export async function nativePostJson(url, headers = {}, payload = {}, timeoutMs = 45000) {
  const capHttp = typeof window !== 'undefined' ? window?.Capacitor?.Plugins?.CapacitorHttp : null;
  const maxAttempts = isPrivateHostUrl(url) ? 1 : 3;
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, attempt === 1 ? 650 : 1500));
    try {
      if (capHttp && typeof capHttp.post === 'function') {
        const res = await capHttp.post({
          url,
          headers: { 'Content-Type': 'application/json', ...headers },
          data: payload,
          connectTimeout: Math.min(25000, timeoutMs),
          readTimeout: timeoutMs
        });
        let data = res?.data;
        if (typeof data === 'string') {
          try { data = JSON.parse(data); } catch { data = { _raw: data }; }
        }
        const status = Number(res?.status || 0);
        return { ok: status >= 200 && status < 300, status, data: data || {} };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(payload),
          signal: ctrl.signal
        });
        const text = await res.text().catch(() => '');
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch { data = { _raw: text }; }
        return { ok: res.ok, status: res.status, data };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastErr = err;
      if (attempt + 1 < maxAttempts && isTransientNetError(err)) continue;
      throw err;
    }
  }
  throw lastErr || new Error('Network request failed');
}

export async function nativePostForm(url, fields = {}, timeoutMs = 30000) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields || {})) if (v !== undefined && v !== null && v !== '') body.set(k, String(v));
  const capHttp = typeof window !== 'undefined' ? window?.Capacitor?.Plugins?.CapacitorHttp : null;
  if (capHttp && typeof capHttp.post === 'function') {
    const res = await capHttp.post({
      url,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      data: Object.fromEntries(body.entries()),
      connectTimeout: Math.min(20000, timeoutMs),
      readTimeout: timeoutMs
    });
    let data = res?.data;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = { _raw: data }; } }
    const status = Number(res?.status || 0);
    return { ok: status >= 200 && status < 300, status, data: data || {} };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: body.toString(),
      signal: ctrl.signal
    });
    const text = await res.text().catch(() => '');
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { _raw: text }; }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

let accountResolver = null;
export function registerAccountResolver(fn) { accountResolver = typeof fn === 'function' ? fn : null; }
export async function resolveCallConfig(cfg) {
  if (cfg?.accountId && accountResolver) return accountResolver(cfg);
  return cfg;
}

let hostAiAdapter = null;
export function registerHostAiAdapter(adapter) {
  if (adapter == null) { hostAiAdapter = null; return null; }
  if (typeof adapter?.complete !== 'function') throw new Error('Host AI adapter requires a complete() function');
  const boundComplete = adapter.complete.bind(adapter);
  hostAiAdapter = { name: String(adapter.name || 'Host AI'), complete: boundComplete };
  return hostAiAdapter;
}
export function getHostAiAdapter() {
  if (hostAiAdapter) return hostAiAdapter;
  if (typeof window !== 'undefined' && typeof window.ZoneReaderHost?.complete === 'function') {
    return { name: String(window.ZoneReaderHost.name || 'ZoneReaderHost'), complete: window.ZoneReaderHost.complete.bind(window.ZoneReaderHost) };
  }
  return null;
}

function readAccounts() {
  try {
    const arr = JSON.parse(localStorage.getItem('zone-ai-accounts-v1') || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

const PROVIDER_ENDPOINTS = {
  chatgpt: { baseUrl: 'https://api.openai.com/v1', proto: 'openai-responses' },
  openai: { baseUrl: 'https://api.openai.com/v1', proto: 'openai' },
  claude: { baseUrl: 'https://api.anthropic.com/v1', proto: 'anthropic' },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', proto: 'openai' },
  grok: { baseUrl: 'https://api.x.ai/v1', proto: 'openai' },
  mistral: { baseUrl: 'https://api.mistral.ai/v1', proto: 'openai' },
  perplexity: { baseUrl: 'https://api.perplexity.ai', proto: 'openai' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', proto: 'openai' },
  together: { baseUrl: 'https://api.together.xyz/v1', proto: 'openai' },
  fireworks: { baseUrl: 'https://api.fireworks.ai/inference/v1', proto: 'openai' },
  cerebras: { baseUrl: 'https://api.cerebras.ai/v1', proto: 'openai' },
  'github-models': { baseUrl: 'https://models.inference.ai.azure.com', proto: 'openai' },
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', proto: 'openai' },
  qwen: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', proto: 'openai' },
  moonshot: { baseUrl: 'https://api.moonshot.cn/v1', proto: 'openai' },
  zhipu: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', proto: 'openai' },
  doubao: { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', proto: 'openai' },
  minimax: { baseUrl: 'https://api.minimax.chat/v1', proto: 'openai' },
  siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', proto: 'openai' },
  stepfun: { baseUrl: 'https://api.stepfun.com/v1', proto: 'openai' },
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1', proto: 'openai' },
  lmstudio: { baseUrl: 'http://127.0.0.1:1234/v1', proto: 'openai' },
  custom: { baseUrl: '', proto: 'openai' },
  nanogpt: { baseUrl: 'https://nano-gpt.com/api/v1', proto: 'openai' },
  huggingface: { baseUrl: 'https://router.huggingface.co/v1', proto: 'openai' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', proto: 'openai' },
  poe: { baseUrl: 'https://api.poe.com/v1', proto: 'openai' },
  desktop: { baseUrl: 'http://127.0.0.1:8787/v1', proto: 'openai' }
};

function defaultAccountConfig() {
  const accs = readAccounts().filter(a => a.status === 'ready' && Array.isArray(a.models) && a.models.length);
  if (!accs.length) return null;
  let binding = null;
  try { binding = JSON.parse(localStorage.getItem('zone-ai-default-binding-v1') || 'null'); } catch {}
  const acc = accs.find(a => a.id === binding?.accountId) || accs[0];
  const model = acc.models.some(m => m.id === binding?.model) && acc.id === binding?.accountId ? binding.model : (acc.defaultModel || acc.models[0].id);
  const ep = PROVIDER_ENDPOINTS[acc.provider] || PROVIDER_ENDPOINTS.openrouter;
  return { accountId: acc.id, provider: acc.provider, proto: acc.proto || ep.proto, baseUrl: acc.baseUrl || ep.baseUrl, apiKey: acc.accessToken || '', model };
}

export async function nativeGetJson(url, headers = {}, timeoutMs = 30000) {
  const capHttp = typeof window !== 'undefined' ? window?.Capacitor?.Plugins?.CapacitorHttp : null;
  const maxAttempts = isPrivateHostUrl(url) ? 1 : 3;
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, attempt === 1 ? 600 : 1400));
    try {
      if (capHttp && typeof capHttp.get === 'function') {
        const res = await capHttp.get({
          url,
          headers,
          connectTimeout: Math.min(20000, timeoutMs),
          readTimeout: timeoutMs
        });
        let data = res?.data;
        if (typeof data === 'string') {
          try { data = JSON.parse(data); } catch { data = { _raw: data }; }
        }
        const status = Number(res?.status || 0);
        return { ok: status >= 200 && status < 300, status, data: data || {} };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, { method: 'GET', headers, signal: ctrl.signal });
        const text = await res.text().catch(() => '');
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch { data = { _raw: text }; }
        return { ok: res.ok, status: res.status, data };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastErr = err;
      if (attempt + 1 < maxAttempts && isTransientNetError(err)) continue;
      throw err;
    }
  }
  throw lastErr || new Error('Network request failed');
}

const MODEL_PRICES = [
  { re: /deepseek[-_]?v4|deepseek[-_]?reasoner|deepseek[-_]?r1/i, currency: 'CNY', inPerM: 2.0, outPerM: 8.0, label: 'DeepSeek Pro' },
  { re: /deepseek/i, currency: 'CNY', inPerM: 1.0, outPerM: 2.5, label: 'DeepSeek' },
  { re: /qwen.*max/i, currency: 'CNY', inPerM: 2.4, outPerM: 9.6, label: 'Qwen Max' },
  { re: /qwen/i, currency: 'CNY', inPerM: 0.8, outPerM: 2.0, label: 'Qwen' },
  { re: /glm|zhipu/i, currency: 'CNY', inPerM: 1.0, outPerM: 2.0, label: 'GLM' },
  { re: /moonshot|kimi/i, currency: 'CNY', inPerM: 2.0, outPerM: 10.0, label: 'Kimi' },
  { re: /doubao/i, currency: 'CNY', inPerM: 0.8, outPerM: 2.0, label: 'Doubao' },
  { re: /minimax/i, currency: 'CNY', inPerM: 1.0, outPerM: 4.0, label: 'MiniMax' },
  { re: /gpt-.*(mini|nano|luna|terra)/i, currency: 'USD', inPerM: 0.15, outPerM: 0.60, label: 'GPT Fast' },
  { re: /gpt-/i, currency: 'USD', inPerM: 2.50, outPerM: 10.0, label: 'GPT Flagship' },
  { re: /claude.*haiku/i, currency: 'USD', inPerM: 0.80, outPerM: 4.0, label: 'Claude Haiku' },
  { re: /claude.*(sonnet|sol)/i, currency: 'USD', inPerM: 3.0, outPerM: 15.0, label: 'Claude Sonnet' },
  { re: /claude.*(opus|fable)/i, currency: 'USD', inPerM: 15.0, outPerM: 75.0, label: 'Claude Opus/Fable' },
  { re: /gemini.*(flash|neon|hydrogen|lite)/i, currency: 'USD', inPerM: 0.15, outPerM: 0.60, label: 'Gemini Fast' },
  { re: /gemini/i, currency: 'USD', inPerM: 1.25, outPerM: 10.0, label: 'Gemini Flagship' },
  { re: /grok/i, currency: 'USD', inPerM: 3.0, outPerM: 15.0, label: 'Grok' },
  { re: /sonar|perplexity/i, currency: 'USD', inPerM: 3.0, outPerM: 15.0, label: 'Perplexity' }
];

export function getModelPricing(model = '', baseUrl = '') {
  const m = String(model || getAiConfig().model || '');
  const b = String(baseUrl || getAiConfig().baseUrl || '').toLowerCase();
  const hit = MODEL_PRICES.find(p => p.re.test(m));
  if (hit) return hit;
  if (/(deepseek|siliconflow|dashscope|moonshot|bigmodel|volces|baichuan|minimax)/.test(b)) {
    return { currency: 'CNY', inPerM: 2.0, outPerM: 4.0, label: 'Standard' };
  }
  return { currency: 'USD', inPerM: 0.50, outPerM: 1.50, label: 'Standard' };
}

function todayTag() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function monthTag() {
  return todayTag().slice(0, 7);
}
export function getAiUsage() {
  const cfg = getAiConfig();
  const pr = getModelPricing(cfg.model, cfg.baseUrl);
  const def = {
    month: monthTag(),
    day: todayTag(),
    todayTokens: 0,
    monthTokens: 0,
    promptTokens: 0,
    completionTokens: 0,
    calls: 0,
    budget: 1000000,
    rechargeAmount: 0,
    currency: pr.currency,
    spentEstimated: 0,
    liveBalance: null,
    liveCurrency: pr.currency,
    liveProvider: '',
    liveUpdatedAt: 0,
    lastModel: ''
  };
  try {
    const u = Object.assign({}, def, JSON.parse(localStorage.getItem(USAGE_KEY) || '{}'));
    if (u.month !== monthTag()) { u.month = monthTag(); u.monthTokens = 0; u.calls = 0; }
    if (u.day !== todayTag()) { u.day = todayTag(); u.todayTokens = 0; }
    return u;
  } catch { return def; }
}
function saveAiUsage(u) {
  try { localStorage.setItem(USAGE_KEY, JSON.stringify(u)); } catch {}
}
export function recordAiUsage(tokensOrObj, model = '') {
  const u = getAiUsage();
  let pt = 0;
  let ct = 0;
  let tt = 0;
  let mod = model;
  if (tokensOrObj && typeof tokensOrObj === 'object') {
    pt = Math.max(0, Math.round(Number(tokensOrObj.promptTokens ?? tokensOrObj.prompt_tokens ?? 0)));
    ct = Math.max(0, Math.round(Number(tokensOrObj.completionTokens ?? tokensOrObj.completion_tokens ?? 0)));
    tt = Math.max(0, Math.round(Number(tokensOrObj.totalTokens ?? tokensOrObj.total_tokens ?? (pt + ct))));
    if (!pt && !ct && tt > 0) { pt = Math.round(tt * 0.7); ct = tt - pt; }
    mod = tokensOrObj.model || model || u.lastModel;
  } else {
    tt = Math.max(0, Math.round(Number(tokensOrObj) || 0));
    pt = Math.round(tt * 0.7);
    ct = tt - pt;
  }
  const pricing = getModelPricing(mod || getAiConfig().model, getAiConfig().baseUrl);
  const rawCost = (pt / 1000000) * pricing.inPerM + (ct / 1000000) * pricing.outPerM;
  let deltaCost = rawCost;
  if (pricing.currency !== u.currency) {
    deltaCost = pricing.currency === 'USD' && u.currency === 'CNY' ? rawCost * 7.2 : rawCost / 7.2;
  }
  u.todayTokens += tt;
  u.monthTokens += tt;
  u.promptTokens += pt;
  u.completionTokens += ct;
  u.spentEstimated = Number((Number(u.spentEstimated || 0) + deltaCost).toFixed(6));
  u.calls += 1;
  if (mod) u.lastModel = mod;
  saveAiUsage(u);
  return u;
}
export function setAiBudget(tokens) {
  const u = getAiUsage();
  u.budget = Math.max(10000, Math.round(Number(tokens) || 1000000));
  saveAiUsage(u);
  return u;
}
export function setRechargeBalance(amount, currency) {
  const u = getAiUsage();
  u.rechargeAmount = Math.max(0, Number(amount) || 0);
  if (currency === 'CNY' || currency === 'USD') u.currency = currency;
  u.spentEstimated = 0;
  saveAiUsage(u);
  return u;
}
export function resetAiUsage() {
  const u = getAiUsage();
  u.todayTokens = 0;
  u.monthTokens = 0;
  u.promptTokens = 0;
  u.completionTokens = 0;
  u.spentEstimated = 0;
  u.calls = 0;
  saveAiUsage(u);
  return u;
}

export async function fetchLiveBalance() {
  return { ok: false, supported: false, reason: '' };
}

function getLegacyConfig() {
  try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch { return Object.assign({}, DEFAULTS); }
}

export function getAiConfig() {
  return defaultAccountConfig() || getLegacyConfig();
}

export function aiConfigured() {
  if (getHostAiAdapter()) return true;
  if (defaultAccountConfig()) return true;
  return !!String(getLegacyConfig().apiKey || '').trim();
}

export function saveAiConfig(patch) {
  const cur = getLegacyConfig();
  const rawBase = String(patch.baseUrl ?? cur.baseUrl ?? DEFAULTS.baseUrl).replace(/[\s\u200b-\u200d\ufeff]+/g, '');
  const cleanKey = patch.apiKey == null ? String(cur.apiKey || '').trim() : String(patch.apiKey).replace(/[\r\n\u200b-\u200d\ufeff]+/g, '').trim();
  const next = {
    baseUrl: rawBase || DEFAULTS.baseUrl,
    model: String(patch.model ?? cur.model ?? DEFAULTS.model).trim() || DEFAULTS.model,
    apiKey: cleanKey
  };
  localStorage.setItem(KEY, JSON.stringify(next));
  return { baseUrl: next.baseUrl, model: next.model, hasKey: !!next.apiKey };
}

export function clearAiKey() {
  const cur = getLegacyConfig();
  cur.apiKey = '';
  localStorage.setItem(KEY, JSON.stringify(cur));
}

const QUOTA_ERR_RE = /(insufficient|exceeded.*quota|balance|billing|credit|欠费|余额不足|quota_exceeded)/i;

export function extractApiErrorText(data) {
  if (Array.isArray(data) && data.length) return extractApiErrorText(data[0]);
  if (data && typeof data === 'object') {
    if (data.error && typeof data.error === 'object') {
      const msg = String(data.error.message || '').trim();
      const rawMeta = typeof data.error.metadata?.raw === 'string' ? data.error.metadata.raw.trim() : '';
      if (rawMeta && !msg.includes(rawMeta)) return `${msg ? `${msg}：` : ''}${rawMeta.slice(0, 140)}`;
      if (msg) return msg;
    } else if (typeof data.error === 'string' && data.error.trim()) {
      return data.error.trim();
    }
    for (const k of ['message', 'detail', 'msg', 'error_msg', '_raw']) {
      if (typeof data[k] === 'string' && data[k].trim()) return data[k].trim().slice(0, 180);
    }
  }
  return '';
}

// Deliberately avoid recording raw provider replies, headers, tokens or user prompts.
export function describeAiFailure(err, model = '') {
  const msg = String(err?.message || '');
  const code = String(err?.code || '');
  const status = Number(err?.status || msg.match(/(?:HTTP\s+|[（(])(\d{3})/)?.[1] || 0);
  const phaseNames = { 'auth-refresh': '刷新订阅授权', 'model-request': '模型请求', 'model-response': '解析模型响应', 'transport': '网络传输' };
  const phase = phaseNames[err?.phase] || 'AI 调用';
  let category = 'unknown', reason = '调用失败（原因尚未识别）', needsReconnect = false;
  if (/subscription_sharing_usage_limit_exceeded|insufficient_quota|quota_exceeded|额度.*上限|余额不足/i.test(msg) || status === 402) {
    category = 'quota'; reason = '订阅额度或使用上限已到达';
  } else if (status === 401 || ['NO_KEY', 'AUTH_EXPIRED', 'ACCOUNT_REMOVED'].includes(code) || /session expired|尚未连接 AI 账号|账号授权已过期/i.test(msg)) {
    category = 'authorization'; reason = '订阅授权失效或未连接'; needsReconnect = true;
  } else if (status === 403) { category = 'permission'; reason = '该账号无权调用此模型或服务'; }
  else if (status === 404) { category = 'model-unavailable'; reason = '模型或请求地址不可用'; }
  else if (status === 429) { category = 'rate-limit'; reason = '请求频率受限'; }
  else if (status === 400 || status === 422) { category = 'invalid-request'; reason = '服务拒绝请求参数'; }
  else if (status >= 500 && status <= 599) { category = 'service'; reason = '模型服务端故障'; }
  else if (/timeout|timed out|within \d+s|连接超时/i.test(msg)) { category = 'timeout'; reason = '连接或读取超时'; }
  else if (/unknownhost|unable to resolve host|no address associated|dns/i.test(msg)) { category = 'dns'; reason = '域名解析失败'; }
  else if (/ssl|tls|certificate|handshake/i.test(msg)) { category = 'tls'; reason = 'TLS 证书或握手失败'; }
  else if (/empty reply|没有返回文字|unexpected model catalog/i.test(msg)) { category = 'response'; reason = '服务未返回预期的模型内容'; }
  else if (err?.isNetworkError || isTransientNetError(err)) { category = 'network'; reason = '连接请求未成功'; }
  else if (err?.isHttpApiError) { category = 'provider'; reason = '模型服务返回错误'; }
  const safeModel = /^[a-z0-9._:/-]{1,120}$/i.test(String(model || '')) ? String(model) : '';
  return { category, status: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null, phase,
    needsReconnect, text: `${safeModel ? safeModel + ' · ' : ''}${phase}：${reason}${status >= 100 && status <= 599 ? `（HTTP ${status}）` : ''}。诊断类别：${category}。` };
}

function formatHttpApiError(status, data, model) {
  const rawMsg = extractApiErrorText(data);
  if (status === 401) return `账号授权已过期（401）${rawMsg ? `：${rawMsg.slice(0, 120)}` : ''}`;
  if (status === 402) return `订阅额度不足（402）${rawMsg ? `：${rawMsg.slice(0, 120)}` : ''}`;
  if (status === 403) return `无权限访问该模型（403）${rawMsg ? `：${rawMsg.slice(0, 120)}` : ''}`;
  if (status === 404) return `模型「${model}」暂不可用（404）${rawMsg ? `：${rawMsg.slice(0, 90)}` : ''}`;
  if (status === 429) {
    if (QUOTA_ERR_RE.test(rawMsg)) {
      return `当前订阅额度已达上限（429）：${rawMsg.slice(0, 130)}`;
    }
    return `请求频率已达上限（429）${rawMsg ? `：${rawMsg.slice(0, 130)}` : ''}`;
  }
  return rawMsg || `请求失败（HTTP ${status || '未知'}）`;
}

export function toResponsesBody(messages, model, { stream = false, store = false, fastMode = false, allowMaxTokens = true } = {}) {
  const sys = [];
  const input = [];
  for (const m of messages || []) {
    if (m.role === 'system') { sys.push(String(m.content || '')); continue; }
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    if (Array.isArray(m.content)) {
      const parts = [];
      for (const p of m.content) {
        if (p?.type === 'text') parts.push({ type: role === 'assistant' ? 'output_text' : 'input_text', text: String(p.text || '') });
        else if (p?.type === 'image_url' && p.image_url?.url) parts.push({ type: 'input_image', image_url: String(p.image_url.url) });
      }
      input.push({ role, content: parts.length ? parts : [{ type: role === 'assistant' ? 'output_text' : 'input_text', text: '' }] });
    } else {
      input.push({ role, content: String(m.content || '') });
    }
  }
  const body = {
    model,
    input: input.length ? input : [{ role: 'user', content: '你好' }],
    instructions: sys.length ? sys.join('\n\n') : 'You are a helpful assistant.',
    store: !!store,
    ...(stream ? { stream: true } : {}),
    ...(fastMode && allowMaxTokens ? { max_output_tokens: 480 } : {}),
    ...(fastMode && FAST_REASONING_RE.test(String(model || '')) ? { reasoning: { effort: 'low' } } : {})
  };
  return body;
}

export function extractResponsesText(data) {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) return data.output_text.trim();
  const out = [];
  for (const item of (Array.isArray(data?.output) ? data.output : [])) {
    if (typeof item?.text === 'string') out.push(item.text);
    for (const c of (Array.isArray(item?.content) ? item.content : [])) {
      if (typeof c?.text === 'string') out.push(c.text);
    }
  }
  return out.join('\n').trim();
}

export function parseResponsesSse(rawText = '') {
  let acc = '';
  let doneText = '';
  let completedText = '';
  let usage = null;
  let error = '';
  const frames = String(rawText || '').replace(/\r\n/g, '\n').split('\n\n');
  for (const frame of frames) {
    const dataLines = [];
    for (const line of frame.split('\n')) {
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    const payload = dataLines.join('\n').trim();
    if (!payload || payload === '[DONE]') continue;
    let ev = null;
    try { ev = JSON.parse(payload); } catch { continue; }
    if (!ev || typeof ev !== 'object') continue;
    if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string') {
      acc += ev.delta;
    } else if (ev.type === 'response.output_text.done' && typeof ev.text === 'string' && ev.text.trim()) {
      doneText = ev.text;
    } else if (ev.type === 'response.completed' && ev.response) {
      if (ev.response.usage) usage = ev.response.usage;
      const t = extractResponsesText(ev.response);
      if (t) completedText = t;
    } else if (ev.type === 'response.failed') {
      error = String(ev.response?.error?.message || ev.error?.message || '响应失败');
    } else if (ev.type === 'error') {
      error = String(ev.error?.message || ev.message || '响应失败');
    }
  }
  const text = (acc || doneText || completedText).trim();
  return { text, usage: usage || {}, error };
}

function toAnthropicBody(messages, model, temperature, maxTokens = 2048) {
  const sys = [];
  const userMsgs = [];
  for (const m of messages || []) {
    if (m.role === 'system') { sys.push(String(m.content || '')); continue; }
    if (Array.isArray(m.content)) {
      const blocks = [];
      for (const part of m.content) {
        if (part?.type === 'text') blocks.push({ type: 'text', text: String(part.text || '') });
        else if (part?.type === 'image_url') {
          const u = String(part.image_url?.url || '');
          const dm = u.match(/^data:(image\/[^;]+);base64,(.+)$/s);
          if (dm) blocks.push({ type: 'image', source: { type: 'base64', media_type: dm[1], data: dm[2] } });
        }
      }
      userMsgs.push({ role: m.role || 'user', content: blocks.length ? blocks : [{ type: 'text', text: '' }] });
    } else {
      userMsgs.push({ role: m.role || 'user', content: String(m.content || '') });
    }
  }
  const body = { model, max_tokens: maxTokens, temperature, messages: userMsgs.length ? userMsgs : [{ role: 'user', content: '你好' }] };
  if (sys.length) body.system = sys.join('\n\n');
  return body;
}

export async function complete(messages, override) {
  const host = (!override?.apiKey && !override?.accountId && !override?.baseUrl) ? getHostAiAdapter() : null;
  if (host) {
    const rawMsgs = Array.isArray(messages) ? messages : [];
    let msgBytes = 0;
    try { msgBytes = JSON.stringify(rawMsgs).length; } catch { throw new Error('宿主 AI 消息不可序列化'); }
    if (msgBytes > 524288) throw new Error('宿主 AI 请求体过大');
    const rawTemp = Number(override?.temperature);
    const safeTemp = Number.isFinite(rawTemp) ? Math.max(0, Math.min(2, rawTemp)) : 0.3;
    const rawMeta = (override?.meta && typeof override.meta === 'object' && !Array.isArray(override.meta)) ? override.meta : {};
    const safeMeta = {};
    for (const k of ['source', 'bookTitle', 'action', 'kind']) {
      if (rawMeta[k] != null && (typeof rawMeta[k] === 'string' || typeof rawMeta[k] === 'number' || typeof rawMeta[k] === 'boolean')) {
        safeMeta[k] = String(rawMeta[k]).slice(0, 240);
      }
    }
    const res = await host.complete({
      messages: rawMsgs,
      model: String(override?.model || '').slice(0, 120),
      temperature: safeTemp,
      meta: safeMeta
    });
    const text = typeof res === 'string' ? res : String(res?.content ?? res?.text ?? '');
    const reasoning = typeof res === 'object' ? String(res?.reasoning ?? res?.reasoning_content ?? '') : '';
    const out = text.slice(0, 524288).trim();
    if (!out) throw new Error('宿主 AI 没有返回文字');
    const safeReasoning = reasoning.slice(0, 131072).trim();
    const u = (typeof res === 'object' && res?.usage && typeof res.usage === 'object') ? res.usage : {};
    const cleanTok = v => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.min(10000000, Math.floor(n)) : 0;
    };
    const pt = cleanTok(u.promptTokens ?? u.prompt_tokens);
    const ct = cleanTok(u.completionTokens ?? u.completion_tokens);
    const tt = cleanTok(u.totalTokens ?? u.total_tokens) || (pt + ct);
    const estIn = Math.ceil(msgBytes * 0.45);
    const estOut = Math.ceil((out.length + safeReasoning.length) * 0.65);
    recordAiUsage(tt > 0 ? { promptTokens: pt, completionTokens: ct, totalTokens: tt } : { promptTokens: estIn, completionTokens: estOut, totalTokens: estIn + estOut }, override?.model || host.name);
    return safeReasoning ? `<think>${safeReasoning}</think>\n${out}` : out;
  }
  const base = override && !override.accountId && override.apiKey ? getLegacyConfig() : getAiConfig();
  const merged = Object.assign({}, base, override || {});
  if (override?.baseUrl && !override.apiKey) {
    try {
      const ovOrigin = new URL(String(override.baseUrl)).origin;
      const baseOrigin = base?.baseUrl ? new URL(String(base.baseUrl)).origin : '';
      if (!baseOrigin || ovOrigin !== baseOrigin) {
        delete merged.apiKey;
        delete merged.accountId;
        delete merged.accessToken;
        delete merged.refreshToken;
      }
    } catch {
      delete merged.apiKey;
      delete merged.accountId;
      delete merged.accessToken;
      delete merged.refreshToken;
    }
  }
  const cfg = await resolveCallConfig(merged);
  const apiKey = String(cfg.apiKey || '').replace(/[\r\n\u200b-\u200d\ufeff]+/g, '').trim();
  if (!apiKey) {
    const err = new Error('尚未连接 AI 账号');
    err.code = 'NO_KEY';
    throw err;
  }
  const model = String(cfg.model || DEFAULTS.model).trim() || DEFAULTS.model;
  let endpoint, proto;
  if (cfg.proto === 'anthropic') {
    const cleanBase = String(cfg.baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    endpoint = /\/messages$/i.test(cleanBase)
      ? cleanBase
      : (/\/v1$/i.test(cleanBase) ? `${cleanBase}/messages` : `${cleanBase}/v1/messages`);
    proto = 'anthropic';
  } else if (cfg.proto === 'openai-responses') {
    endpoint = `${String(cfg.baseUrl).replace(/\/+$/, '')}/responses`;
    proto = 'openai-responses';
  } else {
    ({ url: endpoint, proto } = resolveChatEndpoint(cfg.baseUrl, model));
  }
  if (!/^https?:\/\//i.test(endpoint)) throw new Error('服务连接无效');

  const recordAndReturn = (text, reasoning, pt, ct, tt) => {
    const out = String(text || '').trim();
    if (!out) throw new Error('模型没有返回文字');
    const estIn = Math.ceil(JSON.stringify(messages).length * 0.45);
    const estOut = Math.ceil((out.length + String(reasoning || '').length) * 0.65);
    const realTotal = Number(tt || (Number(pt || 0) + Number(ct || 0)));
    recordAiUsage(
      realTotal > 0 ? { promptTokens: Number(pt || 0), completionTokens: Number(ct || 0), totalTokens: realTotal } : { promptTokens: estIn, completionTokens: estOut, totalTokens: estIn + estOut },
      model
    );
    return reasoning ? `<think>${String(reasoning).trim()}</think>\n${out}` : out;
  };

  let directErr = '';
  try {
    const useResponsesStream = proto === 'openai-responses' && cfg.provider === 'chatgpt';
    const headers = proto === 'anthropic'
      ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
      : {
          Authorization: 'Bearer ' + apiKey,
          ...(useResponsesStream ? { Accept: 'text/event-stream' } : {})
        };
    const botUserField = cfg.provider === 'desktop' && cfg.botId
      ? { user: `zbot:${cfg.botId}${cfg.botName ? ':' + cfg.botName : ''}` }
      : {};
    const fastKey = `${endpoint}|${model}`;
    let fastMode = !!cfg.fastMode && !unsupportedFastParamCache.has(fastKey);
    let allowMaxTokens = !/^https:\/\/chatgpt\.com\//i.test(endpoint);
    const buildBody = (useFast, forceStream = useResponsesStream, withMaxTok = allowMaxTokens) => {
      if (proto === 'anthropic') return toAnthropicBody(messages, model, useFast ? 0.1 : 0.3, useFast ? 512 : 2048);
      if (proto === 'openai-responses') return toResponsesBody(messages, model, { stream: forceStream, store: false, fastMode: useFast, allowMaxTokens: withMaxTok });
      if (NO_TEMP_MODEL_RE.test(model)) {
        return useFast
          ? { model, messages, max_completion_tokens: 512, ...(FAST_REASONING_RE.test(model) ? { reasoning_effort: 'low' } : {}), ...botUserField }
          : { model, messages, ...botUserField };
      }
      return useFast
        ? { model, temperature: 0.1, max_tokens: 512, ...(FAST_REASONING_RE.test(model) ? { reasoning_effort: 'low' } : {}), messages, ...botUserField }
        : { model, temperature: 0.3, messages, ...botUserField };
    };
    let body = buildBody(fastMode, useResponsesStream, allowMaxTokens);
    const callTimeout = cfg.provider === 'desktop' ? 330000 : (fastMode ? 42000 : 90000);
    let res = await nativePostJson(endpoint, headers, body, callTimeout);
    if (!res.ok && fastMode && allowMaxTokens && (res.status === 400 || res.status === 422) && /max_output_tokens/i.test(extractApiErrorText(res.data))) {
      allowMaxTokens = false;
      body = buildBody(true, useResponsesStream, false);
      res = await nativePostJson(endpoint, headers, body, callTimeout);
    }
    if (!res.ok && fastMode && (res.status === 400 || res.status === 422) && /reasoning|effort|max_output_tokens|max_completion_tokens|unsupported|unknown|invalid/i.test(extractApiErrorText(res.data))) {
      unsupportedFastParamCache.add(fastKey);
      fastMode = false;
      body = buildBody(false, useResponsesStream, false);
      res = await nativePostJson(endpoint, headers, body, callTimeout);
    }
    if (!res.ok && proto === 'openai-responses' && !useResponsesStream && /stream must be set to true/i.test(extractApiErrorText(res.data))) {
      body = buildBody(fastMode, true);
      res = await nativePostJson(endpoint, { ...headers, Accept: 'text/event-stream' }, body, callTimeout);
    }
    if (res.status === 429 && !QUOTA_ERR_RE.test(extractApiErrorText(res.data))) {
      await new Promise(r => setTimeout(r, 1500));
      res = await nativePostJson(endpoint, headers, body, callTimeout);
    }
    if (!res.ok) {
      const apiErr = new Error(formatHttpApiError(res.status, res.data, model));
      apiErr.isHttpApiError = true;
      apiErr.status = res.status;
      apiErr.phase = 'model-request';
      if (res.status === 401 || res.status === 403) apiErr.isAuthError = true;
      throw apiErr;
    }
    if (proto === 'anthropic') {
      const blocks = Array.isArray(res.data?.content) ? res.data.content : [];
      const text = blocks.filter(b => b?.type === 'text').map(b => b.text || '').join('\n').trim();
      const u = res.data?.usage || {};
      return recordAndReturn(text, '', u.input_tokens || 0, u.output_tokens || 0, (u.input_tokens || 0) + (u.output_tokens || 0));
    }
    if (proto === 'openai-responses') {
      if (typeof res.data?._raw === 'string' && res.data._raw.includes('data:')) {
        const sse = parseResponsesSse(res.data._raw);
        if (sse.error) {
          const apiErr = new Error(sse.error);
          apiErr.isHttpApiError = true;
          apiErr.phase = 'model-response';
          throw apiErr;
        }
        const u = sse.usage || {};
        return recordAndReturn(sse.text, '', u.input_tokens || 0, u.output_tokens || 0, u.total_tokens || ((u.input_tokens || 0) + (u.output_tokens || 0)));
      }
      const text = extractResponsesText(res.data);
      const u = res.data?.usage || {};
      return recordAndReturn(text, '', u.input_tokens || 0, u.output_tokens || 0, u.total_tokens || ((u.input_tokens || 0) + (u.output_tokens || 0)));
    }
    const msgObj = res.data?.choices?.[0]?.message || {};
    const u = res.data?.usage || {};
    return recordAndReturn(msgObj.content, msgObj.reasoning_content, u.prompt_tokens || 0, u.completion_tokens || 0, u.total_tokens || 0);
  } catch (err) {
    if (err?.isHttpApiError) throw err;
    directErr = err?.name === 'AbortError' ? '连接超时' : String(err?.message || '连接失败');
  }

  const cloudApi = (() => {
    try { return String(override?.cloudApi || localStorage.getItem('zbot-cloud-api') || CLOUD_FALLBACK_DEFAULT).replace(/\/+$/, ''); }
    catch { return CLOUD_FALLBACK_DEFAULT; }
  })();
  if (cloudApi && !cfg.accountId && !isPrivateHostUrl(endpoint)) {
    try {
      const proxyRes = await nativePostJson(
        `${cloudApi}/api/ai/chat`,
        { 'X-User-Api-Key': apiKey, 'X-User-Base-Url': cfg.baseUrl || '', 'X-User-Model': model },
        { messages, temperature: 0.3 },
        55000
      );
      if (proxyRes.ok && proxyRes.data?.ok) {
        const u = proxyRes.data.usage || {};
        return recordAndReturn(proxyRes.data.content, proxyRes.data.reasoning, u.prompt_tokens || 0, u.completion_tokens || 0, u.total_tokens || 0);
      }
      if (proxyRes.data?.error) {
        throw new Error(formatHttpApiError(proxyRes.data.status || proxyRes.status, { error: proxyRes.data.error }, model));
      }
    } catch (pErr) {
      if (pErr?.message && /401|402|403|404|429|额度|授权|模型/.test(pErr.message)) throw pErr;
      throw new Error(`无法连接模型服务：${directErr}`);
    }
  }
  const netErr = new Error(`网络波动，暂时未能连上模型服务（已自动重试 3 次）：${directErr}`);
  netErr.isNetworkError = true;
  netErr.phase = 'transport';
  throw netErr;
}

export function explainText(quote, context = '') {
  return complete([
    { role: 'system', content: '你是阅读助手。用简体中文解释用户选中的文字。先用一句大白话说出意思，再给两到三个理解角度，并点出其中的概念。不要编造选段里没有的情节。全部控制在 220 字以内。' },
    { role: 'user', content: `${context ? '出处：' + context + '\n\n' : ''}选中文字：\n${quote}` }
  ]);
}

export function askText(question, quote, context = '') {
  return complete([
    { role: 'system', content: '你是个人知识助手。只根据给出的摘录和笔记用简体中文回答，语气直接。回答里点明依据来自摘录的哪一句。材料不够时直接说不够，不要补故事。' },
    { role: 'user', content: `摘录：\n${quote}\n\n${context ? '笔记：\n' + context + '\n\n' : ''}问题：${question}` }
  ]);
}

export function testAi(override) {
  return complete([{ role: 'user', content: '只回复这四个字：已经连通' }], override);
}

export async function transcribeAudio(base64, mimeType = 'audio/mp4') {
  const cfg = getAiConfig();
  if (!cfg.apiKey) {
    const err = new Error('尚未连接 AI 账号');
    err.code = 'NO_KEY';
    throw err;
  }
  const base = String(cfg.baseUrl || '').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw new Error('语音服务暂不可用');
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: mimeType });
  const fd = new FormData();
  fd.append('file', blob, 'voice.m4a');
  const lower = base.toLowerCase();
  const sttModel = lower.includes('siliconflow') ? 'FunAudioLLM/SenseVoiceSmall'
    : lower.includes('groq') ? 'whisper-large-v3-turbo'
      : 'whisper-1';
  fd.append('model', sttModel);
  fd.append('language', 'zh');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  let res, data = {};
  try {
    res = await fetch(base + '/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + cfg.apiKey },
      body: fd,
      signal: ctrl.signal
    });
    data = await res.json().catch(() => ({}));
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(data?.error?.message || `语音识别失败（${res.status}）`);
  return String(data?.text || '').trim();
}
