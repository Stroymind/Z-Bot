#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import posixPath from 'node:path/posix';
import zlib from 'node:zlib';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 500;
const MAX_ZIP_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 16 * 1024 * 1024;
const MAX_EPUB_SPINE_REFS = 300;
const MAX_EPUB_PROCESSED_BYTES = 16 * 1024 * 1024;
const MAX_EPUB_TEXT_BYTES = 8 * 1024 * 1024;
const MAX_HEADER_BYTES = 8 * 1024;
const MAX_RPC_FRAME_BYTES = 12 * 1024 * 1024;
const MAX_BUFFERED_BYTES = 16 * 1024 * 1024;
const LOCK_STALE_MS = 15000;
const LOCK_WAIT_MS = 6000;

const VAULT_DIR = path.resolve(process.env.ZONE_READER_DIR || path.join(os.homedir(), 'ZbotWorkspace', 'ReaderVault'));
const BOOKS_DIR = path.join(VAULT_DIR, 'books');
const NOTES_DIR = path.join(VAULT_DIR, 'notes');
const EXPORTS_DIR = path.join(VAULT_DIR, 'exports');
const LIB_INDEX_FILE = path.join(VAULT_DIR, 'library.json');
const NOTES_INDEX_FILE = path.join(VAULT_DIR, 'notes-index.json');
const VAULT_LOCK_FILE = path.join(VAULT_DIR, '.vault.lock');

function isInsideRoot(rootReal, candidateReal) {
  const normRoot = process.platform === 'win32' ? rootReal.toLowerCase() : rootReal;
  const normCand = process.platform === 'win32' ? candidateReal.toLowerCase() : candidateReal;
  return normCand === normRoot || normCand.startsWith(normRoot + path.sep);
}

function lstatOrNull(p) {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

function assertNoSymlinkSegments(baseRealDir, targetPath) {
  const resolved = path.resolve(targetPath);
  const rel = path.relative(baseRealDir, resolved);
  if (!rel && isInsideRoot(baseRealDir, resolved)) return resolved;
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Path escapes allowed root boundary');
  }
  const parts = rel.split(path.sep).filter(Boolean);
  let cur = baseRealDir;
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    const st = lstatOrNull(cur);
    if (!st) {
      if (i === parts.length - 1) return cur;
      throw new Error(`Missing intermediate directory inside root: ${parts[i]}`);
    }
    if (st.isSymbolicLink()) {
      throw new Error('Symbolic links are not permitted inside controlled boundary');
    }
    if (i < parts.length - 1 && !st.isDirectory()) {
      throw new Error(`Expected directory segment at ${parts[i]}`);
    }
  }
  return cur;
}

function ensureDirInsideVault(dirPath) {
  const resolved = path.resolve(dirPath);
  const rel = path.relative(VAULT_REAL_ROOT, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Target directory escapes ReaderVault boundary');
  }
  const parts = rel.split(path.sep).filter(Boolean);
  let cur = VAULT_REAL_ROOT;
  for (const part of parts) {
    cur = path.join(cur, part);
    const st = lstatOrNull(cur);
    if (!st) {
      fs.mkdirSync(cur, { mode: 0o700 });
    } else {
      if (st.isSymbolicLink()) throw new Error('Symlink directory is not permitted inside ReaderVault');
      if (!st.isDirectory()) throw new Error(`Expected directory at ${cur}`);
    }
  }
  const realDir = fs.realpathSync(cur);
  if (!isInsideRoot(VAULT_REAL_ROOT, realDir)) {
    throw new Error('Resolved directory escapes ReaderVault boundary');
  }
  return realDir;
}

function bootstrapVaultRoot() {
  const rootParent = path.dirname(VAULT_DIR);
  fs.mkdirSync(rootParent, { recursive: true, mode: 0o700 });
  const existing = lstatOrNull(VAULT_DIR);
  if (existing && existing.isSymbolicLink()) {
    throw new Error('ReaderVault root must not be a symbolic link');
  }
  if (!existing) fs.mkdirSync(VAULT_DIR, { mode: 0o700 });
  return fs.realpathSync(VAULT_DIR);
}

const VAULT_REAL_ROOT = bootstrapVaultRoot();
for (const dir of [BOOKS_DIR, NOTES_DIR, EXPORTS_DIR]) {
  ensureDirInsideVault(dir);
}

function buildAllowedImportRoots() {
  const roots = [VAULT_REAL_ROOT];
  const raw = String(process.env.ZONE_READER_ALLOW_IMPORT_ROOTS || '').trim();
  if (raw) {
    for (const seg of raw.split(path.delimiter)) {
      const s = seg.trim();
      if (!s) continue;
      try {
        const st = fs.lstatSync(s);
        if (!st.isSymbolicLink() && st.isDirectory()) {
          const r = fs.realpathSync(s);
          if (!roots.some(existing => existing.toLowerCase() === r.toLowerCase())) roots.push(r);
        }
      } catch {}
    }
  }
  return roots;
}
const ALLOWED_IMPORT_ROOTS = buildAllowedImportRoots();

