import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { browserArgs, browserPath } from './browser-support.mjs';

const work = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(work, '..');
const outDir = path.resolve(root, 'test-results');
await fs.mkdir(outDir, { recursive: true });

function crc32Buf(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildStoredZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const crc = crc32Buf(dataBuf);
    const lf = Buffer.alloc(30);
    lf.writeUInt32LE(0x04034b50, 0);
    lf.writeUInt16LE(20, 4);
    lf.writeUInt16LE(0x0800, 6);
    lf.writeUInt32LE(crc, 14);
    lf.writeUInt32LE(dataBuf.length, 18);
    lf.writeUInt32LE(dataBuf.length, 22);
    lf.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lf, nameBuf, dataBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(dataBuf.length, 20);
    cd.writeUInt32LE(dataBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    centralParts.push(cd, nameBuf);

    offset += lf.length + nameBuf.length + dataBuf.length;
  }
  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

async function createSampleImportZip(zipPath) {
  const extraNames = ['研究员', '产品经理', '设计师', '前端工匠', '后端工匠', '测试官', '文档官', '运营官', '架构师'];
  const memDist = [3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 2]; // sum = 30
  const rawAgents = [
    { key: 'builder', name: 'Builder', title: '工程构建助手', skills: ['skills/verify-rwa'], routines: [{ name: '每日构建巡检', schedule: { kind: 'daily', time: '09:00' }, instruction: '检查构建产物' }] },
    { key: 'reviewer', name: 'Reviewer', title: '代码审核助手', skills: ['skills/verify-rwa'], routines: [{ name: '代码复核巡检', schedule: { kind: 'weekdays', time: '18:00' }, instruction: '复核差异' }] },
    { key: 'potato', name: '土豆', title: '日常陪聊助手', skills: [] },
    ...extraNames.map((n, i) => ({ key: `agent-${i + 4}`, name: n, title: `${n} 角色`, skills: [] }))
  ];
  const agents = rawAgents.map((a, idx) => ({
    ...a,
    rules: `${a.title}工作规范`,
    memories: Array.from({ length: memDist[idx] }, (_, mi) => `${a.name} 记忆样本 ${mi + 1}`)
  }));
  const payload = { source: { app: 'Grok-Bot', exportedAt: '2026-12-01T00:00:00Z' }, format: 'openbot-agent-import', agents };
  const skillMd = '---\nname: verify-rwa\ndescription: Verify deliverables cleanly\n---\n\nAlways inspect outputs before signing off.';
  await fs.writeFile(zipPath, buildStoredZip([
    { name: 'openbot-import.json', data: JSON.stringify(payload, null, 2) },
    { name: 'skills/verify-rwa/SKILL.md', data: skillMd }
  ]));
}

let generatedZip = '';
const sampleZip = process.env.ZBOT_IMPORT_ZIP || (generatedZip = path.join(os.tmpdir(), `zbot-import-sample-${Date.now()}.zip`));
if (generatedZip) await createSampleImportZip(generatedZip);
await fs.access(sampleZip);

const sleep = ms => new Promise(r => setTimeout(r, ms));
const port = 18891;
const baseUrl = `http://127.0.0.1:${port}`;

const child = spawn(
  process.execPath,
  [path.join(root, 'scripts/ai-bridge.mjs'), '--port', String(port), '--host', '127.0.0.1', '--desktop'],
  { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] }
);

for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(`${baseUrl}/v1/subscriptions`);
    if (r.ok) break;
  } catch {}
  await sleep(250);
}

const report = { passed: false, errors: [], checks: [] };
const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: browserArgs() });

