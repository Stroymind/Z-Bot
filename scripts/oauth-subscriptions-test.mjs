import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const localMap = new Map();
const sessionMap = new Map();
globalThis.localStorage = {
  getItem: k => (localMap.has(k) ? localMap.get(k) : null),
  setItem: (k, v) => localMap.set(k, String(v)),
  removeItem: k => localMap.delete(k),
  clear: () => localMap.clear()
};
globalThis.sessionStorage = {
  getItem: k => (sessionMap.has(k) ? sessionMap.get(k) : null),
  setItem: (k, v) => sessionMap.set(k, String(v)),
  removeItem: k => sessionMap.delete(k),
  clear: () => sessionMap.clear()
};
globalThis.location = { href: 'http://127.0.0.1:8787/', origin: 'http://127.0.0.1:8787', pathname: '/', protocol: 'http:', hostname: '127.0.0.1', port: '8787' };
globalThis.history = { replaceState() {} };

let lastAuthUrl = '';
let lastChallenge = '';
let lastAuthConnector = '';
let lastAuthPrefixes = '';
let cancelDirectAuth = false;
const calls = [];
let failNanoDcr = false;

function sha256B64url(s) {
  return crypto.createHash('sha256').update(s).digest('base64url');
}

globalThis.window = {
  dispatchEvent() {},
  ZoneNativeHaptic: {
    openInAppAuth(connectorId, authUrl, title, prefixesJson) {
      lastAuthConnector = connectorId;
      lastAuthUrl = authUrl;
      lastAuthPrefixes = prefixesJson || '[]';
      if (connectorId.startsWith('ai-direct:')) {
        const pid = connectorId.slice('ai-direct:'.length);
        const tokenByPid = {
          claude: 'sk-ant-live-test',
          gemini: 'AIzaLiveTestKey',
          deepseek: 'sk-ds-test-01'
        };
        setTimeout(() => {
          if (cancelDirectAuth) {
            window.__onZoneAuthResult?.({ ok: false, cancelled: true });
          } else {
            window.__onZoneAuthResult?.({ ok: true, connectorId, token: tokenByPid[pid] || '' });
          }
        }, 5);
        return;
      }
      const u = new URL(authUrl);
      lastChallenge = u.searchParams.get('code_challenge') || '';
      const state = u.searchParams.get('state') || '';
      const code = `code_${connectorId.replace(/[^a-z0-9]/gi, '_')}_${Date.now()}`;
      setTimeout(() => {
        window.__onZoneAuthResult?.({
          ok: true,
          code,
          state,
          callbackUrl: `http://127.0.0.1:1455/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`
        });
      }, 5);
    }
  }
};