function ensureInside(baseRealDir, targetPath, { expectFile = false } = {}) {
  const parentPath = path.dirname(path.resolve(targetPath));
  assertNoSymlinkSegments(baseRealDir, parentPath);
  const realParent = fs.realpathSync(parentPath);
  if (!isInsideRoot(baseRealDir, realParent)) {
    throw new Error('Parent path escapes allowed ReaderVault boundary');
  }
  const resolved = path.join(realParent, path.basename(targetPath));
  const lst = lstatOrNull(resolved);
  if (lst) {
    if (lst.isSymbolicLink()) throw new Error('Symlinks are not permitted inside ReaderVault');
    if (expectFile && !lst.isFile()) throw new Error('Target is not a regular file');
    const realTarget = fs.realpathSync(resolved);
    if (!isInsideRoot(baseRealDir, realTarget)) {
      throw new Error('Resolved path escapes ReaderVault boundary');
    }
    return realTarget;
  }
  return resolved;
}

function writeFileAtomicExclusive(safePath, data, encoding = 'utf8') {
  const dir = path.dirname(safePath);
  const base = path.basename(safePath);
  const tmp = path.join(dir, `.${base}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL;
  const fd = fs.openSync(tmp, flags, 0o600);
  try {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), encoding);
    let offset = 0;
    while (offset < buf.length) {
      offset += fs.writeSync(fd, buf, offset, buf.length - offset);
    }
    try { fs.fsyncSync(fd); } catch {}
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmp, safePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function readJsonStrict(filePath, fallback, arrayKey = '') {
  const safePath = ensureInside(VAULT_REAL_ROOT, filePath, { expectFile: true });
  const lst = lstatOrNull(safePath);
  if (!lst) return fallback;
  let raw;
  try {
    raw = fs.readFileSync(safePath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw new Error(`Failed reading Vault index ${path.basename(safePath)}: ${err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Corrupted JSON in Vault index ${path.basename(safePath)} (original preserved): ${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || (arrayKey && !Array.isArray(parsed[arrayKey]))) {
    throw new Error(`Invalid schema in Vault index ${path.basename(safePath)}`);
  }
  return parsed;
}

function writeJsonAtomic(filePath, obj) {
  const safePath = ensureInside(VAULT_REAL_ROOT, filePath);
  writeFileAtomicExclusive(safePath, JSON.stringify(obj, null, 2), 'utf8');
}

async function withVaultLock(fn) {
  const safeLock = ensureInside(VAULT_REAL_ROOT, VAULT_LOCK_FILE);
  const deadline = Date.now() + LOCK_WAIT_MS;
  let lockAcquired = false;
  while (!lockAcquired) {
    try {
      const fd = fs.openSync(safeLock, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
      try {
        fs.writeSync(fd, `${process.pid}\n${Date.now()}`);
      } finally {
        fs.closeSync(fd);
      }
      lockAcquired = true;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      const st = lstatOrNull(safeLock);
      if (st && (Date.now() - st.mtimeMs) > LOCK_STALE_MS) {
        try { fs.unlinkSync(safeLock); } catch {}
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error('ReaderVault is busy (concurrent lock timeout)');
      }
      await new Promise(r => setTimeout(r, 25));
    }
  }
  try {
    return await fn();
  } finally {
    try { fs.unlinkSync(safeLock); } catch {}
  }
}

function readBoundedRegularFile(srcPath) {
  if (!srcPath || typeof srcPath !== 'string' || srcPath.includes('\0')) {
    throw new Error('Invalid file path');
  }
  const absPath = path.resolve(srcPath);
  const allowAny = process.env.ZONE_READER_ALLOW_ANY_IMPORT === '1' && process.env.ZONE_READER_SANDBOX_ONLY !== '1';
  let matchedRoot = '';
  for (const rootDir of ALLOWED_IMPORT_ROOTS) {
    const parent = path.dirname(absPath);
    try {
      const realParent = fs.realpathSync(parent);
      if (isInsideRoot(rootDir, realParent)) {
        matchedRoot = rootDir;
        break;
      }
    } catch {}
  }
  if (!matchedRoot && !allowAny) {
    throw new Error('Import path outside allowed directories (place file under ZONE_READER_DIR or add root to ZONE_READER_ALLOW_IMPORT_ROOTS)');
  }
  if (matchedRoot) {
    assertNoSymlinkSegments(matchedRoot, absPath);
  }
  const lst = lstatOrNull(absPath);
  if (!lst) throw new Error(`File not found: ${absPath}`);
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw new Error('Refusing non-regular or symlink source path');
  }

  const fd = fs.openSync(absPath, fs.constants.O_RDONLY);
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new Error('Source descriptor is not a regular file');
    if (st.size > MAX_FILE_BYTES) throw new Error('Source document exceeds 10 MB size cap');
    const chunks = [];
    let total = 0;
    const chunkBuf = Buffer.allocUnsafe(65536);
    for (;;) {
      const bytesRead = fs.readSync(fd, chunkBuf, 0, chunkBuf.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > MAX_FILE_BYTES) throw new Error('Source document exceeded 10 MB limit while reading');
      chunks.push(Buffer.from(chunkBuf.subarray(0, bytesRead)));
    }
    return { absPath, buf: Buffer.concat(chunks, total) };
  } finally {
    fs.closeSync(fd);
  }
}

function sanitizeSlug(raw, fallback = 'item') {
  const clean = String(raw || '').trim().toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

function safeUnicodeFromCodePoint(code) {
  if (!Number.isInteger(code) || code <= 0 || code > 0x10FFFF) return '';
  if (code >= 0xD800 && code <= 0xDFFF) return '';
  return String.fromCodePoint(code);
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => safeUnicodeFromCodePoint(Number.parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeUnicodeFromCodePoint(Number.parseInt(h, 16)));
}

function stripHtmlToText(html) {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<(?:\/p|\/div|\/h[1-6]|\/li|br\s*\/?)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseZipBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('Invalid ZIP buffer');
  if (buf.length > MAX_FILE_BYTES) throw new Error('Archive exceeds 10 MB limit');

  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('ZIP End-of-Central-Directory not found');

  const diskEntries = buf.readUInt16LE(eocdOffset + 8);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (diskEntries !== totalEntries || totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`Invalid or excessive ZIP entry count (${totalEntries})`);
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('Corrupted ZIP central directory bounds');
  }

  const entries = new Map();
  let ptr = cdOffset;
  const cdEnd = cdOffset + cdSize;
  let totalUnzipped = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (ptr + 46 > cdEnd || buf.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error('Corrupted ZIP central directory');
    }
    const flags = buf.readUInt16LE(ptr + 8);
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const uncompSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOffset = buf.readUInt32LE(ptr + 42);
    if (ptr + 46 + nameLen + extraLen + commentLen > cdEnd) {
      throw new Error('Truncated ZIP central directory record');
    }
    const rawName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    ptr += 46 + nameLen + extraLen + commentLen;

    if (rawName.endsWith('/')) continue;
    if (!rawName || /(?:^|\/)\.\.(?:\/|$)/.test(rawName) || rawName.includes('\0')) {
      throw new Error(`Unsafe ZIP entry path: ${rawName}`);
    }
    if (flags & 0x0001) {
      throw new Error(`Encrypted ZIP entries are unsupported: ${rawName}`);
    }
    if (method !== 0 && method !== 8) {
      throw new Error(`Unsupported ZIP compression method (${method}) for ${rawName}`);
    }
    if (uncompSize > MAX_ZIP_ENTRY_BYTES || compSize > MAX_FILE_BYTES) {
      throw new Error(`ZIP entry too large: ${rawName}`);
    }
    if (localOffset + 30 > cdOffset || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid local file header for ${rawName}`);
    }
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset) throw new Error(`Truncated ZIP entry: ${rawName}`);

    const slice = buf.subarray(dataStart, dataEnd);
    const outBuf = method === 0
      ? slice
      : zlib.inflateRawSync(slice, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
    if (outBuf.length > MAX_ZIP_ENTRY_BYTES) throw new Error(`Decompressed entry exceeds cap: ${rawName}`);
    if ((flags & 0x0008) === 0 && outBuf.length !== uncompSize) {
      throw new Error(`ZIP length mismatch for ${rawName}`);
    }
    totalUnzipped += outBuf.length;
    if (totalUnzipped > MAX_ZIP_TOTAL_BYTES) throw new Error('Total decompressed ZIP size exceeds 16 MB cap');

    const norm = posixPath.normalize(rawName).replace(/^\/+/, '');
    if (entries.has(norm)) throw new Error(`Duplicate ZIP entry: ${norm}`);
    entries.set(norm, outBuf);
  }
  return entries;
}

function extractEpubFromBuffer(buf, fallbackTitle = 'EPUB Book') {
  const entries = parseZipBuffer(buf);
  const lowerMap = new Map();
  for (const [k, v] of entries.entries()) {
    lowerMap.set(k.toLowerCase(), { key: k, buf: v });
  }
  const readEntry = key => {
    const exact = entries.get(key);
    if (exact) return { key, buf: exact, str: exact.toString('utf8') };
    const hit = lowerMap.get(String(key || '').toLowerCase());
    if (hit) return { key: hit.key, buf: hit.buf, str: hit.buf.toString('utf8') };
    return null;
  };

  let opfPath = '';
  const container = readEntry('META-INF/container.xml');
  const rootMatch = container?.str.match(/full-path\s*=\s*["']([^"']+)["']/i);
  if (rootMatch) opfPath = posixPath.normalize(rootMatch[1].replace(/\\/g, '/')).replace(/^\/+/, '');
  if (!opfPath) {
    for (const k of entries.keys()) {
      if (/\.opf$/i.test(k)) { opfPath = k; break; }
    }
  }

  let title = fallbackTitle;
  let author = '';
  const spineFiles = [];

  if (opfPath) {
    const opfEntry = readEntry(opfPath);
    const opfXml = opfEntry?.str || '';
    const opfDir = posixPath.dirname(opfPath) === '.' ? '' : posixPath.dirname(opfPath);
    const titleM = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
    if (titleM) title = decodeHtmlEntities(stripHtmlToText(titleM[1])) || title;
    const authM = opfXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
    if (authM) author = decodeHtmlEntities(stripHtmlToText(authM[1]));

    const manifestMap = new Map();
    for (const m of opfXml.matchAll(/<item\b([^>]+)>/gi)) {
      const attrs = m[1];
      const id = (attrs.match(/\bid\s*=\s*["']([^"']+)["']/i) || [])[1];
      const href = (attrs.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1];
      const media = (attrs.match(/\bmedia-type\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
      if (id && href && (/html|xhtml|xml/i.test(media) || /\.(x?html?|htm)$/i.test(href))) {
        const joined = opfDir ? posixPath.normalize(`${opfDir}/${href}`) : posixPath.normalize(href);
        manifestMap.set(id, joined.replace(/^\/+/, ''));
      }
    }
    for (const m of opfXml.matchAll(/<itemref\b[^>]*\bidref\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
      const target = manifestMap.get(m[1]);
      if (target) {
        spineFiles.push(target);
        if (spineFiles.length > MAX_EPUB_SPINE_REFS) {
          throw new Error(`EPUB spine exceeds ${MAX_EPUB_SPINE_REFS} references cap`);
        }
      }
    }
  }

  if (!spineFiles.length) {
    for (const k of [...entries.keys()].sort()) {
      if (/\.(xhtml|html|htm)$/i.test(k) && !/nav\.xhtml$/i.test(k)) {
        spineFiles.push(k);
        if (spineFiles.length > MAX_EPUB_SPINE_REFS) {
          throw new Error(`EPUB chapter list exceeds ${MAX_EPUB_SPINE_REFS} references cap`);
        }
      }
    }
  }

  const parsedCache = new Map();
  const chapters = [];
  const renderedParts = [];
  let processedBytes = 0;
  let totalTextBytes = 0;
  const sepBytes = Buffer.byteLength('\n\n---\n\n', 'utf8');

  for (const rel of spineFiles) {
    const cacheKey = rel.toLowerCase();
    let parsed = parsedCache.get(cacheKey);
    if (parsed === undefined) {
      const item = readEntry(rel);
      if (!item) {
        parsed = null;
      } else {
        const html = item.str;
        const hMatch = html.match(/<(?:h1|h2|title)[^>]*>([\s\S]*?)<\/(?:h1|h2|title)>/i);
        const chapTitle = hMatch ? stripHtmlToText(hMatch[1]).slice(0, 80) : path.basename(rel);
        const text = stripHtmlToText(html);
        parsed = { rawBytes: item.buf.length, chapTitle, text };
      }
      parsedCache.set(cacheKey, parsed);
    }
    if (!parsed) continue;
    processedBytes += parsed.rawBytes;
    if (processedBytes > MAX_EPUB_PROCESSED_BYTES) {
      throw new Error('EPUB expanded chapter budget exceeded 16 MB limit');
    }
    if (!parsed.text) continue;
    const chapTitle = parsed.chapTitle || `Chapter ${chapters.length + 1}`;
    const chunk = `# ${chapTitle}\n\n${parsed.text}`;
    const chunkBytes = Buffer.byteLength(chunk, 'utf8') + (renderedParts.length ? sepBytes : 0);
    totalTextBytes += chunkBytes;
    if (totalTextBytes > MAX_EPUB_TEXT_BYTES) {
      throw new Error('EPUB expanded text output exceeded 8 MB limit');
    }
    chapters.push({ index: chapters.length, title: chapTitle, length: parsed.text.length });
    renderedParts.push(chunk);
  }

  return {
    title,
    author,
    type: 'epub',
    chapters,
    text: renderedParts.join('\n\n---\n\n')
  };
}

function loadLibrary() {
  return readJsonStrict(LIB_INDEX_FILE, { books: [] }, 'books').books;
}

function saveLibrary(books) {
  writeJsonAtomic(LIB_INDEX_FILE, { updatedAt: Date.now(), books });
}

function loadNotesIndex() {
  return readJsonStrict(NOTES_INDEX_FILE, { notes: [] }, 'notes').notes;
}

function saveNotesIndex(notes) {
  writeJsonAtomic(NOTES_INDEX_FILE, { updatedAt: Date.now(), notes });
}

function extractWikilinks(text) {
  const out = [];
  const re = /\[\[([^\]\n]{1,64})\]\]/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const name = m[1].trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

const TOOL_DEFS = [
  {
    name: 'reader_list_library',
    description: 'List books imported into the portable Zone Reader vault alongside chapter counts.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } }
  },
  {
    name: 'reader_import_document',
    description: 'Import a .txt, .md, .html, or .epub file from ZONE_READER_DIR / ZONE_READER_ALLOW_IMPORT_ROOTS (or inline { title, content }) into the portable reader vault.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' }
      }
    }
  },
  {
    name: 'reader_read_excerpt',
    description: 'Read a text window and chapter outline from an imported book by bookId.',
    inputSchema: {
      type: 'object',
      properties: {
        bookId: { type: 'string' },
        offset: { type: 'number' },
        length: { type: 'number' }
      },
      required: ['bookId']
    }
  },
  {
    name: 'reader_search_notes',
    description: 'Search local reading highlights and Markdown notes by keyword, tag, or bookId.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        tag: { type: 'string' },
        bookId: { type: 'string' },
        limit: { type: 'number' }
      }
    }
  },
  {
    name: 'reader_create_note',
    description: 'Create an Obsidian-compatible Markdown note with optional quote, tags, bookId, and [[wikilinks]].',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        body: { type: 'string' },
        quote: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        bookId: { type: 'string' },
        bookTitle: { type: 'string' }
      },
      required: ['title', 'body']
    }
  },
  {
    name: 'reader_get_graph',
    description: 'Return the Cosmos second-brain graph (nodes plus explicit [[wikilink]] and shared-tag edges).',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'reader_export_obsidian',
    description: 'Export filtered or all Markdown notes to a named folder under ZONE_READER_DIR/exports/.',
    inputSchema: {
      type: 'object',
      properties: {
        folder: { type: 'string' },
        tag: { type: 'string' },
        bookId: { type: 'string' }
      }
    }
  }
];

