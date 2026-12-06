import puppeteer from 'puppeteer-core';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserArgs, browserPath, serve } from './browser-support.mjs';

const REAL = process.argv.includes('--real');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'test-results');
mkdirSync(outDir, { recursive: true });
const proxy = process.env.ZBOT_TEST_BROWSER_PROXY || 'http://127.0.0.1:10808';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const seen = [];
let backend;
let models;
if (REAL) {
  const child = spawn(process.execPath, [path.join(root, 'scripts/ai-bridge.mjs')], { env: { ...process.env, PORT: '8787' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 40 && !/Models:/.test(log); i++) await sleep(250);
  models = (log.match(/Models: (.*)/) || [])[1]?.split(', ') || [];
  backend = { close: () => child.kill(), log: () => log };
} else {
  models = ['mock:alpha', 'mock:beta', 'mock:gamma'];
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    const cors = { 'Access-Control-Allow-Origin': origin || '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (req.url.startsWith('/v1/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
      res.end(JSON.stringify({ data: models.map(id => ({ id, name: id })) }));
      return;
    }
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}');
    seen.push({ model: body.model, user: body.user || '', system: (body.messages || []).filter(m => m.role === 'system').map(m => m.content).join('\n'), last: (body.messages || []).at(-1)?.content });
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: mockReply(body) } }] }));
  });
  await new Promise(r => server.listen(8787, '127.0.0.1', r));
  backend = { close: () => server.close(), log: () => '' };
}

