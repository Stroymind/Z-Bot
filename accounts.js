import { nativeGetJson, nativePostForm, nativePostJson, registerAccountResolver } from './ai.js';
import { POE_OAUTH_CLIENT_ID } from './app-config.js';
import { getCloudApi } from './sync.js';

const KEY = 'zone-ai-accounts-v1';
const DEFAULT_KEY = 'zone-ai-default-binding-v1';
const PENDING_KEY = 'zone-ai-pending-oauth-v1';
const DCR_CACHE_KEY = 'zone-oauth-dcr-cache-v1';

const CHATGPT = {
  issuer: 'https://auth.openai.com',
  authorize: 'https://auth.openai.com/api/accounts/authorize',
  token: 'https://auth.openai.com/api/accounts/oauth/token',
  revoke: 'https://auth.openai.com/api/accounts/oauth/revoke',
  resource: 'https://api.openai.com/v1',
  scopes: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
  planScope: 'chatgpt.tokens.use.direct',
  appName: 'Zbot',
  nativeRedirect: 'http://127.0.0.1:1455/auth/callback'
};

const NANOGPT = {
  issuer: 'https://nano-gpt.com',
  register: 'https://nano-gpt.com/oauth/register',
  authorize: 'https://nano-gpt.com/oauth/authorize',
  token: 'https://nano-gpt.com/oauth/token',
  revoke: 'https://nano-gpt.com/oauth/revoke',
  shortcutAuthorize: 'https://nano-gpt.com/auth',
  shortcutExchange: 'https://nano-gpt.com/api/v1/auth/keys',
  base: 'https://nano-gpt.com/api/v1',
  subModels: 'https://nano-gpt.com/api/subscription/v1/models',
  subUsage: 'https://nano-gpt.com/api/subscription/v1/usage',
  scopes: 'models.read api.use balance.read',
  appName: 'Zbot'
};

const HUGGINGFACE = {
  issuer: 'https://huggingface.co',
  register: 'https://huggingface.co/oauth/register',
  authorize: 'https://huggingface.co/oauth/authorize',
  token: 'https://huggingface.co/oauth/token',
  userinfo: 'https://huggingface.co/oauth/userinfo',
  base: 'https://router.huggingface.co/v1',
  scopes: 'openid profile inference-api',
  appName: 'Zbot'
};

const POE = {
  authorize: 'https://poe.com/oauth/authorize',
  token: 'https://poe.com/oauth/token',
  base: 'https://api.poe.com/v1'
};

const OPENROUTER = {
  authorize: 'https://openrouter.ai/auth',
  exchange: 'https://openrouter.ai/api/v1/auth/keys',
  base: 'https://openrouter.ai/api/v1'
};

const OPENAI = {
  base: 'https://api.openai.com/v1'
};

const CLAUDE = {
  base: 'https://api.anthropic.com/v1'
};

const GEMINI = {
  base: 'https://generativelanguage.googleapis.com/v1beta/openai'
};

export const PROVIDERS = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    proto: 'openai-responses',
    baseUrl: CHATGPT.resource,
    tools: true,
    bg: '#0D0D0D',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3.2a4.3 4.3 0 0 1 4.1 3 4.3 4.3 0 0 1 3.4 5.9 4.3 4.3 0 0 1-3.6 6.3 4.3 4.3 0 0 1-7.8.4 4.3 4.3 0 0 1-3.4-5.9 4.3 4.3 0 0 1 3.6-6.3A4.3 4.3 0 0 1 12 3.2z"/><path d="M9.3 9.2v5.6l4.9 2.8M14.7 14.8V9.2L9.8 6.4"/></svg>'
  },
  {
    id: 'openai',
    name: 'ChatGPT / OpenAI',
    proto: 'openai',
    baseUrl: OPENAI.base,
    tools: true,
    bg: '#0D0D0D',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3.2a4.3 4.3 0 0 1 4.1 3 4.3 4.3 0 0 1 3.4 5.9 4.3 4.3 0 0 1-3.6 6.3 4.3 4.3 0 0 1-7.8.4 4.3 4.3 0 0 1-3.4-5.9 4.3 4.3 0 0 1 3.6-6.3A4.3 4.3 0 0 1 12 3.2z"/><path d="M9.3 9.2v5.6l4.9 2.8M14.7 14.8V9.2L9.8 6.4"/></svg>'
  },
  {
    id: 'gemini',
    name: 'Gemini',
    proto: 'openai',
    baseUrl: GEMINI.base,
    tools: true,
    bg: '#2563EB',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5c.8 4.9 4.6 8.7 9.5 9.5-4.9.8-8.7 4.6-9.5 9.5-.8-4.9-4.6-8.7-9.5-9.5 4.9-.8 8.7-4.6 9.5-9.5z"/></svg>'
  },
  {
    id: 'claude',
    name: 'Claude',
    proto: 'anthropic',
    baseUrl: CLAUDE.base,
    tools: true,
    bg: '#D97757',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3L6.3 17.7"/></svg>'
  },
  {
    id: 'nanogpt',
    name: 'NanoGPT',
    proto: 'openai',
    baseUrl: NANOGPT.base,
    tools: true,
    bg: '#1D4ED8',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 18V6l12 12V6"/></svg>'
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    proto: 'openai',
    baseUrl: HUGGINGFACE.base,
    tools: true,
    bg: '#FFD21E',
    fg: '#1F1B0E',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="9.2" cy="10.2" r="1" fill="currentColor"/><circle cx="14.8" cy="10.2" r="1" fill="currentColor"/><path d="M8.6 14.2c1 1.6 2.2 2.3 3.4 2.3s2.4-.7 3.4-2.3"/></svg>'
  },
  {
    id: 'poe',
    name: 'Poe',
    proto: 'openai',
    baseUrl: POE.base,
    tools: true,
    bg: '#5B4BFF',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18V6h5.4a3.6 3.6 0 1 1 0 7.2H7"/></svg>'
  },
  {
    id: 'desktop',
    name: 'Zbot Server',
    proto: 'openai',
    baseUrl: 'http://127.0.0.1:8787/v1',
    tools: false,
    bg: '#14171F',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="12" rx="2.4"/><path d="M8 20h8M12 16v4"/></svg>'
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    proto: 'openai',
    baseUrl: OPENROUTER.base,
    tools: true,
    bg: '#EEF0F5',
    fg: '#1F2430',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 11L15.6 7.2M8.5 13l7.1 3.8"/></svg>'
  }
];

export function providerById(id) {
  return PROVIDERS.find(p => p.id === id) || null;
}

function readAll() {
  try {
    const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(arr) ? arr.filter(a => a && a.id && a.provider) : [];
  } catch { return []; }
}

function writeAll(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {}
  try { window.dispatchEvent(new CustomEvent('zbot:accounts-changed')); } catch {}
}

export function listAccounts() { return readAll(); }

export function getAccount(id) { return readAll().find(a => a.id === id) || null; }

export function usableAccounts() {
  return readAll().filter(a => a.status === 'ready' && Array.isArray(a.models) && a.models.length);
}