async function runTool(name, args = {}) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('Tool arguments must be an object');
  }

  if (name === 'reader_list_library') {
    const limit = Math.max(1, Math.min(200, Number(args.limit) || 50));
    const books = loadLibrary().slice().sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    return {
      vaultDir: VAULT_REAL_ROOT,
      total: books.length,
      books: books.slice(0, limit)
    };
  }

  if (name === 'reader_import_document') {
    const srcPath = args.path !== undefined ? String(args.path || '').trim() : '';
    const rawContent = args.content !== undefined && args.content !== null ? String(args.content) : '';
    let doc;

    if (srcPath) {
      const { absPath, buf } = readBoundedRegularFile(srcPath);
      const ext = path.extname(absPath).toLowerCase();
      const baseTitle = String(args.title || '').trim().slice(0, 160) || path.basename(absPath, ext);
      if (ext === '.epub') {
        doc = extractEpubFromBuffer(buf, baseTitle);
      } else if (ext === '.html' || ext === '.htm' || ext === '.xhtml') {
        const text = stripHtmlToText(buf.toString('utf8'));
        doc = { title: baseTitle, author: '', type: 'html', chapters: [{ index: 0, title: baseTitle, length: text.length }], text };
      } else if (ext === '.txt' || ext === '.md') {
        const text = buf.toString('utf8').trim();
        doc = { title: baseTitle, author: '', type: ext.slice(1), chapters: [{ index: 0, title: baseTitle, length: text.length }], text };
      } else {
        throw new Error(`Unsupported document extension "${ext}" (supported by MCP: .epub, .md, .txt, .html; PDF supported in Browser mode)`);
      }
    } else if (rawContent.trim()) {
      if (Buffer.byteLength(rawContent, 'utf8') > MAX_FILE_BYTES) throw new Error('Inline content exceeds 10 MB limit');
      const title = String(args.title || '').trim().slice(0, 160) || 'Untitled Note Book';
      const text = rawContent.trim();
      doc = { title, author: '', type: 'md', chapters: [{ index: 0, title, length: text.length }], text };
    } else {
      throw new Error('Either "path" or non-empty inline "content" must be supplied');
    }

    return await withVaultLock(async () => {
      const id = `bk_${crypto.randomBytes(6).toString('hex')}`;
      const bookFile = ensureInside(VAULT_REAL_ROOT, path.join(BOOKS_DIR, `${id}.json`));
      writeFileAtomicExclusive(bookFile, JSON.stringify({ id, ...doc }, null, 2), 'utf8');

      const books = loadLibrary();
      const meta = {
        id,
        title: doc.title,
        author: doc.author || '',
        type: doc.type,
        chapterCount: doc.chapters.length,
        charCount: doc.text.length,
        addedAt: Date.now()
      };
      books.push(meta);
      saveLibrary(books);
      return { ok: true, book: meta };
    });
  }

  if (name === 'reader_read_excerpt') {
    const bookId = String(args.bookId || '').trim();
    if (!/^bk_[a-f0-9]{12}$/.test(bookId)) throw new Error('Invalid bookId format');
    const bookPath = ensureInside(VAULT_REAL_ROOT, path.join(BOOKS_DIR, `${bookId}.json`), { expectFile: true });
    const st = lstatOrNull(bookPath);
    if (!st) throw new Error(`Book not found: ${bookId}`);
    const book = readJsonStrict(bookPath, null);
    if (!book || typeof book.text !== 'string') throw new Error(`Corrupted book payload: ${bookId}`);
    const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
    const length = Math.max(100, Math.min(20000, Math.floor(Number(args.length) || 4000)));
    const text = book.text;
    return {
      id: book.id,
      title: book.title,
      author: book.author || '',
      type: book.type,
      chapters: (book.chapters || []).slice(0, 60),
      totalChars: text.length,
      offset,
      excerpt: text.slice(offset, offset + length),
      hasMore: offset + length < text.length
    };
  }

  if (name === 'reader_search_notes') {
    const query = String(args.query || '').trim().toLowerCase();
    const tag = String(args.tag || '').trim().toLowerCase();
    const bookId = String(args.bookId || '').trim();
    const limit = Math.max(1, Math.min(200, Number(args.limit) || 50));
    const all = loadNotesIndex();
    const hits = all.filter(n => {
      if (bookId && n.bookId !== bookId) return false;
      if (tag && !(n.tags || []).some(t => String(t).toLowerCase() === tag)) return false;
      if (!query) return true;
      return `${n.title || ''}\n${n.quote || ''}\n${n.body || ''}\n${(n.tags || []).join(' ')}`.toLowerCase().includes(query);
    });
    return { total: hits.length, notes: hits.slice(0, limit) };
  }

  if (name === 'reader_create_note') {
    if (typeof args.title !== 'string' || !args.title.trim()) {
      throw new Error('title must be a non-empty string');
    }
    if (typeof args.body !== 'string' || !args.body.trim()) {
      throw new Error('body must be a non-empty string');
    }
    if (args.title.length > 200 || args.body.length > 500000) {
      throw new Error('title or body exceeds maximum allowed length');
    }
    if (args.tags !== undefined && (!Array.isArray(args.tags) || args.tags.some(t => typeof t !== 'string'))) {
      throw new Error('tags must be an array of strings');
    }
    const title = args.title.trim();
    const body = args.body.trim();
    const quote = args.quote ? String(args.quote).trim().slice(0, 20000) : '';
    const tags = Array.isArray(args.tags) ? args.tags.map(t => t.trim()).filter(Boolean).slice(0, 12) : [];
    const bookId = args.bookId ? String(args.bookId).trim().slice(0, 64) : null;
    const bookTitle = String(args.bookTitle || '').trim().slice(0, 200);
    const wikilinks = extractWikilinks(`${title}\n${body}`);

    return await withVaultLock(async () => {
      const id = `nt_${crypto.randomBytes(6).toString('hex')}`;
      const fileName = `${sanitizeSlug(title, 'note')}-${id}.md`;
      const notePath = ensureInside(VAULT_REAL_ROOT, path.join(NOTES_DIR, fileName));

      const fm = [
        '---',
        `id: ${id}`,
        `title: ${JSON.stringify(title)}`,
        ...(tags.length ? [`tags: [${tags.map(t => JSON.stringify(t)).join(', ')}]`] : []),
        ...(bookTitle ? [`bookTitle: ${JSON.stringify(bookTitle)}`] : []),
        ...(bookId ? [`bookId: ${JSON.stringify(bookId)}`] : []),
        `updatedAt: ${new Date().toISOString()}`,
        '---',
        ''
      ].join('\n');
      const mdContent = `${fm}${quote ? `> ${quote.replace(/\n/g, '\n> ')}\n\n` : ''}${body}\n`;
      writeFileAtomicExclusive(notePath, mdContent, 'utf8');

      const record = {
        id,
        title,
        body,
        quote,
        tags,
        wikilinks,
        bookId,
        bookTitle,
        fileName,
        updatedAt: Date.now()
      };
      const notes = loadNotesIndex();
      notes.unshift(record);
      saveNotesIndex(notes);
      return { ok: true, note: record, path: notePath };
    });
  }

  if (name === 'reader_get_graph') {
    const notes = loadNotesIndex();
    const byTitle = new Map(notes.map(n => [String(n.title || '').trim(), n.id]));
    const nodes = notes.map(n => ({
      id: n.id,
      title: n.title,
      tags: n.tags || [],
      bookTitle: n.bookTitle || ''
    }));
    const edges = [];
    const seenPairs = new Set();

    for (const n of notes) {
      for (const linkTitle of (n.wikilinks || extractWikilinks(`${n.title}\n${n.body}`))) {
        const targetId = byTitle.get(linkTitle);
        if (targetId && targetId !== n.id) {
          const key = `wl:${[n.id, targetId].sort().join('->')}`;
          if (!seenPairs.has(key)) {
            seenPairs.add(key);
            edges.push({ from: n.id, to: targetId, type: 'wikilink', label: linkTitle });
          }
        }
      }
    }
    for (let i = 0; i < notes.length; i++) {
      const a = notes[i];
      const aTags = a.tags || [];
      if (!aTags.length) continue;
      for (let j = i + 1; j < notes.length; j++) {
        const b = notes[j];
        const shared = aTags.filter(t => (b.tags || []).includes(t));
        if (shared.length) {
          const key = `tag:${[a.id, b.id].sort().join('->')}`;
          if (!seenPairs.has(key)) {
            seenPairs.add(key);
            edges.push({ from: a.id, to: b.id, type: 'shared_tag', tags: shared });
          }
        }
      }
    }
    return { nodeCount: nodes.length, edgeCount: edges.length, nodes, edges };
  }

  if (name === 'reader_export_obsidian') {
    const folder = sanitizeSlug(args.folder || 'ObsidianVault', 'ObsidianVault');
    const tagFilter = String(args.tag || '').trim().toLowerCase();
    const bookFilter = String(args.bookId || '').trim();

    return await withVaultLock(async () => {
      ensureDirInsideVault(EXPORTS_DIR);
      const safeTargetDir = ensureDirInsideVault(path.join(EXPORTS_DIR, folder));
      const notes = loadNotesIndex().filter(n => {
        if (bookFilter && n.bookId !== bookFilter) return false;
        if (tagFilter && !(n.tags || []).some(t => String(t).toLowerCase() === tagFilter)) return false;
        return true;
      });

      const exportedFiles = [];
      for (const n of notes) {
        const safeId = sanitizeSlug(n.id || crypto.randomBytes(4).toString('hex'), 'note');
        const safeName = `${sanitizeSlug(n.title || safeId, 'note')}-${safeId}.md`;
        const dest = ensureInside(safeTargetDir, path.join(safeTargetDir, safeName));
        const content = `---\nid: ${JSON.stringify(n.id || '')}\ntitle: ${JSON.stringify(n.title || '')}\ntags: ${JSON.stringify(n.tags || [])}\n---\n\n${n.quote ? `> ${String(n.quote).replace(/\n/g, '\n> ')}\n\n` : ''}${n.body || ''}\n`;
        writeFileAtomicExclusive(dest, content, 'utf8');
        exportedFiles.push(dest);
      }
      return { ok: true, exportDir: safeTargetDir, count: exportedFiles.length, files: exportedFiles };
    });
  }

  throw new Error(`Unknown MCP tool: ${name}`);
}

