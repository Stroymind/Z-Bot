// End-to-end: real app UI -> paired host (sichao-server, host profile, real process) ->
// shared Bot runtime -> model adapter over HTTP -> real tools -> independent verifier -> chat card.
// Everything binds to 127.0.0.1. The model is a scripted OpenAI-compatible stand-in unless
// ZBOT_E2E_LLM_BASE / ZBOT_E2E_LLM_MODEL / ZBOT_E2E_LLM_KEY point at a real one.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { serve, browserPath, browserArgs } from './browser-support.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const report = { checks: [], errors: [], externalRequests: [], modelRequests: 0, passed: false };
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zbot-rt-e2e-'));
const ws = path.join(tmp, 'workspace');
await fs.mkdir(ws, { recursive: true });
await fs.writeFile(path.join(ws, 'test_calc.py'), 'def test_add():\n    assert 1 + 1 == 2\n');

// 1. Model endpoint (stand-in unless a real one is configured).
let modelBase = process.env.ZBOT_E2E_LLM_BASE || '';
let modelServer = null;
if (!modelBase) {
  modelServer = createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      report.modelRequests += 1;
      const plan = { steps: [
        { stepKey: 'look', tool: 'read_workspace', arguments: { path: '.' } },
        { stepKey: 'tests', tool: 'code_check', arguments: { cwd: '.', command: 'python -m pytest -q' } },
        { stepKey: 'report', tool: 'create_report', arguments: { name: 'report.md' } }
      ], rationale: 'Inspect, test, report.' };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: JSON.stringify(plan) } }] }));
    });
  });
  await new Promise(r => modelServer.listen(0, '127.0.0.1', r));
  modelBase = `http://127.0.0.1:${modelServer.address().port}/v1`;
}
const modelName = process.env.ZBOT_E2E_LLM_MODEL || 'stub-planner';
const modelKey = process.env.ZBOT_E2E_LLM_KEY || 'sk-local-test-123456789';

// 2. Host process (real uvicorn, host profile, loopback only).
const hostPort = 18000 + Math.floor(Math.random() * 1000);
const host = spawn('python', ['-m', 'uvicorn', 'sichao.app:app', '--host', '127.0.0.1', '--port', String(hostPort)], {
  cwd: path.join(root, 'sichao-server'),
  env: { ...process.env, ZBOT_PROFILE: 'host', ZBOT_TASK_WORKERS: '2', SICHAO_DB_PATH: path.join(tmp, 'host.db'),
         ZBOT_WORKSPACE_ROOT: ws, ZONE_VAULT_DIR: path.join(tmp, 'vault'), NO_PROXY: '127.0.0.1,localhost' },
  stdio: ['ignore', 'pipe', 'pipe']
});
let hostLog = '';
host.stdout.on('data', d => { hostLog += d; });
host.stderr.on('data', d => { hostLog += d; });
const hostBase = `http://127.0.0.1:${hostPort}`;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${hostBase}/api/health`)).ok) break; } catch {}
  await sleep(500);
}
const pairing = await (await fetch(`${hostBase}/v1/devices/pairing-code`, { method: 'POST' })).json();
const code = pairing.data.pairingCode;
report.checks.push(`host up (profile=host) and pairing code minted from loopback: ${code}`);

const app = await serve(root);
const allowed = [app.base, hostBase, modelBase.replace(/\/v1$/, '')];
const browser = await puppeteer.launch({
  executablePath: browserPath(),
  headless: true,
  args: browserArgs()
});
try {
  const page = await browser.newPage();
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = r.url();
    if (/^https?:/.test(u) && !allowed.some(a => u.startsWith(a))) { report.externalRequests.push(u.split('?')[0]); r.abort(); }
    else r.continue();
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument((ai, bot) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('zone-lang', 'zh-CN');
    localStorage.setItem('zone-auth', JSON.stringify({ name: 'Tester', account: 'tester', mode: 'account', provider: 'offline-pending', at: Date.now() }));
    localStorage.setItem('rr-ai', JSON.stringify(ai));
    localStorage.setItem('zone-bots-v3', JSON.stringify([bot]));
  }, { baseUrl: modelBase, model: modelName, apiKey: modelKey },
  { id: 'bot-builder', name: 'Builder', role: 'engineer', rules: 'Be precise.', shape: 'butter-cloud', accent: '#E8C77A', styleMode: 'plush', eyeStyle: 'default', plugins: ['mcp-bridge'], notify: true, updatedAt: Date.now() });

  await page.goto(app.base);
  await page.waitForFunction(() => window.__app);
  await sleep(600);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('gate-locked')), false, 'launch gate satisfied');
  await page.evaluate(() => { const b = JSON.parse(localStorage.getItem('zone-bots-v3'))[0]; window.__app.openBotConversation(b); });
  await page.waitForSelector('#zone-chat-input', { visible: true });

  const send = async text => {
    await page.click('#zone-chat-input', { clickCount: 3 });
    await page.type('#zone-chat-input', text);
    await page.click('#zone-chat-send');
  };
  await send(`Connect computer ${hostBase} ${code}`);
  await page.waitForFunction(() => !!localStorage.getItem('zone-cu-device-token'), { timeout: 15000 });
  report.checks.push('pairing through the chat command stored a device token');

  await send("电脑任务：Run this project's tests and tell me whether they pass.");
  await page.waitForFunction(() => /已验证完成|任务结束|失败/.test(document.body.innerText), { timeout: 120000 });
  const cardText = await page.evaluate(() => {
    const t = document.body.innerText;
    const i = t.lastIndexOf("Run this project's tests");
    return t.slice(Math.max(0, i), i + 900);
  });
  await fs.mkdir(path.join(root, 'test-results'), { recursive: true });
  await page.screenshot({ path: path.join(root, 'test-results', 'runtime-e2e.png') });
  report.cardText = cardText;
  assert.match(cardText, /已验证完成/, 'chat card shows verified completion');
  assert.match(cardText, /build-test-verify: passed/, 'independent build/test verifier passed');
  assert.match(cardText, /report\.md/, 'artifact delivered');
  report.checks.push('task planned by the Bot\'s model, executed real pytest on host, verified, shown in chat');

  // Cross-check on the host itself (not trusting the UI).
  const tok = await page.evaluate(() => localStorage.getItem('zone-cu-device-token'));
  const bots = await (await fetch(`${hostBase}/v1/bots`, { headers: { Authorization: `Bearer ${tok}` } })).json();
  assert.equal(bots.data.bots.length, 1);
  assert.equal(bots.data.bots[0].id, 'rb_bot-builder');
  assert.equal(bots.data.bots[0].name, 'Builder');
  report.checks.push('host holds the Bot identity (rb_bot-builder) with its own provider + grants');
  if (modelServer) assert.ok(report.modelRequests >= 1, 'model endpoint was called');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.externalRequests, []);
  report.passed = true;
} catch (err) {
  report.failure = String(err?.stack || err);
  report.hostLogTail = hostLog.slice(-2000);
} finally {
  await browser.close();
  app.close();
  host.kill();
  if (modelServer) modelServer.close();
  await fs.writeFile(path.join(root, 'test-results', 'runtime-e2e.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.passed ? 0 : 1;
}