globalThis.fetch = async (url, opts = {}) => {
  const method = String(opts.method || 'GET').toUpperCase();
  const body = String(opts.body || '');
  calls.push({ method, url: String(url), body, headers: opts.headers || {} });
  const jsonRes = (status, obj) => ({
    ok: status >= 200 && status < 300,
    status,
    async text() { return JSON.stringify(obj); }
  });

  if (url === 'https://nano-gpt.com/oauth/register') {
    if (failNanoDcr) return jsonRes(429, { error: 'invalid_request', error_description: 'rate_limited' });
    const req = JSON.parse(body);
    assert.equal(req.token_endpoint_auth_method, 'none');
    assert.deepEqual(req.redirect_uris, ['http://127.0.0.1:1455/auth/callback']);
    return jsonRes(201, { client_id: 'ngpt_test_dcr_123', token_endpoint_auth_method: 'none' });
  }
  if (url === 'https://nano-gpt.com/oauth/token') {
    const f = new URLSearchParams(body);
    assert.equal(f.get('grant_type'), 'authorization_code');
    assert.equal(f.get('client_id'), 'ngpt_test_dcr_123');
    assert.equal(sha256B64url(f.get('code_verifier') || ''), lastChallenge, 'NanoGPT PKCE S256 verifier matches challenge');
    return jsonRes(200, { access_token: 'sk-nano-dcr-live-0001', token_type: 'Bearer', scope: 'models.read api.use balance.read' });
  }
  if (url === 'https://nano-gpt.com/api/v1/auth/keys') {
    const req = JSON.parse(body);
    assert.equal(sha256B64url(req.code_verifier || ''), lastChallenge, 'NanoGPT shortcut PKCE S256 matches');
    return jsonRes(200, { key: 'sk-nano-short-live-0002', access_token: 'sk-nano-short-live-0002', scope: 'models.read api.use' });
  }
  if (url === 'https://nano-gpt.com/api/subscription/v1/usage') {
    return jsonRes(200, { active: true, state: 'active', limits: { daily: 2000 } });
  }
  if (url === 'https://nano-gpt.com/api/subscription/v1/models') {
    return jsonRes(200, {
      object: 'list',
      data: [
        { id: 'deepseek/deepseek-v4', name: 'DeepSeek V4' },
        { id: 'qwen/qwen3.8-max', name: 'Qwen 3.8 Max' }
      ]
    });
  }
  if (url === 'https://nano-gpt.com/api/v1/models') {
    return jsonRes(200, {
      object: 'list',
      data: [
        { id: 'deepseek/deepseek-v4', name: 'DeepSeek V4' },
        { id: 'anthropic/claude-sonnet-4.6', name: 'Claude Sonnet 4.6' },
        { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro' }
      ]
    });
  }
  if (url === 'https://nano-gpt.com/oauth/revoke') {
    return jsonRes(200, {});
  }

  if (url === 'https://huggingface.co/oauth/register') {
    const req = JSON.parse(body);
    assert.equal(req.token_endpoint_auth_method, 'none');
    assert.ok(req.grant_types.includes('refresh_token'));
    return jsonRes(201, { client_id: 'hf-dcr-client-999', token_endpoint_auth_method: 'none' });
  }
  if (url === 'https://huggingface.co/oauth/token') {
    const f = new URLSearchParams(body);
    assert.equal(f.get('client_id'), 'hf-dcr-client-999');
    if (f.get('grant_type') === 'authorization_code') {
      assert.equal(sha256B64url(f.get('code_verifier') || ''), lastChallenge, 'HF PKCE S256 verifier matches challenge');
      return jsonRes(200, {
        access_token: 'hf_access_initial_111',
        refresh_token: 'hf_refresh_222',
        expires_in: 3600,
        scope: 'openid profile inference-api'
      });
    }
    if (f.get('grant_type') === 'refresh_token') {
      assert.equal(f.get('refresh_token'), 'hf_refresh_222');
      return jsonRes(200, {
        access_token: 'hf_access_refreshed_333',
        refresh_token: 'hf_refresh_444',
        expires_in: 3600
      });
    }
  }
  if (url === 'https://huggingface.co/oauth/userinfo') {
    return jsonRes(200, { sub: 'hf-user-42', preferred_username: 'alice', isPro: true });
  }
  if (url === 'https://router.huggingface.co/v1/models') {
    return jsonRes(200, {
      object: 'list',
      data: [
        { id: 'misc/offline-model', architecture: { output_modalities: ['text'] }, providers: [{ status: 'down', supports_tools: false }] },
        { id: 'image/only-gen', architecture: { output_modalities: ['image'] }, providers: [{ status: 'live', supports_tools: false }] },
        { id: 'Qwen/Qwen3-235B', architecture: { output_modalities: ['text'] }, providers: [{ status: 'live', supports_tools: true, is_free: false }] },
        { id: 'deepseek-ai/DeepSeek-V3.2', architecture: { output_modalities: ['text'] }, providers: [{ status: 'live', supports_tools: true, is_free: true }] }
      ]
    });
  }
  if (url === 'https://api.openai.com/v1/models') {
    if (opts.headers?.Authorization !== 'Bearer sk-openai-live-test') {
      return jsonRes(401, { error: { message: 'Incorrect API key provided' } });
    }
    return jsonRes(200, {
      data: [
        { id: 'text-embedding-3-large' },
        { id: 'gpt-4.1-mini' },
        { id: 'gpt-5' },
        { id: 'gpt-6.2-sol' },
        { id: 'gpt-6.2-astra' },
        { id: 'gpt-7-preview' },
        { id: 'dall-e-3' }
      ]
    });
  }
  if (url === 'https://api.anthropic.com/v1/models?limit=100') {
    if (opts.headers?.['x-api-key'] !== 'sk-ant-live-test') {
      return jsonRes(401, { error: { message: 'invalid x-api-key' } });
    }
    assert.equal(opts.headers?.['anthropic-version'], '2023-06-01');
    assert.equal(opts.headers?.['anthropic-dangerous-direct-browser-access'], 'true');
    return jsonRes(200, {
      data: [
        { id: 'claude-3-5-haiku-20241022', display_name: 'Claude 3.5 Haiku' },
        { id: 'claude-sonnet-4-5-20250929', display_name: 'Claude Sonnet 4.5' },
        { id: 'claude-fable-5-2', display_name: 'Claude Fable 5.2' },
        { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }
      ]
    });
  }
  if (url === 'https://generativelanguage.googleapis.com/v1beta/openai/models') {
    if (opts.headers?.Authorization !== 'Bearer AIzaLiveTestKey') {
      return jsonRes(401, { error: { message: 'API key not valid' } });
    }
    return jsonRes(200, {
      data: [
        { id: 'models/gemini-2.0-flash', display_name: 'Gemini 2.0 Flash' },
        { id: 'models/text-embedding-004', display_name: 'Embedding 004' },
        { id: 'models/gemini-2.5-pro', display_name: 'Gemini 2.5 Pro' },
        { id: 'models/gemini-3.8-flash', display_name: 'Gemini 3.8 Flash' },
        { id: 'models/gemini-4-neon', display_name: 'Gemini 4 Neon' },
        { id: 'models/gemini-4-argon', display_name: 'Gemini 4 Argon' },
        { id: 'models/gemini-5-pro', display_name: 'Gemini 5 Pro' }
      ]
    });
  }
  if (url === 'https://api.deepseek.com/v1/models') {
    return jsonRes(200, {
      data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }]
    });
  }
  if (url === 'https://dashscope.aliyuncs.com/compatible-mode/v1/models') {
    return jsonRes(200, {
      data: [{ id: 'qwen3.8-flash' }, { id: 'qwen4-max' }, { id: 'qwen4-35b-a3b' }]
    });
  }
  if (url === 'https://api.moonshot.cn/v1/models') {
    return jsonRes(200, {
      data: [{ id: 'kimi-k3' }, { id: 'kimi-k3.1-pro' }]
    });
  }
  if (url === 'https://open.bigmodel.cn/api/paas/v4/models') {
    return jsonRes(200, {
      data: [{ id: 'glm-4.7-flash' }, { id: 'glm-5.3' }, { id: 'glm-5.3-flash' }]
    });
  }
  if (url === 'https://api.x.ai/v1/models') {
    return jsonRes(200, {
      data: [{ id: 'grok-4' }, { id: 'grok-4.20' }, { id: 'grok-4.7' }]
    });
  }
  if (url === 'https://api.siliconflow.cn/v1/models') {
    return jsonRes(200, {
      data: [{ id: 'Qwen/Qwen4-35B-A3B' }, { id: 'deepseek-ai/DeepSeek-V4' }]
    });
  }
  if (url === 'https://api.perplexity.ai/models') {
    return jsonRes(404, { error: { message: 'Not found' } });
  }
  if (url === 'https://ark.cn-beijing.volces.com/api/v3/models') {
    return jsonRes(404, { error: { message: 'Not exposed' } });
  }
  if (url === 'https://relay.example.com/v1/models') {
    assert.equal(opts.headers?.Authorization, 'Bearer sk-relay-openai');
    return jsonRes(200, { data: [{ id: 'gpt-6.2-astra' }] });
  }
  if (url === 'https://claude-relay.example.com/models') {
    assert.equal(opts.headers?.['x-api-key'], 'sk-relay-anthropic');
    return jsonRes(200, { data: [{ id: 'claude-opus-5-5' }] });
  }
  if (url === 'http://127.0.0.1:11434/api/tags') {
    return jsonRes(200, { models: [{ name: 'qwen4-35b-a3b' }, { name: 'deepseek-v4-local:8b' }] });
  }
  if (url === 'http://127.0.0.1:11434/v1/models') {
    return jsonRes(200, { data: [{ id: 'qwen4-35b-a3b' }] });
  }
  if (url === 'http://127.0.0.1:1234/v1/models') {
    return jsonRes(200, { data: [{ id: 'gpt-oss-120b' }] });
  }
  throw new Error(`Unexpected fetch: ${method} ${url}`);
};

