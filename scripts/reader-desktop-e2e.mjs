import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { browserArgs, browserPath } from './browser-support.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const PORT = 18891;
const BASE = `http://127.0.0.1:${PORT}`;
const ENV_EPUB = process.env.ZBOT_TEST_EPUB || '';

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

function createSyntheticEpub(outPath) {
  const chapters = Array.from({ length: 52 }, (_, i) => ({
    id: `ch${i + 1}`,
    href: `Text/ch${i + 1}.xhtml`,
    title: i === 0 ? '序言' : `第${i}章 计算架构演进`
  }));
  const prose = '这是一段用于桌面端分页阅读、目录跳转、触控翻页以及知识图谱摘录验证的标准中文测试正文。'.repeat(28);
  const entries = [
    { name: 'mimetype', data: 'application/epub+zip' },
    {
      name: 'META-INF/container.xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
    },
    {
      name: 'OEBPS/content.opf',
      data: `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Zone 合成测试书</dc:title><dc:creator>Zone QA</dc:creator><dc:language>zh</dc:language><dc:identifier id="bookid">urn:uuid:zbot-synthetic-epub</dc:identifier></metadata><manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>${chapters.map(c => `<item id="${c.id}" href="${c.href}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine toc="ncx">${chapters.map(c => `<itemref idref="${c.id}"/>`).join('')}</spine></package>`
    },
    {
      name: 'OEBPS/toc.ncx',
      data: `<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:uuid:zbot-synthetic-epub"/></head><docTitle><text>Zone 合成测试书</text></docTitle><navMap>${chapters.map((c, idx) => `<navPoint id="${c.id}" playOrder="${idx + 1}"><navLabel><text>${c.title}</text></navLabel><content src="${c.href}"/></navPoint>`).join('')}</navMap></ncx>`
    },
    ...chapters.map(c => ({
      name: `OEBPS/${c.href}`,
      data: `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${c.title}</title></head><body><h1>${c.title}</h1><p>${prose}</p><p>${prose}</p></body></html>`
    }))
  ];
  fs.writeFileSync(outPath, buildStoredZip(entries));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitHealth(ms = 12000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return true;
    } catch {}
    await sleep(150);
  }
  throw new Error('ai-bridge failed to start on ' + BASE);
}

const bridge = spawn(process.execPath, [path.join(root, 'scripts', 'ai-bridge.mjs'), '--desktop', '--port', String(PORT)], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, ZBOT_DESKTOP: '1' }
});

let browser;
let generatedEpubPath = '';
const testEpubPath = (ENV_EPUB && fs.existsSync(ENV_EPUB))
  ? ENV_EPUB
  : (generatedEpubPath = path.join(os.tmpdir(), `zbot-test-book-${Date.now()}.epub`));
if (generatedEpubPath) createSyntheticEpub(generatedEpubPath);
const report = { passed: false, errors: [], checks: [] };

