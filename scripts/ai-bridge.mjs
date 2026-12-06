#!/usr/bin/env node
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '..');

const argsList = process.argv.slice(2);
const argVal = flag => {
  const i = argsList.indexOf(flag);
  return i >= 0 && argsList[i + 1] ? argsList[i + 1] : '';
};

const DESKTOP = argsList.includes('--desktop') || process.env.ZBOT_DESKTOP === '1';
const LAN = DESKTOP || argsList.includes('--lan') || process.env.HOST === '0.0.0.0' || !!argVal('--relay') || !!argVal('--email');
const PORT = Number(argVal('--port') || process.env.PORT || 8787);
const HOST = String(argVal('--host') || (LAN ? '0.0.0.0' : '127.0.0.1'));
const IS_WIN = process.platform === 'win32';
const WORKDIR = process.env.ZBOT_WORKSPACE || path.join(os.homedir(), 'ZbotWorkspace');
const TIMEOUT_MS = Number(process.env.ZBOT_BRIDGE_TIMEOUT_MS || 300000);
const RELAY_URL = String(argVal('--relay') || process.env.ZBOT_RELAY_URL || '').replace(/\/+$/, '');
const OWNER_EMAIL = String(argVal('--email') || process.env.ZBOT_EMAIL || '').trim().toLowerCase();
const SERVER_NAME = String(argVal('--name') || process.env.ZBOT_SERVER_NAME || os.hostname() || 'Zbot Desktop').slice(0, 48);

fs.mkdirSync(WORKDIR, { recursive: true });

const IDENTITY_FILE = path.join(WORKDIR, '.server-identity.json');
const SESSIONS_FILE = path.join(WORKDIR, '.bot-sessions.json');

function loadIdentity() {
  try {
    const j = JSON.parse(fs.readFileSync(IDENTITY_FILE, 'utf8'));
    if (j?.serverId && j?.serverSecret && j?.pairCode && j?.bridgeToken) return j;
  } catch {}
  const next = {
    serverId: `srv_${crypto.randomBytes(6).toString('hex')}`,
    serverSecret: crypto.randomBytes(24).toString('base64url'),
    pairCode: String(crypto.randomInt(100000, 999999)),
    bridgeToken: crypto.randomBytes(18).toString('base64url')
  };
  try { fs.writeFileSync(IDENTITY_FILE, JSON.stringify(next, null, 2)); } catch {}
  return next;
}

const IDENTITY = loadIdentity();
const BRIDGE_TOKEN = process.env.ZBOT_BRIDGE_TOKEN || (LAN ? IDENTITY.bridgeToken : '');

function loadBotSessions() {
  try {
    const j = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
    return j && typeof j === 'object' ? j : {};
  } catch {
    return {};
  }
}

function saveBotSessions(map) {
  try { fs.writeFileSync(SESSIONS_FILE, JSON.stringify(map, null, 2)); } catch {}
}

const ALLOWED_ORIGINS = new Set([
  'https://localhost', 'http://localhost', 'capacitor://localhost',
  ...String(process.env.ZBOT_BRIDGE_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
]);

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[^/]*$/i.test(origin);
}

function isLoopbackRemote(addr = '') {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function isAllowedHost(hostHeader) {
  if (LAN) return true;
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(hostHeader || ''));
}

function corsHeaders(origin) {
  return origin && isAllowedOrigin(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
}

function resolveCliPath(cmd) {
  const home = os.homedir();
  const localApp = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const winCandidates = {
    codex: [
      path.join(localApp, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'),
      path.join(appData, 'npm', 'codex.cmd'),
      path.join(home, '.local', 'bin', 'codex.exe')
    ],
    claude: [
      path.join(home, '.local', 'bin', 'claude.exe'),
      path.join(localApp, 'Programs', 'Claude', 'bin', 'claude.exe'),
      path.join(appData, 'npm', 'claude.cmd')
    ],
    gemini: [
      path.join(appData, 'npm', 'gemini.cmd'),
      path.join(home, '.local', 'bin', 'gemini.exe'),
      'D:\\gemini.cmd'
    ],
    copilot: [
      path.join(appData, 'npm', 'copilot.cmd'),
      path.join(localApp, 'Microsoft', 'WinGet', 'Links', 'copilot.exe'),
      path.join(home, '.local', 'bin', 'copilot.exe')
    ],
    zlib: [
      path.join(localApp, 'Microsoft', 'WinGet', 'Links', 'zlib.exe'),
      path.join(home, '.local', 'bin', 'zlib.exe'),
      path.join(home, 'go', 'bin', 'zlib.exe')
    ]
  };
  if (IS_WIN && winCandidates[cmd]) {
    const hit = winCandidates[cmd].find(p => fs.existsSync(p));
    if (hit) return hit;
  }
  const r = spawnSync(IS_WIN ? 'where' : 'which', [cmd], { encoding: 'utf8', shell: false, windowsHide: true });
  if (r.status === 0 && r.stdout) {
    const first = r.stdout.split(/\r?\n/).map(s => s.trim()).find(Boolean);
    if (first) return first;
  }
  return '';
}

let cachedClaudeAuth = { at: 0, loggedIn: false, plan: '' };

function inspectCodexSubscription() {
  const bin = resolveCliPath('codex');
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const authPath = path.join(home, 'auth.json');
  let loggedIn = false;
  let plan = '';
  if (bin && fs.existsSync(authPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(authPath, 'utf8'));
      loggedIn = !!(raw?.tokens?.access_token || raw?.OPENAI_API_KEY || raw?.access_token || Object.keys(raw || {}).length > 0);
      plan = String(raw?.plan_type || raw?.subscription || 'Plus / Pro');
    } catch {
      loggedIn = true;
    }
  }
  let models = [];
  if (bin && loggedIn) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(home, 'models_cache.json'), 'utf8'));
      const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.models) ? raw.models : []);
      models = list
        .filter(m => m?.slug && m.visibility !== 'hide')
        .map(m => ({
          id: `codex:${m.slug}`,
          name: `ChatGPT · ${String(m.display_name || m.slug)}`,
          owned_by: 'ChatGPT'
        }));
    } catch {}
    if (!models.length) {
      models = [{ id: 'codex:default', name: 'ChatGPT · Default', owned_by: 'ChatGPT' }];
    }
  }
  return { id: 'chatgpt', name: 'ChatGPT 订阅', installed: !!bin, bin, loggedIn, plan: loggedIn ? (plan || 'Subscription') : '', models };
}