export function hasUsableAccount() { return usableAccounts().length > 0; }

function upsert(acc) {
  const list = readAll();
  const i = list.findIndex(a => a.id === acc.id);
  if (i >= 0) list[i] = { ...list[i], ...acc };
  else list.push(acc);
  writeAll(list);
  return list.find(a => a.id === acc.id);
}

export function removeAccount(id) {
  const acc = getAccount(id);
  writeAll(readAll().filter(a => a.id !== id));
  const def = getDefaultBinding();
  if (def?.accountId === id) {
    try { localStorage.removeItem(DEFAULT_KEY); } catch {}
  }
  if (acc?.provider === 'chatgpt' && acc.refreshToken) {
    nativePostForm(CHATGPT.revoke, { token: acc.refreshToken, token_type_hint: 'refresh_token', client_id: acc.clientId || '' }).catch(() => {});
  }
  if (acc?.provider === 'nanogpt' && acc.accessToken) {
    nativePostForm(NANOGPT.revoke, { token: acc.accessToken, ...(acc.clientId ? { client_id: acc.clientId } : {}) }).catch(() => {});
  }
}

export function allModelOptions() {
  const out = [];
  for (const acc of usableAccounts()) {
    for (const m of acc.models) {
      out.push({ accountId: acc.id, accountLabel: accountLabel(acc), provider: acc.provider, model: m.id, name: m.name || m.id, tag: m.tag || '' });
    }
  }
  return out;
}

export function accountLabel(acc) {
  if (!acc) return '';
  const p = providerById(acc.provider);
  const name = p?.name || acc.provider;
  const who = acc.email || acc.label || '';
  return who && who.toLowerCase() !== name.toLowerCase() ? `${name} · ${who}` : name;
}

export function getDefaultBinding() {
  try {
    const b = JSON.parse(localStorage.getItem(DEFAULT_KEY) || 'null');
    if (b && b.accountId && b.model && getAccount(b.accountId)) return b;
  } catch {}
  const acc = usableAccounts()[0];
  if (!acc) return null;
  return { accountId: acc.id, model: acc.defaultModel || acc.models[0].id };
}

export function setDefaultBinding(binding) {
  if (!binding?.accountId || !binding?.model) return;
  try { localStorage.setItem(DEFAULT_KEY, JSON.stringify({ accountId: binding.accountId, model: binding.model })); } catch {}
}

export function validateBinding(binding) {
  if (!binding?.accountId || !binding?.model) return { ok: false, reason: 'unbound' };
  const acc = getAccount(binding.accountId);
  if (!acc) return { ok: false, reason: 'account-removed' };
  if (acc.status !== 'ready') return { ok: false, reason: 'account-' + (acc.status || 'unavailable'), account: acc };
  if (!acc.models?.some(m => m.id === binding.model)) return { ok: false, reason: 'model-unavailable', account: acc };
  return { ok: true, account: acc };
}

export function configForBinding(binding, botMeta = null) {
  const acc = binding?.accountId ? getAccount(binding.accountId) : null;
  if (!acc) return null;
  const p = providerById(acc.provider);
  return {
    accountId: acc.id,
    provider: acc.provider,
    proto: p?.proto || 'openai',
    baseUrl: acc.baseUrl || p?.baseUrl || '',
    apiKey: acc.accessToken || '',
    model: binding.model,
    tools: p?.tools !== false,
    ...(botMeta?.id ? { botId: botMeta.id, botName: botMeta.name || '' } : {})
  };
}

async function resolveCallConfig(cfg) {
  if (!cfg?.accountId) return cfg;
  let acc = getAccount(cfg.accountId);
  if (!acc) {
    const err = new Error('This bot is bound to an AI account that is no longer connected.');
    err.code = 'ACCOUNT_REMOVED';
    throw err;
  }
  if (acc.provider === 'chatgpt') acc = await ensureFreshChatGPT(acc);
  else if (acc.provider === 'huggingface') acc = await ensureFreshHuggingFace(acc);
  const p = providerById(acc.provider);
  return {
    ...cfg,
    provider: acc.provider,
    proto: p?.proto || cfg.proto,
    baseUrl: acc.baseUrl || p?.baseUrl || cfg.baseUrl,
    apiKey: acc.accessToken || ''
  };
}
registerAccountResolver(resolveCallConfig);

function b64url(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomToken(n = 32) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b64url(b);
}

async function pkcePair() {
  const verifier = randomToken(32);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(digest) };
}

function decodeJwtPayload(jwt) {
  try {
    const part = String(jwt || '').split('.')[1] || '';
    const pad = part.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((part.length + 3) % 4);
    const bin = atob(pad);
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch { return null; }
}

function getHostId() {
  try {
    let id = localStorage.getItem('zone-ai-host-id');
    if (!id) {
      id = `urn:uuid:${crypto.randomUUID ? crypto.randomUUID() : randomToken(16)}`;
      localStorage.setItem('zone-ai-host-id', id);
    }
    return id;
  } catch { return ''; }
}

function isNativeAuthAvailable() {
  return !!(typeof window !== 'undefined' && window.ZoneNativeHaptic?.openInAppAuth);
}

function webLoopbackRedirect() {
  try {
    const u = new URL(location.href);
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
      return `http://127.0.0.1:${u.port || '80'}/auth/callback`;
    }
  } catch {}
  return '';
}

function savePending(p) { try { sessionStorage.setItem(PENDING_KEY, JSON.stringify(p)); } catch {} }
function takePending() {
  try {
    const p = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
    sessionStorage.removeItem(PENDING_KEY);
    return p;
  } catch { return null; }
}

function apiErrorText(res) {
  const d = res?.data || {};
  const e = d.error;
  if (e && typeof e === 'object') return String(e.message || e.code || '').trim();
  if (typeof e === 'string') return e + (d.error_description ? `: ${d.error_description}` : '');
  return String(d.message || d.detail || d._raw || '').slice(0, 200) || `HTTP ${res?.status || '?'}`;
}

function openAuthorization(url, providerName, redirectMode) {
  if (isNativeAuthAvailable()) {
    return new Promise((resolve, reject) => {
      window.__onZoneAuthResult = res => {
        window.__onZoneAuthResult = null;
        if (res?.ok && res.code) resolve({ code: res.code, state: res.state || '', callbackUrl: res.callbackUrl || '' });
        else if (res?.error) reject(new Error(String(res.error)));
        else reject(Object.assign(new Error('Sign-in was cancelled.'), { code: 'CANCELLED' }));
      };
      window.ZoneNativeHaptic.openInAppAuth(`ai-account:${redirectMode}`, url, providerName, '[]');
    });
  }
  location.href = url;
  return new Promise(() => {});
}

function readDcrCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(DCR_CACHE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

function writeDcrCache(map) {
  try { localStorage.setItem(DCR_CACHE_KEY, JSON.stringify(map)); } catch {}
}

function clearDynamicClientCache(providerId) {
  const map = readDcrCache();
  let changed = false;
  for (const k of Object.keys(map)) {
    if (k.startsWith(`${providerId}:`)) { delete map[k]; changed = true; }
  }
  if (changed) writeDcrCache(map);
}

async function registerDynamicOAuthClient(providerId, registerUrl, payload, redirectUri) {
  const cacheKey = `${providerId}:${redirectUri}`;
  const cache = readDcrCache();
  const cached = cache[cacheKey];
  if (cached?.clientId && Date.now() - Number(cached.at || 0) < 30 * 24 * 3600 * 1000) {
    return String(cached.clientId);
  }
  const res = await nativePostJson(registerUrl, { Accept: 'application/json' }, payload, 15000);
  const clientId = String(res?.data?.client_id || '').trim();
  if (!res.ok || !clientId) {
    throw new Error(`Dynamic OAuth client registration failed (${res.status || '?'}): ${apiErrorText(res)}`);
  }
  cache[cacheKey] = { clientId, redirectUri, at: Date.now() };
  writeDcrCache(cache);
  return clientId;
}

export function chatgptRedirectUri() {
  if (isNativeAuthAvailable()) return CHATGPT.nativeRedirect;
  return webLoopbackRedirect();
}

export function providerRedirectUri(providerId) {
  if (isNativeAuthAvailable()) return CHATGPT.nativeRedirect;
  const loopback = webLoopbackRedirect();
  if (providerId === 'chatgpt') return loopback;
  if (loopback) return loopback;
  try {
    const u = new URL(location.href);
    if (u.protocol === 'https:') return `${u.origin}${u.pathname}`;
  } catch {}
  return '';
}

export function canConnect(providerId) {
  if (providerId === 'chatgpt') return !!chatgptRedirectUri();
  if (providerId === 'nanogpt') return !!providerRedirectUri('nanogpt');
  if (providerId === 'huggingface') return !!providerRedirectUri('huggingface');
  if (providerId === 'poe') return !!String(POE_OAUTH_CLIENT_ID || '').trim() && !!providerRedirectUri('poe');
  return true;
}

export async function connectChatGPT({ reconsent = false, accountId = '' } = {}) {
  const redirectUri = chatgptRedirectUri();
  if (!redirectUri) {
    const err = new Error('ChatGPT sign-in requires the Zbot app or opening Zbot on 127.0.0.1.');
    err.code = 'NO_REDIRECT';
    throw err;
  }
  const prev = accountId ? getAccount(accountId) : null;
  const { verifier, challenge } = await pkcePair();
  const state = randomToken(24);
  const nonce = randomToken(24);
  const params = new URLSearchParams({
    client_id: prev?.clientId || 'dynamic_agent_client',
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: CHATGPT.scopes,
    resource: CHATGPT.resource,
    state,
    nonce,
    code_challenge_method: 'S256',
    code_challenge: challenge
  });
  const hostId = getHostId();
  if (hostId) params.set('ext_agent_host_id', hostId);
  if (!prev?.clientId) params.set('agent_name_hint', CHATGPT.appName);
  if (prev?.email) params.set('login_hint', prev.email);
  if (reconsent) params.set('prompt', 'consent');
  const url = `${CHATGPT.authorize}?${params.toString()}`;
  savePending({ provider: 'chatgpt', verifier, state, nonce, redirectUri, accountId: prev?.id || '', at: Date.now() });
  const cb = await openAuthorization(url, 'ChatGPT', 'chatgpt');
  const pending = takePending() || { verifier, state, nonce, redirectUri, accountId: prev?.id || '' };
  return finishChatGPT(cb, pending);
}

async function finishChatGPT(cb, pending) {
  if (!cb?.code) throw new Error('ChatGPT did not return an authorization code.');
  if (pending.state && cb.state && cb.state !== pending.state) throw new Error('Sign-in state mismatch. Please try again.');
  let clientId = '';
  try { clientId = new URL(cb.callbackUrl).searchParams.get('client_id') || ''; } catch {}
  const prev = pending.accountId ? getAccount(pending.accountId) : null;
  clientId = clientId || prev?.clientId || '';
  if (!clientId) throw new Error('ChatGPT did not return a client registration. Please try again.');
  const res = await nativePostForm(CHATGPT.token, {
    grant_type: 'authorization_code',
    client_id: clientId,
    code: cb.code,
    code_verifier: pending.verifier,
    redirect_uri: pending.redirectUri,
    resource: CHATGPT.resource
  });
  if (!res.ok) throw new Error(`ChatGPT sign-in failed: ${apiErrorText(res)}`);
  const d = res.data || {};
  const claims = decodeJwtPayload(d.id_token);
  if (!claims) throw new Error('ChatGPT did not return a verifiable identity.');
  if (pending.nonce && claims.nonce && claims.nonce !== pending.nonce) throw new Error('Identity nonce mismatch. Please sign in again.');
  if (claims.iss && claims.iss !== CHATGPT.issuer) throw new Error('Unexpected identity issuer.');
  const scopes = String(d.scope || '').split(/\s+/).filter(Boolean);
  const planGranted = scopes.includes(CHATGPT.planScope) && !!d.access_token;
  const id = prev?.id || `chatgpt-${String(claims.sub || randomToken(6)).replace(/[^a-z0-9]/gi, '').slice(-12)}`;
  const acc = upsert({
    id,
    provider: 'chatgpt',
    email: claims.email || '',
    label: claims.name || claims.email || 'ChatGPT',
    clientId,
    accessToken: d.access_token || '',
    refreshToken: d.refresh_token || prev?.refreshToken || '',
    expiresAt: Date.now() + Number(d.expires_in || 3600) * 1000,
    scopes,
    connectedAt: prev?.connectedAt || Date.now(),
    status: planGranted ? 'checking' : 'no-plan-access',
    lastError: planGranted ? '' : 'Signed in, but ChatGPT Plus/Pro plan usage was not granted on the consent screen.'
  });
  if (!planGranted) return acc;
  return refreshModels(acc.id);
}

async function ensureFreshChatGPT(acc) {
  if (acc.accessToken && Number(acc.expiresAt || 0) - Date.now() > 90 * 1000) return acc;
  if (!acc.refreshToken) {
    upsert({ id: acc.id, status: 'expired', lastError: 'ChatGPT session expired. Sign in again.' });
    const err = new Error('ChatGPT session expired. Reconnect the account in Settings → AI accounts.');
    err.code = 'AUTH_EXPIRED';
    throw err;
  }
  const res = await nativePostForm(CHATGPT.token, {
    grant_type: 'refresh_token',
    client_id: acc.clientId,
    refresh_token: acc.refreshToken,
    resource: CHATGPT.resource
  });
  if (!res.ok || !res.data?.access_token) {
    const msg = apiErrorText(res);
    if (res.status === 400 || res.status === 401) upsert({ id: acc.id, status: 'expired', lastError: msg });
    const err = new Error(`Could not refresh the ChatGPT session: ${msg}`);
    err.code = 'AUTH_EXPIRED';
    throw err;
  }
  const d = res.data;
  return upsert({
    id: acc.id,
    accessToken: d.access_token,
    refreshToken: d.refresh_token || acc.refreshToken,
    expiresAt: Date.now() + Number(d.expires_in || 3600) * 1000,
    scopes: d.scope ? String(d.scope).split(/\s+/) : acc.scopes,
    status: acc.status === 'expired' ? 'ready' : acc.status
  });
}

async function fetchChatGPTModels(acc) {
  const fresh = await ensureFreshChatGPT(acc);
  const res = await nativeGetJson(`${CHATGPT.resource}/models`, { Authorization: `Bearer ${fresh.accessToken}`, Accept: 'application/json' });
  if (!res.ok) throw new Error(`Model list unavailable (${res.status}): ${apiErrorText(res)}`);
  const d = res.data || {};
  if (Array.isArray(d.models)) {
    return d.models
      .filter(m => m && m.visibility === 'list' && m.slug)
      .map(m => ({ id: String(m.slug), name: String(m.display_name || m.slug) }));
  }
  if (Array.isArray(d.data)) return d.data.filter(m => m?.id).map(m => ({ id: String(m.id), name: String(m.id) }));
  throw new Error('ChatGPT returned an unexpected model catalog.');
}

export async function connectOpenRouter() {
  const { verifier, challenge } = await pkcePair();
  const native = isNativeAuthAvailable();
  const callback = native ? CHATGPT.nativeRedirect : `${location.origin}${location.pathname}?or_oauth=1`;
  savePending({ provider: 'openrouter', verifier, at: Date.now() });
  const url = `${OPENROUTER.authorize}?callback_url=${encodeURIComponent(callback)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`;
  const cb = await openAuthorization(url, 'OpenRouter', 'openrouter');
  const pending = takePending() || { verifier };
  return finishOpenRouter(cb.code, pending.verifier);
}

async function finishOpenRouter(code, verifier) {
  const res = await nativePostJson(OPENROUTER.exchange, {}, { code, code_verifier: verifier, code_challenge_method: 'S256' }, 20000);
  const token = String(res?.data?.key || '').trim();
  if (!res.ok || !token) throw new Error(`OpenRouter sign-in failed: ${apiErrorText(res)}`);
  let label = 'OpenRouter';
  try {
    const info = await nativeGetJson(`${OPENROUTER.base}/key`, { Authorization: `Bearer ${token}` });
    if (info.ok && info.data?.data?.label) label = String(info.data.data.label);
  } catch {}
  const acc = upsert({
    id: `openrouter-${token.slice(-8)}`,
    provider: 'openrouter',
    label,
    accessToken: token,
    connectedAt: Date.now(),
    status: 'checking'
  });
  return refreshModels(acc.id);
}

const OPENROUTER_FEATURED = [
  'anthropic/claude-sonnet', 'anthropic/claude-opus', 'openai/gpt-5', 'google/gemini-2.5-pro',
  'google/gemini-2.5-flash', 'deepseek/deepseek', 'x-ai/grok', 'qwen/qwen3', 'moonshotai/kimi'
];

async function fetchOpenRouterModels(acc) {
  const res = await nativeGetJson(`${OPENROUTER.base}/models`, { Authorization: `Bearer ${acc.accessToken}` });
  if (!res.ok || !Array.isArray(res.data?.data)) throw new Error(`Model list unavailable (${res.status}): ${apiErrorText(res)}`);
  const models = res.data.data
    .filter(m => m?.id && (m.architecture?.output_modalities || ['text']).includes('text'))
    .map(m => {
      const featured = OPENROUTER_FEATURED.findIndex(p => m.id.startsWith(p));
      const tools = Array.isArray(m.supported_parameters) ? m.supported_parameters.includes('tools') : false;
      return { id: m.id, name: m.name || m.id, tag: m.id.endsWith(':free') ? 'free' : '', rank: featured < 0 ? 99 : featured, tools };
    });
  models.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return models.map(({ rank, ...m }) => m);
}

const NANOGPT_FEATURED = [
  'deepseek/', 'qwen/', 'moonshotai/', 'kimi', 'z-ai/glm', 'anthropic/claude',
  'claude-', 'google/gemini', 'gemini-', 'openai/gpt-5', 'gpt-5', 'x-ai/grok', 'grok-', 'meta-llama/', 'mistralai/'
];

export async function connectNanoGPT({ accountId = '' } = {}) {
  const redirectUri = providerRedirectUri('nanogpt');
  if (!redirectUri) {
    const err = new Error('NanoGPT sign-in requires the Zbot app, HTTPS, or opening Zbot on 127.0.0.1.');
    err.code = 'NO_REDIRECT';
    throw err;
  }
  const prev = accountId ? getAccount(accountId) : null;
  const { verifier, challenge } = await pkcePair();
  const state = randomToken(24);
  let clientId = (prev?.clientId && prev?.clientRedirectUri === redirectUri) ? prev.clientId : '';
  let mode = 'oauth';
  if (!clientId) {
    try {
      clientId = await registerDynamicOAuthClient('nanogpt', NANOGPT.register, {
        client_name: NANOGPT.appName,
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none'
      }, redirectUri);
    } catch {
      mode = 'shortcut';
    }
  }
  let url = '';
  if (mode === 'oauth' && clientId) {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: NANOGPT.scopes,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    });
    url = `${NANOGPT.authorize}?${params.toString()}`;
  } else {
    mode = 'shortcut';
    const params = new URLSearchParams({
      callback_url: redirectUri,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state
    });
    url = `${NANOGPT.shortcutAuthorize}?${params.toString()}`;
  }
  savePending({ provider: 'nanogpt', mode, clientId, verifier, state, redirectUri, accountId: prev?.id || '', at: Date.now() });
  const cb = await openAuthorization(url, 'NanoGPT', 'nanogpt');
  const pending = takePending() || { provider: 'nanogpt', mode, clientId, verifier, state, redirectUri, accountId: prev?.id || '' };
  return finishNanoGPT(cb, pending);
}