function sendRpc(obj, frameMode = 'ndjson') {
  const json = JSON.stringify(obj);
  if (frameMode === 'lsp') {
    const payload = Buffer.from(json, 'utf8');
    process.stdout.write(`Content-Length: ${payload.length}\r\n\r\n`);
    process.stdout.write(payload);
  } else {
    process.stdout.write(json + '\n');
  }
}

async function handleRpcMessage(msg, frameMode = 'ndjson') {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;

  try {
    if (method === 'notifications/initialized') return;

    if (method === 'initialize') {
      sendRpc({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          serverInfo: { name: 'zone-reader-mcp', version: '1.0.0' },
          capabilities: { tools: { listChanged: false }, resources: { listChanged: false } }
        }
      }, frameMode);
      return;
    }

    if (method === 'ping') {
      sendRpc({ jsonrpc: '2.0', id, result: {} }, frameMode);
      return;
    }

    if (method === 'tools/list') {
      sendRpc({ jsonrpc: '2.0', id, result: { tools: TOOL_DEFS } }, frameMode);
      return;
    }

    if (method === 'tools/call') {
      try {
        const out = await runTool(params?.name, params?.arguments || {});
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] }
        }, frameMode);
      } catch (err) {
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: { isError: true, content: [{ type: 'text', text: String(err?.message || err) }] }
        }, frameMode);
      }
      return;
    }

    if (method === 'resources/list') {
      const books = loadLibrary();
      const notes = loadNotesIndex();
      const resources = [
        { uri: 'zone-reader://library', name: 'Zone Reader Library Index', mimeType: 'application/json' },
        ...books.slice(0, 50).map(b => ({ uri: `zone-reader://book/${b.id}`, name: b.title, mimeType: 'application/json' })),
        ...notes.slice(0, 50).map(n => ({ uri: `zone-reader://note/${n.id}`, name: n.title, mimeType: 'text/markdown' }))
      ];
      sendRpc({ jsonrpc: '2.0', id, result: { resources } }, frameMode);
      return;
    }

    if (method === 'resources/read') {
      const uri = String(params?.uri || '');
      if (uri === 'zone-reader://library') {
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(loadLibrary(), null, 2) }] }
        }, frameMode);
        return;
      }
      if (uri.startsWith('zone-reader://book/')) {
        const out = await runTool('reader_read_excerpt', { bookId: uri.slice('zone-reader://book/'.length), offset: 0, length: 12000 });
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(out, null, 2) }] }
        }, frameMode);
        return;
      }
      if (uri.startsWith('zone-reader://note/')) {
        const noteId = uri.slice('zone-reader://note/'.length);
        const hit = loadNotesIndex().find(n => n.id === noteId);
        if (!hit) {
          sendRpc({ jsonrpc: '2.0', id, error: { code: -32002, message: `Note not found: ${noteId}` } }, frameMode);
          return;
        }
        sendRpc({
          jsonrpc: '2.0',
          id,
          result: { contents: [{ uri, mimeType: 'text/markdown', text: `# ${hit.title}\n\n${hit.quote ? `> ${hit.quote}\n\n` : ''}${hit.body}` }] }
        }, frameMode);
        return;
      }
      sendRpc({ jsonrpc: '2.0', id, error: { code: -32002, message: `Unknown resource URI: ${uri}` } }, frameMode);
      return;
    }

    if (id !== undefined) {
      sendRpc({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }, frameMode);
    }
  } catch (err) {
    if (id !== undefined) {
      sendRpc({ jsonrpc: '2.0', id, error: { code: -32000, message: String(err?.message || err) } }, frameMode);
    }
  }
}

