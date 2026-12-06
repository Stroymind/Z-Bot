import { decodeText, htmlToPlain } from './engines.js';

function u16(view, off) { return view.getUint16(off, false); }
function u32(view, off) { return view.getUint32(off, false); }

function decompressPalmDoc(bytes) {
  const out = [];
  let i = 0;
  const len = bytes.length;
  while (i < len) {
    const c = bytes[i++];
    if (c === 0) {
      out.push(0);
    } else if (c >= 1 && c <= 8) {
      for (let k = 0; k < c && i < len; k++) out.push(bytes[i++]);
    } else if (c >= 9 && c <= 0x7f) {
      out.push(c);
    } else if (c >= 0x80 && c <= 0xbf) {
      if (i >= len) break;
      const next = bytes[i++];
      const pair = ((c << 8) | next) & 0x3fff;
      const dist = pair >> 3;
      const count = (pair & 0x07) + 3;
      if (dist <= 0 || dist > out.length) continue;
      for (let k = 0; k < count; k++) out.push(out[out.length - dist]);
    } else {
      out.push(0x20, c ^ 0x80);
    }
  }
  return new Uint8Array(out);
}

function createHuffCdicDecoder(records, huffIdx, huffCount) {
  if (!huffCount || huffIdx <= 0 || huffIdx + huffCount > records.length) return null;
  const huff = records[huffIdx];
  if (!huff || huff.length < 24 || readAscii(huff, 0, 4) !== 'HUFF') return null;
  const hv = new DataView(huff.buffer, huff.byteOffset, huff.byteLength);
  const off1 = u32(hv, 8);
  const off2 = u32(hv, 12);
  if (off1 + 1024 > huff.length || off2 + 256 > huff.length) return null;

  const shl32 = (val, shift) => (shift >= 32 ? 0n : (BigInt(val >>> 0) << BigInt(shift)));
  const dict1 = new Array(256);
  for (let i = 0; i < 256; i++) {
    const v = u32(hv, off1 + i * 4);
    const codelen = v & 0x1f;
    const term = !!(v & 0x80);
    const maxRaw = v >>> 8;
    const maxcode = codelen > 0 ? (shl32(maxRaw + 1, 32 - codelen) - 1n) : 0n;
    dict1[i] = { codelen, term, maxcode };
  }

  const mincodes = new Array(33).fill(0n);
  const maxcodes = new Array(33).fill(0n);
  for (let len = 1; len <= 32; len++) {
    const baseIdx = off2 + (len - 1) * 8;
    const mn = u32(hv, baseIdx);
    const mx = u32(hv, baseIdx + 4);
    mincodes[len] = shl32(mn, 32 - len);
    maxcodes[len] = shl32(mx + 1, 32 - len) - 1n;
  }

  const phrases = [];
  for (let k = 1; k < huffCount; k++) {
    const cdic = records[huffIdx + k];
    if (!cdic || cdic.length < 16 || readAscii(cdic, 0, 4) !== 'CDIC') continue;
    const cv = new DataView(cdic.buffer, cdic.byteOffset, cdic.byteLength);
    const numEntries = u32(cv, 8);
    const codeLen = u32(cv, 12);
    const n = Math.min(numEntries - phrases.length, 1 << codeLen);
    for (let j = 0; j < n && 16 + j * 2 + 2 <= cdic.length; j++) {
      const off = u16(cv, 16 + j * 2);
      if (16 + off + 2 > cdic.length) { phrases.push({ bytes: new Uint8Array(0), final: true }); continue; }
      const blen = u16(cv, 16 + off);
      const slen = blen & 0x7fff;
      const slice = cdic.subarray(18 + off, Math.min(cdic.length, 18 + off + slen));
      phrases.push({ bytes: slice, final: !!(blen & 0x8000) });
    }
  }

  const peek32 = (data, bitPos) => {
    const byteIdx = bitPos >>> 3;
    const bitOff = bitPos & 7;
    let acc = 0n;
    for (let k = 0; k < 5; k++) {
      const b = byteIdx + k < data.length ? BigInt(data[byteIdx + k]) : 0n;
      acc = (acc << 8n) | b;
    }
    return (acc >> BigInt(8 - bitOff)) & 0xffffffffn;
  };

  const unpack = (data, depth = 0) => {
    if (depth > 32) return new Uint8Array(0);
    const out = [];
    let bitsLeft = data.length * 8;
    let bitPos = 0;
    while (bitsLeft > 0) {
      const v = peek32(data, bitPos);
      const top8 = Number((v >> 24n) & 0xffn);
      let { codelen, term, maxcode } = dict1[top8];
      if (!codelen) break;
      if (!term) {
        while (codelen < 32 && v < mincodes[codelen]) codelen++;
        maxcode = maxcodes[codelen];
      }
      if (bitsLeft < codelen) break;
      const r = Number((maxcode - v) >> BigInt(32 - codelen));
      const entry = phrases[r];
      if (!entry) break;
      if (!entry.final) {
        entry.bytes = unpack(entry.bytes, depth + 1);
        entry.final = true;
      }
      const eb = entry.bytes;
      for (let m = 0; m < eb.length; m++) out.push(eb[m]);
      bitPos += codelen;
      bitsLeft -= codelen;
    }
    return new Uint8Array(out);
  };

  return unpack;
}