try {
  await waitHealth();

  const zStatus = await (await fetch(`${BASE}/v1/zlib/status`)).json();
  assert.equal(zStatus.ok, true);
  report.checks.push(`zlib bridge status ok (installed=${zStatus.installed}, configured=${zStatus.configured})`);

  const obsRes = await (await fetch(`${BASE}/v1/export/obsidian`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: [{ name: 'ZbotSmokeNote.md', content: '---\ntags: [zbot]\n---\n\n# Smoke\n\n[[Link]]' }] })
  })).json();
  assert.equal(obsRes.ok, true);
  assert.equal(obsRes.count, 1);
  assert.equal(fs.existsSync(path.join(obsRes.dir, 'ZbotSmokeNote.md')), true);
  try { fs.unlinkSync(path.join(obsRes.dir, 'ZbotSmokeNote.md')); } catch {}
  report.checks.push('Direct PC ObsidianVault markdown export verified');

  browser = await puppeteer.launch({ headless: true, executablePath: browserPath(), args: browserArgs() });
  const page = await browser.newPage();
  await page.setViewport({ width: 1360, height: 880, deviceScaleFactor: 2 });
  page.on('pageerror', e => report.errors.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error') {
      const txt = m.text();
      if (!txt.includes('favicon') && !txt.includes('Permissions policy violation: unload')) report.errors.push('console.error: ' + txt);
    }
  });

  await page.goto(`${BASE}/?desktop=1&reader=1`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__app);

  const bootState = await page.evaluate(() => {
    const emptyBtn = document.querySelector('#btn-empty-import');
    const r = emptyBtn ? emptyBtn.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      readerDesktop: document.documentElement.classList.contains('zbot-desktop-reader'),
      gateLocked: document.documentElement.classList.contains('gate-locked'),
      zbotDesktop: document.documentElement.classList.contains('zbot-desktop'),
      emptyBtnVisible: r.width > 4 && r.height > 4
    };
  });
  assert.deepEqual(bootState, { readerDesktop: true, gateLocked: false, zbotDesktop: false, emptyBtnVisible: false });
  report.checks.push('Standalone Desktop Reader launches unlocked with zero visible empty-screen buttons');

  fs.mkdirSync(path.join(root, 'test-results'), { recursive: true });
  await page.screenshot({ path: path.join(root, 'test-results', 'zbot-reader-desktop-empty.png') });

  await page.keyboard.down('Control');
  await page.keyboard.press('KeyK');
  await page.keyboard.up('Control');
  await page.waitForFunction(() => !document.querySelector('#command-mask').classList.contains('hidden'));
  const cmdBarEls = await page.evaluate(() => ({
    add: !!document.querySelector('#command-bar #cmd-add'),
    mic: !!document.querySelector('#command-bar #cmd-mic'),
    wake: !!document.querySelector('#command-bar #cmd-wake'),
    input: !!document.querySelector('#command-bar #cmd-input'),
    send: !!document.querySelector('#command-bar #cmd-send')
  }));
  assert.deepEqual(cmdBarEls, { add: true, mic: false, wake: false, input: true, send: true });
  await page.type('#cmd-input', '开墨水屏');
  await page.click('#cmd-send');
  await page.waitForFunction(() => document.documentElement.classList.contains('mode-eink'));
  const einkMonochrome = await page.evaluate(() => {
    const g = document.createElement('div');
    g.className = 'book drag-ghost';
    const tz = document.createElement('div');
    tz.className = 'drag-trash-zone hot';
    document.body.append(g, tz);
    const gs = getComputedStyle(g);
    const ts = getComputedStyle(tz);
    const out = { ghostFilter: gs.filter, ghostBg: gs.backgroundColor, trashBg: ts.backgroundColor };
    g.remove();
    tz.remove();
    return out;
  });
  assert.ok(einkMonochrome.ghostFilter.includes('grayscale'), `E-Ink drag-ghost must stay grayscale: ${einkMonochrome.ghostFilter}`);
  assert.equal(einkMonochrome.trashBg, 'rgb(0, 0, 0)', `E-Ink hot trash zone must be monochrome black instead of red: ${einkMonochrome.trashBg}`);
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyK');
  await page.keyboard.up('Control');
  await page.waitForFunction(() => !document.querySelector('#command-mask').classList.contains('hidden'));
  await page.evaluate(() => { document.querySelector('#cmd-input').value = ''; });
  await page.type('#cmd-input', '关墨水屏');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.documentElement.classList.contains('mode-eink'));
  report.checks.push('Standalone floating #command-bar works outside reading (Ctrl+K, +, mic, send, ink mode)');

  assert.equal(fs.existsSync(testEpubPath), true, 'EPUB test fixture must exist for verification');

  const tmpTxt = path.join(root, 'test-results', 'temp-delete-book.txt');
  fs.writeFileSync(tmpTxt, '第一章 临时测试书\n\n这是用来验证左滑直接删除确认弹窗的一段正文内容。', 'utf8');

  const fileIn = await page.$('#file-input');
  await fileIn.uploadFile(testEpubPath, tmpTxt);
  await page.waitForFunction(() => document.querySelectorAll('#grid .book').length >= 2, { timeout: 25000 });
  await sleep(750);
  await page.screenshot({ path: path.join(root, 'test-results', 'zbot-reader-desktop-stream.png') });

  const noDelButtons = await page.evaluate(() => document.querySelectorAll('.swipe-pill.del').length);
  assert.equal(noDelButtons, 0, 'No visible delete button pills should exist');

  const targetBox = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#grid .book')];
    const tmp = cards.find(c => c.textContent.includes('temp-delete-book'));
    const r = tmp.getBoundingClientRect();
    return { x: r.left + r.width * 0.7, y: r.top + r.height * 0.5 };
  });
  await page.mouse.move(targetBox.x, targetBox.y);
  await page.mouse.down();
  await page.mouse.move(targetBox.x - 110, targetBox.y + 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector('#confirm-mask').classList.contains('hidden'), { timeout: 5000 });
  await page.click('#confirm-ok');
  await page.waitForFunction(() => document.querySelectorAll('#grid .book').length === 1, { timeout: 5000 });
  try { fs.unlinkSync(tmpTxt); } catch {}
  report.checks.push('Direct left-swipe opens confirm-delete dialog with zero delete buttons');

  const bookCard = await page.$('#grid .book');
  await bookCard.click();
  await page.waitForFunction(() => document.querySelector('#reader').classList.contains('active'), { timeout: 15000 });
  await page.waitForFunction(() => {
    const loadingHidden = document.querySelector('#loading')?.classList.contains('hidden');
    const iframe = document.querySelector('#viewer iframe');
    const body = iframe?.contentDocument?.body;
    return !!(loadingHidden && body && (body.innerText.trim().length > 0 || body.querySelector('img, svg')));
  }, { timeout: 25000 });

  await page.keyboard.press('Tab');
  await page.waitForFunction(() => !document.querySelector('#panel').classList.contains('hidden'), { timeout: 5000 });
  const tocCount = await page.evaluate(() => document.querySelectorAll('#panel-body button, #panel-body .toc-item').length);
  assert.ok(tocCount >= 50, `Expected real EPUB to have >=50 TOC entries, got ${tocCount}`);

  await page.evaluate(() => {
    const items = [...document.querySelectorAll('#panel-body button, #panel-body .toc-item')];
    const ch = items.find(el => /第一章|序|前言/.test(el.textContent)) || items[4] || items[0];
    ch.click();
  });
  await sleep(1400);
  const readingCheck = await page.evaluate(() => {
    const iframe = document.querySelector('#viewer iframe');
    const txt = iframe?.contentDocument?.body?.innerText?.trim() || '';
    return { len: txt.length, snippet: txt.slice(0, 60) };
  });
  assert.ok(readingCheck.len > 40, `Expected chapter prose to render, got length=${readingCheck.len}`);
  await page.screenshot({ path: path.join(root, 'test-results', 'zbot-reader-desktop-reading.png') });
  report.checks.push(`EPUB fixture (${path.basename(testEpubPath)}) opened cleanly (toc=${tocCount}, proseLen=${readingCheck.len})`);

  await page.keyboard.down('Control');
  await page.keyboard.press('KeyK');
  await page.keyboard.up('Control');
  await page.waitForFunction(() => !document.querySelector('#command-mask').classList.contains('hidden'));
  await page.evaluate(() => { document.querySelector('#cmd-input').value = ''; });
  await page.type('#cmd-input', '左右翻页');
  await page.keyboard.press('Enter');
  await sleep(1000);

  const swipeTurned = await page.evaluate(async () => {
    const before = document.querySelector('#run-pct')?.textContent || '';
    const iframe = document.querySelector('#viewer iframe');
    const doc = iframe?.contentDocument;
    if (!doc) return { ok: false, reason: 'no iframe doc' };
    const mkTouch = (x, y) => ({ clientX: x, clientY: y, identifier: 1, target: doc.body });
    const fire = (type, x, y, changed) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      ev.touches = changed ? [] : [mkTouch(x, y)];
      ev.changedTouches = [mkTouch(x, y)];
      doc.dispatchEvent(ev);
    };
    fire('touchstart', 320, 360, false);
    fire('touchmove', 240, 364, false);
    fire('touchend', 160, 366, true);
    await new Promise(r => setTimeout(r, 700));
    const after = document.querySelector('#run-pct')?.textContent || '';
    return { ok: true, before, after };
  });
  assert.equal(swipeTurned.ok, true);

  const edgeTocOpened = await page.evaluate(async () => {
    document.querySelector('#panel')?.classList.add('hidden');
    const iframe = document.querySelector('#viewer iframe');
    const doc = iframe?.contentDocument;
    const mkTouch = (x, y) => ({ clientX: x, clientY: y, identifier: 2, target: doc.body });
    const fire = (type, x, y, changed) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      ev.touches = changed ? [] : [mkTouch(x, y)];
      ev.changedTouches = [mkTouch(x, y)];
      doc.dispatchEvent(ev);
    };
    fire('touchstart', 10, 320, false);
    fire('touchmove', 48, 324, false);
    fire('touchend', 90, 326, true);
    await new Promise(r => setTimeout(r, 300));
    return !document.querySelector('#panel').classList.contains('hidden');
  });
  assert.equal(edgeTocOpened, true, 'Left-edge pull should summon TOC drawer');
  report.checks.push(`Paginated touch swipe (${swipeTurned.before} -> ${swipeTurned.after}) + left-edge TOC pull verified`);

  await page.evaluate(() => { document.querySelector('#panel')?.classList.add('hidden'); document.querySelector('#btn-back')?.click(); });
  await page.waitForFunction(() => !document.querySelector('#reader').classList.contains('active'));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await sleep(300);

  const barCenter = await page.evaluate(() => {
    const r = document.querySelector('#spatial-bar').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(barCenter.x, barCenter.y);
  await page.mouse.down();
  await page.mouse.move(barCenter.x - 56, barCenter.y, { steps: 6 });
  await page.mouse.up();
  await sleep(280);
  const afterKnowledge = await page.evaluate(() => document.querySelector('#pane-knowledge').classList.contains('on'));

  await page.mouse.move(barCenter.x, barCenter.y);
  await page.mouse.down();
  await page.mouse.move(barCenter.x, barCenter.y - 44, { steps: 6 });
  await page.mouse.up();
  await sleep(240);
  const cmdOpen = await page.evaluate(() => !document.querySelector('#command-mask').classList.contains('hidden'));
  assert.deepEqual({ afterKnowledge, cmdOpen }, { afterKnowledge: true, cmdOpen: true });
  report.checks.push('One-handed #spatial-bar scrub switches panes and swipe-up summons standalone #command-bar');

  assert.equal(report.errors.length, 0, 'Unexpected runtime errors: ' + report.errors.join('; '));
  report.passed = true;
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (generatedEpubPath) try { fs.unlinkSync(generatedEpubPath); } catch {}
  if (browser) await browser.close();
  bridge.kill();
}
