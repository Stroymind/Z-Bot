// On-device acceptance test for the installed Android build (debug variant, WebView debuggable).
// Drives the real app through the WebView DevTools socket over adb. Web tools hit the real
// network from the device. The model is a local OpenAI-compatible stand-in reached from the
// device at 127.0.0.1:8787 via `adb reverse`, connected through the app's "My computer" pairing flow.
//
// Usage: ADB=<path to adb> node scripts/android-e2e.mjs <path-to-debug.apk>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADB = process.env.ADB || 'adb';
const APK = process.argv[2];
const PKG = 'io.github.stroymind.myreader';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...args) => execFileSync(ADB, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const report = { device: '', checks: [], modelCalls: [], pageErrors: [], passed: false };
const shots = path.join(root, 'test-results', 'android');
await fs.mkdir(shots, { recursive: true });

async function screencap(name) {
  const buf = execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 });
  await fs.writeFile(path.join(shots, `${name}.png`), buf);
}

// ---- stand-in desktop bridge (reached from the device at 127.0.0.1:8787 through `adb reverse`)
const BRIDGE_MODELS = ['bridge:alpha', 'bridge:beta'];
const BRIDGE_TOKEN = 'android-e2e-token';
const modelServer = createServer((req, res) => {
  if (req.headers.authorization !== `Bearer ${BRIDGE_TOKEN}`) { res.writeHead(401); res.end('{}'); return; }
  if (req.url.startsWith('/v1/models')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: BRIDGE_MODELS.map(id => ({ id, name: id })) }));
    return;
  }
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    const j = JSON.parse(body || '{}');
    const sys = (j.messages || []).filter(m => m.role === 'system').map(m => m.content).join('\n');
    const usr = String((j.messages || []).filter(m => m.role === 'user').at(-1)?.content || '');
    let content;
    let kind;
    if (/Write the final answer/.test(sys)) {
      kind = 'write_report';
      const firstTitle = (usr.match(/\[1\] ([^\n(]+)/) || [])[1] || 'the source';
      content = `${firstTitle.trim()}：根据来源 [1]，这是一门注重性能、类型安全与并发的通用编程语言，它在不使用垃圾回收的前提下通过所有权与借用检查保证内存安全 [1]。\n\n要点：\n- 最初由 Graydon Hoare 发起，后由 Mozilla 赞助发展，并在 2015 年发布 1.0 稳定版 [1]。\n- 编译器在编译期检查引用的生命周期，以消除悬垂指针与数据竞争 [1]。\n- 广泛用于系统软件、命令行工具与 WebAssembly 等场景 [1]。\n\nSources: [1]`;
    } else if (/Decide the single next action/.test(sys)) {
      if (!/web_search\(/.test(usr)) content = JSON.stringify({ thought: 'search', action: 'web_search', arguments: { query: 'Rust programming language' } });
      else if (!/read_page\(/.test(usr)) {
        const url = (usr.match(/https:\/\/[a-z-]+\.wikipedia\.org\/wiki\/[^\s|]+/) || [])[0];
        content = JSON.stringify({ thought: 'read the encyclopedia entry', action: 'read_page', arguments: { url } });
      } else content = JSON.stringify({ thought: 'enough', action: 'finish', arguments: {} });
      kind = JSON.parse(content).action;
    } else {
      kind = 'chat';
      content = `I am ${j.model}`;
    }
    report.modelCalls.push(`${kind}@${j.model}`);
    // Slow the first planner reply so the app can be killed mid-task.
    const delay = kind === 'read_page' ? 4000 : 0;
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
    }, delay);
  });
});
await new Promise(r => modelServer.listen(8787, '127.0.0.1', r));
adb('reverse', 'tcp:8787', 'tcp:8787');
const pairingCode = 'zbot1.' + Buffer.from(JSON.stringify({ h: '127.0.0.1:8787', t: BRIDGE_TOKEN })).toString('base64url');

