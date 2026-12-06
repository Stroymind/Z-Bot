// Standalone (no PC, no Zbot server) end-to-end test of the on-device task runtime in the real app UI.
// External APIs (Wikipedia, Hacker News) are answered from fixtures via request interception and the
// model is a local OpenAI-compatible stand-in, so the run is deterministic and makes no internet requests.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { serve, browserPath, browserArgs } from './browser-support.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const report = { checks: [], errors: [], externalRequests: [], fixturesServed: [], modelCalls: [], passed: false };

const WIKI_TEXT = 'The Rust programming language is a general-purpose language emphasizing performance, type safety and concurrency. '
  + 'It enforces memory safety without a garbage collector by using a borrow checker that tracks object lifetimes at compile time. '
  + 'Rust was started by Graydon Hoare at Mozilla Research and version 1.0 was released in May 2015. ';
const fixtures = [
  [/wikipedia\.org\/w\/api\.php\?.*list=search/, { query: { search: [{ title: 'Rust (programming language)', snippet: 'Rust is a <b>language</b>' }] } }],
  [/wikipedia\.org\/w\/api\.php\?.*prop=extracts/, { query: { pages: { 1: { title: 'Rust (programming language)', extract: WIKI_TEXT.repeat(3) } } } }],
  [/hn\.algolia\.com\/api\/v1\/search/, { hits: [{ title: 'Why Rust', url: 'https://example.org/why-rust', points: 120 }] }]
];

// Scripted model: behaves like a small agent following the runtime's protocol.
let modelMode = 'normal';
const model = createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST' }); res.end(); return; }
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    const j = JSON.parse(body || '{}');
    const sys = j.messages?.[0]?.content || '';
    const usr = j.messages?.[1]?.content || '';
    let content;
    if (/Write the final answer/.test(sys)) {
      content = modelMode === 'bad-citation'
        ? 'Rust is memory safe [1] and was invented in 1990 [7].'
        : 'Rust 是一门注重性能与内存安全的系统编程语言，它通过借用检查器在编译期保证内存安全，而不依赖垃圾回收 [1]。\n\n要点：\n- 由 Graydon Hoare 在 Mozilla Research 发起 [1]\n- 1.0 版本于 2015 年 5 月发布 [1]\n\nSources: [1]';
    } else if (!/web_search\(/.test(usr)) {
      content = JSON.stringify({ thought: 'search first', action: 'web_search', arguments: { query: 'Rust programming language' } });
    } else if (!/read_page\(/.test(usr)) {
      content = JSON.stringify({ thought: 'read wikipedia', action: 'read_page', arguments: { url: 'https://en.wikipedia.org/wiki/Rust_(programming_language)' } });
    } else {
      content = JSON.stringify({ thought: 'enough', action: 'finish', arguments: {} });
    }
    report.modelCalls.push(/Write the final answer/.test(sys) ? 'write_report' : JSON.parse(content).action);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
  });
});
await new Promise(r => model.listen(0, '127.0.0.1', r));
const modelBase = `http://127.0.0.1:${model.address().port}/v1`;