async function finishNanoGPT(cb, pending) {
  if (!cb?.code) throw new Error('NanoGPT did not return an authorization code.');
  if (pending.state && cb.state && cb.state !== pending.state) throw new Error('Sign-in state mismatch. Please try again.');
  let res;
  if (pending.mode === 'oauth' && pending.clientId) {
    res = await nativePostForm(NANOGPT.token, {
      grant_type: 'authorization_code',
      client_id: pending.clientId,
      redirect_uri: pending.redirectUri,
      code: cb.code,
      code_verifier: pending.verifier
    });
    if (!res.ok && String(res?.data?.error || '') === 'invalid_client') {
      clearDynamicClientCache('nanogpt');
    }
  } else {
    res = await nativePostJson(NANOGPT.shortcutExchange, {}, {
      code: cb.code,
      code_verifier: pending.verifier
    }, 20000);
  }
  const d = res?.data || {};
  const token = String(d.access_token || d.key || '').trim();
  if (!res.ok || !token) throw new Error(`NanoGPT sign-in failed: ${apiErrorText(res)}`);
  let subscriptionActive = false;
  let label = 'NanoGPT';
  try {
    const uRes = await nativeGetJson(NANOGPT.subUsage, { Authorization: `Bearer ${token}`, Accept: 'application/json' }, 10000);
    if (uRes.ok && uRes.data) {
      subscriptionActive = !!(uRes.data.active || uRes.data.hasSubscription || uRes.data.subscribed || uRes.data.state === 'active' || uRes.data.limits);
      if (subscriptionActive) label = 'NanoGPT · Pro Sub';
    }
  } catch {}
  const prev = pending.accountId ? getAccount(pending.accountId) : null;
  const id = prev?.id || `nanogpt-${token.replace(/[^a-z0-9]/gi, '').slice(-10) || randomToken(5)}`;
  const acc = upsert({
    id,
    provider: 'nanogpt',
    label,
    clientId: pending.clientId || prev?.clientId || '',
    clientRedirectUri: pending.redirectUri || prev?.clientRedirectUri || '',
    accessToken: token,
    scopes: String(d.scope || '').split(/\s+/).filter(Boolean),
    subscriptionActive,
    connectedAt: prev?.connectedAt || Date.now(),
    status: 'checking',
    lastError: ''
  });
  return refreshModels(acc.id);
}

