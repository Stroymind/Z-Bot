import { db } from './db.js';
import { decodeText, htmlToPlain } from './engines.js';
import { repairEpub } from './epub-repair.js';
import { aiConfigured, complete, transcribeAudio } from './ai.js';
import { extractEpubFallback, fetchArticleUrl, parseDocx, parseFb2, parseMarkdown, parseMobi, parseRtf, parseSubtitle } from './formats.js';

export { extractEpubFallback };

const BOOK_EXT = /\.(epub|pdf|txt|text|html|htm|xhtml|mobi|azw|azw3|kf8|prc|fb2|rtf|docx|md|markdown|png|jpe?g|webp|gif|srt|vtt|lrc|mp3|m4a|wav|ogg|aac|mp4|webm|mov|m4v|mkv)$/i;

export function extOf(name) { const m = /\.([a-z0-9]+)$/i.exec(name || ''); return m ? m[1].toLowerCase() : ''; }
export function baseName(p) { return (p || '').split('/').pop(); }

async function sniffType(blob, name) {
  const e = extOf(name);
  const head = new Uint8Array(await blob.slice(0, 128).arrayBuffer());
  if (head.length >= 68) {
    const ident = String.fromCharCode(...head.subarray(60, 68));
    if (ident === 'BOOKMOBI' || ident === 'TEXtREAd') return 'mobi';
  }
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return 'pdf';
  if (head.length >= 12 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) {
    return e === 'm4a' ? 'audio' : 'video';
  }
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'video';
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image';
  if (head[0] === 0x50 && head[1] === 0x4b) {
    if (e === 'docx') return 'docx';
    if (e === 'epub') return 'epub';
    if (e === 'zip') return 'zip';
    if (window.JSZip) {
      try {
        const z = await window.JSZip.loadAsync(blob);
        if (z.file('word/document.xml')) return 'docx';
        if (z.file('META-INF/container.xml') || Object.keys(z.files).some(k => /\.opf$/i.test(k))) return 'epub';
      } catch {}
    }
    return 'epub';
  }
  const ascii = new TextDecoder('utf-8', { fatal: false }).decode(head).replace(/^\uFEFF/, '').trim();
  if (/^<(?:\?xml[^>]*>\s*)?<FictionBook\b/i.test(ascii) || e === 'fb2') return 'fb2';
  if (ascii.startsWith('{\\rtf') || e === 'rtf') return 'rtf';
  if (e === 'text') return 'txt';
  if (e === 'htm' || e === 'xhtml') return 'html';
  if (e === 'mobi' || e === 'azw' || e === 'azw3' || e === 'kf8' || e === 'prc') return 'mobi';
  if (e === 'md' || e === 'markdown') return 'md';
  if (e === 'docx') return 'docx';
  if (e === 'png' || e === 'jpg' || e === 'jpeg' || e === 'webp' || e === 'gif') return 'image';
  if (e === 'srt' || e === 'vtt' || e === 'lrc') return 'subtitle';
  if (e === 'mp3' || e === 'm4a' || e === 'wav' || e === 'ogg' || e === 'aac') return 'audio';
  if (e === 'mp4' || e === 'webm' || e === 'mov' || e === 'm4v' || e === 'mkv') return 'video';
  if (e === 'epub' || e === 'pdf' || e === 'txt' || e === 'html') return e;
  const low = ascii.toLowerCase();
  if (low.startsWith('<!doctype html') || low.startsWith('<html') || low.startsWith('<head') || low.startsWith('<body')) return 'html';
  if (blob.size > 0 && blob.size <= 32 * 1024 * 1024 && !head.includes(0)) return 'txt';
  return null;
}

async function fingerprint(blob) {
  const chunk = blob.size > 4e6 ? new Blob([blob.slice(0, 2e6), blob.slice(blob.size - 2e6)]) : blob;
  const buf = await chunk.arrayBuffer();
  const h = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(h)).slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('') + '-' + blob.size.toString(36);
}

async function shrinkImage(blob, maxW = 360) {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, maxW / bmp.width);
    const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  } catch { return blob; }
}