const ai = await import(pathToFileURL(path.join(root, 'ai.js')).href);
const accounts = await import(pathToFileURL(path.join(root, 'accounts.js')).href);

// 1. Verify canConnect gates
assert.equal(accounts.canConnect('chatgpt'), true);
assert.equal(accounts.canConnect('nanogpt'), true);
assert.equal(accounts.canConnect('huggingface'), true);
assert.equal(accounts.canConnect('openrouter'), true);
assert.equal(accounts.canConnect('poe'), false, 'Poe hidden cleanly when POE_OAUTH_CLIENT_ID is empty');

// 2. Test NanoGPT DCR + PKCE + subscription model tagging + RFC 7009 revoke
const ngAcc = await accounts.connectNanoGPT();
assert.equal(ngAcc.status, 'ready');
assert.equal(ngAcc.provider, 'nanogpt');
assert.equal(ngAcc.subscriptionActive, true);
assert.equal(ngAcc.label, 'NanoGPT · Pro Sub');
assert.equal(ngAcc.models.length, 4);
assert.equal(ngAcc.models[0].id, 'deepseek/deepseek-v4');
assert.equal(ngAcc.models[0].tag, 'sub');
assert.equal(ngAcc.models.find(m => m.id === 'anthropic/claude-sonnet-4.6')?.tag, '');
const ngCfg = accounts.configForBinding({ accountId: ngAcc.id, model: ngAcc.models[0].id });
assert.equal(ngCfg.baseUrl, 'https://nano-gpt.com/api/v1');
assert.equal(ngCfg.apiKey, 'sk-nano-dcr-live-0001');
accounts.removeAccount(ngAcc.id);
assert.ok(calls.some(c => c.url === 'https://nano-gpt.com/oauth/revoke'), 'NanoGPT removeAccount triggers RFC 7009 revoke');