async function fetchNanoGPTModels(acc) {
  const headers = { Authorization: `Bearer ${acc.accessToken}`, Accept: 'application/json' };
  const [subRes, allRes] = await Promise.all([
    nativeGetJson(NANOGPT.subModels, headers, 15000).catch(() => ({ ok: false, data: {} })),
    nativeGetJson(`${NANOGPT.base}/models`, headers, 15000)
  ]);
  const subList = Array.isArray(subRes?.data?.data) ? subRes.data.data : [];
  const allList = Array.isArray(allRes?.data?.data) ? allRes.data.data : [];
  if (!subList.length && !allList.length) {
    throw new Error(`Model list unavailable (${allRes?.status || subRes?.status || '?'}): ${apiErrorText(allRes)}`);
  }
  const subSet = new Set(subList.filter(m => m?.id).map(m => String(m.id)));
  const byId = new Map();
  for (const m of [...subList, ...allList]) {
    const id = String(m?.id || '').trim();
    if (!id || byId.has(id)) continue;
    const low = id.toLowerCase();
    const isSub = subSet.has(id);
    const featIdx = NANOGPT_FEATURED.findIndex(p => low.startsWith(p) || low.includes('/' + p));
    const rank = (isSub ? 0 : 20) + (featIdx < 0 ? 15 : featIdx);
    byId.set(id, {
      id,
      name: String(m.name || id),
      tag: isSub ? 'sub' : '',
      tools: true,
      rank
    });
  }
  const models = [...byId.values()];
  models.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return models.map(({ rank, ...m }) => m);
}

const HF_FEATURED = [
  'deepseek-ai/', 'qwen/', 'moonshotai/', 'zai-org/', 'meta-llama/',
  'google/gemma', 'mistralai/', 'minimaxai/', 'openai/gpt-oss', 'nvidia/'
];

export async function connectHuggingFace({ accountId = '' } = {}) {
  const redirectUri = providerRedirectUri('huggingface');
  if (!redirectUri) {
    const err = new Error('Hugging Face sign-in requires the Zbot app, HTTPS, or opening Zbot on 127.0.0.1.');
    err.code = 'NO_REDIRECT';
    throw err;
  }
  const prev = accountId ? getAccount(accountId) : null;
  const { verifier, challenge } = await pkcePair();
  const state = randomToken(24);
  const reusedClient = (prev?.clientId && prev?.clientRedirectUri === redirectUri) ? prev.clientId : '';
  const clientId = reusedClient || await registerDynamicOAuthClient('huggingface', HUGGINGFACE.register, {
    client_name: HUGGINGFACE.appName,
    redirect_uris: [redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    scope: HUGGINGFACE.scopes
  }, redirectUri);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: HUGGINGFACE.scopes,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  });
  const url = `${HUGGINGFACE.authorize}?${params.toString()}`;
  savePending({ provider: 'huggingface', clientId, verifier, state, redirectUri, accountId: prev?.id || '', at: Date.now() });
  const cb = await openAuthorization(url, 'Hugging Face', 'huggingface');
  const pending = takePending() || { provider: 'huggingface', clientId, verifier, state, redirectUri, accountId: prev?.id || '' };
  return finishHuggingFace(cb, pending);
}

async function finishHuggingFace(cb, pending) {
  if (!cb?.code) throw new Error('Hugging Face did not return an authorization code.');
  if (pending.state && cb.state && cb.state !== pending.state) throw new Error('Sign-in state mismatch. Please try again.');
  const res = await nativePostForm(HUGGINGFACE.token, {
    grant_type: 'authorization_code',
    client_id: pending.clientId,
    code: cb.code,
    redirect_uri: pending.redirectUri,
    code_verifier: pending.verifier
  });
  if (!res.ok) {
    if (String(res?.data?.error || '') === 'invalid_client') clearDynamicClientCache('huggingface');
    throw new Error(`Hugging Face sign-in failed: ${apiErrorText(res)}`);
  }
  const d = res.data || {};
  const token = String(d.access_token || '').trim();
  if (!token) throw new Error('Hugging Face did not return an access token.');
  const claims = decodeJwtPayload(d.id_token) || {};
  let userInfo = null;
  try {
    const ui = await nativeGetJson(HUGGINGFACE.userinfo, { Authorization: `Bearer ${token}`, Accept: 'application/json' }, 10000);
    if (ui.ok && ui.data) userInfo = ui.data;
  } catch {}
  const who = String(userInfo?.preferred_username || userInfo?.name || claims.preferred_username || claims.name || '').trim();
  const isPro = !!(userInfo?.isPro || claims.isPro);
  const label = who ? (isPro ? `${who} (PRO)` : who) : (isPro ? 'Hugging Face PRO' : 'Hugging Face');
  const prev = pending.accountId ? getAccount(pending.accountId) : null;
  const sub = String(userInfo?.sub || claims.sub || token.slice(-10)).replace(/[^a-z0-9]/gi, '').slice(-12);
  const id = prev?.id || `huggingface-${sub || randomToken(5)}`;
  const acc = upsert({
    id,
    provider: 'huggingface',
    email: String(userInfo?.email || claims.email || ''),
    label,
    isPro,
    clientId: pending.clientId,
    clientRedirectUri: pending.redirectUri || prev?.clientRedirectUri || '',
    accessToken: token,
    refreshToken: d.refresh_token || prev?.refreshToken || '',
    expiresAt: d.expires_in ? (Date.now() + Number(d.expires_in) * 1000) : 0,
    scopes: String(d.scope || HUGGINGFACE.scopes).split(/\s+/).filter(Boolean),
    connectedAt: prev?.connectedAt || Date.now(),
    status: 'checking',
    lastError: ''
  });
  return refreshModels(acc.id);
}