const app = await serve(root);
const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: browserArgs() });
try {
  const page = await browser.newPage();
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = r.url();
    if (u.startsWith(app.base) || u.startsWith(modelBase.replace(/\/v1$/, ''))) return r.continue();
    const fx = fixtures.find(([re]) => re.test(u));
    if (fx) {
      report.fixturesServed.push(u.split('?')[0]);
      return r.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(fx[1]) });
    }
    if (/^https?:/.test(u)) { report.externalRequests.push(u.split('?')[0]); return r.abort(); }
    r.continue();
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(app.base);
  await page.waitForFunction(() => window.__app);

  // 1. Enter without any API key and without any account server.
  await page.click('#gate-lang-list [data-pick-lang="zh-CN"]');
  await page.click('#gate-lang-next');
  await page.waitForFunction(() => !document.querySelector('#gate-step-ai').classList.contains('hidden'));
  assert.equal(await page.$eval('#gate-step-account', el => el.classList.contains('hidden')), true, 'no account step without an account server');
  await page.click('#gate-ai-later');
  await page.waitForFunction(() => !document.documentElement.classList.contains('gate-locked'));
  report.checks.push('entered the app with no API key and no account server');

  // 2. A user-created Bot (stored the way Bot Studio stores it) and its chat.
  await page.evaluate(() => {
    const bot = { id: 'bot-scout', name: 'Scout', role: 'researcher', rules: '回答要简洁，必须引用来源。', shape: 'butter-cloud', accent: '#E8C77A', styleMode: 'plush', eyeStyle: 'default', plugins: [], notify: true, updatedAt: Date.now() };
    localStorage.setItem('zone-bots-v3', JSON.stringify([bot]));
    window.__app.openBotConversation(bot);
  });
  await page.waitForSelector('#zone-chat-input', { visible: true });
  const send = async text => {
    await page.click('#zone-chat-input', { clickCount: 3 });
    await page.type('#zone-chat-input', text);
    await page.click('#zone-chat-send');
  };

  // 3. No provider yet -> honest blocked state with a "connect AI" action, not a crash.
  await send('任务：Rust 编程语言是什么？有什么特点？');
  await page.waitForFunction(() => /需要处理/.test(document.body.innerText), { timeout: 15000 });
  assert.match(await page.evaluate(() => document.body.innerText), /连接 AI/);
  report.checks.push('task without a provider is blocked with a clear "connect AI" action');

  // 4. Connect a provider (dev stand-in endpoint) and retry from the card's action.
  await page.evaluate(base => localStorage.setItem('rr-ai', JSON.stringify({ baseUrl: base, model: 'stub', apiKey: 'sk-local-test-123456789' })), modelBase);
  const taskId = await page.evaluate(() => JSON.parse(localStorage.getItem('zbot-device-tasks-v1'))[0].id);
  await page.evaluate(id => window.__app.runCommand(`重试任务：${id}`), taskId);
  await page.waitForFunction(() => /已验证完成|未通过验收/.test(document.body.innerText), { timeout: 30000 });
  const task = await page.evaluate(id => JSON.parse(localStorage.getItem('zbot-device-tasks-v1')).find(t => t.id === id), taskId);
  assert.equal(task.status, 'completed', JSON.stringify(task.verification));
  assert.equal(task.sources.length, 1);
  assert.match(task.sources[0].sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(task.verification.citedSources, [1]);
  const body = await page.evaluate(() => document.body.innerText);
  assert.match(body, /已验证完成/);
  assert.match(body, /借用检查器/);
  assert.match(body, /\[1\] Rust \(programming language\)/);
  report.checks.push(`model-driven loop (${report.modelCalls.join(' -> ')}) produced a cited report that passed verification`);
  await page.screenshot({ path: path.join(root, 'test-results', 'device-e2e-completed.png') });

  // 5. A report citing a source that was never read must not pass.
  modelMode = 'bad-citation';
  await send('任务：Rust 是谁发明的？');
  await page.waitForFunction(() => /未通过验收/.test(document.body.innerText), { timeout: 30000 });
  const bad = await page.evaluate(() => JSON.parse(localStorage.getItem('zbot-device-tasks-v1'))[0]);
  assert.equal(bad.status, 'failed');
  assert.ok(bad.verification.reasons.some(r => r.startsWith('UNKNOWN_CITATIONS')));
  report.checks.push('fabricated citation [7] is rejected by the verifier (status failed, not completed)');
  modelMode = 'normal';

  // 6. App closed mid-task: on next launch it resumes from the checkpoint and finishes.
  await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('zbot-device-tasks-v1'));
    const done = list.find(t => t.status === 'completed');
    const half = { ...done, id: 'dtk_resume1', status: 'running', report: '', verification: null, finishRequested: false,
      steps: done.steps.filter(s => s.tool === 'web_search'), sources: [], cardId: '', events: [{ seq: 1, type: 'started' }] };
    localStorage.setItem('zbot-device-tasks-v1', JSON.stringify([half, ...list]));
  });
  report.modelCalls = [];
  await page.reload();
  await page.waitForFunction(() => window.__app);
  await page.waitForFunction(() => {
    const t = JSON.parse(localStorage.getItem('zbot-device-tasks-v1') || '[]').find(x => x.id === 'dtk_resume1');
    return t && ['completed', 'failed', 'blocked'].includes(t.status);
  }, { timeout: 30000 });
  const resumed = await page.evaluate(() => JSON.parse(localStorage.getItem('zbot-device-tasks-v1')).find(x => x.id === 'dtk_resume1'));
  assert.equal(resumed.status, 'completed');
  assert.ok(resumed.events.some(e => e.type === 'recovering'));
  assert.equal(report.modelCalls[0], 'read_page', 'resumed after the checkpointed search instead of starting over');
  report.checks.push('interrupted task resumed after app restart from its checkpoint and completed');

  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.externalRequests, []);
  report.passed = true;
} catch (err) {
  report.failure = String(err?.stack || err);
  try { report.bodyTail = (await (await browser.pages())[1]?.evaluate(() => document.body.innerText.slice(-1500))) || ''; } catch {}
} finally {
  await browser.close();
  app.close();
  model.close();
  await fs.mkdir(path.join(root, 'test-results'), { recursive: true });
  await fs.writeFile(path.join(root, 'test-results', 'device-e2e.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.passed ? 0 : 1;
}