// 3. Test NanoGPT shortcut fallback when DCR rate-limits
localMap.delete('zone-oauth-dcr-cache-v1');
failNanoDcr = true;
const ngShort = await accounts.connectNanoGPT();
assert.equal(ngShort.status, 'ready');
assert.equal(ngShort.accessToken, 'sk-nano-short-live-0002');
assert.ok(lastAuthUrl.startsWith('https://nano-gpt.com/auth?'), 'Fallback used NanoGPT shortcut endpoint');
failNanoDcr = false;

// 4. Test Hugging Face DCR + PKCE + PRO userinfo + router models + auto refresh_token
const hfAcc = await accounts.connectHuggingFace();
assert.equal(hfAcc.status, 'ready');
assert.equal(hfAcc.provider, 'huggingface');
assert.equal(hfAcc.isPro, true);
assert.equal(hfAcc.label, 'alice (PRO)');
assert.deepEqual(hfAcc.models.map(m => m.id), ['deepseek-ai/DeepSeek-V3.2', 'Qwen/Qwen3-235B']);
assert.equal(hfAcc.models[0].tag, 'free');
assert.equal(hfAcc.models[0].tools, true);

// Force token expiration and verify transparent refresh via resolveCallConfig
const storedList = JSON.parse(localMap.get('zone-ai-accounts-v1'));
storedList.find(a => a.id === hfAcc.id).expiresAt = Date.now() - 5000;
localMap.set('zone-ai-accounts-v1', JSON.stringify(storedList));
const refreshedCfg = await ai.resolveCallConfig(accounts.configForBinding({ accountId: hfAcc.id, model: 'deepseek-ai/DeepSeek-V3.2' }));
assert.equal(refreshedCfg.apiKey, 'hf_access_refreshed_333', 'Hugging Face token auto-refreshed before inference');
assert.equal(refreshedCfg.baseUrl, 'https://router.huggingface.co/v1');

