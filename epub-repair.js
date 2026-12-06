const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

const HTML_ENTITIES = {
  nbsp: '\u00A0', mdash: '\u2014', ndash: '\u2013', ldquo: '\u201C', rdquo: '\u201D',
  lsquo: '\u2018', rsquo: '\u2019', hellip: '\u2026', middot: '\u00B7', copy: '\u00A9',
  reg: '\u00AE', trade: '\u2122', bull: '\u2022', times: '\u00D7', divide: '\u00F7',
  deg: '\u00B0', emsp: '\u2003', ensp: '\u2002', thinsp: '\u2009', laquo: '\u00AB', raquo: '\u00BB'
};

function normalizeNamedEntities(str) {
  return String(str || '').replace(/&([a-zA-Z]{2,8});/g, (m, name) => {
    if (name === 'amp' || name === 'lt' || name === 'gt' || name === 'quot' || name === 'apos') return m;
    return HTML_ENTITIES[name] || HTML_ENTITIES[name.toLowerCase()] || m;
  });
}

function decodeBytes(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('gb18030').decode(b); }
}

function norm(p) {
  p = String(p || '').replace(/\\/g, '/').split('#')[0].split('?')[0];
  try { p = decodeURIComponent(p); } catch {}
  p = p.replace(/^\/+/, '');
  const parts = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function indexZip(zip) {
  const map = new Map();
  for (const path of Object.keys(zip.files)) {
    if (zip.files[path].dir) continue;
    map.set(norm(path).toLowerCase(), path);
  }
  return map;
}

function lookup(map, p) { return map.get(norm(p).toLowerCase()); }

function relative(fromDir, target) {
  const from = norm(fromDir).split('/').filter(Boolean);
  const to = norm(target).split('/').filter(Boolean);
  let i = 0;
  while (i < from.length && i < to.length && from[i] === to[i]) i++;
  return [...from.slice(i).map(() => '..'), ...to.slice(i)].join('/');
}

function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function attrEsc(s) { return esc(s).replace(/"/g, '&quot;'); }

function serialize(node) {
  if (node.nodeType === 3) return esc(node.nodeValue);
  if (node.nodeType !== 1) return '';
  const tag = node.tagName.toLowerCase();
  if (tag === 'parsererror' || tag === 'script' || tag === 'iframe' || tag === 'object') return '';
  let attrs = '';
  for (const a of [...node.attributes]) {
    if (a.name === 'xmlns' || a.name.startsWith('xmlns:')) continue;
    if (!/^[a-zA-Z_:][-a-zA-Z0-9_.:]*$/.test(a.name)) continue;
    attrs += ` ${a.name}="${attrEsc(a.value)}"`;
  }
  if (VOID.has(tag)) return `<${tag}${attrs}/>`;
  let inner = '';
  for (const child of node.childNodes) inner += serialize(child);
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

function htmlToXhtml(raw) {
  const doc = new DOMParser().parseFromString(String(raw), 'text/html');
  const body = [...(doc.body?.childNodes || [])].map(serialize).join('');
  const head = [...(doc.head?.querySelectorAll('style, link') || [])].map(serialize).join('');
  const title = esc(doc.title || '');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title>${head}</head><body>${body}</body></html>`;
}

function xmlOk(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xhtml+xml');
  return !doc.querySelector('parsererror');
}

function isDoc(path, media) {
  const m = (media || '').toLowerCase();
  if (/xhtml|html/.test(m)) return true;
  return /\.x?html?$/i.test(path);
}

function drmError() {
  const err = new Error('This EPUB is protected by DRM and cannot be decrypted locally.');
  err.code = 'DRM';
  return err;
}

async function assertReadable(zip, map) {
  const encPath = lookup(map, 'META-INF/encryption.xml');
  if (!encPath) return;
  const xml = decodeBytes(await zip.file(encPath).async('uint8array'));
  if (/idpf\.org\/2008\/embedding|adobe\.com\/pdf\/enc/i.test(xml) && !/\.x?html?["']/i.test(xml)) return;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const uris = [...doc.getElementsByTagName('*')].filter(el => el.localName === 'CipherReference').map(el => el.getAttribute('URI') || '');
  let checkedChapters = 0;
  let unreadableChapters = 0;
  for (const uri of uris) {
    const p = lookup(map, norm(uri));
    if (!p || /\.(otf|ttf|woff2?|css|png|jpe?g|gif|webp|mp3|mp4)$/i.test(p)) continue;
    if (!/\.x?html?$/i.test(p)) continue;
    checkedChapters++;
    const bytes = await zip.file(p).async('uint8array');
    const head = decodeBytes(bytes.subarray(0, 320)).replace(/^\uFEFF/, '').trim();
    if (!head.startsWith('<')) unreadableChapters++;
  }
  if (checkedChapters > 0 && unreadableChapters === checkedChapters) throw drmError();
}

export async function repairEpub(buf) {
  const JSZipLib = globalThis.JSZip;
  if (!JSZipLib) return buf;
  const zip = await JSZipLib.loadAsync(buf);
  const map = indexZip(zip);
  await assertReadable(zip, map);
  let opfPath = '';
  const containerPath = lookup(map, 'META-INF/container.xml');
  if (containerPath) {
    const containerOriginal = decodeBytes(await zip.file(containerPath).async('uint8array'));
    const container = containerOriginal.replace(/\\/g, '/');
    const found = container.match(/full-path\s*=\s*["']([^"']+)["']/i);
    if (found) opfPath = lookup(map, norm(found[1])) || '';
  }
  if (!opfPath) {
    for (const path of Object.keys(zip.files)) {
      if (!zip.files[path].dir && /\.opf$/i.test(path)) { opfPath = path; break; }
    }
  }
  if (!opfPath) {
    const err = new Error('Invalid EPUB package structure.');
    err.code = 'BAD_EPUB';
    throw err;
  }
  const canonicalContainer = `<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="${attrEsc(opfPath)}" media-type="application/oebps-package+xml"/></rootfiles></container>`;
  let dirty = false;
  if (!containerPath || containerPath !== 'META-INF/container.xml') {
    zip.file('META-INF/container.xml', canonicalContainer);
    dirty = true;
  }
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const opfText = normalizeNamedEntities(decodeBytes(await zip.file(opfPath).async('uint8array')));
  const opfDoc = new DOMParser().parseFromString(opfText, 'application/xml');
  if (opfDoc.querySelector('parsererror')) return buf;
  let opfDirty = false;
  const renamedFull = new Map();
  const docPaths = [];
  const items = [...opfDoc.getElementsByTagName('*')].filter(el => el.localName === 'item' && el.getAttribute('href'));
  for (const item of items) {
    const rawHref = item.getAttribute('href');
    const href = rawHref.split('#')[0];
    const hash = rawHref.includes('#') ? rawHref.slice(rawHref.indexOf('#')) : '';
    const joined = norm(opfDir + href);
    const actual = lookup(map, joined);
    if (!actual) continue;
    const media = item.getAttribute('media-type') || '';
    const docFlag = isDoc(actual, media);
    let targetPath = actual;
    if (docFlag && !/\.x?html?$/i.test(actual)) {
      let cand = `${actual}.xhtml`;
      let n = 1;
      while (zip.files[cand] && cand !== actual) { cand = `${actual}_${n++}.xhtml`; }
      targetPath = cand;
      renamedFull.set(norm(actual).toLowerCase(), norm(targetPath));
      map.set(norm(targetPath).toLowerCase(), targetPath);
      opfDirty = true;
      dirty = true;
    }
    const rel = relative(opfDir, targetPath);
    if (rel !== href) {
      item.setAttribute('href', rel + hash);
      opfDirty = true;
    }
    if (!docFlag) continue;
    const bytes = await zip.file(actual).async('uint8array');
    const text = normalizeNamedEntities(decodeBytes(bytes));
    let out = text;
    if (!xmlOk(text)) out = htmlToXhtml(text);
    else if (!/encoding\s*=\s*["']utf-8["']/i.test(text.slice(0, 200))) out = text.replace(/encoding\s*=\s*["'][^"']+["']/i, 'encoding="UTF-8"');
    const utf8 = new TextEncoder().encode(out);
    const same = utf8.length === bytes.length && utf8.every((b, i) => b === bytes[i]);
    if (targetPath !== actual) {
      zip.file(targetPath, out);
      zip.remove(actual);
      dirty = true;
    } else if (!same) {
      zip.file(actual, out);
      dirty = true;
    }
    docPaths.push(targetPath);
  }
  if (renamedFull.size > 0) {
    const rewriteRefs = (text, filePath) => {
      const baseDir = filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/') + 1) : '';
      return text.replace(/\b(href|src)\s*=\s*(["'])([^"']+)\2/gi, (m, attr, q, val) => {
        if (/^(?:https?:|mailto:|tel:|data:|javascript:|#)/i.test(val.trim())) return m;
        const hashIdx = val.indexOf('#');
        const rawPart = hashIdx >= 0 ? val.slice(0, hashIdx) : val;
        const frag = hashIdx >= 0 ? val.slice(hashIdx) : '';
        const resolved = norm(baseDir + rawPart).toLowerCase();
        const nextFull = renamedFull.get(resolved);
        if (!nextFull) return m;
        return `${attr}=${q}${relative(baseDir, nextFull)}${frag}${q}`;
      });
    };
    for (const p of Object.keys(zip.files)) {
      if (zip.files[p].dir) continue;
      if (/\.ncx$/i.test(p) || docPaths.includes(p)) {
        const orig = decodeBytes(await zip.file(p).async('uint8array'));
        const updated = rewriteRefs(orig, p);
        if (updated !== orig) {
          zip.file(p, updated);
          dirty = true;
        }
      }
    }
  }
  if (opfDirty) {
    dirty = true;
    zip.file('META-INF/container.xml', canonicalContainer);
    const xml = new XMLSerializer().serializeToString(opfDoc);
    zip.file(opfPath, xml.startsWith('<?xml') ? xml : `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`);
  }
  if (!dirty) return buf;
  if (zip.file('mimetype')) zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}