async function ensureFreshHuggingFace(acc) {
  if (acc.accessToken && (!acc.expiresAt || Number(acc.expiresAt) - Date.now() > 90 * 1000)) return acc;
  if (!acc.refreshToken || !acc.clientId) {
    if (acc.accessToken && !acc.expiresAt) return acc;
    upsert({ id: acc.id, status: 'expired', lastError: 'Hugging Face session expired. Sign in again.' });
    const err = new Error('Hugging Face session expired. Reconnect the account in Settings → AI accounts.');
    err.code = 'AUTH_EXPIRED';
    throw err;
  }
  const res = await nativePostForm(HUGGINGFACE.token, {
    grant_type: 'refresh_token',
    client_id: acc.clientId,
    refresh_token: acc.refreshToken
  });
  if (!res.ok || !res.data?.access_token) {
    const msg = apiErrorText(res);
    if (res.status === 400 || res.status === 401) upsert({ id: acc.id, status: 'expired', lastError: msg });
    const err = new Error(`Could not refresh Hugging Face session: ${msg}`);
    err.code = 'AUTH_EXPIRED';
    throw err;
  }
  const d = res.data;
  return upsert({
    id: acc.id,
    accessToken: d.access_token,
    refreshToken: d.refresh_token || acc.refreshToken,
    expiresAt: d.expires_in ? (Date.now() + Number(d.expires_in) * 1000) : 0,
    status: acc.status === 'expired' ? 'ready' : acc.status
  });
}

async function fetchHuggingFaceModels(acc) {
  const fresh = await ensureFreshHuggingFace(acc);
  const res = await nativeGetJson(`${HUGGINGFACE.base}/models`, {
    Authorization: `Bearer ${fresh.accessToken}`,
    Accept: 'application/json'
  }, 20000);
  if (!res.ok || !Array.isArray(res.data?.data)) {
    throw new Error(`Model list unavailable (${res.status || '?'}): ${apiErrorText(res)}`);
  }
  const models = res.data.data
    .filter(m => {
      if (!m?.id) return false;
      const outMods = m.architecture?.output_modalities;
      if (Array.isArray(outMods) && !outMods.includes('text')) return false;
      if (Array.isArray(m.providers) && m.providers.length && !m.providers.some(p => p?.status === 'live')) return false;
      return true;
    })
    .map(m => {
      const low = String(m.id).toLowerCase();
      const feat = HF_FEATURED.findIndex(p => low.startsWith(p));
      const tools = Array.isArray(m.providers) ? m.providers.some(p => p?.status === 'live' && p?.supports_tools) : true;
      const hasFree = Array.isArray(m.providers) ? m.providers.some(p => p?.status === 'live' && p?.is_free) : false;
      return { id: String(m.id), name: String(m.id), tag: hasFree ? 'free' : '', tools, rank: feat < 0 ? 50 : feat };
    });
  models.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return models.map(({ rank, ...m }) => m);
}

export async function connectPoe({ accountId = '' } = {}) {
  const clientId = String(POE_OAUTH_CLIENT_ID || '').trim();
  const redirectUri = providerRedirectUri('poe');
  if (!clientId || !redirectUri) {
    const err = new Error('Poe OAuth client ID is not configured.');
    err.code = 'NO_REDIRECT';
    throw err;
  }
  const prev = accountId ? getAccount(accountId) : null;
  const { verifier, challenge } = await pkcePair();
  const state = randomToken(24);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state
  });
  const url = `${POE.authorize}?${params.toString()}`;
  savePending({ provider: 'poe', clientId, verifier, state, redirectUri, accountId: prev?.id || '', at: Date.now() });
  const cb = await openAuthorization(url, 'Poe', 'poe');
  const pending = takePending() || { provider: 'poe', clientId, verifier, state, redirectUri, accountId: prev?.id || '' };
  return finishPoe(cb, pending);
}

async function finishPoe(cb, pending) {
  if (!cb?.code) throw new Error('Poe did not return an authorization code.');
  if (pending.state && cb.state && cb.state !== pending.state) throw new Error('Sign-in state mismatch. Please try again.');
  const res = await nativePostForm(POE.token, {
    grant_type: 'authorization_code',
    client_id: pending.clientId,
    code: cb.code,
    redirect_uri: pending.redirectUri,
    code_verifier: pending.verifier
  });
  const token = String(res?.data?.access_token || res?.data?.api_key || '').trim();
  if (!res.ok || !token) throw new Error(`Poe sign-in failed: ${apiErrorText(res)}`);
  const prev = pending.accountId ? getAccount(pending.accountId) : null;
  const id = prev?.id || `poe-${token.replace(/[^a-z0-9]/gi, '').slice(-10) || randomToken(5)}`;
  const acc = upsert({
    id,
    provider: 'poe',
    label: 'Poe',
    clientId: pending.clientId,
    accessToken: token,
    connectedAt: prev?.connectedAt || Date.now(),
    status: 'checking',
    lastError: ''
  });
  return refreshModels(acc.id);
}

async function fetchPoeModels(acc) {
  const res = await nativeGetJson(`${POE.base}/models`, { Authorization: `Bearer ${acc.accessToken}`, Accept: 'application/json' }, 20000);
  if (!res.ok || !Array.isArray(res.data?.data)) throw new Error(`Model list unavailable (${res.status || '?'}): ${apiErrorText(res)}`);
  return res.data.data
    .filter(m => m?.id && (!Array.isArray(m.architecture?.output_modalities) || m.architecture.output_modalities.includes('text')))
    .map(m => ({ id: String(m.id), name: String(m.name || m.id), tools: Array.isArray(m.supported_features) ? m.supported_features.includes('tools') : true }));
}

function sanitizeDirectApiKey(raw) {
  return String(raw || '').replace(/[\s\r\n\u200b-\u200d\ufeff]+/g, '').trim();
}

async function fetchOpenAIModels(acc) {
  const res = await nativeGetJson(`${OPENAI.base}/models`, {
    Authorization: `Bearer ${acc.accessToken}`,
    Accept: 'application/json'
  }, 15000);
  if (res.status === 401 || res.status === 403) {
    throw Object.assign(new Error('OpenAI API Key 无效或额度不足，请核对后重新导入。'), { code: 'AUTH_EXPIRED' });
  }
  if (!res.ok || !Array.isArray(res.data?.data)) {
    throw new Error(`无法拉取 OpenAI 模型列表 (${res.status || '?'}): ${apiErrorText(res)}`);
  }
  const EXCLUDE_RE = /(?:embedding|whisper|tts|dall-e|audio|realtime|transcribe|moderation|sora|image|babbage|davinci|instruct|search)/i;
  const CHAT_RE = /^(?:gpt-5|gpt-4|o1|o3|o4|chatgpt-)/i;
  const rank = id => {
    const low = id.toLowerCase();
    if (/^gpt-5\b|^gpt-5-/.test(low) && !low.includes('mini') && !low.includes('nano')) return 0;
    if (/^gpt-5/.test(low)) return 1;
    if (/^gpt-4\.1(?!-mini|-nano)/.test(low)) return 2;
    if (/^gpt-4\.1/.test(low)) return 3;
    if (/^gpt-4o/.test(low)) return 4;
    if (/^o[34]/.test(low)) return 5;
    return 6;
  };
  const out = [];
  const seen = new Set();
  for (const m of res.data.data) {
    const id = String(m?.id || '').trim();
    if (!id || seen.has(id) || EXCLUDE_RE.test(id) || !CHAT_RE.test(id)) continue;
    seen.add(id);
    out.push({ id, name: id, tag: 'OpenAI' });
  }
  return out.sort((a, b) => rank(a.id) - rank(b.id));
}