// 4b. Direct OpenAI / Claude / Gemini import + future-proof newest-first model sorting + invalid-key cleanup
await assert.rejects(() => accounts.connectOpenAI('bad-key'), /OpenAI API Key 无效/);
assert.equal(accounts.getAccount('openai-direct'), null, 'Failed initial OpenAI connect cleans up temporary account');
const oaAcc = await accounts.connectOpenAI('  sk-openai-live-test\n');
assert.equal(oaAcc.status, 'ready');
assert.equal(oaAcc.models[0].id, 'gpt-7-preview', 'Future GPT versions stay included and sort first');
assert.equal(oaAcc.models[1].id, 'gpt-6.2-astra', 'GPT-6.2 Astra ranks right below future GPT-7');
assert.equal(oaAcc.models.some(m => m.id.includes('embedding') || m.id.includes('dall-e')), false);
const oaCfg = await ai.resolveCallConfig(accounts.configForBinding({ accountId: oaAcc.id, model: 'gpt-6.2-astra' }));
assert.equal(oaCfg.proto, 'openai');
assert.equal(oaCfg.baseUrl, 'https://api.openai.com/v1');

await assert.rejects(() => accounts.connectClaude('bad-key'), /Claude API Key 无效/);
assert.equal(accounts.getAccount('claude-direct'), null);
const clAcc = await accounts.connectClaude('sk-ant-live-test');
assert.equal(clAcc.status, 'ready');
assert.equal(clAcc.models[0].id, 'claude-opus-5-5', 'Claude 5.5 ranks above older 4.x/3.x');
assert.equal(clAcc.models[1].id, 'claude-fable-5-2');
const clCfg = await ai.resolveCallConfig(accounts.configForBinding({ accountId: clAcc.id, model: 'claude-fable-5-2' }));
assert.equal(clCfg.proto, 'anthropic');
assert.equal(clCfg.baseUrl, 'https://api.anthropic.com/v1');

await assert.rejects(() => accounts.connectGemini('bad-key'), /Gemini API Key 无效/);
assert.equal(accounts.getAccount('gemini-direct'), null);
const gmAcc = await accounts.connectGemini('AIzaLiveTestKey');
assert.equal(gmAcc.status, 'ready');
assert.equal(gmAcc.models[0].id, 'gemini-5-pro', 'Future Gemini 5 sorts first, then 4 Argon, then 3.8, then 2.5');
assert.equal(gmAcc.models[1].id, 'gemini-4-argon');
assert.equal(gmAcc.models.some(m => m.id.includes('embedding')), false);
const gmCfg = await ai.resolveCallConfig(accounts.configForBinding({ accountId: gmAcc.id, model: 'gemini-4-argon' }));
assert.equal(gmCfg.proto, 'openai');
assert.equal(gmCfg.baseUrl, 'https://generativelanguage.googleapis.com/v1beta/openai');

// 4c. Key auto-detection & bulk migration parser (.env, URL|Key, Cherry Studio JSON, Chatbox JSON)
assert.equal(accounts.detectProviderFromKey('sk-ant-api03-test').provider, 'claude');
assert.equal(accounts.detectProviderFromKey('AIzaSyTest1234').provider, 'gemini');
assert.equal(accounts.detectProviderFromKey('sk-or-v1-test123').provider, 'openrouter');
assert.equal(accounts.detectProviderFromKey('xai-live-1234').provider, 'grok');
assert.equal(accounts.detectProviderFromKey('gsk_test1234').provider, 'groq');
assert.equal(accounts.detectProviderFromKey('pplx-test1234').provider, 'perplexity');
assert.equal(accounts.detectProviderFromKey('github_pat_12345').provider, 'github-models');
assert.equal(accounts.detectProviderFromKey('abcdef0123456789abcdef0123456789.secretpart12').provider, 'zhipu');