function inspectClaudeSubscription(force = false) {
  const bin = resolveCliPath('claude');
  if (!bin) return { id: 'claude', name: 'Claude 订阅', installed: false, bin: '', loggedIn: false, plan: '', models: [] };
  const now = Date.now();
  if (force || now - cachedClaudeAuth.at > 15000) {
    let loggedIn = false;
    let plan = '';
    try {
      const r = spawnSync(bin, ['auth', 'status'], { encoding: 'utf8', timeout: 5000, shell: bin.endsWith('.cmd'), windowsHide: true });
      if (r.status === 0 && r.stdout) {
        const d = JSON.parse(r.stdout);
        loggedIn = !!d.loggedIn;
        plan = d.subscriptionType ? String(d.subscriptionType).toUpperCase() : 'Subscription';
      }
    } catch {}
    cachedClaudeAuth = { at: now, loggedIn, plan };
  }
  const models = cachedClaudeAuth.loggedIn ? [
    { id: 'claude:claude-sonnet-4-6', name: 'Claude · Sonnet 4.6', owned_by: 'Claude' },
    { id: 'claude:claude-opus-4-6', name: 'Claude · Opus 4.6', owned_by: 'Claude' },
    { id: 'claude:claude-haiku-4-5', name: 'Claude · Haiku 4.5', owned_by: 'Claude' }
  ] : [];
  return { id: 'claude', name: 'Claude 订阅', installed: true, bin, loggedIn: cachedClaudeAuth.loggedIn, plan: cachedClaudeAuth.plan, models };
}

function inspectGeminiSubscription() {
  const bin = resolveCliPath('gemini');
  const credFile = path.join(os.homedir(), '.gemini', 'oauth_creds.json');
  const loggedIn = !!bin && fs.existsSync(credFile);
  const models = loggedIn ? [
    { id: 'gemini:gemini-2.5-pro', name: 'Gemini · 2.5 Pro', owned_by: 'Gemini' },
    { id: 'gemini:gemini-2.5-flash', name: 'Gemini · 2.5 Flash', owned_by: 'Gemini' }
  ] : [];
  return { id: 'gemini', name: 'Gemini 订阅', installed: !!bin, bin, loggedIn, plan: loggedIn ? 'Google One AI' : '', models };
}

function readJsoncSafe(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\s*\/\/.*$/gm, '');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function inspectCopilotSubscription() {
  const bin = resolveCliPath('copilot');
  if (!bin) return { id: 'copilot', name: 'GitHub Copilot 订阅', installed: false, bin: '', loggedIn: false, plan: '', models: [] };
  const dir = path.join(os.homedir(), '.copilot');
  const cfg = readJsoncSafe(path.join(dir, 'config.json'));
  const settings = readJsoncSafe(path.join(dir, 'settings.json'));
  const loggedIn = !!(
    (Array.isArray(cfg?.loggedInUsers) && cfg.loggedInUsers.length > 0) ||
    cfg?.lastLoggedInUser?.login
  );
  const customDefault = String(settings?.model || '').trim();
  const models = loggedIn ? [
    { id: 'copilot:auto', name: 'Copilot · Auto (智能路由)', owned_by: 'Copilot' },
    ...(customDefault ? [{ id: 'copilot:default', name: `Copilot · 默认 (${customDefault})`, owned_by: 'Copilot' }] : []),
    { id: 'copilot:claude-sonnet-4.6', name: 'Copilot · Claude Sonnet 4.6', owned_by: 'Copilot' },
    { id: 'copilot:claude-opus-4.6', name: 'Copilot · Claude Opus 4.6', owned_by: 'Copilot' },
    { id: 'copilot:gpt-5.2', name: 'Copilot · GPT-5.2', owned_by: 'Copilot' },
    { id: 'copilot:gemini-2.5-pro', name: 'Copilot · Gemini 2.5 Pro', owned_by: 'Copilot' }
  ] : [];
  return {
    id: 'copilot',
    name: 'GitHub Copilot 订阅',
    installed: true,
    bin,
    loggedIn,
    plan: loggedIn ? 'Pro / Pro+' : '',
    models
  };
}