async function fetchClaudeModels(acc) {
  const res = await nativeGetJson(`${CLAUDE.base}/models?limit=100`, {
    'x-api-key': acc.accessToken,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
    Accept: 'application/json'
  }, 15000);
  if (res.status === 401 || res.status === 403) {
    throw Object.assign(new Error('Claude API Key 无效或权限不足，请核对后重新导入。'), { code: 'AUTH_EXPIRED' });
  }
  if (!res.ok || !Array.isArray(res.data?.data)) {
    throw new Error(`无法拉取 Claude 模型列表 (${res.status || '?'}): ${apiErrorText(res)}`);
  }
  const rank = id => {
    const low = id.toLowerCase();
    if (low.includes('sonnet-4')) return 0;
    if (low.includes('opus-4')) return 1;
    if (low.includes('haiku-4')) return 2;
    if (low.includes('3-7-sonnet') || low.includes('3-5-sonnet')) return 3;
    return 4;
  };
  return res.data.data
    .filter(m => m?.id)
    .map(m => ({ id: String(m.id), name: String(m.display_name || m.id), tag: 'Claude' }))
    .sort((a, b) => rank(a.id) - rank(b.id));
}

async function fetchGeminiModels(acc) {
  const res = await nativeGetJson(`${GEMINI.base}/models`, {
    Authorization: `Bearer ${acc.accessToken}`,
    Accept: 'application/json'
  }, 15000);
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    const msg = apiErrorText(res);
    if (/api[_ ]?key|invalid|unauthorized|forbidden|permission/i.test(msg) || res.status !== 400) {
      throw Object.assign(new Error('Gemini API Key 无效或未开启 Generative Language API。'), { code: 'AUTH_EXPIRED' });
    }
  }
  if (!res.ok || !Array.isArray(res.data?.data)) {
    throw new Error(`无法拉取 Gemini 模型列表 (${res.status || '?'}): ${apiErrorText(res)}`);
  }
  const EXCLUDE_RE = /(?:embedding|imagen|veo|aqa|tts|lyria|robotics|computer-use|image-generation|live-)/i;
  const rank = id => {
    const low = id.toLowerCase();
    if (/gemini-2\.5-flash(?!-lite)/.test(low)) return 0;
    if (/gemini-2\.5-pro/.test(low)) return 1;
    if (/gemini-3/.test(low)) return 2;
    if (/gemini-2\.5/.test(low)) return 3;
    if (/gemini-2\.0/.test(low)) return 4;
    return 5;
  };
  const out = [];
  const seen = new Set();
  for (const m of res.data.data) {
    const rawId = String(m?.id || '').replace(/^models\//i, '').trim();
    if (!rawId || seen.has(rawId) || EXCLUDE_RE.test(rawId)) continue;
    if (!/^(?:gemini|gemma|learnlm)/i.test(rawId)) continue;
    seen.add(rawId);
    out.push({ id: rawId, name: String(m?.display_name || m?.name || rawId).replace(/^models\//i, ''), tag: 'Gemini' });
  }
  return out.sort((a, b) => rank(a.id) - rank(b.id));
}

async function connectDirectKeyProvider(provider, rawKey, { label, emptyError, accountId = '' } = {}) {
  const key = sanitizeDirectApiKey(rawKey);
  if (!key) throw new Error(emptyError || `请粘贴有效的 ${label} API Key`);
  const prev = accountId ? getAccount(accountId) : null;
  const id = prev?.id || `${provider}-direct`;
  upsert({
    id,
    provider,
    label,
    accessToken: key,
    connectedAt: prev?.connectedAt || Date.now(),
    status: 'checking',
    lastError: ''
  });
  try {
    const verified = await refreshModels(id);
    if (!getDefaultBinding() && verified?.models?.length) {
      setDefaultBinding({ accountId: verified.id, model: verified.defaultModel || verified.models[0].id });
    }
    return verified;
  } catch (err) {
    if (!prev) writeAll(readAll().filter(a => a.id !== id));
    throw err;
  }
}

export function connectOpenAI(apiKey, opts = {}) {
  return connectDirectKeyProvider('openai', apiKey, {
    label: 'ChatGPT / OpenAI',
    emptyError: '请粘贴有效的 OpenAI API Key（如 sk-...）',
    ...opts
  });
}

export function connectClaude(apiKey, opts = {}) {
  return connectDirectKeyProvider('claude', apiKey, {
    label: 'Claude',
    emptyError: '请粘贴有效的 Anthropic API Key（如 sk-ant-...）',
    ...opts
  });
}

export function connectGemini(apiKey, opts = {}) {
  return connectDirectKeyProvider('gemini', apiKey, {
    label: 'Gemini',
    emptyError: '请粘贴有效的 Google AI Studio API Key（如 AIza...）',
    ...opts
  });
}

export function parsePairingCode(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/zbot1\.([A-Za-z0-9_-]+)/);
  if (m) {
    try {
      const json = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (!json?.h) return null;
      return { kind: 'lan', base: `http://${json.h}/v1`, token: String(json.t || ''), label: String(json.n || json.h) };
    } catch { return null; }
  }
  const digits = s.replace(/\D+/g, '');
  if (digits.length === 6) return { kind: 'code6', code: digits };
  return null;
}

export async function connectCompanionServer(srv, relayBase = '') {
  if (!srv) throw new Error('Companion server unavailable.');
  const relay = String(relayBase || getCloudApi() || '').replace(/\/+$/, '');
  const base = relay && srv.client_token
    ? `${relay}/api/companion/v1`
    : (srv.lan_url ? `${String(srv.lan_url).replace(/\/+$/, '')}/v1` : '');
  if (!base) throw new Error('Companion server is currently offline.');
  const acc = upsert({
    id: `desktop-${String(srv.server_id || srv.name || 'server').replace(/[^a-z0-9]/gi, '').slice(-14)}`,
    provider: 'desktop',
    label: String(srv.name || 'Zbot Server'),
    baseUrl: base,
    accessToken: String(srv.client_token || 'loopback'),
    connectedAt: Date.now(),
    status: 'checking'
  });
  if (Array.isArray(srv.models) && srv.models.length) {
    const models = srv.models.filter(m => m?.id).map(m => ({ id: String(m.id), name: String(m.name || m.id), tag: m.owned_by || '' }));
    if (models.length) {
      return upsert({ id: acc.id, models, defaultModel: models[0].id, status: 'ready', verifiedAt: Date.now(), lastError: '' });
    }
  }
  return refreshModels(acc.id);
}

export async function connectDesktop(pairingCode = '') {
  const trimmed = String(pairingCode || '').trim();
  if (!trimmed) {
    const candidates = [];
    if (typeof location !== 'undefined' && /^https?:$/.test(location.protocol) && /^(127\.0\.0\.1|localhost)$/.test(location.hostname) && (location.search.includes('desktop=1') || !!window.ZbotNativeDesktop)) {
      candidates.push(`${location.origin}/v1`);
    }
    if (!candidates.includes('http://127.0.0.1:8787/v1')) {
      candidates.push('http://127.0.0.1:8787/v1');
    }
    let lastErr = null;
    for (const baseUrl of candidates) {
      const id = `desktop-${baseUrl.replace(/[^a-z0-9]/gi, '').slice(-14)}`;
      const acc = upsert({
        id,
        provider: 'desktop',
        label: 'Zbot Server',
        baseUrl,
        accessToken: 'loopback',
        connectedAt: Date.now(),
        status: 'checking'
      });
      try {
        return await refreshModels(acc.id);
      } catch (err) {
        lastErr = err;
        writeAll(readAll().filter(a => a.id !== acc.id));
      }
    }
    throw lastErr || new Error('本地订阅服务未启动');
  }
  const pair = parsePairingCode(trimmed);
  if (!pair) throw new Error('请输入电脑端显示的 6 位配对码或完整连接码。');
  if (pair.kind === 'code6') {
    const relay = String(getCloudApi() || '').replace(/\/+$/, '');
    if (relay) {
      const r = await nativePostJson(`${relay}/api/companion/pair`, {}, { pairing_code: pair.code }, 15000).catch(() => null);
      if (r?.ok && r.data?.ok && r.data?.server) {
        return connectCompanionServer(r.data.server, relay);
      }
    }
    const ex = await nativePostJson('http://127.0.0.1:8787/v1/pair/exchange', {}, { pairCode: pair.code }, 8000).catch(() => null);
    if (!ex?.ok || !ex.data?.ok || !ex.data?.token) {
      throw new Error('未找到该 6 位配对码对应的在线电脑端服务，请确认电脑已启动 npm run ai:bridge。');
    }
    const localAcc = upsert({
      id: `desktop-${ex.data.serverId || pair.code}`,
      provider: 'desktop',
      label: String(ex.data.serverName || 'Zbot Server'),
      baseUrl: 'http://127.0.0.1:8787/v1',
      accessToken: String(ex.data.token),
      connectedAt: Date.now(),
      status: 'checking'
    });
    try {
      return await refreshModels(localAcc.id);
    } catch (err) {
      writeAll(readAll().filter(a => a.id !== localAcc.id));
      throw new Error('未找到该 6 位配对码对应的在线电脑端服务，请确认电脑已启动 npm run ai:bridge。');
    }
  }
  const acc = upsert({
    id: `desktop-${pair.base.replace(/[^a-z0-9]/gi, '').slice(-14)}`,
    provider: 'desktop',
    label: pair.label || 'Zbot Server',
    baseUrl: pair.base,
    accessToken: pair.token || 'loopback',
    connectedAt: Date.now(),
    status: 'checking'
  });
  try {
    return await refreshModels(acc.id);
  } catch (err) {
    writeAll(readAll().filter(a => a.id !== acc.id));
    throw err;
  }
}

async function fetchDesktopModels(acc) {
  const res = await nativeGetJson(`${acc.baseUrl}/models`, { Authorization: `Bearer ${acc.accessToken}` }, 10000);
  if (!res.ok || !Array.isArray(res.data?.data)) throw new Error(`Zbot Server offline (${res.status || 'unreachable'}). Run "npm run ai:bridge" on your computer.`);
  const label = res.data?.server_name ? String(res.data.server_name) : acc.label;
  if (label && label !== acc.label) upsert({ id: acc.id, label });
  return res.data.data.filter(m => m?.id).map(m => ({ id: m.id, name: m.name || m.id, tag: m.owned_by || '' }));
}

export async function refreshModels(accountId) {
  const acc = getAccount(accountId);
  if (!acc) throw new Error('Account not found');
  try {
    let models = [];
    if (acc.provider === 'chatgpt') models = await fetchChatGPTModels(acc);
    else if (acc.provider === 'openai') models = await fetchOpenAIModels(acc);
    else if (acc.provider === 'claude') models = await fetchClaudeModels(acc);
    else if (acc.provider === 'gemini') models = await fetchGeminiModels(acc);
    else if (acc.provider === 'nanogpt') models = await fetchNanoGPTModels(acc);
    else if (acc.provider === 'huggingface') models = await fetchHuggingFaceModels(acc);
    else if (acc.provider === 'poe') models = await fetchPoeModels(acc);
    else if (acc.provider === 'openrouter') models = await fetchOpenRouterModels(acc);
    else if (acc.provider === 'desktop') models = await fetchDesktopModels(acc);
    if (!models.length) throw new Error('This account reports no usable models.');
    const cur = getAccount(accountId);
    const defaultModel = models.some(m => m.id === cur.defaultModel) ? cur.defaultModel : models[0].id;
    return upsert({ id: accountId, models, defaultModel, status: 'ready', verifiedAt: Date.now(), lastError: '' });
  } catch (err) {
    const cur = getAccount(accountId);
    const status = err?.code === 'AUTH_EXPIRED' ? 'expired' : (cur?.status === 'ready' && cur.models?.length ? 'ready' : 'error');
    upsert({ id: accountId, status, lastError: String(err?.message || err) });
    throw err;
  }
}

export async function completeWebRedirectIfAny() {
  let url;
  try { url = new URL(location.href); } catch { return null; }
  const code = url.searchParams.get('code');
  if (!code) return null;
  const isCallbackPath = url.pathname.endsWith('/auth/callback') || url.pathname.endsWith('/oauth/callback');
  const isChatGPT = isCallbackPath || url.searchParams.get('siwc') === '1';
  const isOpenRouter = url.searchParams.get('or_oauth') === '1';
  let peekPending = null;
  try { peekPending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null'); } catch {}
  if (!isChatGPT && !isOpenRouter && !peekPending?.provider) return null;
  const pending = takePending();
  history.replaceState(null, '', `${url.origin}${url.pathname.replace(/(?:auth|oauth)\/callback$/, '')}`);
  if (!pending) throw new Error('Sign-in session expired. Please try again.');
  const cb = { code, state: url.searchParams.get('state') || '', callbackUrl: url.href };
  if (pending.provider === 'chatgpt') return finishChatGPT(cb, pending);
  if (pending.provider === 'nanogpt') return finishNanoGPT(cb, pending);
  if (pending.provider === 'huggingface') return finishHuggingFace(cb, pending);
  if (pending.provider === 'poe') return finishPoe(cb, pending);
  if (pending.provider === 'openrouter') return finishOpenRouter(code, pending.verifier);
  return null;
}
