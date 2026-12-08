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

const OPENAI = { base: 'https://api.openai.com/v1' };
const CLAUDE = { base: 'https://api.anthropic.com/v1' };
const GEMINI = { base: 'https://generativelanguage.googleapis.com/v1beta/openai' };

export const DIRECT_PROVIDER_SPECS = {
  openai: {
    id: 'openai',
    name: 'ChatGPT / OpenAI',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    consoleUrl: 'https://platform.openai.com/api-keys',
    tokenPrefixes: ['sk-proj-', 'sk-svcacct-', 'sk-'],
    placeholder: 'sk-proj-...',
    shortSubEn: 'OpenAI direct · GPT-6.2 & latest',
    shortSubZh: 'OpenAI 官方直连 · 自动同步 GPT-6.2 及最新',
    subEn: 'Paste your OpenAI API Key (Plus/Pro zero-key login is available in Z-Bot Android App or PC Desktop).',
    subZh: '粘贴 OpenAI API Key 即可直接使用（用 ChatGPT Plus/Pro 免 Key 可在安卓端直接登录或配对电脑）。',
    consoleLblEn: 'Get OpenAI API Key ↗',
    consoleLblZh: '去 OpenAI 控制台获取 Key ↗',
    fallbackModels: ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra'],
    bg: '#0D0D0D',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3.2a4.3 4.3 0 0 1 4.1 3 4.3 4.3 0 0 1 3.4 5.9 4.3 4.3 0 0 1-3.6 6.3 4.3 4.3 0 0 1-7.8.4 4.3 4.3 0 0 1-3.4-5.9 4.3 4.3 0 0 1 3.6-6.3A4.3 4.3 0 0 1 12 3.2z"/><path d="M9.3 9.2v5.6l4.9 2.8M14.7 14.8V9.2L9.8 6.4"/></svg>'
  },
  claude: {
    id: 'claude',
    name: 'Claude',
    group: 'global',
    proto: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
    tokenPrefixes: ['sk-ant-'],
    placeholder: 'sk-ant-api03-...',
    shortSubEn: 'Anthropic direct · Claude 5 / Fable',
    shortSubZh: 'Anthropic 官方直连 · Claude 5 / Fable 实时版',
    subEn: 'Paste your Anthropic Console API Key (stored only on this device).',
    subZh: '粘贴 Anthropic API Key 即可直接调用最新 Claude（密钥只存在本地设备）。',
    consoleLblEn: 'Get Anthropic Key ↗',
    consoleLblZh: '去 Anthropic 控制台获取 Key ↗',
    fallbackModels: ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    bg: '#D97757',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3L6.3 17.7"/></svg>'
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    consoleUrl: 'https://aistudio.google.com/apikey',
    tokenPrefixes: ['AIza'],
    placeholder: 'AIzaSy...',
    shortSubEn: 'Google AI Studio · Gemini 4 / 3.8',
    shortSubZh: 'Google 官方直连 · Gemini 4 / 3.8（含免费额度）',
    subEn: 'Paste your Google AI Studio Key (free quota supported, stored locally).',
    subZh: '粘贴 Google AI Studio API Key 即可直连（支持官方免费额度，只存本地）。',
    consoleLblEn: 'Get Free Google AI Studio Key ↗',
    consoleLblZh: '去 Google AI Studio 免费领 Key ↗',
    fallbackModels: ['gemini-4-argon', 'gemini-4-neon', 'gemini-3.8-flash'],
    bg: '#2563EB',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5c.8 4.9 4.6 8.7 9.5 9.5-4.9.8-8.7 4.6-9.5 9.5-.8-4.9-4.6-8.7-9.5-9.5 4.9-.8 8.7-4.6 9.5-9.5z"/></svg>'
  },
  grok: {
    id: 'grok',
    name: 'Grok (xAI)',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    consoleUrl: 'https://console.x.ai/',
    tokenPrefixes: ['xai-'],
    placeholder: 'xai-...',
    shortSubEn: 'xAI direct · Grok 4.7 / 4.20',
    shortSubZh: 'xAI 官方直连 · Grok 4.7 最新版',
    subEn: 'Paste your xAI API Key to pull live Grok models automatically.',
    subZh: '粘贴 xAI API Key，自动拉取最新 Grok 模型。',
    consoleLblEn: 'Get xAI API Key ↗',
    consoleLblZh: '去 xAI 控制台获取 Key ↗',
    fallbackModels: ['grok-4.7', 'grok-4.20', 'grok-4-latest'],
    bg: '#111827',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 19L19 5M14 5l5 5"/></svg>'
  },
  perplexity: {
    id: 'perplexity',
    name: 'Perplexity',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://api.perplexity.ai',
    consoleUrl: 'https://www.perplexity.ai/settings/api',
    tokenPrefixes: ['pplx-'],
    placeholder: 'pplx-...',
    shortSubEn: 'Live web search · Sonar Pro',
    shortSubZh: '自带实时联网搜索 · Sonar Pro',
    subEn: 'Paste your Perplexity Sonar API Key for built-in web-grounded answers.',
    subZh: '粘贴 Perplexity API Key，支持自带联网检索的 Sonar 模型。',
    consoleLblEn: 'Get Perplexity Key ↗',
    consoleLblZh: '去 Perplexity 获取 Key ↗',
    fallbackModels: ['sonar-pro', 'sonar-reasoning-pro', 'sonar'],
    bg: '#1FB8CD',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.2-4.2"/></svg>'
  },
  mistral: {
    id: 'mistral',
    name: 'Mistral AI',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    consoleUrl: 'https://console.mistral.ai/api-keys/',
    tokenPrefixes: ['re:^[A-Za-z0-9]{32}$'],
    placeholder: '...',
    shortSubEn: 'Mistral Large / Codestral / Magistral',
    shortSubZh: '欧洲旗舰 · Mistral Large / Codestral',
    subEn: 'Paste your Mistral API Key to pull all latest models.',
    subZh: '粘贴 Mistral API Key，自动拉取全部最新模型。',
    consoleLblEn: 'Get Mistral Key ↗',
    consoleLblZh: '去 Mistral 控制台获取 Key ↗',
    fallbackModels: ['mistral-large-latest', 'magistral-medium-latest', 'codestral-latest'],
    bg: '#FA520F',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="5" width="4" height="14"/><rect x="10" y="9" width="4" height="10"/><rect x="16" y="5" width="4" height="14"/></svg>'
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    consoleUrl: 'https://console.groq.com/keys',
    tokenPrefixes: ['gsk_'],
    placeholder: 'gsk_...',
    shortSubEn: 'Ultra-fast LPU inference (free tier)',
    shortSubZh: '极速 LPU 推理 · 含免费额度',
    subEn: 'Paste your Groq API Key for millisecond responses (free tier included).',
    subZh: '粘贴 Groq API Key，毫秒级超快响应（支持免费额度）。',
    consoleLblEn: 'Get Free Groq Key ↗',
    consoleLblZh: '去 Groq 免费领 Key ↗',
    fallbackModels: ['llama-3.3-70b-versatile', 'qwen/qwen3-32b'],
    bg: '#F55036',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M13 3L5 14h6l-1 7 9-11h-6l0-7z"/></svg>'
  },
  together: {
    id: 'together',
    name: 'Together AI',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://api.together.xyz/v1',
    consoleUrl: 'https://api.together.xyz/settings/api-keys',
    tokenPrefixes: ['tgp_v1_', 're:^[0-9a-f]{64}$'],
    placeholder: '...',
    shortSubEn: 'Fast open-weight & frontier cluster',
    shortSubZh: '全球开源旗舰推理集群',
    subEn: 'Paste your Together AI Key to access DeepSeek / Qwen / Llama models.',
    subZh: '粘贴 Together AI Key，一键拉取全球热门开源旗舰。',
    consoleLblEn: 'Get Together Key ↗',
    consoleLblZh: '去 Together 获取 Key ↗',
    fallbackModels: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen3-235B-A22B-Instruct'],
    bg: '#0F62FE',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="9" cy="12" r="4.5"/><circle cx="15" cy="12" r="4.5"/></svg>'
  },
  fireworks: {
    id: 'fireworks',
    name: 'Fireworks AI',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    consoleUrl: 'https://fireworks.ai/account/api-keys',
    tokenPrefixes: ['fw_'],
    placeholder: 'fw_...',
    shortSubEn: 'High-speed serverless open models',
    shortSubZh: '高吞吐低延迟开源模型平台',
    subEn: 'Paste your Fireworks API Key.',
    subZh: '粘贴 Fireworks API Key 即可使用。',
    consoleLblEn: 'Get Fireworks Key ↗',
    consoleLblZh: '去 Fireworks 获取 Key ↗',
    fallbackModels: ['accounts/fireworks/models/deepseek-v3', 'accounts/fireworks/models/llama-v3p3-70b-instruct'],
    bg: '#6D28D9',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v4M12 17v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M3 12h4M17 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"/></svg>'
  },
  cerebras: {
    id: 'cerebras',
    name: 'Cerebras',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://api.cerebras.ai/v1',
    consoleUrl: 'https://cloud.cerebras.ai/',
    tokenPrefixes: ['csk-'],
    placeholder: 'csk-...',
    shortSubEn: '2,000+ tok/s wafer-scale inference',
    shortSubZh: '晶圆级超高速推理 · 免费额度',
    subEn: 'Paste your Cerebras API Key for ultra-fast generation.',
    subZh: '粘贴 Cerebras Key，体验每秒千 token 级推理。',
    consoleLblEn: 'Get Cerebras Key ↗',
    consoleLblZh: '去 Cerebras 获取 Key ↗',
    fallbackModels: ['qwen-3-235b-a22b', 'llama-3.3-70b'],
    bg: '#EA580C',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>'
  },
  'github-models': {
    id: 'github-models',
    name: 'GitHub Models',
    group: 'global',
    proto: 'openai',
    baseUrl: 'https://models.inference.ai.azure.com',
    consoleUrl: 'https://github.com/settings/tokens',
    tokenPrefixes: ['github_pat_', 'ghp_', 'gho_'],
    placeholder: 'github_pat_... 或 ghp_...',
    shortSubEn: 'Free quota with any GitHub token',
    shortSubZh: 'GitHub 账号即可白嫖主流旗舰',
    subEn: 'Paste a GitHub PAT (with models:read) to use GPT / Claude / DeepSeek quotas via GitHub.',
    subZh: '粘贴 GitHub Token（带 models 权限），即可免费体验多家主流模型。',
    consoleLblEn: 'Create GitHub Token ↗',
    consoleLblZh: '去 GitHub 创建 Token ↗',
    fallbackModels: ['gpt-4.1', 'DeepSeek-R1', 'Llama-3.3-70B-Instruct'],
    bg: '#24292F',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.2a9.8 9.8 0 0 0-3.1 19.1c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.5-1.3.1-2.7 0 0 .8-.3 2.7 1a9.4 9.4 0 0 1 5 0c1.9-1.3 2.7-1 2.7-1 .6 1.4.2 2.4.1 2.7.7.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A9.8 9.8 0 0 0 12 2.2z"/></svg>'
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    group: 'china',
    proto: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    consoleUrl: 'https://platform.deepseek.com/api_keys',
    tokenPrefixes: ['sk-'],
    placeholder: 'sk-...',
    shortSubEn: 'DeepSeek V4 Pro / Flash · Native direct',
    shortSubZh: '深度求索直连 · V4 Pro / Flash 实时版',
    subEn: 'Paste your DeepSeek API Key to pull live DeepSeek models.',
    subZh: '粘贴 DeepSeek API Key，自动同步最新 DeepSeek 全系模型。',
    consoleLblEn: 'Get DeepSeek Key ↗',
    consoleLblZh: '去 DeepSeek 开放平台领 Key ↗',
    fallbackModels: ['deepseek-v4-pro', 'deepseek-flash'],
    bg: '#4D6BFE',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 13c2.5-5 6.5-7 11-5 2.5 1.1 4 3.4 5 5-2 4-6 6-10.5 5C6.5 17.3 4.8 15.2 4 13z"/><circle cx="14.5" cy="11.5" r="1.2" fill="currentColor"/></svg>'
  },
  qwen: {
    id: 'qwen',
    name: '通义千问 Qwen',
    group: 'china',
    proto: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    consoleUrl: 'https://bailian.console.aliyun.com/?apiKey=1',
    tokenPrefixes: ['sk-'],
    placeholder: 'sk-...',
    shortSubEn: 'Alibaba Bailian · Qwen4 Max / Flash',
    shortSubZh: '阿里云百炼 · 通义千问 Qwen4 最新系',
    subEn: 'Paste your Alibaba Cloud DashScope / Bailian Key.',
    subZh: '粘贴阿里云百炼 DashScope API Key 即可使用（含免费额度）。',
    consoleLblEn: 'Get Bailian Qwen Key ↗',
    consoleLblZh: '去阿里云百炼获取 Key ↗',
    fallbackModels: ['qwen4-max', 'qwen4-35b-a3b', 'qwen3.8-flash'],
    bg: '#6366F1',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="12 3 20 7.5 20 16.5 12 21 4 16.5 4 7.5"/><circle cx="12" cy="12" r="2.5"/></svg>'
  },
  moonshot: {
    id: 'moonshot',
    name: 'Kimi (Moonshot)',
    group: 'china',
    proto: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    consoleUrl: 'https://platform.moonshot.cn/console/api-keys',
    tokenPrefixes: ['sk-'],
    placeholder: 'sk-...',
    shortSubEn: 'Moonshot AI · Kimi K3.1 Pro (1M context)',
    shortSubZh: '月之暗面直连 · Kimi K3.1 Pro 超长文本',
    subEn: 'Paste your Moonshot / Kimi API Key.',
    subZh: '粘贴 Moonshot API Key，直连 Kimi 最新 K3.1 系列。',
    consoleLblEn: 'Get Kimi API Key ↗',
    consoleLblZh: '去 Kimi 开放平台获取 Key ↗',
    fallbackModels: ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3'],
    bg: '#16181D',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 4v16M17 4l-7.5 8L17 20"/></svg>'
  },
  zhipu: {
    id: 'zhipu',
    name: '智谱 GLM',
    group: 'china',
    proto: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    consoleUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    tokenPrefixes: ['re:^[0-9a-f]{32}\\.[A-Za-z0-9]{10,}$'],
    placeholder: 'xxxx.yyyy...',
    shortSubEn: 'Zhipu AI · GLM-5.3 / Flash (free tier)',
    shortSubZh: '智谱开放平台 · GLM-5.3 / Flash 免费版',
    subEn: 'Paste your Zhipu BigModel API Key.',
    subZh: '粘贴智谱开放平台 API Key，支持 Flash 免费与 GLM-5.3 旗舰。',
    consoleLblEn: 'Get Zhipu GLM Key ↗',
    consoleLblZh: '去智谱开放平台获取 Key ↗',
    fallbackModels: ['glm-5.3', 'glm-5.3-flash', 'glm-5.3-flashx'],
    bg: '#2563EB',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6h14L5 18h14"/></svg>'
  },
  doubao: {
    id: 'doubao',
    name: '豆包 / 火山方舟',
    group: 'china',
    proto: 'openai',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    consoleUrl: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey',
    tokenPrefixes: ['re:^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', 'ark-'],
    placeholder: 'Volcengine Ark Key...',
    shortSubEn: 'ByteDance Ark · Doubao Seed 2.1',
    shortSubZh: '字节火山方舟 · Doubao Seed 2.1',
    subEn: 'Paste your Volcengine Ark API Key (you can also add ep-... inference IDs anytime).',
    subZh: '粘贴火山方舟 API Key（若使用推理接入点可在添加后点「+ 模型」填入 ep-... ID）。',
    consoleLblEn: 'Get Ark API Key ↗',
    consoleLblZh: '去火山方舟获取 Key ↗',
    fallbackModels: ['doubao-seed-2.1-pro', 'doubao-seed-2.1-turbo'],
    bg: '#06B6D4',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="6" width="16" height="12" rx="6"/><circle cx="9" cy="12" r="1.3" fill="currentColor"/><circle cx="15" cy="12" r="1.3" fill="currentColor"/></svg>'
  },
  minimax: {
    id: 'minimax',
    name: 'MiniMax',
    group: 'china',
    proto: 'openai',
    baseUrl: 'https://api.minimax.chat/v1',
    consoleUrl: 'https://platform.minimaxi.com/user-center/basic-information/interface-key',
    tokenPrefixes: ['eyJ', 'sk-'],
    placeholder: 'eyJ... 或 sk-...',
    shortSubEn: 'MiniMax M4 / M3.1-Flash (1M context)',
    shortSubZh: 'MiniMax 官方直连 · M4 / M3.1',
    subEn: 'Paste your MiniMax API Key.',
    subZh: '粘贴 MiniMax 开放平台 API Key 即可使用。',
    consoleLblEn: 'Get MiniMax Key ↗',
    consoleLblZh: '去 MiniMax 获取 Key ↗',
    fallbackModels: ['MiniMax-M4', 'MiniMax-M3.1-Flash', 'MiniMax-M3'],
    bg: '#EC4899',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18V6l4.5 6L13 6v12M17 18V8l3 4"/></svg>'
  },
  siliconflow: {
    id: 'siliconflow',
    name: 'SiliconFlow 硅基流动',
    group: 'china',
    proto: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    consoleUrl: 'https://cloud.siliconflow.cn/account/ak',
    tokenPrefixes: ['sk-'],
    placeholder: 'sk-...',
    shortSubEn: 'One Key for DeepSeek / Qwen / GLM',
    shortSubZh: '国内高速聚合 · DeepSeek / Qwen / GLM 一站通',
    subEn: 'Paste your SiliconFlow API Key to pull 100+ domestic & open models.',
    subZh: '粘贴硅基流动 API Key，直连国内全系开源及免费推理模型。',
    consoleLblEn: 'Get SiliconFlow Key ↗',
    consoleLblZh: '去硅基流动领免费额度 Key ↗',
    fallbackModels: ['deepseek-ai/DeepSeek-V4', 'Qwen/Qwen4-35B-A3B'],
    bg: '#7C3AED',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9c3-3 7-3 10 0s7 3 6 0M4 15c3-3 7-3 10 0s7 3 6 0"/></svg>'
  },
  stepfun: {
    id: 'stepfun',
    name: '阶跃星辰 StepFun',
    group: 'china',
    proto: 'openai',
    baseUrl: 'https://api.stepfun.com/v1',
    consoleUrl: 'https://platform.stepfun.com/interface-key',
    tokenPrefixes: ['re:^[A-Za-z0-9_-]{32,128}$'],
    placeholder: '...',
    shortSubEn: 'Step-2 / Step-3 multimodal reasoning',
    shortSubZh: '阶跃星辰直连 · Step 系列多模态推理',
    subEn: 'Paste your StepFun API Key.',
    subZh: '粘贴阶跃星辰 API Key 即可调用最新 Step 模型。',
    consoleLblEn: 'Get StepFun Key ↗',
    consoleLblZh: '去阶跃星辰获取 Key ↗',
    fallbackModels: ['step-2-16k', 'step-1-flash'],
    bg: '#0EA5E9',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18h6v-5h5V8h5"/></svg>'
  }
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
    svg: DIRECT_PROVIDER_SPECS.openai.svg
  },
  ...Object.values(DIRECT_PROVIDER_SPECS).map(s => ({
    id: s.id,
    name: s.name,
    proto: s.proto,
    baseUrl: s.baseUrl,
    tools: true,
    bg: s.bg,
    fg: s.fg,
    svg: s.svg
  })),
  {
    id: 'ollama',
    name: 'Ollama 本地模型',
    proto: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    tools: true,
    bg: '#18181B',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><ellipse cx="12" cy="14" rx="6.5" ry="6"/><circle cx="9.5" cy="13" r="1" fill="currentColor"/><circle cx="14.5" cy="13" r="1" fill="currentColor"/><path d="M9 8.5L8 5.5M15 8.5l1-3"/></svg>'
  },
  {
    id: 'lmstudio',
    name: 'LM Studio 本地模型',
    proto: 'openai',
    baseUrl: 'http://127.0.0.1:1234/v1',
    tools: true,
    bg: '#4338CA',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 10h8M8 14h5"/></svg>'
  },
  {
    id: 'custom',
    name: '自定义中转 / 网关',
    proto: 'openai',
    baseUrl: '',
    tools: true,
    bg: '#374151',
    fg: '#FFFFFF',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="17" r="2"/></svg>'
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
    name: 'Z-Bot Server',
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
    proto: acc.proto || p?.proto || 'openai',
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
    proto: acc.proto || p?.proto || cfg.proto,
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
  'openai/gpt-', 'anthropic/claude', 'google/gemini', 'deepseek/',
  'x-ai/grok', 'qwen/', 'moonshotai/kimi', 'z-ai/glm', 'minimax/'
];