function inspectAllSubscriptions(force = false) {
  return [
    inspectCodexSubscription(),
    inspectClaudeSubscription(force),
    inspectGeminiSubscription(),
    inspectCopilotSubscription()
  ];
}

function listModels() {
  return inspectAllSubscriptions(false).flatMap(p => p.models);
}

function extractTextFromMessage(m) {
  if (typeof m?.content === 'string') return m.content.trim();
  if (Array.isArray(m?.content)) return m.content.filter(p => p?.type === 'text').map(p => p.text || '').join('\n').trim();
  return '';
}

function extractSystemPrompt(messages = []) {
  return messages.filter(m => m?.role === 'system').map(extractTextFromMessage).filter(Boolean).join('\n\n');
}

function formatFullPrompt(messages = []) {
  const parts = [];
  for (const m of messages) {
    const role = m?.role === 'system' ? 'System' : m?.role === 'assistant' ? 'Assistant' : 'User';
    const text = extractTextFromMessage(m);
    if (text) parts.push(`[${role}]\n${text}`);
  }
  return parts.join('\n\n') || 'Hello';
}

function formatIncrementalTurnPrompt(messages = []) {
  const lastUser = [...messages].reverse().find(m => m?.role === 'user');
  const userText = extractTextFromMessage(lastUser);
  return userText || formatFullPrompt(messages);
}

function parseCodexJsonl(stdoutText) {
  let sessionId = '';
  let lastAgentText = '';
  for (const line of String(stdoutText || '').split(/\r?\n/)) {
    const s = line.trim();
    if (!s.startsWith('{')) continue;
    try {
      const ev = JSON.parse(s);
      const tid = ev.thread_id || ev.session_id || ev.conversation_id || (ev.type === 'thread.started' ? ev.id : '');
      if (tid && typeof tid === 'string') sessionId = tid;
      if (ev.item?.type === 'agent_message' && typeof ev.item.text === 'string') {
        lastAgentText = ev.item.text.trim();
      } else if (ev.type === 'agent_message' && typeof ev.message === 'string') {
        lastAgentText = ev.message.trim();
      }
    } catch {}
  }
  return { sessionId, lastAgentText };
}