async function connectWebView() {
  for (let i = 0; i < 40; i++) {
    const pid = (() => { try { return adb('shell', 'pidof', PKG).trim().split(/\s+/)[0]; } catch { return ''; } })();
    const unix = pid ? adb('shell', 'cat', '/proc/net/unix') : '';
    const sock = pid && unix.includes(`@webview_devtools_remote_${pid}`) ? `webview_devtools_remote_${pid}` : '';
    if (sock) {
      try { adb('forward', '--remove', 'tcp:9333'); } catch {}
      adb('forward', 'tcp:9333', `localabstract:${sock}`);
      try {
        const browser = await Promise.race([
          puppeteer.connect({ browserURL: 'http://127.0.0.1:9333', defaultViewport: null, protocolTimeout: 60000 }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('connect timeout')), 10000))
        ]);
        for (let k = 0; k < 20; k++) {
          const pages = await browser.pages();
          const page = pages.find(p => p.url().startsWith('https://localhost'));
          if (page) {
            page.on('pageerror', e => report.pageErrors.push(e.message));
            await page.waitForFunction(() => window.__app, { timeout: 30000 });
            return { browser, page };
          }
          await sleep(500);
        }
      } catch {}
    }
    await sleep(1000);
  }
  throw new Error('WebView DevTools socket not found (is this a debug build?)');
}