async function epubMeta(blob) {
  let data = await blob.arrayBuffer();
  try { data = await repairEpub(data); } catch (e) { if (e.code === 'DRM' || e.code === 'BAD_EPUB') throw e; }
  const book = ePub(data);
  const opened = book.opened.catch(() => null);
  const navigation = book.loaded.navigation.catch(() => null);
  try {
    const md = await book.loaded.metadata;
    let cover = null;
    try {
      const url = await book.coverUrl();
      if (url) cover = await shrinkImage(await (await fetch(url)).blob());
    } catch {}
    return { title: md.title, author: md.creator, cover, lang: md.language };
  } finally {
    try { await navigation; await opened; } catch {}
    try { book.destroy(); } catch {}
  }
}

async function pdfMeta(blob, pdfjsLib) {
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), cMapUrl: './vendor/cmaps/', cMapPacked: true, standardFontDataUrl: './vendor/standard_fonts/' }).promise;
  try {
    let title, author;
    try { const m = await doc.getMetadata(); title = m.info?.Title; author = m.info?.Author; } catch {}
    let cover = null;
    try {
      const page = await doc.getPage(1);
      const vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 360 / vp0.width });
      const c = new OffscreenCanvas(Math.round(vp.width), Math.round(vp.height));
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      cover = await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    } catch {}
    return { title, author, cover, pages: doc.numPages };
  } finally { doc.destroy(); }
}

function cleanTitle(name) {
  return baseName(name)
    .replace(/\.(epub|pdf|txt|text|html|htm|xhtml|mobi|azw|azw3|kf8|prc|fb2|rtf|docx|md|markdown|png|jpe?g|webp|gif|srt|vtt|lrc|mp3|m4a|wav|ogg|aac|mp4|webm|mov|m4v|mkv)$/i, '')
    .replace(/\s*\([0-9a-z]{26}\)\s*$/, '')
    .trim();
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('Failed to read media file'));
    r.readAsDataURL(blob);
  });
}