let inBuf = Buffer.alloc(0);
let processing = Promise.resolve();

function queueRpc(parsed, frameMode) {
  processing = processing
    .then(() => handleRpcMessage(parsed, frameMode))
    .catch(err => {
      if (parsed?.id !== undefined) {
        try {
          sendRpc({ jsonrpc: '2.0', id: parsed.id, error: { code: -32000, message: String(err?.message || err) } }, frameMode);
        } catch {}
      }
    });
}

function drainInputBuffer() {
  for (;;) {
    while (inBuf.length && (inBuf[0] === 0x0d || inBuf[0] === 0x0a)) {
      inBuf = inBuf.subarray(1);
    }
    if (!inBuf.length) break;

    const headProbe = inBuf.subarray(0, Math.min(inBuf.length, 64)).toString('ascii');
    if (/^content-length:/i.test(headProbe)) {
      let sepIdx = inBuf.indexOf('\r\n\r\n');
      let sepLen = 4;
      if (sepIdx < 0) {
        sepIdx = inBuf.indexOf('\n\n');
        sepLen = 2;
      }
      if (sepIdx < 0) {
        if (inBuf.length > MAX_HEADER_BYTES) {
          inBuf = Buffer.alloc(0);
          sendRpc({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'RPC header exceeded maximum size' } }, 'lsp');
        }
        break;
      }
      if (sepIdx > MAX_HEADER_BYTES) {
        inBuf = Buffer.alloc(0);
        sendRpc({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'RPC header exceeded maximum size' } }, 'lsp');
        break;
      }
      const headerStr = inBuf.subarray(0, sepIdx).toString('ascii');
      const lenMatch = headerStr.match(/content-length:\s*(\d+)/i);
      if (!lenMatch) {
        inBuf = inBuf.subarray(sepIdx + sepLen);
        sendRpc({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Missing valid Content-Length header' } }, 'lsp');
        continue;
      }
      const bodyLen = Number(lenMatch[1]);
      if (!Number.isSafeInteger(bodyLen) || bodyLen <= 0 || bodyLen > MAX_RPC_FRAME_BYTES) {
        inBuf = Buffer.alloc(0);
        sendRpc({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Content-Length out of allowed bounds' } }, 'lsp');
        break;
      }
      const msgStart = sepIdx + sepLen;
      if (inBuf.length < msgStart + bodyLen) break;
      const rawJson = inBuf.subarray(msgStart, msgStart + bodyLen).toString('utf8');
      inBuf = inBuf.subarray(msgStart + bodyLen);
      try {
        const parsed = JSON.parse(rawJson);
        queueRpc(parsed, 'lsp');
      } catch (err) {
        sendRpc({ jsonrpc: '2.0', id: null, error: { code: -32700, message: `Parse error: ${err.message}` } }, 'lsp');
      }
      continue;
    }

    const nlIdx = inBuf.indexOf(0x0a);
    if (nlIdx < 0) {
      if (inBuf.length > MAX_RPC_FRAME_BYTES) {
        inBuf = Buffer.alloc(0);
        sendRpc({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'NDJSON line exceeded maximum frame length' } }, 'ndjson');
      }
      break;
    }
    if (nlIdx > MAX_RPC_FRAME_BYTES) {
      inBuf = inBuf.subarray(nlIdx + 1);
      sendRpc({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'NDJSON line exceeded maximum frame length' } }, 'ndjson');
      continue;
    }
    const line = inBuf.subarray(0, nlIdx).toString('utf8').trim();
    inBuf = inBuf.subarray(nlIdx + 1);
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      queueRpc(parsed, 'ndjson');
    } catch (err) {
      sendRpc({ jsonrpc: '2.0', id: null, error: { code: -32700, message: `Parse error: ${err.message}` } }, 'ndjson');
    }
  }
}

process.stdin.on('data', chunk => {
  const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
  if (inBuf.length + buf.length > MAX_BUFFERED_BYTES) {
    inBuf = Buffer.alloc(0);
    sendRpc({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Input buffer overflow' } }, 'ndjson');
    return;
  }
  inBuf = Buffer.concat([inBuf, buf]);
  drainInputBuffer();
});

process.stdin.on('end', () => {
  processing.finally(() => process.exit(0));
});
