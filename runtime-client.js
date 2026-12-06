const BRIDGE_KEY = 'zone-cu-bridge';
const TOKEN_KEY = 'zone-cu-device-token';
const MAP_KEY = 'zone-runtime-bots-v1';
const TERMINAL = new Set(['completed', 'failed', 'blocked', 'cancelled', 'partial', 'waiting_approval']);

const OFFICIAL = {
  'https://api.openai.com/v1': 'openai',
  'https://openrouter.ai/api/v1': 'openrouter',
  'https://api.deepseek.com/v1': 'deepseek',
  'https://generativelanguage.googleapis.com/v1beta/openai': 'gemini',
  'https://api.siliconflow.cn/v1': 'siliconflow'
};

export const DEFAULT_HOST_GRANTS = ['read_workspace', 'code_check', 'create_report'];

export function getHost() {
  try {
    const base = (localStorage.getItem(BRIDGE_KEY) || '').replace(/\/+$/, '');
    const token = localStorage.getItem(TOKEN_KEY) || '';
    return { base, token, paired: !!(base && token) };
  } catch {
    return { base: '', token: '', paired: false };
  }
}

async function call(method, path, body) {
  const { base, token } = getHost();
  if (!base || !token) throw new Error('HOST_NOT_PAIRED');
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok === false) {
    const msg = json?.error?.message || json?.detail || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return json?.data ?? json;
}

function loadMap() {
  try { return JSON.parse(localStorage.getItem(MAP_KEY) || '{}') || {}; } catch { return {}; }
}

function saveMap(map) {
  try { localStorage.setItem(MAP_KEY, JSON.stringify(map)); } catch {}
}

function isLocalNetwork(url) {
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || h === '127.0.0.1' || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
  } catch { return false; }
}

export function providerFromAiConfig(cfg = {}) {
  const baseUrl = String(cfg.baseUrl || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  if (!baseUrl || !cfg.model) throw new Error('AI_NOT_CONFIGURED');
  if (cfg.apiKey === 'local-cli-bridge') throw new Error('CLI_BRIDGE_NOT_SUPPORTED_FOR_HOST_TASKS');
  if (OFFICIAL[baseUrl]) return { kind: 'api_key', provider: OFFICIAL[baseUrl], baseUrl };
  if (isLocalNetwork(baseUrl)) return { kind: 'local_openai_compat', provider: '', baseUrl };
  throw new Error('PROVIDER_NOT_SUPPORTED_FOR_HOST_TASKS');
}

function runtimeIdFor(localId) {
  return `rb_${String(localId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)}`;
}

export async function ensureRuntimeBot(localBot, aiCfg, { grants = DEFAULT_HOST_GRANTS } = {}) {
  if (!localBot?.id) throw new Error('NO_ACTIVE_BOT');
  const prov = providerFromAiConfig(aiCfg);
  const id = runtimeIdFor(localBot.id);
  let credentialRef = '';
  if (aiCfg.apiKey) {
    const saved = await call('POST', '/api/credentials/save', {
      name: `model_${id}`,
      secret: aiCfg.apiKey,
      kind: 'api_key',
      label: `${prov.provider || 'local'} model key`,
      botIds: [id],
      scopes: ['model']
    });
    credentialRef = saved?.item?.handle || `cred:model_${id}`;
  }
  const provider = await call('POST', '/v1/providers', {
    id: `prv_${id}`,
    kind: prov.kind,
    provider: prov.provider,
    label: prov.provider || 'Local model',
    baseUrl: prov.kind === 'api_key' ? '' : prov.baseUrl,
    model: aiCfg.model,
    credentialRef
  });
  const profile = {
    id,
    name: String(localBot.name || 'Bot').slice(0, 60),
    persona: String(localBot.rules || localBot.role || '').slice(0, 4000),
    avatar: { kind: 'bundled', id: String(localBot.shape || 'buddy'), tint: String(localBot.accent || '') },
    providerProfileId: provider.id,
    grants
  };
  await call('PUT', `/v1/bots/${encodeURIComponent(id)}`, profile);
  const map = loadMap();
  map[localBot.id] = id;
  saveMap(map);
  return id;
}

export async function submitTask(runtimeBotId, goal) {
  return call('POST', `/v1/bots/${encodeURIComponent(runtimeBotId)}/tasks`, { goal: String(goal || '').slice(0, 2000) });
}

export async function getTask(taskId) {
  return call('GET', `/v1/tasks/${encodeURIComponent(taskId)}`);
}

export async function watchTask(taskId, onEvent = () => {}, { intervalMs = 800, timeoutMs = 10 * 60 * 1000 } = {}) {
  let after = 0;
  const started = Date.now();
  for (;;) {
    const data = await call('GET', `/v1/tasks/${encodeURIComponent(taskId)}/events?after=${after}`);
    for (const ev of data?.events || []) {
      after = Math.max(after, ev.sequence || 0);
      try { onEvent(ev); } catch {}
    }
    const task = await getTask(taskId);
    if (TERMINAL.has(task.status)) return task;
    if (Date.now() - started > timeoutMs) return task;
    await new Promise(r => setTimeout(r, intervalMs));
  }
}

export async function downloadArtifactText(artifactId) {
  const { base, token } = getHost();
  const res = await fetch(`${base}/v1/artifacts/${encodeURIComponent(artifactId)}/download`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
