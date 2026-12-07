import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { browserArgs, browserPath } from './browser-support.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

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

function createSyntheticEpubBuf() {
  const entries = [
    { name: 'mimetype', data: 'application/epub+zip' },
    {
      name: 'META-INF/container.xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
    },
    {
      name: 'OEBPS/content.opf',
      data: '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Universal MCP EPUB</dc:title><dc:creator>Zone</dc:creator></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>'
    },
    {
      name: 'OEBPS/ch1.xhtml',
      data: '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>First Chapter</title></head><body><h1>First Chapter</h1><p>This EPUB chapter verifies zero-dependency MCP extraction across agents.</p></body></html>'
    }
  ];
  return buildStoredZip(entries);
}

class McpClient {
  constructor(vaultDir, extraEnv = {}) {
    this.proc = spawn(process.execPath, [path.join(root, 'mcp', 'zone-reader-mcp.mjs')], {
      cwd: root,
      env: { ...process.env, ZONE_READER_DIR: vaultDir, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    this.buf = Buffer.alloc(0);
    this.pending = new Map();
    this.nextId = 1;
    this.proc.stdout.on('data', chunk => {
      this.buf = Buffer.concat([this.buf, chunk]);
      this.drain();
    });
  }

  drain() {
    for (;;) {
      while (this.buf.length && (this.buf[0] === 0x0d || this.buf[0] === 0x0a)) this.buf = this.buf.subarray(1);
      if (!this.buf.length) break;
      const head = this.buf.subarray(0, 64).toString('ascii');
      if (!/^content-length:/i.test(head)) break;
      const sepIdx = this.buf.indexOf('\r\n\r\n');
      if (sepIdx < 0) break;
      const lenMatch = this.buf.subarray(0, sepIdx).toString('ascii').match(/content-length:\s*(\d+)/i);
      const bodyLen = Number(lenMatch?.[1] || 0);
      if (this.buf.length < sepIdx + 4 + bodyLen) break;
      const payload = JSON.parse(this.buf.subarray(sepIdx + 4, sepIdx + 4 + bodyLen).toString('utf8'));
      this.buf = this.buf.subarray(sepIdx + 4 + bodyLen);
      const cb = this.pending.get(payload.id);
      if (cb) {
        this.pending.delete(payload.id);
        cb(payload);
      }
    }
  }

  send(method, params = {}, isNotification = false) {
    const id = isNotification ? undefined : this.nextId++;
    const msg = isNotification ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params };
    const body = Buffer.from(JSON.stringify(msg), 'utf8');
    const frame = Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii'), body]);
    if (isNotification) {
      this.proc.stdin.write(frame);
      return Promise.resolve(null);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP timeout waiting for ${method}`));
      }, 8000);
      this.pending.set(id, res => {
        clearTimeout(timer);
        resolve(res);
      });
      this.proc.stdin.write(frame);
    });
  }

  close() {
    this.proc.kill();
  }
}

const report = { passed: false, checks: [], errors: [] };

// 1. Pure Reader Core static decoupling check
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'reader-plugin', 'reader-core-manifest.json'), 'utf8'));
const coreSet = new Set(manifest.modules);
const zbotModules = new Set([
  'bots.js', 'phone-use.js', 'self-drive.js', 'bot-importer.js', 'agent-harness.js',
  'agent-runtime.js', 'agent-surface.js', 'connectors.js', 'memory.js', 'sync.js',
  'desktop.js', 'task-engine.js', 'device-runtime.js', 'runtime-client.js', 'accounts.js', 'ai-accounts-ui.js'
]);
for (const mod of manifest.modules) {
  const full = path.join(root, mod);
  assert.equal(fs.existsSync(full), true, `Core module exists: ${mod}`);
  const src = fs.readFileSync(full, 'utf8');
  for (const m of src.matchAll(/\bfrom\s+['"]\.\/([^'"]+)['"]/g)) {
    const dep = m[1];
    assert.equal(zbotModules.has(dep), false, `Pure Reader module ${mod} must not import Zbot module ${dep}`);
    assert.equal(coreSet.has(dep), true, `Pure Reader module ${mod} import ${dep} must stay inside reader-core-manifest.json`);
  }
}
report.checks.push(`Pure Reader Core audit passed (${manifest.modules.length} closed modules, zero Zbot dependencies)`);

// 2. Stdio MCP Server E2E + Hardening Regressions
const tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), 'zone-reader-mcp-'));
const allowedImportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zone-mcp-allowed-'));
const disallowedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zone-mcp-disallowed-'));
const tmpEpub = path.join(allowedImportDir, `zone-mcp-book-${Date.now()}.epub`);
const outsideTxt = path.join(disallowedDir, 'secret-outside.txt');
fs.writeFileSync(tmpEpub, createSyntheticEpubBuf());
fs.writeFileSync(outsideTxt, 'should stay outside sandbox', 'utf8');
const bombHtml = '<p>' + 'A'.repeat(160000) + '</p>';
const bombRefs = Array.from({ length: 120 }, () => '<itemref idref="c1"/>').join('');
const bombEpub = path.join(allowedImportDir, 'bomb-expansion.epub');
fs.writeFileSync(bombEpub, buildStoredZip([
  { name: 'mimetype', data: 'application/epub+zip' },
  {
    name: 'META-INF/container.xml',
    data: '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  },
  {
    name: 'OEBPS/content.opf',
    data: `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Bomb EPUB</dc:title></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine>${bombRefs}</spine></package>`
  },
  {
    name: 'OEBPS/ch1.xhtml',
    data: `<html><body>${bombHtml}</body></html>`
  }
]));
const mcp = new McpClient(tmpVault, { ZONE_READER_ALLOW_IMPORT_ROOTS: allowedImportDir });

try {
  const initRes = await mcp.send('initialize', { protocolVersion: '2024-11-05', clientInfo: { name: 'qa', version: '1.0' } });
  assert.equal(initRes.result?.protocolVersion, '2024-11-05');
  await mcp.send('notifications/initialized', {}, true);

  const toolsRes = await mcp.send('tools/list');
  const toolNames = (toolsRes.result?.tools || []).map(t => t.name);
  assert.deepEqual(toolNames, [
    'reader_list_library',
    'reader_import_document',
    'reader_read_excerpt',
    'reader_search_notes',
    'reader_create_note',
    'reader_get_graph',
    'reader_export_obsidian'
  ]);

  const outsideRes = await mcp.send('tools/call', {
    name: 'reader_import_document',
    arguments: { path: outsideTxt }
  });
  assert.equal(outsideRes.result?.isError, true, 'Importing path outside allowed roots must fail');

  const bombRes = await mcp.send('tools/call', {
    name: 'reader_import_document',
    arguments: { path: bombEpub }
  });
  assert.equal(bombRes.result?.isError, true, 'EPUB expanding past processed/text cap must fail cleanly');

  const impInline = JSON.parse((await mcp.send('tools/call', {
    name: 'reader_import_document',
    arguments: { title: 'MCP Inline Guide', content: 'First section.\n\nSecond section on [[思考枢纽]].' }
  })).result.content[0].text);
  assert.equal(impInline.ok, true);

  const impEpub = JSON.parse((await mcp.send('tools/call', {
    name: 'reader_import_document',
    arguments: { path: tmpEpub }
  })).result.content[0].text);
  assert.equal(impEpub.ok, true);
  assert.equal(impEpub.book.title, 'Universal MCP EPUB');

  const libRes = JSON.parse((await mcp.send('tools/call', { name: 'reader_list_library', arguments: {} })).result.content[0].text);
  assert.equal(libRes.total, 2);

  const exRes = JSON.parse((await mcp.send('tools/call', {
    name: 'reader_read_excerpt',
    arguments: { bookId: impEpub.book.id, offset: 0, length: 500 }
  })).result.content[0].text);
  assert.ok(exRes.excerpt.includes('zero-dependency MCP extraction'), 'EPUB text extracted accurately');

  const noteA = JSON.parse((await mcp.send('tools/call', {
    name: 'reader_create_note',
    arguments: { title: '思考枢纽', body: '知识图谱中心节点', tags: ['architecture'] }
  })).result.content[0].text);
  const noteB = JSON.parse((await mcp.send('tools/call', {
    name: 'reader_create_note',
    arguments: { title: '跨宿主方案', body: '参考 [[思考枢纽]] 的双向链接', quote: 'First section.', tags: ['architecture'], bookId: impInline.book.id }
  })).result.content[0].text);
  const noteC = JSON.parse((await mcp.send('tools/call', {
    name: 'reader_create_note',
    arguments: { title: '跨宿主方案', body: '同名第二条笔记不覆盖第一条', tags: ['architecture'] }
  })).result.content[0].text);
  assert.equal(noteA.ok && noteB.ok && noteC.ok, true);

  const searchRes = JSON.parse((await mcp.send('tools/call', { name: 'reader_search_notes', arguments: { query: '双向链接' } })).result.content[0].text);
  assert.equal(searchRes.total, 1);

  const graphRes = JSON.parse((await mcp.send('tools/call', { name: 'reader_get_graph', arguments: {} })).result.content[0].text);
  assert.equal(graphRes.nodeCount, 3);
  assert.ok(graphRes.edges.some(e => e.type === 'wikilink'), 'Cosmos graph resolved [[wikilink]] edge');

  const expRes = JSON.parse((await mcp.send('tools/call', { name: 'reader_export_obsidian', arguments: { folder: 'ObsidianTest' } })).result.content[0].text);
  assert.equal(expRes.count, 3);
  assert.equal(new Set(expRes.files).size, 3, 'Duplicate note titles must export to 3 unique files');
  assert.equal(fs.existsSync(expRes.files[0]), true);

  const badBook = await mcp.send('tools/call', { name: 'reader_read_excerpt', arguments: { bookId: '../package.json' } });
  assert.equal(badBook.result?.isError, true, 'Traversal bookId rejected cleanly');

  const badResource = await mcp.send('resources/read', { uri: 'zone-reader://book/bk_000000000000' });
  assert.ok(badResource.error, 'Missing resource read returns JSON-RPC error');
  const pingAfterErr = await mcp.send('ping');
  assert.deepEqual(pingAfterErr.result, {}, 'Queue must keep working after resources/read error');

  const badVault = fs.mkdtempSync(path.join(os.tmpdir(), 'zone-reader-corrupt-'));
  fs.writeFileSync(path.join(badVault, 'library.json'), '{broken-json', 'utf8');
  const badMcp = new McpClient(badVault);
  try {
    await badMcp.send('initialize', { protocolVersion: '2024-11-05' });
    const corruptList = await badMcp.send('tools/call', { name: 'reader_list_library', arguments: {} });
    assert.equal(corruptList.result?.isError, true, 'Corrupted library.json must fail closed');
    assert.equal(fs.readFileSync(path.join(badVault, 'library.json'), 'utf8'), '{broken-json', 'Corrupted file preserved');
  } finally {
    badMcp.close();
    try { fs.rmSync(badVault, { recursive: true, force: true }); } catch {}
  }

  report.checks.push('Zero-dep Stdio MCP server E2E & security regressions passed (7 tools, import sandbox, EPUB expansion cap, Obsidian no-clobber, fail-closed index, RPC queue recovery)');
} finally {
  mcp.close();
  try { fs.unlinkSync(tmpEpub); } catch {}
  try { fs.unlinkSync(bombEpub); } catch {}
  try { fs.unlinkSync(outsideTxt); } catch {}
  try { fs.rmSync(allowedImportDir, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(disallowedDir, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(tmpVault, { recursive: true, force: true }); } catch {}
}

// 3. Browser ZoneReaderBridge + Host AI Injection + Iframe postMessage JSON-RPC 2.0 E2E
const port = 18893;
const baseUrl = `http://127.0.0.1:${port}`;
const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zone-bridge-state-'));
const bridgeProc = spawn(process.execPath, [path.join(root, 'scripts', 'ai-bridge.mjs'), '--desktop', '--port', String(port)], {
  cwd: root,
  env: { ...process.env, PORT: String(port), ZBOT_DESKTOP: '1', ZBOT_BRIDGE_STATE_DIR: stateDir },
  stdio: ['ignore', 'pipe', 'pipe']
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
let ready = false;
for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(`${baseUrl}/health`);
    if (r.ok) { ready = true; break; }
  } catch {}
  await sleep(150);
}
assert.equal(ready, true, 'Desktop bridge started for universal browser verification');

const browser = await puppeteer.launch({ headless: true, executablePath: browserPath(), args: browserArgs() });
try {
  const page = await browser.newPage();
  page.on('pageerror', e => report.errors.push('pageerror: ' + e.message));
  await page.goto(`${baseUrl}/?desktop=1&reader=1`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !!window.ZoneReaderBridge);

  const directOut = await page.evaluate(async () => {
    const imp = await window.ZoneReaderBridge.call('import_text', {
      title: 'Bridge Test Book',
      content: 'DeepSeek Harness and Grok-Bot universal adapter verification text.'
    });
    const list = await window.ZoneReaderBridge.call('list_books');
    const created = await window.ZoneReaderBridge.call('create_note', {
      title: '桥接测试笔记',
      body: '已联通 [[Cosmos]]',
      tags: ['bridge']
    });
    const searched = await window.ZoneReaderBridge.call('search_notes', { query: '已联通' });
    const einkOn = await window.ZoneReaderBridge.call('set_eink', { enabled: true });
    const hasEinkClass = document.documentElement.classList.contains('mode-eink');
    const einkOff = await window.ZoneReaderBridge.call('set_eink', { enabled: false });

    localStorage.removeItem('rr-ai');
    localStorage.removeItem('zone-ai-accounts-v1');
    const aiMod = await import('./ai.js');
    const adapterWithThis = {
      name: 'DeepSeek-Harness',
      prefix: '宿主模型解读',
      async complete() { return { content: `${this.prefix}：通用桥接协议已打通。` }; }
    };
    window.ZoneReaderBridge.registerHostAi(adapterWithThis);
    const cfgBefore = aiMod.aiConfigured();
    const explained = await aiMod.explainText('测试文本片段', 'Bridge Test Book');
    window.ZoneReaderBridge.registerHostAi(null);

    let rejectedBadEink = false;
    try { await window.ZoneReaderBridge.call('set_eink', { enabled: 'false' }); } catch { rejectedBadEink = true; }
    let rejectedMissingBody = false;
    try { await window.ZoneReaderBridge.call('create_note', { title: 'OnlyTitle' }); } catch { rejectedMissingBody = true; }
    let rejectedProto = false;
    try { await window.ZoneReaderBridge.call('toString', {}); } catch { rejectedProto = true; }

    return {
      impOk: imp.ok,
      foundBook: list.books.some(b => b.title === 'Bridge Test Book'),
      createdOk: created.ok,
      searchTotal: searched.total,
      einkOn: einkOn.eink && hasEinkClass,
      einkOff: !einkOff.eink,
      cfgBefore,
      explained,
      rejectedBadEink,
      rejectedMissingBody,
      rejectedProto
    };
  });
  assert.equal(directOut.impOk, true);
  assert.equal(directOut.foundBook, true);
  assert.equal(directOut.createdOk, true);
  assert.equal(directOut.searchTotal, 1);
  assert.equal(directOut.einkOn && directOut.einkOff, true);
  assert.equal(directOut.cfgBefore, true);
  assert.ok(directOut.explained.includes('宿主模型解读'), `Host AI delegation returned: ${directOut.explained}`);
  assert.equal(directOut.rejectedBadEink && directOut.rejectedMissingBody && directOut.rejectedProto, true, 'Schema & Map validation enforced');
  report.checks.push('ZoneReaderBridge JS SDK + Host AI zero-key delegation + schema guard verified');

  // Test iframe postMessage JSON-RPC 2.0 + origin enforcement + reverse host/ai_complete
  const iframeOut = await page.evaluate(async urlBase => {
    const readyPromise = new Promise(resolve => {
      const onReady = ev => {
        if (ev.data?.method === 'zone_reader/ready') {
          window.removeEventListener('message', onReady);
          resolve(ev.data.params);
        }
      };
      window.addEventListener('message', onReady);
    });

    const iframe = document.createElement('iframe');
    iframe.src = `${urlBase}/?desktop=1&reader=1&hostOrigin=${encodeURIComponent(urlBase)}`;
    iframe.style.cssText = 'width:400px;height:400px;border:0;';
    document.body.appendChild(iframe);

    const readyParams = await readyPromise;
    let reverseCalled = false;

    const callIframeRpc = (method, params = {}) => new Promise(resolve => {
      const id = `host-${Math.random().toString(36).slice(2, 8)}`;
      const onMsg = ev => {
        if (ev.data?.id === id) {
          window.removeEventListener('message', onMsg);
          resolve(ev.data);
        }
      };
      window.addEventListener('message', onMsg);
      iframe.contentWindow.postMessage({ jsonrpc: '2.0', id, method, params }, urlBase);
    });

    const parentHandler = ev => {
      if (ev.data?.method === 'host/ai_complete' && ev.data?.id) {
        reverseCalled = true;
        iframe.contentWindow.postMessage({
          jsonrpc: '2.0',
          id: ev.data.id,
          result: { content: '来自外部 Iframe 宿主 DeepSeek 的回复' }
        }, urlBase);
      }
    };
    window.addEventListener('message', parentHandler);

    const hs = await callIframeRpc('zone_reader/handshake', { hostName: 'Mock-Grok-Host', aiComplete: true });
    const books = await callIframeRpc('zone_reader/list_books', {});

    const evilIframe = document.createElement('iframe');
    evilIframe.src = `${urlBase}/?desktop=1&reader=1&hostOrigin=${encodeURIComponent('https://expected.example.com')}`;
    evilIframe.style.cssText = 'width:100px;height:100px;border:0;';
    document.body.appendChild(evilIframe);
    await new Promise(resolve => { evilIframe.onload = () => setTimeout(resolve, 250); });
    const evilReply = await new Promise(resolve => {
      const id = 'evil-hs-1';
      const onMsg = ev => {
        if (ev.data?.id === id) {
          window.removeEventListener('message', onMsg);
          resolve(ev.data);
        }
      };
      window.addEventListener('message', onMsg);
      evilIframe.contentWindow.postMessage({ jsonrpc: '2.0', id, method: 'zone_reader/handshake', params: {} }, urlBase);
    });
    evilIframe.remove();

    const reverseText = await iframe.contentWindow.eval(`
      (async () => {
        const ai = await import('./ai.js');
        return ai.complete([{ role: 'user', content: 'hi' }]);
      })()
    `);

    const hsRevoke = await callIframeRpc('zone_reader/handshake', { hostName: 'Mock-Grok-Host', aiComplete: false });
    const aiAfterRevoke = await iframe.contentWindow.eval(`
      (async () => {
        localStorage.removeItem('rr-ai');
        localStorage.removeItem('zone-ai-accounts-v1');
        const ai = await import('./ai.js');
        return {
          adapterNull: ai.getHostAiAdapter() === null,
          configured: ai.aiConfigured()
        };
      })()
    `);

    window.removeEventListener('message', parentHandler);
    iframe.remove();
    return {
      readyProto: readyParams.protocol,
      hsOk: hs.result?.ok && hs.result?.hostAiBound,
      toolsCount: hs.result?.tools?.length || 0,
      booksTotal: books.result?.total || 0,
      evilCode: evilReply?.error?.code,
      reverseCalled,
      reverseText,
      hsRevokeBound: hsRevoke.result?.hostAiBound,
      adapterNullAfterRevoke: aiAfterRevoke.adapterNull,
      aiAfterRevoke: aiAfterRevoke.configured
    };
  }, baseUrl);

  assert.equal(iframeOut.readyProto, 'zone-reader-bridge/1.0');
  assert.equal(iframeOut.hsOk, true);
  assert.equal(iframeOut.toolsCount, 11);
  assert.ok(iframeOut.booksTotal >= 1);
  assert.equal(iframeOut.evilCode, -32003, 'Untrusted origin rejected with -32003');
  assert.equal(iframeOut.reverseCalled, true, 'Reverse host/ai_complete RPC invoked parent host');
  assert.equal(iframeOut.reverseText, '来自外部 Iframe 宿主 DeepSeek 的回复');
  assert.equal(iframeOut.hsRevokeBound, false, 'Handshake aiComplete:false revokes host AI binding');
  assert.equal(iframeOut.adapterNullAfterRevoke, true, 'Host AI adapter cleared after aiComplete:false');
  assert.equal(iframeOut.aiAfterRevoke, false, 'Host AI revoked cleanly after aiComplete:false');
  report.checks.push('Iframe postMessage JSON-RPC 2.0 handshake, origin guard, revocation, and reverse host/ai_complete verified');

  assert.deepEqual(report.errors, []);
  report.passed = true;
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  bridgeProc.kill();
  try { fs.rmSync(stateDir, { recursive: true, force: true }); } catch {}
}