function mockReply(body) {
  const msgs = body.messages || [];
  const sys = msgs.filter(m => m.role === 'system').map(m => m.content).join(String.fromCharCode(10));
  const user = String(msgs.filter(m => m.role === 'user').at(-1)?.content || '');
  if (/Decide the single next action/.test(sys)) {
    if (!/web_search\(/.test(user)) return JSON.stringify({ thought: 'find sources', action: 'web_search', arguments: { query: 'Rust programming language' } });
    if (!/read_page\(/.test(user)) {
      const url = (user.match(/https:\/\/en\.wikipedia\.org\/wiki\/[^\s|]+/) || [])[0] || 'https://en.wikipedia.org/wiki/Rust_(programming_language)';
      return JSON.stringify({ thought: 'read the best source', action: 'read_page', arguments: { url } });
    }
    return JSON.stringify({ thought: 'enough', action: 'finish', arguments: {} });
  }
  if (/Write the final answer/.test(sys)) {
    return 'Rust is a general-purpose programming language that emphasizes performance, type safety and concurrency [1].' + String.fromCharCode(10) + '- It enforces memory safety without a garbage collector [1].' + String.fromCharCode(10) + '- It is used for systems software and web services [1].' + String.fromCharCode(10) + 'Sources: [1]';
  }
  if (/research/i.test(String(msgs.at(-1)?.content || ''))) return 'On it.' + String.fromCharCode(10) + '[[RUN_TASK:Research what the Rust programming language is, with sources]]';
  return `I am ${body.model}`;
}

const [M1, M2, M3] = REAL ? [models.find(m => /luna/.test(m)) || models[0], models.find(m => /6\.2-sol/.test(m)) || models[1], models.find(m => /terra/.test(m)) || models[2]] : models;
const report = { mode: REAL ? 'real' : 'mock', models: { M1, M2, M3 }, steps: [], errors: [] };
const step = (name, ok, detail = '') => { report.steps.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`); };

const srv = await serve(root);
const launchArgs = ['--no-sandbox', '--disable-gpu', '--no-first-run'];
if (proxy) launchArgs.push(`--proxy-server=${proxy}`, '--proxy-bypass-list=<-loopback>');
const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: launchArgs });
const page = await browser.newPage();
page.on('pageerror', e => report.errors.push(String(e.message || e)));
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

async function threadReplies(botName) {
  return page.evaluate(name => {
    const bots = JSON.parse(localStorage.getItem('zone-bots-v3') || '[]');
    const bot = bots.find(b => b.name === name);
    const th = JSON.parse(localStorage.getItem('zone-task-threads-v1') || '[]').find(t => t.botId === bot?.id && !t.groupId);
    return (th?.messages || []).filter(m => m.role === 'assistant').map(m => m.content);
  }, botName);
}

async function createBot(name, model, rules) {
  await page.evaluate(() => {
    document.querySelector('#zone-chat-modal .chat-close, #zone-chat-close')?.click();
    document.getElementById('btn-hub-newbot')?.click();
  });
  await page.waitForSelector('#bot-f-name', { visible: true });
  await page.type('#bot-f-name', name);
  await page.click('[data-act="toggle-models"]');
  await page.waitForSelector(`[data-model-id="${model}"]`);
  await page.click(`[data-model-id="${model}"]`);
  await page.waitForSelector('#bot-f-rules');
  await page.click('#bot-f-rules');
  await page.type('#bot-f-rules', rules);
  await page.screenshot({ path: path.join(outDir, `e2e-create-${name}.png`) });
  await page.click('#bot-f-submit');
  await sleep(800);
  const saved = await page.evaluate(n => JSON.parse(localStorage.getItem('zone-bots-v3') || '[]').find(b => b.name === n), name);
  return saved;
}

async function openBot(name) {
  await page.evaluate(n => {
    const bot = JSON.parse(localStorage.getItem('zone-bots-v3') || '[]').find(b => b.name === n);
    window.__app?.openBotConversation?.(bot);
  }, name);
  await sleep(500);
}

async function say(name, text, timeoutMs) {
  const before = (await threadReplies(name)).length;
  const sentBefore = seen.length;
  await page.evaluate(v => {
    const inp = document.getElementById('zone-chat-input');
    inp.value = v;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('zone-chat-send').click();
  }, text);
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const r = await threadReplies(name);
    if (r.length > before && !/^\s*$/.test(r.at(-1))) return { reply: r.at(-1), requests: seen.slice(sentBefore), ms: Date.now() - t0 };
    await sleep(500);
  }
  return { reply: '', requests: seen.slice(sentBefore), ms: Date.now() - t0 };
}

const replyTimeout = REAL ? 360000 : 15000;
try {
  await page.goto(srv.base + '/index.html', { waitUntil: 'networkidle2' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'networkidle2' });
  await page.click('[data-pick-lang="en"]');
  await page.click('#gate-lang-next');
  await page.waitForFunction(() => !document.getElementById('gate-step-ai')?.classList.contains('hidden'));
  await sleep(220);
  await page.waitForSelector('[data-sub-trigger]', { visible: true });
  await page.click('[data-sub-trigger]');
  await page.waitForSelector('[data-pick-sub="desktop"]', { visible: true });
  await page.click('[data-pick-sub="desktop"]');
  await page.waitForSelector('[data-connect="desktop"]', { visible: true });
  await page.click('[data-connect="desktop"]');
  await page.waitForFunction(() => !document.getElementById('gate-ai-save')?.disabled, { timeout: 15000 });
  const acc = await page.evaluate(() => JSON.parse(localStorage.getItem('zone-ai-accounts-v1') || '[]')[0]);
  step('connect account (no API key entered)', acc?.status === 'ready' && acc.models.length === models.length, `${acc?.models?.length} models listed by the account`);
  await page.screenshot({ path: path.join(outDir, 'e2e-gate-connected.png') });
  await page.click('#gate-ai-save');
  await sleep(600);

  const rulesA = 'RULE-A: start every reply with the word AYE.';
  const rulesB = 'RULE-B: start every reply with the word BEE.';
  const a = await createBot('Ava', M1, rulesA);
  step('bot A saved with selected model', a?.ai?.model === M1, JSON.stringify(a?.ai));
  let r = await say('Ava', 'Say hello in five words.', replyTimeout);
  step('bot A reply uses its model', !!r.reply && (REAL ? true : r.requests.every(q => q.model === M1)), `${r.ms}ms reply="${String(r.reply).slice(0, 80)}" requests=${JSON.stringify(r.requests.map(q => q.model))}`);
  if (!REAL) step('bot A rules reach the model', r.requests.some(q => q.system.includes(rulesA)) && !r.requests.some(q => q.system.includes(rulesB)));
  if (!REAL) step('bot A carries dedicated session tag', r.requests.every(q => q.user.startsWith(`zbot:${a.id}:Ava`)), JSON.stringify(r.requests.map(q => q.user)));
  if (REAL) step('bot A rules shape the reply', /AYE/i.test(r.reply), r.reply.slice(0, 80));

  const b = await createBot('Bea', M2, rulesB);
  step('bot B saved with a different model', b?.ai?.model === M2, JSON.stringify(b?.ai));
  r = await say('Bea', 'Say hello in five words.', replyTimeout);
  step('bot B reply uses its own model', !!r.reply && (REAL ? true : r.requests.every(q => q.model === M2)), `${r.ms}ms reply="${String(r.reply).slice(0, 80)}" requests=${JSON.stringify(r.requests.map(q => q.model))}`);
  if (!REAL) step('bot B rules reach the model', r.requests.some(q => q.system.includes(rulesB)) && !r.requests.some(q => q.system.includes(rulesA)));
  if (!REAL) step('bot B carries distinct session tag from bot A', r.requests.every(q => q.user.startsWith(`zbot:${b.id}:Bea`) && q.user !== `zbot:${a.id}:Ava`), JSON.stringify(r.requests.map(q => q.user)));
  if (REAL) step('bot B rules shape the reply', /BEE/i.test(r.reply), r.reply.slice(0, 80));

  await page.reload({ waitUntil: 'networkidle2' });
  await openBot('Ava');
  r = await say('Ava', 'One more short line please.', replyTimeout);
  step('after reload, bot A still uses its model', !!r.reply && (REAL ? true : r.requests.every(q => q.model === M1)), `reply="${String(r.reply).slice(0, 60)}"`);

  const changed = await page.evaluate(m3 => {
    const list = JSON.parse(localStorage.getItem('zone-bots-v3') || '[]');
    return list.find(b => b.name === 'Ava')?.id;
  }, M3);
  await page.evaluate(id => window.__app?.openBotStudio ? null : null, changed);
  await page.evaluate(() => document.getElementById('btn-hub-newbot') && null);
  await page.evaluate(id => { window.__zbEditBot?.(id); }, changed);
  const editorOpen = await page.$('#bot-f-name');
  if (editorOpen) {
    await page.click('[data-act="toggle-models"]');
    await page.waitForSelector(`[data-model-id="${M3}"]`);
    await page.click(`[data-model-id="${M3}"]`);
    await page.click('#bot-f-submit');
    await sleep(500);
    const ava = await page.evaluate(() => JSON.parse(localStorage.getItem('zone-bots-v3') || '[]').find(b => b.name === 'Ava'));
    step('editing bot A changes its stored model', ava?.ai?.model === M3, JSON.stringify(ava?.ai));
    await openBot('Ava');
    r = await say('Ava', 'And now?', replyTimeout);
    step('bot A now calls the newly selected model', !!r.reply && (REAL ? true : r.requests.every(q => q.model === M3)), `reply="${String(r.reply).slice(0, 60)}" requests=${JSON.stringify(r.requests.map(q => q.model))}`);
  } else {
    step('open editor for existing bot', false, 'window.__zbEditBot missing');
  }
  if (!REAL || process.argv.includes('--task')) {
    await openBot('Bea');
    const before = seen.length;
    await page.evaluate(v => {
      const inp = document.getElementById('zone-chat-input');
      inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('zone-chat-send').click();
    }, 'Please research what the Rust programming language is and cite your sources.');
    const t0 = Date.now();
    let task = null;
    while (Date.now() - t0 < (REAL ? 1500000 : 90000)) {
      task = await page.evaluate(() => JSON.parse(localStorage.getItem('zbot-device-tasks-v1') || '[]')[0] || null);
      if (task && ['completed', 'failed', 'blocked'].includes(task.status)) break;
      await sleep(1000);
    }
    const tools = (task?.steps || []).map(s => `${s.tool}:${s.ok ? 'ok' : 'fail'}`);
    step('bot starts a real on-device task from chat', !!task, task ? `task ${task.id} status=${task.status}` : 'no task created');
    step('task ran real tools', tools.includes('web_search:ok') && tools.includes('read_page:ok'), `${tools.join(', ')}; sources=${(task?.sources || []).map(x => `${x.title} (${x.chars} chars)`).join('; ')}`);
    step('task result passed independent citation check', task?.status === 'completed' && task?.verification?.passed === true, JSON.stringify(task?.verification || task?.error || {}).slice(0, 200));
    if (!REAL) step('every task step used the bot\'s bound model', seen.slice(before).every(q => q.model === M2), JSON.stringify([...new Set(seen.slice(before).map(q => q.model))]));
    await page.screenshot({ path: path.join(outDir, `e2e-task-${REAL ? 'real' : 'mock'}.png`) });
  }
  if (REAL) report.bridgeLog = backend.log().split('\n').filter(l => / ok | failed/.test(l));
  step('no page errors', report.errors.length === 0, report.errors.slice(0, 3).join(' | '));
} catch (err) {
  step('run', false, String(err?.stack || err));
} finally {
  await page.screenshot({ path: path.join(outDir, `e2e-final-${REAL ? 'real' : 'mock'}.png`) }).catch(() => {});
  await browser.close();
  srv.close();
  backend.close();
}
report.passed = report.steps.every(s => s.ok);
writeFileSync(path.join(outDir, `model-binding-e2e-${REAL ? 'real' : 'mock'}.json`), JSON.stringify(report, null, 2));
console.log(report.passed ? 'ALL PASSED' : 'FAILED');
process.exit(report.passed ? 0 : 1);