let browser;
try {
  report.device = adb('shell', 'getprop', 'ro.product.model').trim() + ' / Android ' + adb('shell', 'getprop', 'ro.build.version.release').trim();
  if (APK) { adb('install', '-r', APK); report.checks.push(`installed ${path.basename(APK)}`); }
  adb('shell', 'pm', 'clear', PKG);
  adb('shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1');
  let page;
  ({ browser, page } = await connectWebView());
  await sleep(1500);
  await screencap('01-first-launch');

  await page.click('#gate-lang-list [data-pick-lang="en"]');
  await page.click('#gate-lang-next');
  await page.waitForFunction(() => !document.querySelector('#gate-step-ai').classList.contains('hidden'));
  await sleep(500);
  await screencap('02-connect-ai');
  assert.equal(await page.$('#gate-step-ai input[type="password"]'), null, 'no key input');

  // Connect "My computer" with a pairing code (no API key).
  await page.click('[data-sub-trigger]');
  await page.waitForSelector('[data-pick-sub="desktop"]', { visible: true });
  await page.click('[data-pick-sub="desktop"]');
  await page.click('[data-connect="desktop"]');
  await page.waitForSelector('.zg-pair-inp');
  await page.type('.zg-pair-inp', pairingCode);
  await screencap('03-pairing');
  await page.click('.zg-pair [data-ok]');
  await page.waitForFunction(() => !document.getElementById('gate-ai-save').disabled, { timeout: 20000 });
  const acc = await page.evaluate(() => JSON.parse(localStorage.getItem('zone-ai-accounts-v1') || '[]')[0]);
  assert.equal(acc?.status, 'ready');
  report.checks.push(`connected "My computer" on the device via pairing code; account lists ${acc.models.length} models`);
  await screencap('04-connected');
  await page.click('#gate-ai-save');
  await page.waitForFunction(() => !document.documentElement.classList.contains('gate-locked'));

  // Create a Bot bound to the second model.
  await page.click('#btn-hub-newbot');
  await page.waitForSelector('#bot-f-name', { visible: true });
  await page.type('#bot-f-name', 'Scout');
  await page.click('[data-act="toggle-models"]');
  await page.waitForSelector('[data-model-id="bridge:beta"]');
  await page.click('[data-model-id="bridge:beta"]');
  await page.click('#bot-f-rules');
  await page.type('#bot-f-rules', 'Answer briefly and always cite sources.');
  await screencap('05-bot-studio');
  await page.click('#bot-f-submit');
  await page.waitForFunction(() => !document.querySelector('#zone-chat-modal').classList.contains('hidden'));
  const bots = await page.evaluate(() => JSON.parse(localStorage.getItem('zone-bots-v3') || '[]'));
  assert.equal(bots[0]?.ai?.model, 'bridge:beta');
  report.checks.push(`created Bot "${bots[0].name}" bound to ${bots[0].ai.model}`);

  const send = async text => {
    await page.click('#zone-chat-input', { clickCount: 3 });
    await page.type('#zone-chat-input', text);
    await page.click('#zone-chat-send');
  };

  await send('hello');
  await page.waitForFunction(() => /I am bridge:beta/.test(document.body.innerText), { timeout: 30000 });
  await screencap('06-chat-reply');
  report.checks.push('chat reply came from the bound model (bridge:beta) over the device network');

  // Task: start, kill the app mid-task, relaunch, it must resume and verify.
  await send('Task: what is the Rust programming language?');
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('zbot-device-tasks-v1') || '[]')[0]?.steps || []).length >= 1, { timeout: 60000 });
  const taskId = await page.evaluate(() => JSON.parse(localStorage.getItem('zbot-device-tasks-v1'))[0].id);
  const before = await page.evaluate(id => JSON.parse(localStorage.getItem('zbot-device-tasks-v1')).find(x => x.id === id), taskId);
  await browser.disconnect();
  adb('shell', 'am', 'force-stop', PKG);
  report.checks.push(`force-stopped the app after ${before.steps.length} checkpointed step(s)`);
  await sleep(1500);
  adb('shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1');
  ({ browser, page } = await connectWebView());
  await page.waitForFunction(id => {
    const t = JSON.parse(localStorage.getItem('zbot-device-tasks-v1') || '[]').find(x => x.id === id);
    return t && ['completed', 'failed', 'blocked'].includes(t.status);
  }, { timeout: 120000 }, taskId);
  const task = await page.evaluate(id => JSON.parse(localStorage.getItem('zbot-device-tasks-v1')).find(x => x.id === id), taskId);
  report.task = { status: task.status, error: task.error, steps: task.steps.map(s => `${s.tool}:${s.ok ? 'ok' : s.error}`), sources: task.sources.map(s => ({ n: s.n, title: s.title, url: s.url, chars: s.chars, sha256: s.sha256 })), verification: task.verification, events: task.events.map(e => e.type) };
  assert.ok(task.events.some(e => e.type === 'recovering'), 'resumed after the restart');
  assert.equal(task.status, 'completed', JSON.stringify(report.task));
  assert.ok(task.sources[0].chars > 1000, 'real page content fetched on device');
  report.checks.push(`resumed after restart and completed; read "${task.sources[0].title}" (${task.sources[0].chars} chars) over the device network; verification passed`);
  const wrong = report.modelCalls.filter(c => !c.endsWith('@bridge:beta'));
  assert.equal(wrong.length, 0, `calls to other models: ${wrong.join(', ')}`);
  report.checks.push(`all ${report.modelCalls.length} model calls used the bot's bound model`);
  await page.evaluate(() => {
    const b = JSON.parse(localStorage.getItem('zone-bots-v3'))[0];
    window.__app.openBotConversation(b);
  });
  await sleep(1200);
  await screencap('07-task-verified');
  report.passed = report.pageErrors.length === 0;
  if (!report.passed) report.failure = 'page errors: ' + report.pageErrors.join(' | ');
} catch (err) {
  report.failure = String(err?.stack || err);
  try { await screencap('99-failure'); } catch {}
} finally {
  try { await browser?.disconnect(); } catch {}
  try { adb('forward', '--remove', 'tcp:9333'); } catch {}
  try { adb('reverse', '--remove-all'); } catch {}
  modelServer.close();
  await fs.writeFile(path.join(root, 'test-results', 'android-e2e.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.passed ? 0 : 1;
}