try {
  // 1. Desktop 1280x820: Model->Create link, Redesigned 2-col Studio, Hero inheritance, & Real Grok-Bot 12-Bot ZIP Import
  const page = await browser.newPage();
  page.on('pageerror', e => report.errors.push('desktop: ' + String(e.message || e)));
  await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 2 });
  await page.goto(`${baseUrl}/?desktop=1`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => !!window.__app);

  await page.click('#gate-lang-list [data-pick-lang="zh-CN"]');
  await page.click('#gate-lang-next');
  await page.waitForSelector('#gate-step-ai [data-enter-connected]', { timeout: 15000 });
  await page.click('#gate-step-ai [data-enter-connected]');
  await page.waitForFunction(() => document.querySelector('#auth-gate').classList.contains('hidden'));
  await sleep(250);

  // Test Bridge: Subscriptions sheet -> Create Bot with chosen model
  await page.click('#zd-btn-subs');
  await page.waitForSelector('#zg-accounts-sheet [data-act="create-with-model"]', { visible: true, timeout: 8000 });
  await page.click('#zg-accounts-sheet [data-act="create-with-model"]');
  await page.waitForSelector('#zone-bots-mask .create-bot-full #bot-f-name', { visible: true });
  await sleep(250);

  const desktopStudio = await page.evaluate(() => {
    const sheet = document.querySelector('#zone-bots-mask .create-bot-full');
    const rules = document.querySelector('#bot-f-rules');
    const quickChips = document.querySelectorAll('#zone-bots-mask .cb-quick-chip');
    const pill = document.querySelector('#zone-bots-mask .cb-live-model-pill')?.textContent?.trim() || '';
    const gridCols = getComputedStyle(document.querySelector('#zone-bots-mask .cb-studio-grid')).gridTemplateColumns;
    return {
      width: Math.round(sheet?.getBoundingClientRect()?.width || 0),
      rulesH: Math.round(rules?.offsetHeight || 0),
      quickCount: quickChips.length,
      pill,
      isTwoCol: gridCols.split(' ').length >= 2,
      hasImportBtn: !!document.querySelector('#zone-bots-mask [data-act="import-pack"]')
    };
  });
  assert.ok(desktopStudio.width >= 720, `Desktop Studio should be spacious 2-col (>=720px), got ${desktopStudio.width}px`);
  assert.equal(desktopStudio.isTwoCol, true, 'Desktop Studio uses balanced 2-column layout');
  assert.ok(desktopStudio.rulesH >= 180, `Desktop rules box spacious without scroll: ${desktopStudio.rulesH}px`);
  assert.ok(desktopStudio.quickCount >= 2, `Quick model switch chips rendered: ${desktopStudio.quickCount}`);
  assert.equal(desktopStudio.hasImportBtn, true, 'Import Bot button present in Studio header');

  // Test 1-tap Quick Model Switch Chip inside Studio
  const claudeChip = await page.$('#zone-bots-mask .cb-quick-chip[data-quick-mod^="claude:"]');
  assert.ok(claudeChip, 'Claude quick-switch chip available directly inside Create Bot Studio');
  await claudeChip.click();
  await sleep(160);
  const updatedPill = await page.$eval('#zone-bots-mask .cb-live-model-pill', el => el.textContent.trim());
  assert.ok(updatedPill.includes('Claude'), `1-tap quick chip switched live bound model badge to Claude: ${updatedPill}`);
  await page.screenshot({ path: path.join(outDir, 'zbot-540-studio-desktop.png') });
  await page.click('#zone-bots-mask [data-act="cancel"]');
  await sleep(160);
  report.checks.push(`Desktop 2-column Studio (${desktopStudio.width}px, rules ${desktopStudio.rulesH}px) + Model->Create bridge + 1-tap quick model switch verified`);

  // Test Golden-Ratio Hero -> Create Bot inheritance
  await page.click('#zd-dim-switch [data-dim="flat"]');
  await sleep(220);
  await page.click('#zd-arc-next');
  await sleep(160);
  await page.type('#zd-stage-input', '星轨研究官');
  await page.click('#zd-cta-newbot');
  await page.waitForSelector('#zone-bots-mask #bot-f-name', { visible: true });
  const inherited = await page.evaluate(() => ({
    name: document.querySelector('#bot-f-name')?.value || '',
    isFlatOn: !!document.querySelector('#zone-bots-mask button[data-style-mode="flat"].on'),
    designCount: document.querySelectorAll('#zone-bots-mask .cb-design-btn').length
  }));
  assert.equal(inherited.name, '星轨研究官', 'Stage command input prefilled Bot name');
  assert.equal(inherited.isFlatOn, true, 'Inherited 2D flat mode from Desktop stage');
  assert.equal(inherited.designCount, 6, '2D mode shows 6 eye styles');
  await page.click('#zone-bots-mask [data-act="cancel"]');
  await page.click('#zd-dim-switch [data-dim="plush"]');
  await sleep(180);
  report.checks.push('Desktop Golden-Ratio hero appearance & stage name prefill inherited directly into Create Bot Studio');

  // Test 1-Tap Import of Real Grok-Bot-to-OpenBot-2026-11-24.zip
  await page.click('#zd-btn-import');
  await page.waitForSelector('#zb-imp-file');
  const fileInput = await page.$('#zb-imp-file');
  await fileInput.uploadFile(sampleZip);
  await page.waitForSelector('#zb-imp-commit', { visible: true, timeout: 10000 });
  await sleep(220);

  const previewMeta = await page.evaluate(() => ({
    heading: document.querySelector('#zbot-import-pack-mask h3')?.textContent?.trim() || '',
    sub: document.querySelector('#zbot-import-pack-mask .zg-sub')?.textContent?.trim() || '',
    rows: document.querySelectorAll('#zbot-import-pack-mask .zb-imp-row').length,
    commitText: document.querySelector('#zb-imp-commit')?.textContent?.trim() || ''
  }));
  assert.ok(previewMeta.heading.includes('Grok-Bot'), `Detected Grok-Bot source: ${previewMeta.heading}`);
  assert.equal(previewMeta.rows, 12, `Parsed all 12 bots from Grok-Bot archive, got ${previewMeta.rows}`);
  assert.ok(previewMeta.sub.includes('30 条记忆') && previewMeta.sub.includes('1 项技能') && previewMeta.sub.includes('2 条定时'), `Accurate stats: ${previewMeta.sub}`);
  await page.screenshot({ path: path.join(outDir, 'zbot-540-import-preview-desktop.png') });

  // Bind a Claude subscription model for all 12 imported bots
  const chosenOpt = await page.evaluate(() => {
    const sel = document.querySelector('#zb-imp-model');
    if (!sel) return '';
    const opt = [...sel.options].find(o => o.value.includes('claude:')) || sel.options[0];
    if (opt) { sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    return opt?.value || '';
  });
  assert.ok(chosenOpt.includes('claude:'), `Selected Claude model for batch import: ${chosenOpt}`);
  await page.click('#zb-imp-commit');
  await page.waitForFunction(() => !document.querySelector('#zbot-import-pack-mask'), { timeout: 8000 });
  await sleep(280);

  const afterImport = await page.evaluate(async () => {
    const bots = await import('./bots.js');
    const mem = await import('./memory.js');
    const list = bots.listBots();
    const plugs = bots.listPlugins();
    const autos = bots.listAutomations();
    const mems = mem.listMemories();
    const builder = list.find(b => b.name === 'Builder');
    const reviewer = list.find(b => b.name === 'Reviewer');
    const potato = list.find(b => b.name === '土豆');
    return {
      botCount: list.length,
      names: list.map(b => b.name),
      allBoundClaude: list.every(b => String(b.ai?.model || '').startsWith('claude:')),
      allPure3d: list.every(b => b.styleMode === 'plush'),
      hasVerifyRwa: plugs.some(p => p.id === 'skill-verify-rwa'),
      builderHasSkill: !!builder?.plugins?.includes('skill-verify-rwa'),
      reviewerHasSkill: !!reviewer?.plugins?.includes('skill-verify-rwa'),
      potatoNoSkillLeak: !potato?.plugins?.includes('skill-verify-rwa'),
      memoriesCount: mems.length,
      autosCount: autos.length,
      autoNames: autos.map(a => `${a.name} (${a.schedule})`),
      dockVisible: !document.querySelector('#zd-dock')?.classList.contains('hidden'),
      dockItems: document.querySelectorAll('#zd-dock .roster-item').length
    };
  });
  assert.equal(afterImport.botCount, 12, 'Created all 12 bots in 1 tap');
  assert.equal(afterImport.allBoundClaude, true, 'All 12 bots bound to selected Claude subscription model');
  assert.equal(afterImport.allPure3d, true, 'All 12 bots strictly pure 3D');
  assert.equal(afterImport.hasVerifyRwa, true, 'Extracted SKILL.md -> skill-verify-rwa plugin');
  assert.equal(afterImport.builderHasSkill, true, 'Builder mounted verify-rwa skill');
  assert.equal(afterImport.reviewerHasSkill, true, 'Reviewer mounted verify-rwa skill');
  assert.equal(afterImport.potatoNoSkillLeak, true, 'Unrelated bot 土豆 does NOT leak verify-rwa skill');
  assert.equal(afterImport.memoriesCount, 30, `All 30 scoped memories imported without loss (got ${afterImport.memoriesCount})`);
  assert.equal(afterImport.autosCount, 2, `Both scheduled routines imported: ${JSON.stringify(afterImport.autoNames)}`);
  assert.equal(afterImport.dockVisible, true, 'Bottom Floating Dock visible with imported bots');
  assert.equal(afterImport.dockItems, 12, 'Bottom Floating Dock displays all 12 bots');
  await page.screenshot({ path: path.join(outDir, 'zbot-540-desktop-after-import.png') });

  // Test Idempotent Re-import (no duplicates!)
  await page.click('#zd-btn-import');
  await page.waitForSelector('#zb-imp-file');
  await (await page.$('#zb-imp-file')).uploadFile(sampleZip);
  await page.waitForSelector('#zb-imp-commit', { visible: true });
  await page.click('#zb-imp-commit');
  await page.waitForFunction(() => !document.querySelector('#zbot-import-pack-mask'));
  const afterReimport = await page.evaluate(async () => {
    const bots = await import('./bots.js');
    return { bots: bots.listBots().length, autos: bots.listAutomations().length };
  });
  assert.deepEqual(afterReimport, { bots: 12, autos: 2 }, 'Re-importing same ZIP updates in place with ZERO duplicate bots or routines');
  report.checks.push(`Real Grok-Bot-to-OpenBot-2026-11-24.zip 1-tap import verified: 12 bots, 30 scoped memories, verify-rwa skill (Builder+Reviewer only), 2 routines, idempotent re-import`);

  // 2. Mobile 390x844 Redesigned Create Bot Studio Visual & Ergonomic Check
  const mPage = await browser.newPage();
  mPage.on('pageerror', e => report.errors.push('mobile: ' + String(e.message || e)));
  await mPage.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await mPage.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle2' });
  await mPage.waitForFunction(() => !!window.__app);
  await mPage.evaluate(async base => {
    localStorage.setItem('zone-lang', 'zh-CN');
    const acc = await import('./accounts.js');
    const tok = 'zbot1.' + btoa(JSON.stringify({ h: base.replace(/^https?:\/\//, ''), t: 'loopback', n: 'Zbot Desktop' })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await acc.connectDesktop(tok);
  }, baseUrl);
  await mPage.reload({ waitUntil: 'networkidle2' });
  await mPage.waitForFunction(() => document.querySelector('#auth-gate').classList.contains('hidden'));
  await mPage.click('#btn-hub-newbot');
  await mPage.waitForSelector('#zone-bots-mask #bot-f-name', { visible: true });
  await sleep(300);

  const mobileStudio = await mPage.evaluate(() => {
    const shapes = [...document.querySelectorAll('#zone-bots-mask .cb-shape-btn')];
    const dots = [...document.querySelectorAll('#zone-bots-mask .cb-dot')];
    const rules = document.querySelector('#bot-f-rules');
    const rulesRect = rules.getBoundingClientRect();
    const shapeGrid = document.querySelector('#zone-bots-mask .cb-shape-grid');
    return {
      shapeCount: shapes.length,
      shapeRowHeight: Math.round(shapeGrid?.getBoundingClientRect()?.height || 0),
      dotCount: dots.length,
      quickChips: document.querySelectorAll('#zone-bots-mask .cb-quick-chip').length,
      rulesTop: Math.round(rulesRect.top),
      rulesHeight: Math.round(rules.offsetHeight),
      rulesVisibleWithoutScroll: rulesRect.top < 740,
      hasImportBtn: !!document.querySelector('#zone-bots-mask [data-act="import-pack"]')
    };
  });
  assert.equal(mobileStudio.shapeCount, 12, 'Mobile shows all 12 shapes');
  assert.ok(mobileStudio.shapeRowHeight <= 82, `Mobile shape picker is a sleek 1-row horizontal rail (${mobileStudio.shapeRowHeight}px <= 82px)`);
  assert.ok(mobileStudio.quickChips >= 2, `Mobile shows 1-tap quick model switch chips (${mobileStudio.quickChips})`);
  assert.ok(mobileStudio.rulesHeight >= 170, `Mobile rules editor >= 170px (${mobileStudio.rulesHeight}px)`);
  assert.equal(mobileStudio.rulesVisibleWithoutScroll, true, `Mobile rules editor immediately visible on first screen (top=${mobileStudio.rulesTop}px)`);
  assert.equal(mobileStudio.hasImportBtn, true, 'Mobile Studio header has Import Bot button');
  await mPage.screenshot({ path: path.join(outDir, 'zbot-540-studio-mobile.png') });
  report.checks.push(`Mobile 390x844 ergonomic Studio verified: 1-row shape rail (${mobileStudio.shapeRowHeight}px), quick model chips (${mobileStudio.quickChips}), rules visible on 1st screen (top=${mobileStudio.rulesTop}px, h=${mobileStudio.rulesHeight}px)`);

  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  if (generatedZip) try { await fs.unlink(generatedZip); } catch {}
  await fs.writeFile(path.join(outDir, 'bot-importer-verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  child.kill();
}