async function fetchOpenRouterModels(acc) {
  const res = await nativeGetJson(`${OPENROUTER.base}/models`, { Authorization: `Bearer ${acc.accessToken}` });
  if (!res.ok || !Array.isArray(res.data?.data)) throw new Error(`Model list unavailable (${res.status}): ${apiErrorText(res)}`);
  const models = res.data.data
    .filter(m => m?.id && (m.architecture?.output_modalities || ['text']).includes('text'))
    .map(m => {
      const low = String(m.id).toLowerCase();
      const featured = OPENROUTER_FEATURED.findIndex(p => low.startsWith(p));
      const tools = Array.isArray(m.supported_parameters) ? m.supported_parameters.includes('tools') : false;
      return { id: m.id, name: m.name || m.id, tag: m.id.endsWith(':free') ? 'free' : '', rank: featured < 0 ? 99 : featured, tools };
    });
  models.sort((a, b) => a.rank - b.rank || compareModelsByFreshness(a, b));
  return models.map(({ rank, ...m }) => m);
}

const NANOGPT_FEATURED = [
  'deepseek/', 'qwen/', 'moonshotai/', 'kimi', 'z-ai/glm', 'minimax/',
  'anthropic/claude', 'claude-', 'google/gemini', 'gemini-', 'openai/gpt-', 'gpt-', 'x-ai/grok', 'grok-', 'meta-llama/', 'mistralai/'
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
  models.sort((a, b) => {
    const aSub = a.tag === 'sub' ? 0 : 1;
    const bSub = b.tag === 'sub' ? 0 : 1;
    if (aSub !== bSub) return aSub - bSub;
    return compareModelsByFreshness(a, b);
  });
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
  models.sort((a, b) => a.rank - b.rank || compareModelsByFreshness(a, b));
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

const NON_CHAT_MODEL_RE = /(?:embedding|embed[-_]|rerank|whisper|tts|speech[-_]|dall-e|gpt-image|image-gen|imagen|veo|sora|seedance|lyria|realtime|transcribe|moderation|aqa|robotics|babbage|davinci|instruct(?:ion)?$|(?:^|[-_])audio(?:[-_]|$)|live-preview|computer-use)/i;

export function parseModelVersion(modelId) {
  const s = String(modelId || '')
    .toLowerCase()
    .replace(/[-_]\d{6,8}(?=$|[-_.])/g, '')
    .replace(/(?:^|[-_/])a?\d+[bmk](?=$|[-_/.])/g, '')
    .replace(/:(?:free|latest|beta|preview|exacto|thinking)$/g, '');
  const m = s.match(/(?:gpt|claude[^0-9]*|gemini|grok|glm|qwen|kimi[-_]?k|minimax[-_]?m|deepseek[-_]?v|seed|step|llama|mistral|sonar)[-._ ]*v?(\d{1,3})(?:[._-](\d{1,2}))?(?:[._-](\d{1,2}))?/i)
    || s.match(/(?:^|[-_/v])(\d{1,2})(?:\.(\d{1,2}))?(?:\.(\d{1,2}))?(?=$|[-_/a-z])/i);
  if (!m) {
    if (/deepseek[-_]?flash/i.test(s)) return [4, 0, 0];
    return [0, 0, 0];
  }
  return [Number(m[1] || 0), Number(m[2] || 0), Number(m[3] || 0)];
}

function modelTierScore(id) {
  const low = String(id || '').toLowerCase();
  if (/(?:^|[-_./])(astra|fable|opus|max|pro|argon|reasoner|thinking|ultra|large|default|auto)(?=$|[-_./:])/.test(low)) return 4;
  if (/(?:^|[-_./])(sol|sonnet|carbon|plus|medium|highspeed|chat|versatile)(?=$|[-_./:])/.test(low)) return 3;
  if (/(?:^|[-_./])(terra|neon|flash|turbo|haiku|mini|small)(?=$|[-_./:])/.test(low)) return 2;
  if (/(?:^|[-_./])(hydrogen|lite|nano|luna|flashx|instant)(?=$|[-_./:])/.test(low)) return 1;
  return 2;
}

export function compareModelsByFreshness(a, b) {
  const va = parseModelVersion(a?.id || a);
  const vb = parseModelVersion(b?.id || b);
  for (let i = 0; i < 3; i++) {
    if (vb[i] !== va[i]) return vb[i] - va[i];
  }
  const ta = modelTierScore(a?.id || a);
  const tb = modelTierScore(b?.id || b);
  if (tb !== ta) return tb - ta;
  return String(a?.id || a).localeCompare(String(b?.id || b));
}

function mergeCustomModels(acc, list) {
  const customIds = Array.isArray(acc?.customModels) ? acc.customModels : [];
  if (!customIds.length) return list;
  const byId = new Map();
  for (const rawId of customIds) {
    const id = String(rawId || '').trim();
    if (id && !byId.has(id)) byId.set(id, { id, name: id, tag: 'custom' });
  }
  for (const m of list) {
    if (m?.id && !byId.has(m.id)) byId.set(m.id, m);
  }
  return [...byId.values()];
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
  const ALLOW_RE = /^(?:gpt-|o\d|chatgpt-)/i;
  const out = [];
  const seen = new Set();
  for (const m of res.data.data) {
    const id = String(m?.id || '').trim();
    if (!id || seen.has(id) || NON_CHAT_MODEL_RE.test(id)) continue;
    if (!ALLOW_RE.test(id) && !id.includes('gpt')) continue;
    seen.add(id);
    out.push({ id, name: id, tag: 'OpenAI' });
  }
  const list = out.length ? out.sort(compareModelsByFreshness) : DIRECT_PROVIDER_SPECS.openai.fallbackModels.map(id => ({ id, name: id, tag: 'OpenAI' }));
  return mergeCustomModels(acc, list);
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
  const list = res.data.data
    .filter(m => m?.id && !NON_CHAT_MODEL_RE.test(m.id))
    .map(m => ({ id: String(m.id), name: String(m.display_name || m.id), tag: 'Claude' }))
    .sort(compareModelsByFreshness);
  return mergeCustomModels(acc, list);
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
  const out = [];
  const seen = new Set();
  for (const m of res.data.data) {
    const rawId = String(m?.id || '').replace(/^models\//i, '').trim();
    if (!rawId || seen.has(rawId) || NON_CHAT_MODEL_RE.test(rawId)) continue;
    if (!/^(?:gemini|gemma|learnlm)/i.test(rawId)) continue;
    seen.add(rawId);
    out.push({ id: rawId, name: String(m?.display_name || m?.name || rawId).replace(/^models\//i, ''), tag: 'Gemini' });
  }
  const list = out.length ? out.sort(compareModelsByFreshness) : DIRECT_PROVIDER_SPECS.gemini.fallbackModels.map(id => ({ id, name: id, tag: 'Gemini' }));
  return mergeCustomModels(acc, list);
}

function modelsUrlForAccount(acc, spec) {
  const base = String(acc?.baseUrl || spec?.baseUrl || '').replace(/\/+$/, '');
  if (!base) return '';
  if (/\/models$/i.test(base)) return base;
  return `${base}/models`;
}

async function fetchGenericProviderModels(acc) {
  const spec = DIRECT_PROVIDER_SPECS[acc.provider] || null;
  const proto = acc.proto || spec?.proto || 'openai';
  const url = modelsUrlForAccount(acc, spec);
  if (!url) {
    const fallback = mergeCustomModels(acc, (spec?.fallbackModels || []).map(id => ({ id, name: id, tag: spec?.name || acc.label || 'Custom' })));
    if (fallback.length) return fallback;
    throw new Error('请填写有效的接口地址或模型 ID。');
  }
  const headers = proto === 'anthropic'
    ? {
        'x-api-key': acc.accessToken,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
        Accept: 'application/json'
      }
    : {
        Authorization: `Bearer ${acc.accessToken}`,
        Accept: 'application/json'
      };
  const labelName = spec?.name || acc.label || acc.provider;
  const res = await nativeGetJson(url, headers, 15000);
  if (res.status === 401 || res.status === 403) {
    throw Object.assign(new Error(`${labelName} API Key 无效或额度不足，请核对后重试。`), { code: 'AUTH_EXPIRED' });
  }
  const rawList = Array.isArray(res?.data?.data)
    ? res.data.data
    : (Array.isArray(res?.data) ? res.data : (Array.isArray(res?.data?.models) ? res.data.models : null));
  if (res.ok && Array.isArray(rawList) && rawList.length) {
    const out = [];
    const seen = new Set();
    for (const m of rawList) {
      const id = String(typeof m === 'string' ? m : (m?.id || m?.name || m?.slug || '')).trim();
      if (!id || seen.has(id) || NON_CHAT_MODEL_RE.test(id)) continue;
      seen.add(id);
      out.push({ id, name: String(m?.display_name || m?.name || id), tag: labelName });
    }
    if (out.length) return mergeCustomModels(acc, out.sort(compareModelsByFreshness));
  }
  const fallback = mergeCustomModels(acc, (spec?.fallbackModels || []).map(id => ({ id, name: id, tag: labelName })));
  if (fallback.length) return fallback;
  throw new Error(`无法拉取 ${labelName} 模型列表 (${res.status || '?'}): ${apiErrorText(res)}`);
}

async function fetchLocalProviderModels(acc) {
  const base = String(acc.baseUrl || (acc.provider === 'lmstudio' ? 'http://127.0.0.1:1234/v1' : 'http://127.0.0.1:11434/v1')).replace(/\/+$/, '');
  const res = await nativeGetJson(`${base}/models`, { Accept: 'application/json' }, 3000).catch(() => null);
  const rawOpenAI = Array.isArray(res?.data?.data) ? res.data.data : [];
  if (rawOpenAI.length) {
    const list = rawOpenAI
      .map(m => String(m?.id || '').trim())
      .filter(id => id && !NON_CHAT_MODEL_RE.test(id))
      .map(id => ({ id, name: id, tag: '本地' }))
      .sort(compareModelsByFreshness);
    if (list.length) return mergeCustomModels(acc, list);
  }
  if (acc.provider === 'ollama') {
    const rootBase = base.replace(/\/v1$/i, '');
    const tagsRes = await nativeGetJson(`${rootBase}/api/tags`, { Accept: 'application/json' }, 3000).catch(() => null);
    const models = Array.isArray(tagsRes?.data?.models) ? tagsRes.data.models : [];
    const list = models
      .map(m => String(m?.name || m?.model || '').trim())
      .filter(id => id && !NON_CHAT_MODEL_RE.test(id))
      .map(id => ({ id, name: id, tag: 'Ollama' }))
      .sort(compareModelsByFreshness);
    if (list.length) return mergeCustomModels(acc, list);
  }
  throw new Error(acc.provider === 'lmstudio'
    ? '未检测到 LM Studio 本地模型，请确认已开启 Local Server 并加载模型。'
    : '未检测到 Ollama 本地模型，请确认 Ollama 正在运行且已拉取至少 1 个对话模型。');
}

export async function connectDirectProvider(providerId, rawKey, opts = {}) {
  if (providerId === 'ollama' || providerId === 'lmstudio') return connectLocalProvider(providerId, opts);
  const spec = DIRECT_PROVIDER_SPECS[providerId];
  const label = opts.label || spec?.name || providerId;
  const key = sanitizeDirectApiKey(rawKey);
  if (!key) throw new Error(opts.emptyError || `请粘贴有效的 ${label} API Key`);
  const prev = opts.accountId ? getAccount(opts.accountId) : null;
  const id = prev?.id || `${providerId}-direct`;
  const customModels = Array.isArray(opts.customModels) ? opts.customModels : prev?.customModels;
  upsert({
    id,
    provider: providerId,
    label,
    proto: opts.proto || spec?.proto || prev?.proto || 'openai',
    baseUrl: opts.baseUrl || spec?.baseUrl || prev?.baseUrl || '',
    ...(Array.isArray(customModels) ? { customModels } : {}),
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

export async function connectCustomRelay({ name = '', baseUrl = '', apiKey = '', proto = 'openai', defaultModel = '', accountId = '' } = {}) {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  let parsed;
  try { parsed = new URL(cleanBase); } catch { parsed = null; }
  if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) {
    throw new Error('请输入有效的 http:// 或 https:// 接口地址。');
  }
  const key = sanitizeDirectApiKey(apiKey);
  if (!key) throw new Error('请输入该中转接口的 API Key 或访问令牌。');
  const cleanProto = proto === 'anthropic' ? 'anthropic' : 'openai';
  const cleanName = String(name || parsed.host || '自定义中转').trim().slice(0, 48);
  const modelList = String(defaultModel || '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
  const prev = accountId ? getAccount(accountId) : null;
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'relay';
  const id = prev?.id || `custom-${slug}-${randomToken(4)}`;
  upsert({
    id,
    provider: 'custom',
    label: cleanName,
    proto: cleanProto,
    baseUrl: cleanBase,
    accessToken: key,
    ...(modelList.length ? { customModels: modelList } : (prev?.customModels ? { customModels: prev.customModels } : {})),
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

export function addCustomModelToAccount(accountId, rawModelId, { makeDefault = true } = {}) {
  const acc = getAccount(accountId);
  if (!acc) throw new Error('Account not found');
  const id = String(rawModelId || '').trim();
  if (!id || id.length > 140) throw new Error('请输入有效的模型 ID（如 gpt-6.2-astra 或 ep-...）');
  const customModels = [...new Set([id, ...(Array.isArray(acc.customModels) ? acc.customModels : [])])];
  const models = mergeCustomModels({ customModels }, Array.isArray(acc.models) ? acc.models : []);
  const updated = upsert({
    id: acc.id,
    customModels,
    models,
    defaultModel: makeDefault ? id : (acc.defaultModel || id),
    status: 'ready',
    lastError: ''
  });
  if (makeDefault) setDefaultBinding({ accountId: acc.id, model: id });
  return updated;
}

export async function scanLocalModelServers({
  ollamaBase = 'http://127.0.0.1:11434/v1',
  lmstudioBase = 'http://127.0.0.1:1234/v1',
  timeoutMs = 1800
} = {}) {
  const found = [];
  const probeOllama = (async () => {
    const base = String(ollamaBase || '').replace(/\/+$/, '');
    const root = base.replace(/\/v1$/i, '');
    const tags = await nativeGetJson(`${root}/api/tags`, { Accept: 'application/json' }, timeoutMs).catch(() => null);
    let models = Array.isArray(tags?.data?.models)
      ? tags.data.models.map(m => String(m?.name || m?.model || '').trim()).filter(Boolean)
      : [];
    if (!models.length) {
      const mres = await nativeGetJson(`${base}/models`, { Accept: 'application/json' }, timeoutMs).catch(() => null);
      models = Array.isArray(mres?.data?.data) ? mres.data.data.map(m => String(m?.id || '').trim()).filter(Boolean) : [];
    }
    models = models.filter(id => !NON_CHAT_MODEL_RE.test(id)).sort(compareModelsByFreshness);
    if (models.length) found.push({ provider: 'ollama', name: 'Ollama 本地模型', baseUrl: `${root}/v1`, models });
  })();
  const probeLm = (async () => {
    const base = String(lmstudioBase || '').replace(/\/+$/, '');
    const mres = await nativeGetJson(`${base}/models`, { Accept: 'application/json' }, timeoutMs).catch(() => null);
    const models = (Array.isArray(mres?.data?.data) ? mres.data.data.map(m => String(m?.id || '').trim()).filter(Boolean) : [])
      .filter(id => !NON_CHAT_MODEL_RE.test(id))
      .sort(compareModelsByFreshness);
    if (models.length) found.push({ provider: 'lmstudio', name: 'LM Studio 本地模型', baseUrl: base, models });
  })();
  await Promise.all([probeOllama, probeLm]);
  return found;
}

export async function connectLocalProvider(providerId = 'ollama', { baseUrl = '', label = '' } = {}) {
  const pid = providerId === 'lmstudio' ? 'lmstudio' : 'ollama';
  const defBase = pid === 'lmstudio' ? 'http://127.0.0.1:1234/v1' : 'http://127.0.0.1:11434/v1';
  const cleanBase = String(baseUrl || defBase).trim().replace(/\/+$/, '');
  const id = `${pid}-local`;
  upsert({
    id,
    provider: pid,
    label: label || (pid === 'lmstudio' ? 'LM Studio 本地模型' : 'Ollama 本地模型'),
    proto: 'openai',
    baseUrl: cleanBase,
    accessToken: pid === 'lmstudio' ? 'lm-studio' : 'ollama',
    connectedAt: Date.now(),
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
    writeAll(readAll().filter(a => a.id !== id));
    throw err;
  }
}

export function detectProviderFromKey(rawKey) {
  const k = sanitizeDirectApiKey(rawKey);
  if (!k || k.length < 8) return null;
  if (k.startsWith('sk-ant-')) return { provider: 'claude', confidence: 'exact' };
  if (k.startsWith('AIza')) return { provider: 'gemini', confidence: 'exact' };
  if (k.startsWith('sk-or-')) return { provider: 'openrouter', confidence: 'exact' };
  if (k.startsWith('xai-')) return { provider: 'grok', confidence: 'exact' };
  if (k.startsWith('gsk_')) return { provider: 'groq', confidence: 'exact' };
  if (k.startsWith('hf_')) return { provider: 'huggingface', confidence: 'exact' };
  if (k.startsWith('pplx-')) return { provider: 'perplexity', confidence: 'exact' };
  if (k.startsWith('fw_')) return { provider: 'fireworks', confidence: 'exact' };
  if (k.startsWith('csk-')) return { provider: 'cerebras', confidence: 'exact' };
  if (k.startsWith('ghp_') || k.startsWith('github_pat_')) return { provider: 'github-models', confidence: 'exact' };
  if (/^[0-9a-f]{32}\.[A-Za-z0-9]{10,}$/i.test(k)) return { provider: 'zhipu', confidence: 'high' };
  if (k.startsWith('sk-proj-') || k.startsWith('sk-svcacct-')) return { provider: 'openai', confidence: 'high' };
  return null;
}

const HOST_TO_PROVIDER = [
  ['api.openai.com', 'openai'],
  ['api.anthropic.com', 'claude'],
  ['generativelanguage.googleapis.com', 'gemini'],
  ['api.x.ai', 'grok'],
  ['api.perplexity.ai', 'perplexity'],
  ['api.mistral.ai', 'mistral'],
  ['api.groq.com', 'groq'],
  ['api.together.xyz', 'together'],
  ['api.fireworks.ai', 'fireworks'],
  ['api.cerebras.ai', 'cerebras'],
  ['models.inference.ai.azure.com', 'github-models'],
  ['api.deepseek.com', 'deepseek'],
  ['dashscope.aliyuncs.com', 'qwen'],
  ['dashscope-intl.aliyuncs.com', 'qwen'],
  ['api.moonshot.cn', 'moonshot'],
  ['api.moonshot.ai', 'moonshot'],
  ['open.bigmodel.cn', 'zhipu'],
  ['api.z.ai', 'zhipu'],
  ['ark.cn-beijing.volces.com', 'doubao'],
  ['api.minimax.chat', 'minimax'],
  ['api.minimaxi.com', 'minimax'],
  ['api.siliconflow.cn', 'siliconflow'],
  ['api.stepfun.com', 'stepfun'],
  ['openrouter.ai', 'openrouter'],
  ['11434', 'ollama'],
  ['1234', 'lmstudio']
];

function providerFromHostOrId(hint = '') {
  const s = String(hint || '').toLowerCase();
  if (!s) return '';
  for (const [needle, pid] of HOST_TO_PROVIDER) {
    if (s.includes(needle)) return pid;
  }
  const clean = s.replace(/[-_ ]/g, '');
  if (clean.includes('anthropic') || clean.includes('claude')) return 'claude';
  if (clean.includes('gemini') || clean.includes('google')) return 'gemini';
  if (clean.includes('openai') || clean.includes('chatgpt')) return 'openai';
  if (clean.includes('deepseek')) return 'deepseek';
  if (clean.includes('qwen') || clean.includes('dashscope') || clean.includes('bailian')) return 'qwen';
  if (clean.includes('moonshot') || clean.includes('kimi')) return 'moonshot';
  if (clean.includes('zhipu') || clean.includes('glm') || clean.includes('bigmodel')) return 'zhipu';
  if (clean.includes('doubao') || clean.includes('volcengine') || clean.includes('ark')) return 'doubao';
  if (clean.includes('minimax')) return 'minimax';
  if (clean.includes('siliconflow') || clean.includes('siliconcloud')) return 'siliconflow';
  if (clean.includes('stepfun')) return 'stepfun';
  if (clean.includes('grok') || clean.includes('xai')) return 'grok';
  if (clean.includes('perplexity') || clean.includes('pplx')) return 'perplexity';
  if (clean.includes('mistral')) return 'mistral';
  if (clean.includes('groq')) return 'groq';
  if (clean.includes('together')) return 'together';
  if (clean.includes('fireworks')) return 'fireworks';
  if (clean.includes('cerebras')) return 'cerebras';
  if (clean.includes('github')) return 'github-models';
  if (clean.includes('openrouter')) return 'openrouter';
  if (clean.includes('huggingface')) return 'huggingface';
  if (clean.includes('ollama')) return 'ollama';
  if (clean.includes('lmstudio')) return 'lmstudio';
  return '';
}

const ENV_KEY_TO_PROVIDER = {
  OPENAI_API_KEY: 'openai',
  ANTHROPIC_API_KEY: 'claude',
  CLAUDE_API_KEY: 'claude',
  GEMINI_API_KEY: 'gemini',
  GOOGLE_API_KEY: 'gemini',
  GOOGLE_GENERATIVE_AI_API_KEY: 'gemini',
  DEEPSEEK_API_KEY: 'deepseek',
  DASHSCOPE_API_KEY: 'qwen',
  QWEN_API_KEY: 'qwen',
  MOONSHOT_API_KEY: 'moonshot',
  KIMI_API_KEY: 'moonshot',
  ZHIPU_API_KEY: 'zhipu',
  GLM_API_KEY: 'zhipu',
  ARK_API_KEY: 'doubao',
  DOUBAO_API_KEY: 'doubao',
  VOLCENGINE_API_KEY: 'doubao',
  MINIMAX_API_KEY: 'minimax',
  SILICONFLOW_API_KEY: 'siliconflow',
  STEPFUN_API_KEY: 'stepfun',
  XAI_API_KEY: 'grok',
  GROK_API_KEY: 'grok',
  GROQ_API_KEY: 'groq',
  MISTRAL_API_KEY: 'mistral',
  PERPLEXITY_API_KEY: 'perplexity',
  OPENROUTER_API_KEY: 'openrouter',
  TOGETHER_API_KEY: 'together',
  FIREWORKS_API_KEY: 'fireworks',
  CEREBRAS_API_KEY: 'cerebras',
  GITHUB_TOKEN: 'github-models'
};

export function parseBulkImportInput(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return [];
  const entries = [];
  const pushEntry = e => {
    const pid = e?.provider || '';
    const key = sanitizeDirectApiKey(e?.apiKey || '');
    const isLocal = pid === 'ollama' || pid === 'lmstudio';
    if (!pid || (!key && !isLocal)) return;
    if (!isLocal && /^(your[_-]?api[_-]?key|sk-xxx+|placeholder|\*+)$/i.test(key)) return;
    if (entries.some(x => x.provider === pid && x.baseUrl === (e.baseUrl || '') && x.apiKey === key)) return;
    entries.push({
      provider: pid,
      apiKey: key,
      baseUrl: String(e.baseUrl || '').trim().replace(/\/+$/, ''),
      proto: e.proto === 'anthropic' ? 'anthropic' : (DIRECT_PROVIDER_SPECS[pid]?.proto || 'openai'),
      name: String(e.name || DIRECT_PROVIDER_SPECS[pid]?.name || providerById(pid)?.name || pid).trim(),
      customModels: Array.isArray(e.customModels) ? e.customModels.filter(Boolean) : [],
      source: e.source || 'auto'
    });
  };

  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const json = JSON.parse(text);
      const fromArray = arr => {
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue;
          const pid = providerFromHostOrId(item.id || item.provider || item.name || item.apiHost || item.baseUrl) || detectProviderFromKey(item.apiKey || item.key)?.provider || (item.apiHost || item.baseUrl ? 'custom' : '');
          const base = item.apiHost || item.baseUrl || item.api_base || '';
          const models = Array.isArray(item.models) ? item.models.map(m => typeof m === 'string' ? m : (m?.id || m?.name || '')).filter(Boolean) : (item.model ? [item.model] : []);
          if (pid && (item.enabled !== false)) {
            pushEntry({
              provider: pid,
              apiKey: item.apiKey || item.key || item.token || '',
              baseUrl: base,
              proto: item.type === 'anthropic' || item.proto === 'anthropic' ? 'anthropic' : 'openai',
              name: item.name || '',
              customModels: models.slice(0, 6),
              source: 'json'
            });
          }
        }
      };
      if (Array.isArray(json)) fromArray(json);
      else if (json && typeof json === 'object') {
        const cherryList = json.llm?.providers || json.providers;
        if (Array.isArray(cherryList)) {
          fromArray(cherryList);
        } else if (cherryList && typeof cherryList === 'object') {
          for (const [k, v] of Object.entries(cherryList)) {
            if (!v || typeof v !== 'object') continue;
            const pid = providerFromHostOrId(k) || providerFromHostOrId(v.apiHost || v.baseUrl) || 'custom';
            pushEntry({
              provider: pid,
              apiKey: v.apiKey || v.key || '',
              baseUrl: v.apiHost || v.baseUrl || '',
              proto: v.proto === 'anthropic' || v.type === 'anthropic' ? 'anthropic' : 'openai',
              name: v.name || k,
              customModels: v.model ? [v.model] : [],
              source: 'json'
            });
          }
        }
        const chatboxMap = {
          openaiKey: ['openai', json.apiHost || ''],
          claudeApiKey: ['claude', json.claudeApiHost || ''],
          geminiAPIKey: ['gemini', ''],
          deepseekApiKey: ['deepseek', ''],
          siliconCloudKey: ['siliconflow', json.siliconCloudHost || ''],
          ollamaHost: ['ollama', json.ollamaHost || 'http://127.0.0.1:11434/v1']
        };
        for (const [field, [pid, base]] of Object.entries(chatboxMap)) {
          if (json[field]) {
            pushEntry({ provider: pid, apiKey: pid === 'ollama' ? 'ollama' : json[field], baseUrl: pid === 'ollama' ? String(json[field]) : base, source: 'chatbox' });
          }
        }
        if ((json.apiKey || json.key) && !entries.length) {
          const base = json.baseUrl || json.apiHost || '';
          const pid = providerFromHostOrId(json.provider || base) || detectProviderFromKey(json.apiKey || json.key)?.provider || (base ? 'custom' : '');
          pushEntry({ provider: pid, apiKey: json.apiKey || json.key, baseUrl: base, proto: json.proto, name: json.name, customModels: json.model ? [json.model] : [], source: 'json' });
        }
      }
      if (entries.length) return entries;
    } catch {}
  }

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  const baseOverrides = {};
  const pendingEnv = [];
  for (const line of lines) {
    const clean = line.replace(/^export\s+/i, '');
    const eq = clean.match(/^([A-Z0-9_]+)\s*=\s*["']?([^"'\r\n]+?)["']?$/i);
    if (eq) {
      const varName = eq[1].toUpperCase();
      const val = eq[2].trim();
      if (varName.endsWith('_BASE_URL') || varName.endsWith('_API_BASE') || varName.endsWith('_HOST')) {
        const prefix = varName.replace(/_(?:BASE_URL|API_BASE|HOST)$/, '');
        baseOverrides[prefix] = val;
        continue;
      }
      const mapped = ENV_KEY_TO_PROVIDER[varName] || providerFromHostOrId(varName.replace(/_(?:API_KEY|KEY|TOKEN)$/, '')) || detectProviderFromKey(val)?.provider;
      if (mapped) {
        pendingEnv.push({ varName, provider: mapped, apiKey: val });
        continue;
      }
    }
    const pair = clean.match(/^(https?:\/\/[^\s|,]+)\s*[|,\s]\s*([^\s]+)$/i) || clean.match(/^([^\s|,]+)\s*[|,]\s*(https?:\/\/[^\s|,]+)$/i);
    if (pair) {
      const isUrlFirst = /^https?:\/\//i.test(pair[1]);
      const base = isUrlFirst ? pair[1] : pair[2];
      const key = isUrlFirst ? pair[2] : pair[1];
      const pid = providerFromHostOrId(base) || detectProviderFromKey(key)?.provider || 'custom';
      pushEntry({ provider: pid, apiKey: key, baseUrl: base, source: 'pair' });
      continue;
    }
    const detected = detectProviderFromKey(clean);
    if (detected) {
      pushEntry({ provider: detected.provider, apiKey: clean, source: 'prefix' });
    }
  }
  for (const item of pendingEnv) {
    const prefix = item.varName.replace(/_(?:API_KEY|KEY|TOKEN)$/, '');
    pushEntry({ provider: item.provider, apiKey: item.apiKey, baseUrl: baseOverrides[prefix] || '', source: 'env' });
  }
  return entries;
}

export async function importBulkConfig(rawText) {
  const candidates = parseBulkImportInput(rawText);
  if (!candidates.length) {
    throw new Error('未能识别出平台类型：请粘贴 Key、URL|Key、.env 或 Cherry Studio / Chatbox 配置 JSON，或直接从列表选择对应平台。');
  }
  const imported = [];
  const failed = [];
  for (const item of candidates) {
    try {
      let acc;
      if (item.provider === 'custom') {
        acc = await connectCustomRelay({
          name: item.name,
          baseUrl: item.baseUrl,
          apiKey: item.apiKey,
          proto: item.proto,
          defaultModel: (item.customModels || []).join(' ')
        });
      } else if (item.provider === 'ollama' || item.provider === 'lmstudio') {
        acc = await connectLocalProvider(item.provider, { baseUrl: item.baseUrl, label: item.name });
      } else {
        acc = await connectDirectProvider(item.provider, item.apiKey, {
          baseUrl: item.baseUrl || undefined,
          label: item.name,
          customModels: item.customModels
        });
      }
      if (acc) imported.push(acc);
    } catch (err) {
      failed.push({ provider: item.provider, name: item.name, error: String(err?.message || err) });
    }
  }
  if (!imported.length && failed.length) {
    throw new Error(failed.map(f => `${f.name}: ${f.error}`).join('；'));
  }
  return { imported, failed };
}

export function matchesProviderToken(providerId, raw) {
  const tok = sanitizeDirectApiKey(raw);
  if (!tok || tok.length < 16 || tok.length > 260) return false;
  if (/^(?:your[_-]?|sk-your|sk-xxx|example|placeholder|\*+)/i.test(tok) || /xxx{3,}/i.test(tok)) return false;
  const spec = DIRECT_PROVIDER_SPECS[providerId];
  const rules = Array.isArray(spec?.tokenPrefixes) ? spec.tokenPrefixes : [];
  for (const r of rules) {
    if (r.startsWith('re:')) {
      try {
        if (new RegExp(r.slice(3), 'i').test(tok)) return true;
      } catch {}
    } else if (tok.startsWith(r)) {
      if (r === 'sk-' && tok.length < 20) continue;
      return true;
    }
  }
  const detected = detectProviderFromKey(tok);
  return !!(detected && detected.provider === providerId);
}

export function isInAppAuthAvailable() {
  return !!(typeof window !== 'undefined' && typeof window.ZoneNativeHaptic?.openInAppAuth === 'function');
}

export function connectProviderViaInAppAuth(providerId, { accountId = '' } = {}) {
  const spec = DIRECT_PROVIDER_SPECS[providerId];
  if (!spec?.consoleUrl || !isInAppAuthAvailable()) {
    return Promise.reject(Object.assign(new Error('当前环境不支持应用内授权抓取'), { code: 'UNAVAILABLE' }));
  }
  return new Promise((resolve, reject) => {
    window.__onZoneAuthResult = async res => {
      window.__onZoneAuthResult = null;
      if (res?.ok && res.token) {
        try {
          resolve(await connectDirectProvider(providerId, String(res.token).trim(), { accountId }));
        } catch (err) {
          reject(err);
        }
      } else if (res?.error) {
        reject(new Error(String(res.error)));
      } else {
        reject(Object.assign(new Error('授权已取消'), { code: 'CANCELLED' }));
      }
    };
    window.ZoneNativeHaptic.openInAppAuth(
      `ai-direct:${providerId}`,
      spec.consoleUrl,
      `连接 ${spec.name}`,
      JSON.stringify(Array.isArray(spec.tokenPrefixes) ? spec.tokenPrefixes : [])
    );
  });
}

export function connectOpenAI(apiKey, opts = {}) {
  return connectDirectProvider('openai', apiKey, {
    label: 'ChatGPT / OpenAI',
    emptyError: '请粘贴有效的 OpenAI API Key（如 sk-...）',
    ...opts
  });
}

export function connectClaude(apiKey, opts = {}) {
  return connectDirectProvider('claude', apiKey, {
    label: 'Claude',
    emptyError: '请粘贴有效的 Anthropic API Key（如 sk-ant-...）',
    ...opts
  });
}

export function connectGemini(apiKey, opts = {}) {
  return connectDirectProvider('gemini', apiKey, {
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
    else if (acc.provider === 'openai' && !acc.baseUrl?.includes('localhost') && (!acc.baseUrl || acc.baseUrl === OPENAI.base)) models = await fetchOpenAIModels(acc);
    else if (acc.provider === 'claude' && (!acc.baseUrl || acc.baseUrl === CLAUDE.base)) models = await fetchClaudeModels(acc);
    else if (acc.provider === 'gemini' && (!acc.baseUrl || acc.baseUrl === GEMINI.base)) models = await fetchGeminiModels(acc);
    else if (acc.provider === 'nanogpt') models = await fetchNanoGPTModels(acc);
    else if (acc.provider === 'huggingface') models = await fetchHuggingFaceModels(acc);
    else if (acc.provider === 'poe') models = await fetchPoeModels(acc);
    else if (acc.provider === 'openrouter') models = await fetchOpenRouterModels(acc);
    else if (acc.provider === 'desktop') models = await fetchDesktopModels(acc);
    else if (acc.provider === 'ollama' || acc.provider === 'lmstudio') models = await fetchLocalProviderModels(acc);
    else models = await fetchGenericProviderModels(acc);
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