function runCli(binPath, args, stdinText, { cwd = WORKDIR } = {}) {
  return new Promise((resolve, reject) => {
    const useShell = IS_WIN && /\.(cmd|bat)$/i.test(binPath);
    const child = spawn(binPath, args, { cwd, shell: useShell, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch {}
      reject(new Error(`${path.basename(binPath)} timed out after ${Math.round(TIMEOUT_MS / 1000)}s`));
    }, TIMEOUT_MS);
    child.stdout.on('data', d => { out += d.toString('utf8'); });
    child.stderr.on('data', d => { err += d.toString('utf8'); });
    child.on('error', e => { clearTimeout(timer); reject(new Error(`${path.basename(binPath)} error: ${e.message}`)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${path.basename(binPath)} exited with ${code}: ${(err || out).trim().slice(-400)}`));
      else resolve({ out: out.trim(), err: err.trim() });
    });
    if (stdinText) child.stdin.write(stdinText);
    child.stdin.end();
  });
}

async function runCodexTurn({ slug, messages, botId = '', botName = '' }) {
  const bin = resolveCliPath('codex');
  if (!bin) throw new Error('Codex CLI is not installed on this computer.');
  const sessions = loadBotSessions();
  const cleanBotId = String(botId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  const sessKey = cleanBotId ? `codex:${cleanBotId}` : '';
  const existing = sessKey ? (sessions[sessKey] || sessions[cleanBotId]) : null;
  const botDir = cleanBotId ? path.join(WORKDIR, cleanBotId) : WORKDIR;
  fs.mkdirSync(botDir, { recursive: true });

  const tryExec = async (resumeSessionId = '') => {
    const lastFile = path.join(os.tmpdir(), `zbot-codex-${crypto.randomBytes(6).toString('hex')}.txt`);
    const args = resumeSessionId
      ? ['exec', 'resume', resumeSessionId, '--json', '--skip-git-repo-check', '--output-last-message', lastFile]
      : ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '--output-last-message', lastFile];
    if (slug && slug !== 'default') args.push('-m', slug);
    args.push('-');
    const prompt = resumeSessionId ? formatIncrementalTurnPrompt(messages) : formatFullPrompt(messages);
    try {
      const { out, err } = await runCli(bin, args, prompt, { cwd: botDir });
      const parsed = parseCodexJsonl(out);
      const fromFile = fs.existsSync(lastFile) ? fs.readFileSync(lastFile, 'utf8').trim() : '';
      const content = fromFile || parsed.lastAgentText || out;
      const ran = (`${err}\n${out}`.match(/^\s*model:\s*(\S+)/mi) || [])[1] || slug || '';
      const finalSessionId = parsed.sessionId || resumeSessionId || '';
      if (sessKey && finalSessionId) {
        const nextSessions = loadBotSessions();
        nextSessions[sessKey] = {
          provider: 'chatgpt',
          botId: cleanBotId,
          botName: String(botName || existing?.botName || cleanBotId),
          sessionId: finalSessionId,
          model: slug,
          turns: Number(existing?.turns || 0) + 1,
          updatedAt: new Date().toISOString()
        };
        saveBotSessions(nextSessions);
      }
      return { content, runtimeModel: ran, sessionId: finalSessionId };
    } finally {
      try { fs.unlinkSync(lastFile); } catch {}
    }
  };

  if (existing?.sessionId && existing?.provider !== 'claude') {
    try {
      return await tryExec(existing.sessionId);
    } catch {
      return await tryExec('');
    }
  }
  return await tryExec('');
}

async function runClaudeTurn({ slug, messages, botId = '', botName = '' }) {
  const bin = resolveCliPath('claude');
  if (!bin) throw new Error('Claude CLI is not installed on this computer.');
  const sessions = loadBotSessions();
  const cleanBotId = String(botId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  const sessKey = cleanBotId ? `claude:${cleanBotId}` : '';
  const existing = sessKey ? sessions[sessKey] : null;
  const botDir = cleanBotId ? path.join(WORKDIR, cleanBotId) : WORKDIR;
  fs.mkdirSync(botDir, { recursive: true });
  const sysPrompt = extractSystemPrompt(messages);

  const execClaude = async (sessionId, isResume) => {
    const args = ['-p', '--output-format', 'text'];
    if (slug) args.push('--model', slug);
    if (isResume && sessionId) {
      args.push('--resume', sessionId);
    } else if (sessionId) {
      args.push('--session-id', sessionId);
    }
    if (!isResume && sysPrompt) {
      args.push('--append-system-prompt', sysPrompt);
    }
    const prompt = (isResume || sysPrompt) ? formatIncrementalTurnPrompt(messages) : formatFullPrompt(messages);
    const { out } = await runCli(bin, args, prompt, { cwd: botDir });
    if (sessKey && sessionId) {
      const nextSessions = loadBotSessions();
      nextSessions[sessKey] = {
        provider: 'claude',
        botId: cleanBotId,
        botName: String(botName || existing?.botName || cleanBotId),
        sessionId,
        model: slug,
        turns: Number(existing?.turns || 0) + 1,
        updatedAt: new Date().toISOString()
      };
      saveBotSessions(nextSessions);
    }
    return { content: out, runtimeModel: slug, sessionId: sessionId || '' };
  };

  if (existing?.sessionId) {
    try {
      return await execClaude(existing.sessionId, true);
    } catch {
      return await execClaude(crypto.randomUUID(), false);
    }
  }
  return await execClaude(cleanBotId ? crypto.randomUUID() : '', false);
}

async function runCopilotTurn({ slug, messages, botId = '', botName = '' }) {
  const bin = resolveCliPath('copilot');
  if (!bin) throw new Error('GitHub Copilot CLI is not installed on this computer.');
  const sessions = loadBotSessions();
  const cleanBotId = String(botId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  const sessKey = cleanBotId ? `copilot:${cleanBotId}` : '';
  const existing = sessKey ? sessions[sessKey] : null;
  const botDir = cleanBotId ? path.join(WORKDIR, cleanBotId) : WORKDIR;
  fs.mkdirSync(botDir, { recursive: true });

  const execCopilot = async (sessionId, isResume) => {
    const args = ['-s', '--no-color', '--stream', 'off', '--no-ask-user'];
    if (slug && slug !== 'default') args.push('--model', slug);
    if (isResume && sessionId) {
      args.push('--resume', sessionId);
    } else if (sessionId) {
      args.push('--session-id', sessionId);
    }
    const prompt = isResume ? formatIncrementalTurnPrompt(messages) : formatFullPrompt(messages);
    const { out } = await runCli(bin, args, prompt, { cwd: botDir });
    if (sessKey && sessionId) {
      const nextSessions = loadBotSessions();
      nextSessions[sessKey] = {
        provider: 'copilot',
        botId: cleanBotId,
        botName: String(botName || existing?.botName || cleanBotId),
        sessionId,
        model: slug,
        turns: Number(existing?.turns || 0) + 1,
        updatedAt: new Date().toISOString()
      };
      saveBotSessions(nextSessions);
    }
    return { content: out, runtimeModel: slug || 'default', sessionId: sessionId || '' };
  };

  if (existing?.sessionId) {
    try {
      return await execCopilot(existing.sessionId, true);
    } catch {
      return await execCopilot(crypto.randomUUID(), false);
    }
  }
  return await execCopilot(cleanBotId ? crypto.randomUUID() : '', false);
}

async function invoke(modelId, messages, meta = {}) {
  const known = listModels().find(m => m.id === modelId);
  if (!known) throw Object.assign(new Error(`Model "${modelId}" is not available on this server.`), { status: 404 });
  const [kind, slug] = modelId.split(/:(.*)/s);
  if (kind === 'codex') {
    return runCodexTurn({ slug, messages, botId: meta.botId, botName: meta.botName });
  }
  if (kind === 'claude') {
    return runClaudeTurn({ slug, messages, botId: meta.botId, botName: meta.botName });
  }
  if (kind === 'copilot') {
    return runCopilotTurn({ slug, messages, botId: meta.botId, botName: meta.botName });
  }
  if (kind === 'gemini') {
    const bin = resolveCliPath('gemini');
    if (!bin) throw new Error('Gemini CLI is not installed on this computer.');
    const prompt = formatFullPrompt(messages);
    const { out } = await runCli(bin, ['-m', slug, '-p', 'Reply to the conversation above.'], prompt);
    return { content: out, runtimeModel: slug, sessionId: '' };
  }
  throw new Error('Unsupported model');
}

function triggerSubscriptionLogin(provider) {
  if (provider === 'chatgpt') {
    const bin = resolveCliPath('codex');
    if (!bin) return { ok: false, error: '未检测到本机 Codex 组件，请先安装 OpenAI Codex 应用或 CLI。' };
    const child = spawn(bin, ['login'], { detached: true, stdio: 'ignore', shell: IS_WIN && bin.endsWith('.cmd'), windowsHide: false });
    child.unref();
    return { ok: true, launched: true, provider: 'chatgpt' };
  }
  if (provider === 'claude') {
    const bin = resolveCliPath('claude');
    if (!bin) return { ok: false, error: '未检测到本机 Claude 组件，请先安装 Claude CLI。' };
    const child = spawn(bin, ['auth', 'login'], { detached: true, stdio: 'ignore', shell: IS_WIN && bin.endsWith('.cmd'), windowsHide: false });
    child.unref();
    cachedClaudeAuth.at = 0;
    return { ok: true, launched: true, provider: 'claude' };
  }
  if (provider === 'gemini') {
    const bin = resolveCliPath('gemini');
    if (!bin) {
      if (IS_WIN) {
        const child = spawn('cmd.exe', ['/c', 'start', '', 'https://geminicli.com'], { detached: true, stdio: 'ignore', windowsHide: true });
        child.unref();
      }
      return { ok: false, error: '本机尚未安装 Gemini CLI，已为你打开安装说明页；安装登录 Google 账号后点刷新即可自动识别。' };
    }
    const child = spawn(bin, [], { detached: true, stdio: 'ignore', shell: IS_WIN && bin.endsWith('.cmd'), windowsHide: false });
    child.unref();
    return { ok: true, launched: true, provider: 'gemini' };
  }
  if (provider === 'copilot') {
    const bin = resolveCliPath('copilot');
    if (!bin) {
      if (IS_WIN) {
        const child = spawn('cmd.exe', ['/c', 'start', '', 'https://github.com/features/copilot/cli'], { detached: true, stdio: 'ignore', windowsHide: true });
        child.unref();
      }
      return { ok: false, error: '本机尚未安装 GitHub Copilot CLI，已为你打开官方页面；安装并登录后点刷新即可自动识别。' };
    }
    const child = spawn(bin, ['login'], { detached: true, stdio: 'ignore', shell: IS_WIN && bin.endsWith('.cmd'), windowsHide: false });
    child.unref();
    return { ok: true, launched: true, provider: 'copilot' };
  }
  return { ok: false, error: 'Unsupported provider' };
}

function lanIps() {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces() || {})) {
    for (const ni of list || []) if (ni.family === 'IPv4' && !ni.internal) ips.push(ni.address);
  }
  return ips;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function resolveZlibEnv() {
  const env = { ...process.env };
  if (IS_WIN && !env.HTTPS_PROXY && !env.https_proxy && !env.HTTP_PROXY && !env.http_proxy) {
    try {
      const q = spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'], {
        encoding: 'utf8', timeout: 2000, windowsHide: true
      });
      if (q.status === 0 && q.stdout && /ProxyEnable\s+REG_DWORD\s+0x1/i.test(q.stdout)) {
        const m = q.stdout.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
        const srv = m ? m[1].trim() : '';
        if (srv) {
          const proxyUrl = /^https?:\/\//i.test(srv) ? srv : `http://${srv.split(';')[0].replace(/^[^=]+=/, '')}`;
          env.HTTP_PROXY = proxyUrl;
          env.HTTPS_PROXY = proxyUrl;
        }
      }
    } catch {}
  }
  return env;
}

function runCliAsync(bin, args, { timeout = 30000, env = process.env } = {}) {
  return new Promise(resolve => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const child = spawn(bin, args, { windowsHide: true, env });
    const done = (status, errMsg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ status, stdout, stderr: errMsg || stderr });
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      done(124, 'CLI command timed out');
    }, timeout);
    child.stdout?.on('data', d => { stdout += d.toString('utf8'); });
    child.stderr?.on('data', d => { stderr += d.toString('utf8'); });
    child.on('error', err => done(1, err?.message || 'spawn failed'));
    child.on('close', code => done(code ?? 1));
  });
}