async function buildVideoBookletHtml(blob, title) {
  let transcript = '';
  if (aiConfigured() && blob.size <= 24 * 1024 * 1024) {
    try {
      const dataUrl = await blobToDataUrl(blob);
      const b64 = dataUrl.split(',')[1] || '';
      if (b64) transcript = await transcribeAudio(b64, blob.type || 'video/mp4');
    } catch {}
  }
  let structuredNotes = '';
  if (transcript && aiConfigured()) {
    try {
      structuredNotes = await complete([
        { role: 'system', content: 'Format the raw video transcript into a clean structured reading booklet with section headings and faithful verbatim paragraphs in the transcript language. Output plain HTML tags (<h2>, <p>, <blockquote>) only.' },
        { role: 'user', content: `Title: ${title}\n\nTranscript:\n${transcript.slice(0, 12000)}` }
      ]);
    } catch {}
  }
  const dataUrl = blob.size <= 20 * 1024 * 1024 ? await blobToDataUrl(blob).catch(() => '') : '';
  const player = dataUrl ? `<video controls playsinline style="width:100%;border-radius:14px;margin:12px 0" src="${dataUrl}"></video>` : '';
  const safeTitle = title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const bodyHtml = structuredNotes
    ? structuredNotes.replace(/^```(?:html)?\s*/i, '').replace(/```\s*$/i, '').trim()
    : (transcript
      ? transcript.split(/\n+/).filter(Boolean).map(p => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('')
      : '<p>已导入视频文件，连接订阅账号后可自动提取逐字稿并整理为结构化小册子。</p>');
  return `<h1>${safeTitle}</h1>${player}${bodyHtml}`;
}

export async function importBlob(blob, name, ctx = {}) {
  let type = await sniffType(blob, name);
  if (!type || type === 'zip') return { status: 'skip', title: name };
  const id = await fingerprint(blob);
  const existing = await db.get('books', id);
  const m = ctx.manifest?.byFile?.get(baseName(name));
  if (existing) {
    if (m) await applyEntry(existing, m);
    return { status: 'dup', title: existing.title, id: existing.id };
  }
  let meta = {};
  let storeBlob = blob;
  let storeType = type;
  try {
    if (type === 'epub') {
      try {
        meta = await epubMeta(blob);
      } catch (e) {
        if (e.code === 'DRM') throw e;
        const fb = await extractEpubFallback(blob);
        meta = { title: fb.title, author: fb.author };
        storeBlob = new Blob([fb.text], { type: 'text/plain;charset=utf-8' });
        storeType = 'txt';
      }
    } else if (type === 'pdf') {
      meta = await pdfMeta(blob, ctx.pdfjsLib);
    } else if (type === 'mobi') {
      const parsed = await parseMobi(blob);
      meta = { title: parsed.title, author: parsed.author };
      storeBlob = new Blob([parsed.text], { type: 'text/plain;charset=utf-8' });
      storeType = 'txt';
    } else if (type === 'fb2') {
      const parsed = await parseFb2(blob);
      meta = { title: parsed.title, author: parsed.author };
      storeBlob = new Blob([parsed.text], { type: 'text/plain;charset=utf-8' });
      storeType = 'txt';
    } else if (type === 'rtf') {
      const parsed = await parseRtf(blob);
      meta = { title: parsed.title, author: parsed.author };
      storeBlob = new Blob([parsed.text], { type: 'text/plain;charset=utf-8' });
      storeType = 'txt';
    } else if (type === 'docx') {
      const parsed = await parseDocx(blob);
      meta = { title: parsed.title, author: parsed.author };
      storeBlob = new Blob([parsed.text], { type: 'text/plain;charset=utf-8' });
      storeType = 'txt';
    } else if (type === 'md') {
      const parsed = await parseMarkdown(blob);
      meta = { title: parsed.title, author: parsed.author };
      storeBlob = new Blob([parsed.text], { type: 'text/plain;charset=utf-8' });
      storeType = 'txt';
    } else if (type === 'image') {
      const cover = await shrinkImage(blob, 360);
      const title = cleanTitle(name) || 'Image';
      meta = { title, author: '', cover };
      storeBlob = blob;
      storeType = 'image';
    } else if (type === 'subtitle') {
      const parsed = await parseSubtitle(blob);
      meta = { title: cleanTitle(name) || 'Transcript', author: parsed.author };
      storeBlob = new Blob([parsed.text], { type: 'text/plain;charset=utf-8' });
      storeType = 'txt';
    } else if (type === 'audio') {
      const title = cleanTitle(name) || 'Audio';
      let transcript = '';
      if (aiConfigured() && blob.size <= 24 * 1024 * 1024) {
        try {
          const dataUrl = await blobToDataUrl(blob);
          const b64 = dataUrl.split(',')[1] || '';
          if (b64) transcript = await transcribeAudio(b64, blob.type || 'audio/mpeg');
        } catch {}
      }
      meta = { title, author: '' };
      storeBlob = new Blob([transcript || title], { type: 'text/plain;charset=utf-8' });
      storeType = 'txt';
    } else if (type === 'video') {
      const title = cleanTitle(name) || 'Video Booklet';
      const bookletHtml = await buildVideoBookletHtml(blob, title);
      meta = { title, author: '视频小册子' };
      storeBlob = new Blob([bookletHtml], { type: 'text/html;charset=utf-8' });
      storeType = 'booklet';
    } else if (type === 'html') {
      const parsed = htmlToPlain(decodeText(await blob.arrayBuffer()));
      if (!parsed.text.trim()) return { status: 'fail', title: cleanTitle(name), reason: 'No readable text in HTML' };
      meta = { title: parsed.title, author: parsed.author };
      storeBlob = new Blob([parsed.text], { type: 'text/plain;charset=utf-8' });
      storeType = 'txt';
    }
  } catch (e) {
    if (type !== 'txt') return { status: 'fail', title: cleanTitle(name), reason: String(e.message || e) };
  }
  const rec = {
    id, type: storeType, origType: type, fileName: baseName(name), size: blob.size,
    title: (m?.title || meta.title || cleanTitle(name)).trim(),
    author: (m?.author || meta.author || '').trim(),
    cover: meta.cover || null, pages: meta.pages,
    addedAt: Date.now(), lastOpened: 0, progress: 0, pos: null, bookmarks: [], highlights: []
  };
  if (m) fillPending(rec, m);
  await db.put('files', { id, blob: storeBlob.type ? storeBlob : new Blob([storeBlob], { type: mime(storeType) }) });
  await db.put('books', rec);
  return { status: 'added', title: rec.title, id };
}

export async function importArticleUrl(url) {
  const art = await fetchArticleUrl(url);
  const blob = new Blob([art.text], { type: 'text/plain;charset=utf-8' });
  const id = await fingerprint(blob);
  const existing = await db.get('books', id);
  if (existing) return { status: 'dup', title: existing.title, id: existing.id };
  const rec = {
    id, type: 'txt', origType: 'url', fileName: art.title + '.txt', size: blob.size,
    title: art.title, author: art.author || '', cover: null,
    addedAt: Date.now(), lastOpened: 0, progress: 0, pos: null, bookmarks: [], highlights: []
  };
  await db.put('files', { id, blob });
  await db.put('books', rec);
  return { status: 'added', title: rec.title, id };
}

function mime(t) { return t === 'epub' ? 'application/epub+zip' : t === 'pdf' ? 'application/pdf' : t === 'booklet' || t === 'html' ? 'text/html' : 'text/plain'; }

function fillPending(rec, m) {
  if (typeof m.progress === 'number' && m.progress > 0) {
    rec.pending = { progress: m.progress, startHref: m.startHref || null, chapterFraction: m.chapterFraction ?? null };
    rec.progress = m.progress;
  }
}

async function applyEntry(rec, m) {
  if (rec.pos || !(m.progress > 0)) return;
  fillPending(rec, m); await db.put('books', rec);
}

export function parseManifest(obj) {
  const list = Array.isArray(obj) ? obj : obj.books;
  if (!Array.isArray(list)) return null;
  const byFile = new Map();
  for (const b of list) if (b && b.file) byFile.set(baseName(b.file), b);
  return { byFile, count: byFile.size };
}

export async function applyManifestToLibrary(manifest) {
  let n = 0;
  for (const rec of await db.all('books')) {
    const m = manifest.byFile.get(rec.fileName);
    if (m && !rec.pos && m.progress > 0) { await applyEntry(rec, m); n++; }
  }
  return n;
}

export async function importFiles(files, { pdfjsLib, onStatus }) {
  const res = { added: 0, addedIds: [], dup: 0, fail: [], skipped: 0 };
  const ctx = { pdfjsLib, manifest: null };
  files = Array.from(files);
  for (const f of files.filter(f => extOf(f.name) === 'json')) {
    try { const m = parseManifest(JSON.parse(await f.text())); if (m) ctx.manifest = mergeManifest(ctx.manifest, m); } catch {}
  }
  const tasks = [];
  for (const f of files) {
    const e = extOf(f.name);
    if (e === 'json') continue;
    if (e === 'zip') {
      onStatus?.(`Reading ${f.name}…`);
      try {
        const zip = await JSZip.loadAsync(f);
        if (zip.file('META-INF/container.xml') || Object.keys(zip.files).some(k => /\.opf$/i.test(k))) {
          tasks.push({ name: f.name.replace(/\.zip$/i, '.epub'), get: async () => f });
          continue;
        }
        const entries = Object.values(zip.files).filter(z => !z.dir && !/(^|\/)(__MACOSX|\.)/.test(z.name));
        for (const z of entries.filter(z => extOf(z.name) === 'json')) {
          try { const m = parseManifest(JSON.parse(await z.async('string'))); if (m) ctx.manifest = mergeManifest(ctx.manifest, m); } catch {}
        }
        for (const z of entries) if (BOOK_EXT.test(z.name)) tasks.push({ name: z.name, get: () => z.async('blob') });
      } catch (err) { res.fail.push({ title: f.name, reason: err.message }); }
    } else tasks.push({ name: f.name, get: async () => f });
  }
  let i = 0;
  for (const t of tasks) {
    i++;
    onStatus?.(`${i}/${tasks.length}: ${cleanTitle(t.name)}`);
    try {
      const r = await importBlob(await t.get(), t.name, ctx);
      if (r.status === 'added') { res.added++; if (r.id) res.addedIds.push(r.id); }
      else if (r.status === 'dup') res.dup++;
      else if (r.status === 'fail') res.fail.push(r);
      else res.skipped++;
    } catch (err) { res.fail.push({ title: cleanTitle(t.name), reason: err.message || String(err) }); }
  }
  if (ctx.manifest) res.progressApplied = await applyManifestToLibrary(ctx.manifest);
  return res;
}

function mergeManifest(a, b) { if (!a) return b; for (const [k, v] of b.byFile) a.byFile.set(k, v); a.count = a.byFile.size; return a; }