function trimTrailingEntries(buf, flags) {
  let end = buf.length;
  const multibyte = flags & 1;
  let extra = flags >> 1;
  while (extra > 0 && end > 0) {
    if (extra & 1) {
      let size = 0, shift = 0, pos = end - 1;
      while (pos >= 0) {
        const b = buf[pos--];
        size |= (b & 0x7f) << shift;
        shift += 7;
        if (b & 0x80) break;
      }
      end = Math.max(0, end - size);
    }
    extra >>= 1;
  }
  if (multibyte && end > 0) {
    const n = (buf[end - 1] & 0x03) + 1;
    end = Math.max(0, end - n);
  }
  return buf.subarray(0, end);
}

function readAscii(bytes, start, len) {
  let s = '';
  for (let i = 0; i < len && start + i < bytes.length; i++) {
    const c = bytes[start + i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

function decodeMobiSection(records, headerRecIdx, fallbackTitle) {
  const r0 = records[headerRecIdx];
  if (!r0 || r0.length < 16) return null;
  const r0v = new DataView(r0.buffer, r0.byteOffset, r0.byteLength);
  const compression = u16(r0v, 0);
  const textRecordCount = u16(r0v, 8);
  const encryption = u16(r0v, 12);
  if (encryption !== 0) {
    const err = new Error('DRM_PROTECTED');
    err.code = 'DRM';
    throw err;
  }
  let title = fallbackTitle;
  let author = '';
  let encoding = 65001;
  let extraFlags = 0;
  let huffIdx = 0;
  let huffCount = 0;

  if (r0.length >= 132 && readAscii(r0, 16, 4) === 'MOBI') {
    const mobiHeaderLen = u32(r0v, 20);
    encoding = u32(r0v, 28);
    const fullNameOff = u32(r0v, 84);
    const fullNameLen = u32(r0v, 88);
    if (fullNameOff > 0 && fullNameLen > 0 && fullNameOff + fullNameLen <= r0.length) {
      title = decodeText(r0.subarray(fullNameOff, fullNameOff + fullNameLen)).trim() || title;
    }
    if (r0.length >= 120) {
      huffIdx = u32(r0v, 112);
      huffCount = u32(r0v, 116);
    }
    const exthFlags = u32(r0v, 128);
    if (mobiHeaderLen >= 228 && r0.length >= 244) {
      extraFlags = u16(r0v, 242);
    }
    if ((exthFlags & 0x40) && 16 + mobiHeaderLen + 12 <= r0.length) {
      const exStart = 16 + mobiHeaderLen;
      if (readAscii(r0, exStart, 4) === 'EXTH') {
        const count = u32(r0v, exStart + 8);
        let p = exStart + 12;
        for (let i = 0; i < count && p + 8 <= r0.length; i++) {
          const type = u32(r0v, p);
          const len = u32(r0v, p + 4);
          if (len < 8 || p + len > r0.length) break;
          const val = decodeText(r0.subarray(p + 8, p + len)).trim();
          if (type === 100 && val && !author) author = val;
          if (type === 503 && val) title = val;
          p += len;
        }
      }
    }
  }

  let huffUnpack = null;
  if (compression === 17480) {
    huffUnpack = createHuffCdicDecoder(records, headerRecIdx + huffIdx, huffCount);
    if (!huffUnpack) return null;
  } else if (compression !== 1 && compression !== 2) {
    return null;
  }

  const chunks = [];
  const maxRec = Math.min(records.length - 1 - headerRecIdx, textRecordCount);
  for (let i = 1; i <= maxRec; i++) {
    let rec = records[headerRecIdx + i];
    if (!rec || !rec.length) continue;
    if (extraFlags) rec = trimTrailingEntries(rec, extraFlags);
    if (compression === 2) chunks.push(decompressPalmDoc(rec));
    else if (compression === 17480) chunks.push(huffUnpack(rec));
    else chunks.push(rec);
  }
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  if (!totalLen) return null;
  const merged = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) { merged.set(c, pos); pos += c.length; }

  let raw = '';
  if (encoding === 1252) {
    try { raw = new TextDecoder('windows-1252', { fatal: false }).decode(merged); }
    catch { raw = decodeText(merged); }
  } else if (encoding === 936) {
    try { raw = new TextDecoder('gb18030', { fatal: false }).decode(merged); }
    catch { raw = decodeText(merged); }
  } else {
    raw = decodeText(merged);
  }
  const cleanedRaw = raw.replace(/<mbp:pagebreak\s*\/?>/gi, '\n\n');
  const parsed = /<(?:html|body|p|div|br|h[1-6]|section|article|span)\b/i.test(cleanedRaw)
    ? htmlToPlain(cleanedRaw)
    : { title: '', author: '', text: cleanedRaw };
  const text = (parsed.text || '').trim();
  if (!text) return null;
  return {
    title: title || parsed.title || '',
    author: author || parsed.author || '',
    text
  };
}

export async function parseMobi(blob) {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (bytes.length < 86) throw new Error('Invalid MOBI/AZW3 file');
  const view = new DataView(buf);
  const ident = readAscii(bytes, 60, 8);
  if (ident !== 'BOOKMOBI' && ident !== 'TEXtREAd') {
    throw new Error('Unsupported ebook header (' + (ident || 'unknown') + ')');
  }
  const numRecords = u16(view, 76);
  if (numRecords < 2) throw new Error('Empty MOBI record table');
  const offsets = [];
  for (let i = 0; i < numRecords; i++) {
    offsets.push(u32(view, 78 + i * 8));
  }
  const records = [];
  for (let i = 0; i < numRecords; i++) {
    const s = offsets[i];
    const e = i + 1 < numRecords ? offsets[i + 1] : bytes.length;
    records.push(e > s && s < bytes.length ? bytes.subarray(s, Math.min(bytes.length, e)) : new Uint8Array(0));
  }

  const fallbackTitle = readAscii(bytes, 0, 32).replace(/_/g, ' ').trim();
  const headerIndices = [0];
  for (let i = 1; i < records.length - 1; i++) {
    if (records[i].length >= 8 && readAscii(records[i], 0, 8) === 'BOUNDARY') {
      headerIndices.push(i + 1);
    }
  }

  let best = null;
  let drmHit = null;
  for (const idx of headerIndices) {
    try {
      const candidate = decodeMobiSection(records, idx, fallbackTitle);
      if (candidate && (!best || candidate.text.length >= best.text.length)) {
        best = candidate;
      }
    } catch (e) {
      if (e?.code === 'DRM') drmHit = e;
    }
  }
  if (best) return best;
  if (drmHit) {
    const err = new Error('This Kindle book is DRM-encrypted and cannot be opened directly.');
    err.code = 'DRM';
    throw err;
  }
  throw new Error('Could not extract readable text from MOBI/AZW3');
}

export async function parseFb2(blob) {
  const raw = decodeText(await blob.arrayBuffer());
  const doc = new DOMParser().parseFromString(raw, 'application/xml');
  const root = doc.querySelector('parsererror') ? new DOMParser().parseFromString(raw, 'text/html') : doc;
  const title = (root.querySelector('book-title')?.textContent || '').trim();
  const firstName = (root.querySelector('author first-name')?.textContent || '').trim();
  const lastName = (root.querySelector('author last-name')?.textContent || '').trim();
  const author = [firstName, lastName].filter(Boolean).join(' ').trim();
  const lines = [];
  for (const el of root.querySelectorAll('body title, body subtitle, body p, body v')) {
    const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (el.tagName.toLowerCase() === 'title') lines.push('\n' + t + '\n');
    else lines.push(t);
  }
  const text = lines.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('Empty FB2 book');
  return { title, author, text };
}

export async function parseRtf(blob) {
  const raw = decodeText(await blob.arrayBuffer());
  const cleaned = raw
    .replace(/\\par[d]?\b/g, '\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, code) => {
      const n = Number(code);
      return String.fromCodePoint(n < 0 ? n + 65536 : n);
    })
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict)[\s\S]*?\}/g, '')
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) throw new Error('Empty RTF document');
  return { title: '', author: '', text: cleaned };
}