function sendJson(res, status, obj, origin = '') {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(origin),
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Zbot-Bot-Id, X-Zbot-Bot-Name',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const origin = String(req.headers.origin || '');
  if (!isAllowedOrigin(origin) || !isAllowedHost(req.headers.host)) {
    sendJson(res, 403, { error: { message: 'Forbidden origin or host' } });
    return;
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...corsHeaders(origin),
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Zbot-Bot-Id, X-Zbot-Bot-Name',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
    });
    res.end();
    return;
  }

  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const isApiRoute = urlPath.startsWith('/v1/') || urlPath === '/health' || urlPath === '/chat/completions';
  const localLoopback = isLoopbackRemote(req.socket?.remoteAddress || '');

  if (isApiRoute && BRIDGE_TOKEN && !localLoopback) {
    const auth = String(req.headers.authorization || '');
    const given = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
    const okToken = (given === BRIDGE_TOKEN) || (given === IDENTITY.pairCode);
    if (!okToken) {
      sendJson(res, 401, { error: { message: 'Server pairing token required' } }, origin);
      return;
    }
  }

  if (req.method === 'GET' && urlPath === '/v1/subscriptions') {
    const subs = inspectAllSubscriptions(req.url?.includes('refresh=1'));
    const ips = lanIps();
    const lanTokens = ips.map(ip => ({
      ip,
      code: `zbot1.${Buffer.from(JSON.stringify({ h: `${ip}:${PORT}`, t: BRIDGE_TOKEN || IDENTITY.pairCode })).toString('base64url')}`
    }));
    sendJson(res, 200, {
      ok: true,
      serverName: SERVER_NAME,
      serverId: IDENTITY.serverId,
      pairCode: IDENTITY.pairCode,
      port: PORT,
      lan: lanTokens,
      providers: subs.map(p => ({
        id: p.id,
        name: p.name,
        installed: p.installed,
        loggedIn: p.loggedIn,
        plan: p.plan,
        modelCount: p.models.length,
        models: p.models
      })),
      totalModels: subs.reduce((n, p) => n + p.models.length, 0)
    }, origin);
    return;
  }

  if (req.method === 'POST' && urlPath === '/v1/subscriptions/login') {
    if (!localLoopback) {
      sendJson(res, 403, { ok: false, error: 'Subscription sign-in must be triggered on the desktop machine.' }, origin);
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}
    const out = triggerSubscriptionLogin(String(body.provider || '').toLowerCase());
    sendJson(res, out.ok ? 200 : 400, out, origin);
    return;
  }

  if (req.method === 'GET' && (urlPath === '/v1/models' || urlPath === '/health')) {
    sendJson(res, 200, {
      object: 'list',
      server_name: SERVER_NAME,
      data: listModels().map(m => ({ ...m, object: 'model' }))
    }, origin);
    return;
  }

  if (req.method === 'GET' && urlPath === '/v1/sessions') {
    sendJson(res, 200, { ok: true, sessions: Object.values(loadBotSessions()) }, origin);
    return;
  }

  if (req.method === 'GET' && urlPath === '/v1/zlib/status') {
    const bin = resolveCliPath('zlib');
    const cfgDir = path.join(os.homedir(), '.config', 'zlib');
    sendJson(res, 200, { ok: true, installed: !!bin, configured: fs.existsSync(cfgDir), bin: bin ? path.basename(bin) : '' }, origin);
    return;
  }

  if (req.method === 'GET' && urlPath === '/v1/zlib/search') {
    const bin = resolveCliPath('zlib');
    if (!bin) { sendJson(res, 404, { ok: false, error: 'Z-Library CLI (zlib) not installed on this computer.' }, origin); return; }
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const q = String(u.searchParams.get('q') || '').trim();
    const ext = String(u.searchParams.get('ext') || 'epub').trim();
    if (!q) { sendJson(res, 400, { ok: false, error: 'Missing query parameter q' }, origin); return; }
    const args = ['search', q, '--json', '-n', '8'];
    if (ext && ext !== 'all') args.push('--ext', ext);
    const r = await runCliAsync(bin, args, { timeout: 30000, env: resolveZlibEnv() });
    if (r.status !== 0) {
      sendJson(res, 502, { ok: false, error: (r.stderr || r.stdout || 'zlib search failed').trim().slice(0, 260) }, origin);
      return;
    }
    try {
      const parsed = JSON.parse(r.stdout || '[]');
      const items = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.books) ? parsed.books : (Array.isArray(parsed?.results) ? parsed.results : []));
      sendJson(res, 200, { ok: true, items }, origin);
    } catch {
      sendJson(res, 502, { ok: false, error: 'Unexpected JSON from zlib search' }, origin);
    }
    return;
  }

  if (req.method === 'POST' && urlPath === '/v1/zlib/download') {
    const bin = resolveCliPath('zlib');
    if (!bin) { sendJson(res, 404, { ok: false, error: 'Z-Library CLI (zlib) not installed on this computer.' }, origin); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}
    const bookId = String(body.id || '').trim();
    if (!bookId || !/^[A-Za-z0-9:_-]{2,80}$/.test(bookId)) {
      sendJson(res, 400, { ok: false, error: 'Invalid Z-Library book ID' }, origin);
      return;
    }
    const dlDir = path.join(WORKDIR, '.zlib-dl', `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    fs.mkdirSync(dlDir, { recursive: true });
    try {
      const r = await runCliAsync(bin, ['download', bookId, '-d', dlDir, '--json'], { timeout: 90000, env: resolveZlibEnv() });
      if (r.status !== 0) {
        sendJson(res, 502, { ok: false, error: (r.stderr || r.stdout || 'zlib download failed').trim().slice(0, 260) }, origin);
        return;
      }
      let filePath = '';
      try {
        const meta = JSON.parse(r.stdout || '{}');
        filePath = meta?.path || meta?.file || meta?.saved_to || '';
      } catch {}
      if (!filePath || !fs.existsSync(filePath)) {
        const files = fs.readdirSync(dlDir).filter(f => !f.startsWith('.'));
        if (files.length) filePath = path.join(dlDir, files[0]);
      }
      if (!filePath || !fs.existsSync(filePath)) {
        sendJson(res, 502, { ok: false, error: 'Downloaded file not found' }, origin);
        return;
      }
      const data = fs.readFileSync(filePath);
      const fname = path.basename(filePath);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(data.length),
        'X-Book-Filename': encodeURIComponent(fname),
        'Access-Control-Expose-Headers': 'X-Book-Filename',
        ...corsHeaders(origin)
      });
      res.end(data);
    } finally {
      try { fs.rmSync(dlDir, { recursive: true, force: true }); } catch {}
    }
    return;
  }

  if (req.method === 'POST' && urlPath === '/v1/fetch-url') {
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}
    const targetUrl = String(body.url || '').trim();
    let parsedUrl;
    try { parsedUrl = new URL(targetUrl); } catch { sendJson(res, 400, { ok: false, error: 'Invalid URL' }, origin); return; }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) { sendJson(res, 400, { ok: false, error: 'Unsupported protocol' }, origin); return; }
    const h = parsedUrl.hostname.toLowerCase();
    if (h === 'localhost' || h === '0.0.0.0' || h.endsWith('.local') || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) {
      sendJson(res, 403, { ok: false, error: 'Private network hosts are blocked' }, origin);
      return;
    }
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 18000);
      const r = await fetch(targetUrl, {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8' }
      }).finally(() => clearTimeout(t));
      const html = await r.text();
      sendJson(res, r.ok ? 200 : r.status, { ok: r.ok, status: r.status, url: targetUrl, html: html.slice(0, 1200000) }, origin);
    } catch (err) {
      sendJson(res, 502, { ok: false, error: String(err?.message || 'Fetch failed') }, origin);
    }
    return;
  }

  if (req.method === 'POST' && urlPath === '/v1/export/obsidian') {
    if (!localLoopback) { sendJson(res, 403, { ok: false, error: 'Vault export must be initiated locally.' }, origin); return; }
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}
    const files = Array.isArray(body.files) ? body.files : [];
    const vaultDir = path.join(WORKDIR, 'ObsidianVault');
    fs.mkdirSync(vaultDir, { recursive: true });
    let written = 0;
    for (const f of files.slice(0, 500)) {
      const cleanName = path.basename(String(f?.name || '')).replace(/[\\/:*?"<>|]/g, '_');
      if (!cleanName || !cleanName.endsWith('.md')) continue;
      fs.writeFileSync(path.join(vaultDir, cleanName), String(f?.content || ''), 'utf8');
      written++;
    }
    sendJson(res, 200, { ok: true, dir: vaultDir, count: written }, origin);
    return;
  }

  if (req.method === 'POST' && (urlPath === '/v1/chat/completions' || urlPath === '/chat/completions')) {
    let raw = '';
    for await (const chunk of req) raw += chunk.toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { sendJson(res, 400, { error: { message: 'Invalid JSON body' } }, origin); return; }
    const model = String(body.model || '');
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const userTag = String(body.user || '').match(/^zbot:([^:]+)(?::(.*))?$/);
    const botId = String(req.headers['x-zbot-bot-id'] || body.zbot_bot_id || (userTag ? userTag[1] : body.user) || '');
    const botName = String(req.headers['x-zbot-bot-name'] || body.zbot_bot_name || (userTag ? userTag[2] : '') || '');
    const started = Date.now();
    try {
      const { content, runtimeModel, sessionId } = await invoke(model, messages, { botId, botName });
      console.log(`[${new Date().toISOString()}] ${model} bot=${botId || '-'} session=${sessionId || '-'} ok ${Date.now() - started}ms (ran: ${runtimeModel || 'unknown'})`);
      sendJson(res, 200, {
        id: `chatcmpl-zbot-${Date.now()}`,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model,
        zbot_runtime_model: runtimeModel || null,
        zbot_session_id: sessionId || null,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
      }, origin);
    } catch (err) {
      console.log(`[${new Date().toISOString()}] ${model} failed: ${err?.message}`);
      sendJson(res, err?.status || 502, { error: { message: err?.message || String(err) } }, origin);
    }
    return;
  }

  if (DESKTOP && req.method === 'GET' && !isApiRoute) {
    const cleanRel = (urlPath === '/' || urlPath === '/auth/callback' || urlPath === '/oauth/callback') ? '/index.html' : urlPath;
    const filePath = path.resolve(WEB_ROOT, '.' + cleanRel);
    if (filePath.startsWith(WEB_ROOT + path.sep) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache'
      });
      fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
      return;
    }
  }

  sendJson(res, 404, { error: { message: 'Not found' } }, origin);
});

async function startCloudRelayLoop() {
  if (!RELAY_URL) return;
  const primaryLan = lanIps()[0];
  const lanUrl = primaryLan ? `http://${primaryLan}:${PORT}/v1` : '';
  const registerOnce = async () => {
    try {
      await fetch(`${RELAY_URL}/api/companion/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          server_id: IDENTITY.serverId,
          server_secret: IDENTITY.serverSecret,
          server_name: SERVER_NAME,
          owner_email: OWNER_EMAIL,
          pair_code: IDENTITY.pairCode,
          models: listModels(),
          lan_url: lanUrl
        })
      });
    } catch {}
  };
  await registerOnce();
  setInterval(registerOnce, 20000);
  (async () => {
    for (;;) {
      try {
        const r = await fetch(`${RELAY_URL}/api/companion/poll?server_id=${encodeURIComponent(IDENTITY.serverId)}`, {
          headers: { 'X-Server-Secret': IDENTITY.serverSecret }
        });
        if (r.ok) {
          const d = await r.json();
          for (const job of (d.jobs || [])) {
            try {
              const p = job.payload || {};
              const uTag = String(p.user || '').match(/^zbot:([^:]+)(?::(.*))?$/);
              const { content, runtimeModel, sessionId } = await invoke(job.model || p.model, p.messages || [], {
                botId: job.bot_id || p.zbot_bot_id || (uTag ? uTag[1] : '') || '',
                botName: p.zbot_bot_name || (uTag ? uTag[2] : '') || ''
              });
              await fetch(`${RELAY_URL}/api/companion/reply`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  server_id: IDENTITY.serverId,
                  server_secret: IDENTITY.serverSecret,
                  job_id: job.job_id,
                  ok: true,
                  reply: {
                    id: `chatcmpl-${Date.now()}`,
                    object: 'chat.completion',
                    created: Math.floor(Date.now() / 1000),
                    model: job.model || p.model,
                    zbot_runtime_model: runtimeModel || null,
                    zbot_session_id: sessionId || null,
                    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
                    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
                  }
                })
              });
            } catch (err) {
              await fetch(`${RELAY_URL}/api/companion/reply`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  server_id: IDENTITY.serverId,
                  server_secret: IDENTITY.serverSecret,
                  job_id: job.job_id,
                  ok: false,
                  reply: { error: { message: String(err?.message || err) } }
                })
              }).catch(() => {});
            }
          }
        }
      } catch {}
      await new Promise(ok => setTimeout(ok, 1200));
    }
  })();
}

server.listen(PORT, HOST, () => {
  const models = listModels();
  console.log(`\nZbot Companion Server (${SERVER_NAME}) on http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}/v1`);
  console.log(`Workspace: ${WORKDIR}`);
  console.log(models.length ? `Models: ${models.map(m => m.id).join(', ')}` : 'No signed-in CLI found.');
  console.log(`6-Digit Pairing Code: ${IDENTITY.pairCode.slice(0, 3)} ${IDENTITY.pairCode.slice(3)}`);
  if (LAN) {
    for (const ip of lanIps()) {
      const code = Buffer.from(JSON.stringify({ h: `${ip}:${PORT}`, t: BRIDGE_TOKEN })).toString('base64url');
      console.log(`  LAN (${ip}): zbot1.${code}`);
    }
  }
  console.log('');
  startCloudRelayLoop();
});