const cherryParsed = accounts.parseBulkImportInput(JSON.stringify({
  providers: [
    { id: 'deepseek', apiKey: 'sk-ds-12345678', enabled: true },
    { id: 'moonshot', apiKey: 'sk-kimi-12345678', enabled: true }
  ]
}));
assert.deepEqual(cherryParsed.map(x => x.provider), ['deepseek', 'moonshot']);

const chatboxParsed = accounts.parseBulkImportInput(JSON.stringify({
  deepseekApiKey: 'sk-ds-99999999',
  siliconCloudKey: 'sk-sf-88888888',
  ollamaHost: 'http://127.0.0.1:11434/v1'
}));
assert.deepEqual(chatboxParsed.map(x => x.provider), ['deepseek', 'siliconflow', 'ollama']);

const bulkRes = await accounts.importBulkConfig(`
  DEEPSEEK_API_KEY=sk-ds-test-01
  DASHSCOPE_API_KEY=sk-qwen-test-02
  MOONSHOT_API_KEY=sk-kimi-test-03
  ZHIPU_API_KEY=abcdef0123456789abcdef0123456789.secret01
  https://relay.example.com/v1|sk-relay-openai
`);
assert.equal(bulkRes.imported.length, 5, 'One-shot bulk .env + URL|Key import succeeds across 5 providers');
assert.equal(bulkRes.imported.find(a => a.provider === 'deepseek')?.models[0].id, 'deepseek-v4-pro');
assert.equal(bulkRes.imported.find(a => a.provider === 'moonshot')?.models[0].id, 'kimi-k3.1-pro');
assert.equal(bulkRes.imported.find(a => a.provider === 'zhipu')?.models[0].id, 'glm-5.3');

// 4d. Perplexity & Doubao fallback models + Custom Anthropic relay + custom future model pinning
const pplx = await accounts.connectDirectProvider('perplexity', 'pplx-live-123');
assert.equal(pplx.models[0].id, 'sonar-pro', 'Perplexity 404 /models falls back cleanly to sonar-pro');
const doubao = await accounts.connectDirectProvider('doubao', 'ark-live-123');
assert.equal(doubao.models[0].id, 'doubao-seed-2.1-pro');
const grok = await accounts.connectDirectProvider('grok', 'xai-live-123');
assert.equal(grok.models[0].id, 'grok-4.20');

const anthropicRelay = await accounts.connectCustomRelay({
  name: 'Claude Relay',
  baseUrl: 'https://claude-relay.example.com',
  apiKey: 'sk-relay-anthropic',
  proto: 'anthropic'
});
const relayCfg = await ai.resolveCallConfig(accounts.configForBinding({ accountId: anthropicRelay.id, model: 'claude-opus-5-5' }));
assert.equal(relayCfg.proto, 'anthropic');
assert.equal(relayCfg.baseUrl, 'https://claude-relay.example.com');

const pinned = accounts.addCustomModelToAccount(oaAcc.id, 'gpt-8.0-omega');
assert.equal(pinned.models[0].id, 'gpt-8.0-omega', 'Manual future model pinning puts user model first');

// 4e. Zero-key local runtime auto-scan (Ollama + LM Studio)
const locals = await accounts.scanLocalModelServers();
assert.equal(locals.length, 2, 'Zero-key auto-scan detects both Ollama and LM Studio');
const olAcc = await accounts.connectLocalProvider('ollama');
assert.equal(olAcc.status, 'ready');
assert.equal(olAcc.models[0].id, 'qwen4-35b-a3b');