export async function parseDocx(blob) {
  if (!window.JSZip) throw new Error('JSZip unavailable');
  const zip = await window.JSZip.loadAsync(blob);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) throw new Error('DOCX missing word/document.xml');
  const doc = new DOMParser().parseFromString(docXml, 'application/xml');
  const paras = [...doc.getElementsByTagName('w:p')];
  const lines = [];
  for (const p of paras) {
    const texts = [...p.getElementsByTagName('w:t')].map(t => t.textContent || '').join('').trim();
    if (!texts) continue;
    const pStyle = p.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') || '';
    if (/^Heading[123]|标题/i.test(pStyle)) lines.push('\n' + texts + '\n');
    else lines.push(texts);
  }
  let title = '', author = '';
  const coreXml = await zip.file('docProps/core.xml')?.async('string');
  if (coreXml) {
    const cdoc = new DOMParser().parseFromString(coreXml, 'application/xml');
    title = cdoc.getElementsByTagName('dc:title')[0]?.textContent?.trim() || '';
    author = cdoc.getElementsByTagName('dc:creator')[0]?.textContent?.trim() || '';
  }
  const text = lines.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('Empty DOCX document');
  return { title, author, text };
}

export async function parseMarkdown(blob) {
  const raw = decodeText(await blob.arrayBuffer()).replace(/\r\n?/g, '\n');
  const h1 = raw.match(/^#\s+(.+)$/m);
  const title = h1 ? h1[1].trim() : '';
  const text = raw
    .replace(/^```[\s\S]*?^```/gm, m => m.replace(/^```.*\n?|\n?```$/g, ''))
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+(.+)$/gm, '\n$1\n')
    .replace(/^\s*[-*+]\s+/gm, '· ')
    .replace(/(\*\*|__|\*|_|~~|`)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) throw new Error('Empty Markdown file');
  return { title, author: '', text };
}

export async function extractEpubFallback(blob) {
  if (!window.JSZip) throw new Error('JSZip unavailable');
  const zip = await window.JSZip.loadAsync(blob);
  const containerXml = await zip.file('META-INF/container.xml')?.async('string');
  let opfPath = containerXml?.match(/full-path=["']([^"']+)["']/)?.[1] || '';
  if (!opfPath || !zip.file(opfPath)) {
    opfPath = Object.keys(zip.files).find(k => /\.opf$/i.test(k) && !zip.files[k].dir) || '';
  }
  let title = '', author = '';
  const orderedPaths = [];
  if (opfPath && zip.file(opfPath)) {
    const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const opfText = await zip.file(opfPath).async('string');
    const opfDoc = new DOMParser().parseFromString(opfText, 'application/xml');
    title = opfDoc.querySelector('title, dc\\:title')?.textContent?.trim() || '';
    author = opfDoc.querySelector('creator, dc\\:creator')?.textContent?.trim() || '';
    const manifest = new Map();
    opfDoc.querySelectorAll('manifest > item').forEach(it => {
      const id = it.getAttribute('id'), href = it.getAttribute('href');
      if (id && href) manifest.set(id, href);
    });
    opfDoc.querySelectorAll('spine > itemref').forEach(r => {
      const href = manifest.get(r.getAttribute('idref'));
      if (href) {
        let dec = href;
        try { dec = decodeURIComponent(href); } catch {}
        orderedPaths.push(opfDir + dec.split('#')[0]);
      }
    });
  }
  const lowerLookup = new Map();
  for (const k of Object.keys(zip.files)) {
    if (!zip.files[k].dir) lowerLookup.set(k.toLowerCase(), zip.files[k]);
  }
  const files = orderedPaths.length
    ? orderedPaths.map(p => zip.file(p) || lowerLookup.get(p.toLowerCase())).filter(Boolean)
    : Object.keys(zip.files).filter(k => /\.x?html?$/i.test(k) && !zip.files[k].dir).sort().map(k => zip.file(k));
  const sections = [];
  for (const f of files) {
    try {
      const raw = decodeText(await f.async('uint8array'));
      const parsed = htmlToPlain(raw);
      if (parsed.text && parsed.text.trim().length > 4) sections.push(parsed.text.trim());
    } catch {}
  }
  const text = sections.join('\n\n').trim();
  if (!text) throw new Error('Could not extract readable chapters from EPUB');
  return { title, author, text };
}

export async function parseSubtitle(blob) {
  const raw = decodeText(await blob.arrayBuffer()).replace(/\r\n?/g, '\n');
  const lines = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t || /^WEBVTT/i.test(t) || /^\d+$/.test(t) || /^\d{1,2}:\d{2}(?::\d{2})?[.,]\d+\s*-->/.test(t)) continue;
    const clean = t.replace(/^\[\d{1,2}:\d{2}(?:\.\d+)?\]\s*/, '').replace(/<[^>]+>/g, '').trim();
    if (clean) lines.push(clean);
  }
  const text = lines.join('\n\n').trim();
  if (!text) throw new Error('Empty subtitle file');
  return { title: '', author: '', text };
}

export async function fetchArticleUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('Invalid article URL');
  let html = '';
  const localBridge = typeof location !== 'undefined' && (location.search.includes('desktop=1') || location.port === '8787') ? `${location.origin}/v1` : '';
  if (localBridge) {
    try {
      const br = await fetch(`${localBridge}/fetch-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
      });
      const jd = await br.json().catch(() => null);
      if (br.ok && jd?.ok && jd.html) html = String(jd.html);
    } catch {}
  }
  if (!html) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 18000);
    let res;
    try {
      res = await fetch(url, { signal: ctrl.signal });
    } catch (e) {
      throw new Error(e?.name === 'AbortError' ? 'Request timed out' : 'Unable to fetch web article directly');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    html = await res.text();
  }
  const parsed = htmlToPlain(html);
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  if (!parsed.text || parsed.text.trim().length < 20) {
    throw new Error('No readable article body found at URL');
  }
  return {
    title: (parsed.title || host || 'Article').trim(),
    author: parsed.author || host,
    text: parsed.text.trim(),
    richHtml: ''
  };
}
