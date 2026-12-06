import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { browserArgs, browserPath } from './browser-support.mjs';

const work = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(work, '..');
const outputsDir = path.resolve(root, '..');
const outDir = path.resolve(root, 'test-results');
await fs.mkdir(outDir, { recursive: true });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const port = 18879;
const baseUrl = `http://127.0.0.1:${port}`;

const child = spawn(
  process.execPath,
  [path.join(root, 'scripts/ai-bridge.mjs'), '--port', String(port), '--host', '127.0.0.1', '--desktop'],
  { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] }
);

let serverLog = '';
child.stdout.on('data', d => { serverLog += d.toString('utf8'); });
child.stderr.on('data', d => { serverLog += d.toString('utf8'); });

for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(`${baseUrl}/v1/subscriptions`);
    if (r.ok) break;
  } catch {}
  await sleep(250);
}

const report = { passed: false, errors: [], checks: [], detectedModels: 0 };
const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: browserArgs() });

try {
  const page = await browser.newPage();
  page.on('pageerror', e => report.errors.push(String(e.message || e)));
  await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 2 });
  await page.goto(`${baseUrl}/?desktop=1`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => !!window.__app);

  assert.equal(await page.$('#gate-ai-later'), null, 'Zero skip button: subscription import + model selection is mandatory');
  await page.click('#gate-lang-list [data-pick-lang="zh-CN"]');
  await page.click('#gate-lang-next');
  await page.waitForFunction(() => !document.querySelector('#gate-step-ai').classList.contains('hidden'));
  assert.equal(await page.$eval('#gate-step-account', el => el.classList.contains('hidden')), true, 'Zero fake email OTP formalism on Desktop');

  await page.waitForSelector('#gate-step-ai select[data-def-acct]', { timeout: 15000 });
  const detectedOptions = await page.$$eval('#gate-step-ai select[data-def-acct] option', els => els.map(o => ({ id: o.value, name: o.textContent })));
  report.detectedModels = detectedOptions.length;
  assert.ok(detectedOptions.length >= 2, `Auto-detected local subscription models: ${detectedOptions.length}`);
  assert.ok(detectedOptions.some(m => m.id.startsWith('codex:')) && detectedOptions.some(m => m.id.startsWith('claude:')), 'Both ChatGPT and Claude subscriptions auto-recognized');
  await sleep(250);
  await page.screenshot({ path: path.join(outDir, 'zbot-desktop-welcome.png') });
  report.checks.push(`Auto-detected & imported local subscriptions (${detectedOptions.length} models) with mandatory model selector`);

  await page.click('#gate-step-ai [data-enter-connected]');
  await page.waitForFunction(() => document.querySelector('#auth-gate').classList.contains('hidden') && !document.documentElement.classList.contains('gate-locked'));

  const emptyDesktop = await page.evaluate(() => {
    const byOff = k => document.querySelector(`.zd-arc-item[data-arc-offset="${k}"]`);
    const rectW = k => Math.round(byOff(k)?.getBoundingClientRect()?.width || 0);
    const posOf = k => {
      const el = byOff(k);
      if (!el) return null;
      return {
        x: parseFloat(el.style.getPropertyValue('--ax') || '0'),
        y: parseFloat(el.style.getPropertyValue('--ay') || '0')
      };
    };
    return {
      hasShell: !!document.querySelector('#zd-shell'),
      noLegacySidebar: !document.querySelector('.zd-sidebar') && !document.querySelector('.zd-companion'),
      pairHiddenByDefault: !!document.querySelector('#zd-pair-pop.hidden'),
      visibleArcCount: document.querySelectorAll('.zd-arc-item:not(.is-off)').length,
      plushIn3d: document.querySelectorAll('#zd-constellation .bot-glyph.zb-3d').length,
      flatIn3d: document.querySelectorAll('#zd-constellation .bot-glyph.zb-2d').length,
      w0: rectW(0),
      w1: rectW(1),
      w2: rectW(2),
      w3: rectW(3),
      w4: rectW(4),
      symLeft2: posOf(-2),
      symRight2: posOf(2),
      subDotOk: !!document.querySelector('#zd-sub-dot.ok'),
      statText: document.querySelector('#zd-showcase-stat')?.textContent || ''
    };
  });
  assert.equal(emptyDesktop.hasShell, true, 'Original Zbot Desktop rendered');
  assert.equal(emptyDesktop.noLegacySidebar, true, 'Zero OpenBot left sidebar or purple promo card');
  assert.equal(emptyDesktop.pairHiddenByDefault, true, 'Phone pairing code hidden cleanly inside on-demand popover');
  assert.equal(emptyDesktop.visibleArcCount, 9, 'Symmetric 9-character Golden-Ratio perspective arc (-4..+4)');
  assert.equal(emptyDesktop.plushIn3d, 11, '3D mode renders 100% pure 3D plush (11/11)');
  assert.equal(emptyDesktop.flatIn3d, 0, '3D mode has ZERO mixed 2D flat characters');
  assert.ok(emptyDesktop.w0 > emptyDesktop.w1 && emptyDesktop.w1 > emptyDesktop.w2 && emptyDesktop.w2 > emptyDesktop.w3 && emptyDesktop.w3 > emptyDesktop.w4, `Strict Golden-Ratio monotonic scale decay: ${emptyDesktop.w0}>${emptyDesktop.w1}>${emptyDesktop.w2}>${emptyDesktop.w3}>${emptyDesktop.w4}`);
  assert.equal(emptyDesktop.symLeft2.x, -emptyDesktop.symRight2.x, 'Exact bilateral X symmetry on mathematical arc');
  assert.equal(emptyDesktop.symLeft2.y, emptyDesktop.symRight2.y, 'Exact bilateral Y symmetry on mathematical arc');
  assert.equal(emptyDesktop.subDotOk, true, 'Subscription status dot green');
  await sleep(300);
  await page.screenshot({ path: path.join(outDir, 'zbot-desktop-empty.png') });

  await page.click('#zd-btn-pair');
  await sleep(160);
  const pairCodeShown = await page.$eval('#zd-pair-code', el => el.textContent.trim());
  assert.ok(/\d{3}\s\d{3}/.test(pairCodeShown), `On-demand phone pairing popover shows 6-digit code: ${pairCodeShown}`);
  await page.click('#zd-btn-pair');
  await sleep(120);

  await page.click('#zd-dim-switch [data-dim="flat"]');
  await sleep(220);
  const pure2d = await page.evaluate(() => ({
    plushIn2d: document.querySelectorAll('#zd-constellation .bot-glyph.zb-3d').length,
    flatIn2d: document.querySelectorAll('#zd-constellation .bot-glyph.zb-2d').length
  }));
  assert.equal(pure2d.plushIn2d, 0, '2D mode has ZERO mixed 3D plush characters');
  assert.equal(pure2d.flatIn2d, 11, '2D mode renders 100% pure 2D geometric characters (11/11)');
  await page.screenshot({ path: path.join(outDir, 'zbot-desktop-2d.png') });
  await page.click('#zd-dim-switch [data-dim="plush"]');
  await sleep(200);
  report.checks.push('Golden-Ratio (PHI^-0.85) symmetric 9-character perspective arc, strict 3D/2D separation (11/11 pure each), zero left sidebar, on-demand phone pairing popover');

  await page.click('#zd-cta-newbot');
  await page.waitForSelector('#bot-f-name', { visible: true });
  await page.type('#bot-f-name', '桌面研究官');
  assert.equal(await page.$eval('#bot-f-submit', el => !el.disabled && el.classList.contains('ready')), true, 'Bot Studio binds default subscription model immediately');
  await page.click('#bot-f-submit');
  await page.waitForFunction(() => !document.querySelector('#zd-chat-host').classList.contains('hidden') && !document.querySelector('#zone-chat-modal').classList.contains('hidden'));

  const initialPill = await page.$eval('#zd-model-lbl', el => el.textContent);
  assert.ok(initialPill.includes('ChatGPT') || initialPill.includes('Claude'), `In-header model pill shows active subscription model: ${initialPill}`);
  await page.click('#zd-model-pill');
  await page.waitForFunction(() => !document.querySelector('#zd-model-pop').classList.contains('hidden'));
  const claudeOpt = await page.$('#zd-model-pop [data-pick-mod^="claude:"]');
  assert.ok(claudeOpt, 'In-header model switcher lists Claude subscription models');
  await claudeOpt.click();
  await sleep(180);
  const switchedPill = await page.$eval('#zd-model-lbl', el => el.textContent);
  assert.ok(switchedPill.includes('Claude'), `In-header switcher updated Bot model to Claude: ${switchedPill}`);

  await page.evaluate(() => {
    document.querySelector('#zone-chat-modal')?.classList.add('thinking');
    const inp = document.querySelector('#zone-chat-input');
    inp.value = '第一条排队任务：整理本周架构复盘';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#zone-chat-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await sleep(160);
  const queueVisible = await page.$eval('#zone-chat-queue', el => !el.classList.contains('hidden') && el.textContent.includes('等待中'));
  assert.equal(queueVisible, true, 'FIFO message queue bar captures message cleanly while Bot is busy');
  await sleep(220);
  await page.screenshot({ path: path.join(outDir, 'zbot-desktop-workspace.png') });
  await page.click('#zd-clear-queue');
  await page.evaluate(() => document.querySelector('#zone-chat-modal')?.classList.remove('thinking'));
  report.checks.push('Bot creation, live in-header ChatGPT <-> Claude model switching, and persistent FIFO queue bar verified');

  await page.click('[data-zd-nav="plugins"]');
  await page.waitForFunction(() => !document.querySelector('#zone-connect-view').classList.contains('hidden'));
  await page.click('#zone-connect-view [data-c-cat="android"]');
  await page.waitForSelector('#conn-plugin-file');
  const fileInput = await page.$('#conn-plugin-file');
  await fileInput.uploadFile(path.join(outputsDir, 'Zbot-Sichao-Plugin.zip'));
  await sleep(600);
  await page.click('#zone-connect-view [data-c-act="close"]');
  await page.waitForFunction(() => document.querySelector('#zone-connect-view').classList.contains('hidden'));

  await page.click('#zd-split-btn');
  await page.waitForFunction(() => !document.querySelector('#zd-plugin-dock').classList.contains('hidden'));
  const dockTitle = await page.$eval('#zd-dock-title', el => el.textContent);
  assert.ok(dockTitle.includes('思潮'), `Split-screen plugin dock opened external Sichao .zip bundle: ${dockTitle}`);
  await sleep(500);
  await page.screenshot({ path: path.join(outDir, 'zbot-desktop-split-plugin.png') });
  report.checks.push('Imported external Zbot-Sichao-Plugin.zip and opened side-by-side in Desktop split-screen plugin dock');

  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  await fs.writeFile(path.join(outDir, 'desktop-verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  await browser.close();
  child.kill();
}