// 4f. Mobile-style zero-key in-app auth capture & token matcher
assert.equal(accounts.matchesProviderToken('claude', 'sk-ant-api03-valid12345'), true);
assert.equal(accounts.matchesProviderToken('gemini', 'AIzaSyValidKey12345'), true);
assert.equal(accounts.matchesProviderToken('zhipu', 'abcdef0123456789abcdef0123456789.secretpart12'), true);
assert.equal(accounts.matchesProviderToken('doubao', '12345678-1234-1234-1234-1234567890ab'), true);
assert.equal(accounts.matchesProviderToken('openai', 'sk-your-api-key-here'), false, 'Rejects placeholder keys');
assert.equal(accounts.isInAppAuthAvailable(), true);

const clInApp = await accounts.connectProviderViaInAppAuth('claude');
assert.equal(lastAuthConnector, 'ai-direct:claude');
assert.equal(lastAuthUrl, 'https://console.anthropic.com/settings/keys');
assert.equal(JSON.parse(lastAuthPrefixes)[0], 'sk-ant-');
assert.equal(clInApp.models[0].id, 'claude-opus-5-5');

const gmInApp = await accounts.connectProviderViaInAppAuth('gemini');
assert.equal(lastAuthConnector, 'ai-direct:gemini');
assert.equal(gmInApp.models[0].id, 'gemini-5-pro');

cancelDirectAuth = true;
await assert.rejects(() => accounts.connectProviderViaInAppAuth('deepseek'), err => err.code === 'CANCELLED');
cancelDirectAuth = false;

// 5. Live ai-bridge.mjs desktop check: 4 providers including copilot + /auth/callback SPA serving
const realFetch = (await import('node:http')).default;
const bridgePort = 18891;
const bridge = spawn(process.execPath, [path.join(root, 'scripts/ai-bridge.mjs'), '--port', String(bridgePort), '--host', '127.0.0.1', '--desktop'], {
  cwd: root,
  env: { ...process.env, PORT: String(bridgePort) },
  stdio: ['ignore', 'pipe', 'pipe']
});

const httpGet = url => new Promise((resolve, reject) => {
  realFetch.get(url, res => {
    let data = '';
    res.on('data', d => { data += d; });
    res.on('end', () => resolve({ status: res.statusCode, text: data }));
  }).on('error', reject);
});

try {
  let subs = null;
  for (let i = 0; i < 30; i++) {
    try {
      const r = await httpGet(`http://127.0.0.1:${bridgePort}/v1/subscriptions`);
      if (r.status === 200) { subs = JSON.parse(r.text); break; }
    } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(subs && Array.isArray(subs.providers), 'Bridge /v1/subscriptions responded');
  const ids = subs.providers.map(p => p.id);
  assert.deepEqual(ids, ['chatgpt', 'claude', 'gemini', 'copilot', 'qwen'], 'Bridge reports all 5 desktop CLI subscription providers');
  const cop = subs.providers.find(p => p.id === 'copilot');
  assert.ok(cop.installed, 'Copilot CLI detected on this PC');
  assert.ok(cop.loggedIn && cop.models.length >= 5, `Copilot logged in with ${cop.models.length} models`);

  const cbHtml = await httpGet(`http://127.0.0.1:${bridgePort}/auth/callback?code=abc&state=xyz`);
  assert.equal(cbHtml.status, 200, 'Desktop /auth/callback serves SPA index.html instead of 404');
  assert.ok(cbHtml.text.includes('<!DOCTYPE html>') || cbHtml.text.includes('<!doctype html>'), 'Callback returns HTML');

  console.log(JSON.stringify({
    passed: true,
    directOAuthProvidersVerified: ['chatgpt', 'nanogpt (DCR + shortcut + revoke)', 'huggingface (DCR + refresh_token + PRO)', 'openrouter', 'poe (gated)'],
    desktopBridgeProviders: subs.providers.map(p => ({ id: p.id, installed: p.installed, loggedIn: p.loggedIn, models: p.modelCount }))
  }));
} finally {
  bridge.kill();
}
