import { settings, epubCss, FONTS, fontStack } from './settings.js';
import { repairEpub } from './epub-repair.js';

function cleanWs(s) { return (s || '').replace(/\s+/g, ' ').trim(); }

export function htmlToPlain(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const title = cleanWs(doc.querySelector('title')?.textContent) || cleanWs(doc.querySelector('h1')?.textContent);
  const author = cleanWs(doc.querySelector('meta[name="author" i]')?.getAttribute('content'))
    || cleanWs(doc.querySelector('meta[name="creator" i]')?.getAttribute('content'))
    || cleanWs(doc.querySelector('meta[name="dc.creator" i]')?.getAttribute('content'));
  doc.querySelectorAll('script,style,noscript,iframe,object,embed,template,svg,link,meta').forEach(n => n.remove());
  doc.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  const root = doc.body || doc.documentElement;
  const lines = [];
  const push = (el) => {
    const t = cleanWs(el.innerText || el.textContent);
    if (t) lines.push(t);
  };
  for (const el of root.querySelectorAll('h1,h2,h3,h4,h5,p,li,blockquote,pre,figcaption')) {
    if (!/^H[1-5]$/.test(el.tagName) && el.tagName !== 'LI' && el.querySelector('p,li,blockquote,pre,h1,h2,h3,h4,h5')) continue;
    push(el);
  }
  if (!lines.length) {
    for (const el of root.querySelectorAll('div,section,article')) {
      if (el.querySelector('div,section,article,p,h1,h2,h3')) continue;
      push(el);
    }
  }
  if (!lines.length) {
    const raw = (root.innerText || root.textContent || '').replace(/\r\n?/g, '\n');
    for (const line of raw.split(/\n+/)) {
      const t = cleanWs(line);
      if (t) lines.push(t);
    }
  }
  return { title: title || '', author: author || '', text: lines.join('\n') };
}

export function normalizeQuote(text) {
  return String(text || '').replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n').replace(/[ \t\u3000]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t\u3000]{2,}/g, ' ').trim();
}

function paintDomHighlights(root, marks) {
  if (!root) return;
  const doc = root.ownerDocument || document;
  root.querySelectorAll('mark.rr-mark-el').forEach(mk => {
    const parent = mk.parentNode;
    if (!parent) return;
    while (mk.firstChild) parent.insertBefore(mk.firstChild, mk);
    parent.removeChild(mk);
  });
  try { root.normalize(); } catch {}
  const active = (marks || []).filter(m => m && m.kind !== 'copy' && m.text);
  if (!active.length) return;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let raw = '';
  while (walker.nextNode()) {
    const n = walker.currentNode;
    const p = n.parentElement;
    if (p && /^(SCRIPT|STYLE|NOSCRIPT|RT|RP)$/i.test(p.tagName)) continue;
    if (!n.nodeValue) continue;
    nodes.push({ node: n, start: raw.length, end: raw.length + n.nodeValue.length });
    raw += n.nodeValue;
  }
  if (!raw) return;

  const map = [];
  let norm = '';
  for (let i = 0; i < raw.length; i++) {
    if (/[\s\u00a0\u200b\u3000]/.test(raw[i])) continue;
    map.push(i);
    norm += raw[i];
  }
  if (!norm) return;

  const spans = [];
  for (const m of active) {
    const q = String(m.text).replace(/[\s\u00a0\u200b\u3000]+/g, '');
    if (!q) continue;
    const cls = m.kind === 'excerpt' ? 'rr-ex' : m.kind === 'annotation' ? 'rr-an' : 'rr-hl';
    const at = norm.indexOf(q);
    if (at >= 0) {
      spans.push([map[at], map[at + q.length - 1] + 1, cls, m.id || '']);
      continue;
    }
    const segs = String(m.text).split(/\n+/).map(s => s.replace(/[\s\u00a0\u200b\u3000]+/g, '')).filter(s => s.length >= 2);
    for (const seg of segs) {
      const idx = norm.indexOf(seg);
      if (idx >= 0) spans.push([map[idx], map[idx + seg.length - 1] + 1, cls, m.id || '']);
    }
  }
  if (!spans.length) return;

  const nodeOps = new Map();
  for (const [a, b, cls, id] of spans) {
    for (const info of nodes) {
      if (info.end <= a || info.start >= b) continue;
      const lo = Math.max(0, a - info.start);
      const hi = Math.min(info.node.nodeValue.length, b - info.start);
      if (hi <= lo) continue;
      if (!nodeOps.has(info.node)) nodeOps.set(info.node, []);
      nodeOps.get(info.node).push([lo, hi, cls, id]);
    }
  }
  for (const [textNode, list] of nodeOps) {
    list.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
    const merged = [];
    for (const r of list) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([...r]);
    }
    const parent = textNode.parentNode;
    if (!parent) continue;
    const val = textNode.nodeValue;
    const frag = doc.createDocumentFragment();
    let pos = 0;
    for (const [lo, hi, cls, id] of merged) {
      if (lo > pos) frag.appendChild(doc.createTextNode(val.slice(pos, lo)));
      const mk = doc.createElement('mark');
      mk.className = 'rr-mark-el ' + cls;
      if (id) mk.dataset.hid = id;
      mk.textContent = val.slice(lo, hi);
      frag.appendChild(mk);
      pos = hi;
    }
    if (pos < val.length) frag.appendChild(doc.createTextNode(val.slice(pos)));
    parent.replaceChild(frag, textNode);
  }
}

function textInView(rendition, viewEl) {
  const box = viewEl.getBoundingClientRect();
  const parts = [];
  const seen = new Set();
  let contents = [];
  try { contents = rendition.getContents(); } catch { return ''; }
  for (const c of contents) {
    const doc = c.document;
    if (!doc?.body) continue;
    const frame = doc.defaultView?.frameElement?.getBoundingClientRect() || { left: 0, top: 0 };
    const nodes = doc.querySelectorAll('p, h1, h2, h3, h4, li, blockquote');
    for (const el of nodes) {
      if (el.querySelector('p, h1, h2, h3, li, blockquote')) continue;
      const r = el.getBoundingClientRect();
      const left = r.left + frame.left, right = r.right + frame.left, top = r.top + frame.top, bottom = r.bottom + frame.top;
      const overlap = Math.min(right, box.right) - Math.max(left, box.left);
      if (overlap < 24 || bottom < box.top + 2 || top > box.bottom - 2) continue;
      const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t && !seen.has(t)) { seen.add(t); parts.push(t); }
    }
  }
  return parts.join('\n');
}

function flatToc(items, depth = 0, out = []) {
  for (const it of items || []) { out.push({ label: (it.label || '').trim(), target: it.href, depth }); flatToc(it.subitems, depth + 1, out); }
  return out;
}

export class EpubEngine {
  constructor(el, rec, onRelocate) { this.el = el; this.rec = rec; this.onRelocate = onRelocate; this.loc = null; this.highlights = []; this.selecting = false; this._hlCfis = []; }
  async open(blob) {
    let data = await blob.arrayBuffer();
    try { data = await repairEpub(data); }
    catch (e) {
      if (e.code === 'DRM') throw new Error('这本 EPUB 有数字版权保护（DRM），无法在这里打开。');
      if (e.code === 'BAD_EPUB') throw e;
    }
    this.book = ePub(data);
    this.flowMode = settings.flow === 'scrolled' ? 'scrolled' : 'paginated';
    this.writingMode = settings.writing === 'vertical-rl' ? 'vertical-rl' : 'horizontal';
    this.horiz = !!settings.horiz && this.writingMode !== 'vertical-rl';
    this.book.opened.then(() => {
      this.origDir = this.book.package?.metadata?.direction;
      const md = this.book.package?.metadata || {};
      this.cjk = /^(zh|ja|ko)/i.test(md.language || '') || /[\u3040-\u9fff]/.test(md.title || this.rec.title || '');
      if (this.writingMode === 'vertical-rl' && this.book.package?.metadata) this.book.package.metadata.direction = 'rtl';
      else if (this.horiz && this.book.package?.metadata) this.book.package.metadata.direction = 'ltr';
    });
    if (this.horiz) this.book.spine.hooks.content.register(doc => {
      const st = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
      st.textContent = 'html,body,body *{writing-mode:horizontal-tb !important;-webkit-writing-mode:horizontal-tb !important;-epub-writing-mode:horizontal-tb !important;direction:ltr !important}';
      (doc.querySelector('head') || doc.documentElement).appendChild(st);
    });
    if (this.el.clientWidth < 60) {
      await new Promise(r => requestAnimationFrame(r));
    }
    const epubFlow = (this.flowMode === 'scrolled' && this.writingMode !== 'vertical-rl') ? 'scrolled-doc' : 'paginated';
    this.rendition = this.book.renderTo(this.el, { width: '100%', height: '100%', flow: epubFlow, spread: 'none', allowScriptedContent: false, minSpreadWidth: 99999 });
    this.rendition.hooks.content.register(c => this.inject(c));
    this.rendition.on('relocated', loc => {
      if (this.dead) return;
      this.loc = loc;
      this._padPaginatedView();
      this._snapPaginatedScroll();
      this.syncHighlights();
      this.onRelocate(this.current());
    });
    await this.book.ready;
    await this.book.loaded.navigation.catch(() => null);
    const saved = this.rec.locations;
    if (saved) { try { this.book.locations.load(saved); } catch {} }
    const p = this.rec.pending;
    if (p?.startHref) {
      const cfi = await this.cfiAtFraction(p.startHref, p.chapterFraction || 0).catch(() => null);
      if (cfi) { await this.rendition.display(cfi).catch(() => this.rendition.display(p.startHref)); await this.settle(cfi); }
      else await this.rendition.display(p.startHref).catch(() => this.rendition.display());
    } else if (this.rec.pos?.cfi) {
      await this.rendition.display(this.rec.pos.cfi).catch(() => this.rendition.display());
      await this.settle(this.rec.pos.cfi);
    } else if (p?.progress) {
      await this.ensureLocations();
      await this.rendition.display(this.book.locations.cfiFromPercentage(p.progress));
    } else await this.rendition.display();
    const doc = this.rendition.getContents?.()[0]?.document;
    if (doc?.querySelector?.('parsererror')) throw new Error('这本 EPUB 的章节格式无法阅读。');
    if (!this.el.querySelector('iframe')) throw new Error('这本 EPUB 找不到可显示的章节。');
    try { this.vertical = this.horiz || this.origDir === 'rtl' || this.rendition.getContents().some(c => c.writingMode().startsWith('vertical')); } catch {}
    this._padPaginatedView();
    this._snapPaginatedScroll();
    this._bindScrolledChapterChain();
    if (!saved) this.locationsPromise = this.ensureLocations();
  }
  _pageStep() {
    const sc = this.el?.querySelector?.('.epub-container');
    const delta = Number(this.rendition?.manager?.layout?.delta) || 0;
    const cw = sc?.clientWidth || 0;
    return delta >= 60 ? delta : cw;
  }
  _padPaginatedView() {
    if (this.dead || this.flowMode !== 'paginated' || this.writingMode === 'vertical-rl') return;
    const sc = this.el?.querySelector?.('.epub-container');
    const step = this._pageStep();
    if (!sc || step < 60) return;
    const views = sc.querySelectorAll('.epub-view');
    for (const v of views) {
      const iframe = v.querySelector('iframe');
      const rawW = Math.max(v.offsetWidth || 0, iframe?.offsetWidth || 0, step);
      const aligned = Math.max(step, Math.ceil((rawW - 2) / step) * step);
      if (Math.abs(aligned - (v.offsetWidth || 0)) >= 2) {
        v.style.width = aligned + 'px';
        if (iframe) iframe.style.width = aligned + 'px';
      }
    }
  }
  _snapPaginatedScroll() {
    if (this.dead || this.flowMode !== 'paginated' || this.writingMode === 'vertical-rl') return;
    const sc = this.el?.querySelector?.('.epub-container');
    const step = this._pageStep();
    if (!sc || step < 60) return;
    this._bindPaginatedScrollLock(sc);
    const maxLeft = Math.max(0, sc.scrollWidth - sc.clientWidth);
    const curLeft = Math.max(0, Math.min(maxLeft, sc.scrollLeft));
    const rem = ((curLeft % step) + step) % step;
    const snapped = (rem > 1 && step - rem > 1)
      ? Math.max(0, Math.min(maxLeft, Math.round(curLeft / step) * step))
      : curLeft;
    this._lockedScrollLeft = snapped;
    if (Math.abs(sc.scrollLeft - snapped) > 0.5) sc.scrollLeft = snapped;
  }
  _bindPaginatedScrollLock(sc) {
    if (!sc || sc.__rrPageLock) return;
    sc.__rrPageLock = true;
    sc.addEventListener('scroll', () => {
      if (this.dead || this.flowMode !== 'paginated' || this.writingMode === 'vertical-rl') return;
      if (this._navDepth > 0 || this._lockedScrollLeft == null) return;
      if (Math.abs(sc.scrollLeft - this._lockedScrollLeft) > 1) {
        sc.scrollLeft = this._lockedScrollLeft;
      }
      if (sc.scrollTop !== 0) sc.scrollTop = 0;
    }, { passive: true });
  }
  async _withNav(fn) {
    this._navDepth = (this._navDepth || 0) + 1;
    try { return await fn(); }
    finally {
      const sc = this.el?.querySelector?.('.epub-container');
      if (sc && this.flowMode === 'paginated' && this.writingMode !== 'vertical-rl') {
        this._lockedScrollLeft = sc.scrollLeft;
      }
      setTimeout(() => { this._navDepth = Math.max(0, (this._navDepth || 1) - 1); }, 45);
    }
  }
  _curSpineIndex() {
    if (this.loc?.start?.index != null) return this.loc.start.index;
    const href = this.loc?.start?.href;
    if (href && this.book?.spine) {
      const sec = this.book.spine.get(href);
      if (sec) return sec.index;
    }
    try {
      const v = this.rendition?.manager?.views?.first?.();
      if (v?.section?.index != null) return v.section.index;
    } catch {}
    return 0;
  }
  captureSwitchAnchor() {
    const sc = this.el?.querySelector?.('.epub-container');
    const idx = this._curSpineIndex();
    const sec = this.book?.spine?.get?.(idx);
    const startHref = sec?.href || this.loc?.start?.href || '';
    if (!startHref || !sc) return null;
    if (this.flowMode === 'scrolled' && this.writingMode !== 'vertical-rl') {
      const maxTop = Math.max(0, sc.scrollHeight - sc.clientHeight);
      const chapterFraction = maxTop > 4 ? Math.max(0, Math.min(0.995, sc.scrollTop / maxTop)) : 0;
      return { startHref, chapterFraction };
    }
    const step = this._pageStep();
    if (step >= 60 && sc.scrollWidth > step) {
      const totalPages = Math.max(1, Math.round(sc.scrollWidth / step));
      const curPage = Math.max(0, Math.min(totalPages - 1, Math.round(sc.scrollLeft / step)));
      const chapterFraction = totalPages > 1 ? curPage / totalPages : 0;
      return { startHref, chapterFraction };
    }
    return { startHref, chapterFraction: 0 };
  }
  async _advanceSpineSection(dir) {
    if (this.dead || !this.book?.spine) return false;
    const items = this.book.spine.items || [];
    if (!items.length) return false;
    const curIdx = this._curSpineIndex();
    let idx = curIdx + (dir > 0 ? 1 : -1);
    while (idx >= 0 && idx < items.length) {
      const sec = this.book.spine.get(idx);
      if (sec && sec.linear !== 'no' && sec.href) {
        return this._withNav(async () => {
          await this.rendition.display(sec.href);
          this.expandViews();
          this._padPaginatedView();
          const sc = this.el?.querySelector?.('.epub-container');
          if (sc) {
            if (this.flowMode === 'scrolled' && this.writingMode !== 'vertical-rl') {
              sc.scrollTop = dir < 0 ? Math.max(0, sc.scrollHeight - sc.clientHeight) : 0;
            } else {
              const step = this._pageStep();
              if (dir < 0 && step >= 60 && sc.scrollWidth > step) {
                const lastPage = Math.max(0, Math.round(sc.scrollWidth / step) - 1);
                sc.scrollLeft = lastPage * step;
                try { this.rendition.manager?.update?.(); } catch {}
              } else {
                sc.scrollLeft = 0;
              }
            }
          }
          this._snapPaginatedScroll();
          this.onRelocate(this.current());
          return true;
        });
      }
      idx += dir > 0 ? 1 : -1;
    }
    return false;
  }
  _tryStepScrolledChapter(dir) {
    if (this._steppingCh || this.dead) return;
    this._steppingCh = true;
    this._advanceSpineSection(dir).finally(() => {
      setTimeout(() => { this._steppingCh = false; }, 260);
    });
  }
  _bindScrolledSurface(surface) {
    if (!surface || surface.__rrChain) return;
    surface.__rrChain = true;
    surface.addEventListener('wheel', e => {
      if (this.flowMode !== 'scrolled' || this.writingMode === 'vertical-rl') return;
      if (Math.abs(e.deltaY) < 14) return;
      const sc = this.el?.querySelector?.('.epub-container');
      if (!sc) return;
      if (e.deltaY > 0 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 8) {
        e.preventDefault();
        this._tryStepScrolledChapter(1);
      } else if (e.deltaY < 0 && sc.scrollTop <= 4) {
        e.preventDefault();
        this._tryStepScrolledChapter(-1);
      }
    }, { passive: false });
    let touchStartY = 0;
    surface.addEventListener('touchstart', e => { touchStartY = e.touches?.[0]?.clientY || 0; }, { passive: true });
    surface.addEventListener('touchend', e => {
      if (this.flowMode !== 'scrolled' || this.writingMode === 'vertical-rl') return;
      const sc = this.el?.querySelector?.('.epub-container');
      if (!sc) return;
      const endY = e.changedTouches?.[0]?.clientY || touchStartY;
      const dy = touchStartY - endY;
      if (dy > 40 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 8) this._tryStepScrolledChapter(1);
      else if (dy < -40 && sc.scrollTop <= 4) this._tryStepScrolledChapter(-1);
    }, { passive: true });
  }
  _bindScrolledChapterChain() {
    if (this.flowMode !== 'scrolled' || this.writingMode === 'vertical-rl') return;
    const sc = this.el?.querySelector?.('.epub-container');
    if (sc) this._bindScrolledSurface(sc);
  }
  async cfiAtFraction(href, frac) {
    const sec = this.book.spine.get(href); if (!sec) return null;
    const root = await sec.load(this.book.load.bind(this.book)); const doc = root?.ownerDocument || root;
    try {
      const body = doc.body || doc.documentElement;
      const w = doc.createTreeWalker(body, 4); const nodes = []; let total = 0, n;
      while ((n = w.nextNode())) { const L = n.nodeValue.trim().length; if (L) { nodes.push([n, L]); total += L; } }
      if (!total) return sec.cfiBase ? `epubcfi(${sec.cfiBase}!/4)` : null;
      let want = Math.max(0, Math.min(total - 1, Math.floor(frac * total)));
      for (const [node, L] of nodes) {
        if (want < L) { const r = doc.createRange(); const lead = node.nodeValue.length - node.nodeValue.trimStart().length; r.setStart(node, Math.min(node.nodeValue.length, lead + want)); r.collapse(true); return new ePub.CFI(r, sec.cfiBase).toString(); }
        want -= L;
      }
    } finally { try { sec.unload(); } catch {} }
    return null;
  }
  inPage(cfi) {
    try { const C = new ePub.CFI(); const l = this.loc; return C.compare(l.start.cfi, cfi) <= 0 && C.compare(cfi, l.end.cfi) <= 0; } catch { return true; }
  }
  async settle(target) {
    target = target || this.loc?.start?.cfi; if (!target || !String(target).startsWith('epubcfi')) return;
    const docs = this.rendition.getContents().map(c => c.document);
    await Promise.race([Promise.all(docs.map(d => d.fonts?.ready)), new Promise(r => setTimeout(r, 4000))]);
    this.expandViews();
    for (let i = 0; i < 2; i++) {
      const moved = new Promise(r => { this.rendition.once('relocated', r); setTimeout(r, 3000); });
      await this.rendition.display(target); await moved;
      if (this.inPage(target)) break;
    }
  }
  expandViews() { try { for (const v of this.rendition.manager.views.all()) v.expand(); } catch {} }
  inject(contents) {
    const doc = contents.document;
    doc.fonts?.ready.then(() => this.expandViews());
    doc.fonts?.addEventListener?.('loadingdone', () => this.expandViews());
    if (settings.font !== 'original') {
      doc.querySelectorAll('[style*="font-family"], [style*="FONT-FAMILY"]').forEach(el => {
        if (el.dataset.rrOrigFont === undefined) el.dataset.rrOrigFont = el.style.getPropertyValue('font-family') || '';
        el.style.removeProperty('font-family');
      });
      doc.querySelectorAll('font[face]').forEach(el => {
        if (el.dataset.rrOrigFace === undefined) el.dataset.rrOrigFace = el.getAttribute('face') || '';
        el.removeAttribute('face');
      });
    } else {
      doc.querySelectorAll('[data-rr-orig-font]').forEach(el => {
        if (el.dataset.rrOrigFont) el.style.setProperty('font-family', el.dataset.rrOrigFont);
      });
      doc.querySelectorAll('[data-rr-orig-face]').forEach(el => {
        if (el.dataset.rrOrigFace) el.setAttribute('face', el.dataset.rrOrigFace);
      });
    }
    let s = doc.getElementById('rr-style');
    if (!s) { s = doc.createElement('style'); s.id = 'rr-style'; }
    (doc.head || doc.documentElement).appendChild(s);
    s.textContent = epubCss(this.cjk) + '::selection{background:rgba(74,107,93,.28)}';
    doc.documentElement.style.setProperty('--rr-margin', Math.min(settings.margin || 10, 14) + 'px');
    this.bindSelect(contents);
    paintDomHighlights(doc.body, this.highlights);
  }
  bindSelect(contents) {
    const doc = contents.document;
    if (!doc || doc.__rrSel) return;
    doc.__rrSel = true;
    const report = () => { if (this.selecting) this.onSelectionChange?.(); };
    this._bindScrolledSurface(doc);
    doc.addEventListener('selectionchange', report);
    doc.addEventListener('mouseup', report);
    doc.addEventListener('touchend', report);
    doc.addEventListener('keydown', e => {
      if (this.selecting || e.target?.matches?.('input, textarea, select')) return;
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); this.onIframeTurn?.(this.isRtl() ? -1 : 1); }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); this.onIframeTurn?.(this.isRtl() ? 1 : -1); }
      else if (e.key === 'Escape') { e.preventDefault(); this.onIframeEscape?.(); }
    });
    doc.addEventListener('click', e => {
      if (this.selecting && e.target.closest?.('a')) e.preventDefault();
    }, true);
    let tx = 0, ty = 0, tt = 0, moved = false, hadSelDown = false, pType = 'mouse', lastTouchSwipeAt = 0;
    const hasDocSel = () => {
      const sel = doc.defaultView?.getSelection?.();
      return !!(sel && !sel.isCollapsed && String(sel.toString() || '').trim());
    };
    let tsx = 0, tsy = 0, tlx = 0, tly = 0, tst = 0, tMulti = false, tHadSel = false;
    doc.addEventListener('touchstart', e => {
      if (e.touches.length > 1) { tMulti = true; return; }
      const t = e.touches[0];
      if (!t) return;
      tsx = tlx = t.clientX;
      tsy = tly = t.clientY;
      tst = Date.now();
      tMulti = false;
      tHadSel = hasDocSel();
    }, { passive: true });
    doc.addEventListener('touchmove', e => {
      if (e.touches.length > 1) { tMulti = true; return; }
      const t = e.touches[0];
      if (!t) return;
      tlx = t.clientX;
      tly = t.clientY;
    }, { passive: true });
    doc.addEventListener('touchend', e => {
      if (tMulti || this.selecting || tHadSel || hasDocSel()) return;
      const t = e.changedTouches?.[0];
      const ex = t ? t.clientX : tlx;
      const ey = t ? t.clientY : tly;
      const dx = ex - tsx;
      const dy = ey - tsy;
      const dt = Date.now() - tst;
      if (dt < 700 && tsx <= 32 && dx >= 38 && dx > Math.abs(dy) * 1.25) {
        lastTouchSwipeAt = Date.now();
        this.onIframeToc?.();
        return;
      }
      if (dt < 700 && tsy <= 140 && dy >= 50 && dy > Math.abs(dx) * 1.35 && settings.flow !== 'scrolled') {
        lastTouchSwipeAt = Date.now();
        this.onIframeToc?.();
        return;
      }
      if (settings.flow !== 'scrolled' && dt < 700 && Math.abs(dx) >= 34 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        lastTouchSwipeAt = Date.now();
        this.onIframeTurn?.(this.isRtl() ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1));
        return;
      }
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && dt < 280) {
        if (e.target?.closest?.('a, button, input, video, audio')) return;
        lastTouchSwipeAt = Date.now();
        const frame = doc.defaultView?.frameElement;
        const rect = frame?.getBoundingClientRect?.() || { left: 0, top: 0 };
        this.onIframeTap?.(rect.left + ex, rect.top + ey);
      }
    }, { passive: true });
    doc.addEventListener('touchcancel', () => { tMulti = true; }, { passive: true });
    doc.addEventListener('pointerdown', e => {
      if (e.button != null && e.button !== 0) return;
      tx = e.clientX; ty = e.clientY; tt = Date.now(); moved = false;
      pType = e.pointerType || 'mouse';
      hadSelDown = hasDocSel();
    }, { passive: true });
    doc.addEventListener('pointermove', e => {
      if (Math.abs(e.clientX - tx) > 8 || Math.abs(e.clientY - ty) > 8) moved = true;
    }, { passive: true });
    doc.addEventListener('pointerup', e => {
      if (this.selecting || (Date.now() - lastTouchSwipeAt < 380)) return;
      if (hadSelDown || hasDocSel()) return;
      const dt = Date.now() - tt;
      if (moved) {
        const dx = e.clientX - tx;
        const dy = e.clientY - ty;
        if (pType !== 'mouse' && dt < 700 && tx <= 32 && dx >= 38 && dx > Math.abs(dy) * 1.25) {
          this.onIframeToc?.();
          return;
        }
        if (pType !== 'mouse' && settings.flow !== 'scrolled' && dt < 700 && Math.abs(dx) >= 34 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          this.onIframeTurn?.(this.isRtl() ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1));
        }
        return;
      }
      if (dt > 280) return;
      if (e.target?.closest?.('a, button, input, video, audio')) return;
      const frame = doc.defaultView?.frameElement;
      const rect = frame?.getBoundingClientRect?.() || { left: 0, top: 0 };
      this.onIframeTap?.(rect.left + e.clientX, rect.top + e.clientY);
    }, { passive: true });
    let iframeWheelAt = 0;
    doc.addEventListener('wheel', e => {
      if (e.ctrlKey || settings.flow === 'scrolled' || this.selecting) return;
      const sel = doc.defaultView?.getSelection?.();
      if (sel && !sel.isCollapsed && String(sel.toString() || '').trim()) return;
      if (Math.abs(e.deltaY) < 18) return;
      const now = Date.now();
      if (now - iframeWheelAt < 260) return;
      iframeWheelAt = now;
      this.onIframeTurn?.(e.deltaY > 0 ? 1 : -1);
    }, { passive: true });
  }
  setSelectMode(on) { this.selecting = !!on; if (!on) this.clearSelection(); }
  selectAt(x, y) {
    let contents = [];
    try { contents = this.rendition.getContents(); } catch { return false; }
    for (const c of contents) {
      const frame = c.document?.defaultView?.frameElement;
      if (!frame) continue;
      const rect = frame.getBoundingClientRect();
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
      const el = c.document.elementFromPoint(x - rect.left, y - rect.top);
      if (!el) return false;
      let block = el.closest?.('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, dd');
      if (!block) block = el.nodeType === 1 ? el : el.parentElement;
      if (!block || block === c.document.body || block === c.document.documentElement) return false;
      const text = (block.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) return false;
      if (text.length > 500) {
        const leaf = el.closest?.('span, a, em, strong, b, i') || el;
        if ((leaf.textContent || '').trim().length > 500 || !(leaf.textContent || '').trim()) return false;
        block = leaf;
      }
      const range = c.document.createRange();
      range.selectNodeContents(block);
      const sel = c.window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    }
    return false;
  }
  getSelection() {
    let contents = [];
    try { contents = this.rendition.getContents(); } catch { return null; }
    for (const c of contents) {
      const sel = c.window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) continue;
      const text = normalizeQuote(sel.toString());
      if (!text) continue;
      let cfiRange = null;
      try {
        const range = sel.getRangeAt(0).cloneRange();
        const doc = c.document;
        if (range.startContainer.nodeType !== 3) {
          const w = doc.createTreeWalker(range.startContainer, NodeFilter.SHOW_TEXT);
          const first = w.nextNode();
          if (first) range.setStart(first, 0);
        }
        if (range.endContainer.nodeType !== 3) {
          const w = doc.createTreeWalker(range.endContainer, NodeFilter.SHOW_TEXT);
          let last = null, n;
          while ((n = w.nextNode())) last = n;
          if (last) range.setEnd(last, last.nodeValue.length);
        }
        cfiRange = c.cfiFromRange(range);
      } catch {}
      return { text, pos: this.current()?.pos || null, cfiRange, ch: null, page: null };
    }
    return null;
  }
  clearSelection() {
    let contents = [];
    try { contents = this.rendition.getContents(); } catch { return; }
    for (const c of contents) { try { c.window.getSelection()?.removeAllRanges(); } catch {} }
  }
  setHighlights(list) { this.highlights = list || []; this.syncHighlights(); }
  syncHighlights() {
    if (!this.rendition) return;
    for (const cfi of this._hlCfis || []) {
      try { this.rendition.annotations.remove(cfi, 'highlight'); } catch {}
    }
    this._hlCfis = [];
    let contents = [];
    try { contents = this.rendition.getContents(); } catch { return; }
    for (const c of contents) {
      if (c?.document?.body) paintDomHighlights(c.document.body, this.highlights);
    }
  }
  async ensureLocations() {
    if (this.book.locations.length()) return;
    try { await this.book.locations.generate(1200); } catch { return; }
    if (this.dead) return;
    this.locationsReady = true;
    this.onLocationsReady?.(this.book.locations.save());
    if (this.loc) this.onRelocate(this.current());
  }
  hasLocations() { return this.book.locations.length() > 0; }
  current() {
    const l = this.loc; if (!l || this.dead) return null;
    let progress = null;
    if (this.hasLocations()) progress = this.book.locations.percentageFromCfi(l.start.cfi);
    else if (this.rec.pending?.progress && !this.rec.pos) progress = this.rec.pending.progress;
    return { pos: { cfi: l.start.cfi }, progress, label: this.chapterLabel(l.start.href), atEnd: l.atEnd };
  }
  chapterLabel(href) {
    const toc = flatToc(this.book.navigation?.toc);
    const file = (href || '').split('#')[0].split('/').pop();
    const same = toc.filter(t => t.target && t.target.split('#')[0].split('/').pop() === file);
    if (!same.length) return this.lastLabel || '';
    let found = same[0].label;
    if (same.length > 1) {
      try {
        const contents = this.rendition.getContents().find(c => (c.document?.URL || '').length);
        const doc = contents?.document, cur = this.loc.start.cfi;
        const sec = this.book.spine.get(this.loc.start.href);
        const CFI = ePub.CFI;
        for (const t of same) {
          const id = t.target.split('#')[1]; if (!id) continue;
          const el = doc?.getElementById(id); if (!el) continue;
          const c = sec.cfiFromElement(el);
          if (new CFI().compare(c, cur) <= 0) found = t.label; else break;
        }
      } catch {}
    }
    return (this.lastLabel = found);
  }
  async snippet() {
    const vis = (this.pageText?.() || '').replace(/\s+/g, ' ').trim();
    if (vis) return Array.from(vis).slice(0, 140).join('');
    try { const r = await this.book.getRange(this.loc.start.cfi); const t = r.startContainer.textContent || ''; return t.slice(r.startOffset, r.startOffset + 120).trim(); } catch { return ''; }
  }
  needsReopen() {
    const f = settings.flow === 'scrolled' ? 'scrolled' : 'paginated';
    const w = settings.writing === 'vertical-rl' ? 'vertical-rl' : 'horizontal';
    return f !== this.flowMode || w !== this.writingMode;
  }
  isRtl() { return this.writingMode === 'vertical-rl' || (!!this.vertical && !this.horiz); }
  async next() {
    if (this.flowMode === 'scrolled' && this.writingMode !== 'vertical-rl') {
      const sc = this.el.querySelector('.epub-container');
      if (sc && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 12) {
        sc.scrollBy({ top: Math.round(sc.clientHeight * 0.84), behavior: settings.eink ? 'auto' : 'smooth' });
        return;
      }
      await this._advanceSpineSection(1);
      return;
    }
    const sc = this.el.querySelector('.epub-container');
    const beforeIdx = this._curSpineIndex();
    const beforeCfi = this.loc?.start?.cfi || '';
    const beforeLeft = sc ? sc.scrollLeft : 0;
    if (!this.isRtl() && sc && sc.clientWidth >= 60 && beforeLeft >= sc.scrollWidth - sc.clientWidth - 4) {
      await this._advanceSpineSection(1);
      return;
    }
    await this._withNav(async () => {
      await this.rendition.next();
      this._padPaginatedView();
      this._snapPaginatedScroll();
    });
    const afterIdx = this._curSpineIndex();
    const afterCfi = this.loc?.start?.cfi || '';
    const afterLeft = sc ? sc.scrollLeft : 0;
    if (afterIdx === beforeIdx && afterCfi === beforeCfi && Math.abs(afterLeft - beforeLeft) < 4) {
      await this._advanceSpineSection(1);
    }
  }
  async prev() {
    if (this.flowMode === 'scrolled' && this.writingMode !== 'vertical-rl') {
      const sc = this.el.querySelector('.epub-container');
      if (sc && sc.scrollTop > 12) {
        sc.scrollBy({ top: -Math.round(sc.clientHeight * 0.84), behavior: settings.eink ? 'auto' : 'smooth' });
        return;
      }
      await this._advanceSpineSection(-1);
      return;
    }
    const sc = this.el.querySelector('.epub-container');
    const beforeIdx = this._curSpineIndex();
    const beforeCfi = this.loc?.start?.cfi || '';
    const beforeLeft = sc ? sc.scrollLeft : 0;
    if (!this.isRtl() && sc && sc.clientWidth >= 60 && beforeLeft <= 4) {
      await this._advanceSpineSection(-1);
      return;
    }
    await this._withNav(async () => {
      await this.rendition.prev();
      this._padPaginatedView();
      this._snapPaginatedScroll();
    });
    const afterIdx = this._curSpineIndex();
    const afterCfi = this.loc?.start?.cfi || '';
    const afterLeft = sc ? sc.scrollLeft : 0;
    if (afterIdx === beforeIdx && afterCfi === beforeCfi && Math.abs(afterLeft - beforeLeft) < 4) {
      await this._advanceSpineSection(-1);
    }
  }
  async goTo(pos) { const target = typeof pos === 'string' ? pos : pos?.cfi; if (!target) return; return this._withNav(async () => { await this.rendition.display(target); await this.settle(target); this._padPaginatedView(); this._snapPaginatedScroll(); }); }
  async goToFraction(f) { if (!this.hasLocations()) return; return this._withNav(async () => { await this.rendition.display(this.book.locations.cfiFromPercentage(f)); this._padPaginatedView(); this._snapPaginatedScroll(); }); }
  toc() { return flatToc(this.book.navigation?.toc); }
  async goToc(target) { return this._withNav(async () => { await this.rendition.display(target); this._padPaginatedView(); this._snapPaginatedScroll(); }); }
  async applySettings() {
    if (this.dead || !this.rendition) return;
    return this._withNav(async () => {
      const cfi = this.loc?.start?.cfi;
      for (const c of this.rendition.getContents()) this.inject(c);
      this.rendition.themes.fontSize(settings.size + 'px');
      const w = Math.max(1, this.el.clientWidth), h = Math.max(1, this.el.clientHeight);
      if (w >= 60 && h >= 120) {
        try { this.rendition.resize(w, h); } catch {}
      }
      this.expandViews();
      if (cfi) { await this.rendition.display(cfi); await this.settle(cfi); }
      this._padPaginatedView();
      this._snapPaginatedScroll();
      this.syncHighlights();
    });
  }
  resize() {
    if (this.dead || !this.rendition) return;
    const w = Math.max(1, this.el.clientWidth), h = Math.max(1, this.el.clientHeight);
    if (w < 60 || h < 120) return;
    const cfi = this.loc?.start?.cfi;
    this._navDepth = (this._navDepth || 0) + 1;
    try { this.rendition.resize(w, h); } catch {}
    this.expandViews();
    this._padPaginatedView();
    const finishResize = () => {
      this._padPaginatedView();
      this._snapPaginatedScroll();
      setTimeout(() => { this._navDepth = Math.max(0, (this._navDepth || 1) - 1); }, 45);
    };
    if (cfi) {
      try { this.rendition.display(cfi).then(finishResize, finishResize); } catch { finishResize(); }
    } else {
      finishResize();
    }
  }
  selectVisiblePage() {
    let contents = [];
    try { contents = this.rendition.getContents(); } catch { return false; }
    const box = this.el.getBoundingClientRect();
    for (const c of contents) {
      const doc = c.document;
      if (!doc?.body) continue;
      const frame = doc.defaultView?.frameElement?.getBoundingClientRect() || { left: 0, top: 0 };
      const vis = [];
      for (const el of doc.querySelectorAll('p, h1, h2, h3, h4, li, blockquote')) {
        if (el.querySelector('p, h1, h2, h3, li, blockquote')) continue;
        const r = el.getBoundingClientRect();
        const left = r.left + frame.left, right = r.right + frame.left, top = r.top + frame.top, bottom = r.bottom + frame.top;
        if (Math.min(right, box.right) - Math.max(left, box.left) >= 24 && bottom >= box.top + 2 && top <= box.bottom - 2) vis.push(el);
      }
      if (vis.length) {
        const range = doc.createRange();
        range.setStartBefore(vis[0]);
        range.setEndAfter(vis[vis.length - 1]);
        const sel = c.window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        return true;
      }
    }
    return false;
  }
  pageText() { return textInView(this.rendition, this.el); }
  destroy() { this.dead = true; try { this.book.destroy(); } catch {} this.el.innerHTML = ''; }
}

export class PdfEngine {
  constructor(el, rec, onRelocate, pdfjsLib) {
    this.el = el; this.rec = rec; this.onRelocate = onRelocate; this.lib = pdfjsLib;
    this.zoom = 1; this.highlights = []; this.selecting = false; this.flowMode = 'paginated';
    this._io = null; this._renderedPages = new Set();
  }
  async open(blob) {
    this.doc = await this.lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), cMapUrl: './vendor/cmaps/', cMapPacked: true, standardFontDataUrl: './vendor/standard_fonts/' }).promise;
    this.n = this.doc.numPages;
    this.wrap = document.createElement('div');
    this.wrap.className = 'pdfwrap';
    this.el.appendChild(this.wrap);
    this.wrap.addEventListener('scroll', () => {
      if (this.flowMode !== 'scrolled' || this._progScroll) return;
      clearTimeout(this._scrollT);
      this._scrollT = setTimeout(() => {
        const slots = [...this.wrap.querySelectorAll('.pdfpage[data-page]')];
        if (!slots.length) return;
        const mid = this.wrap.scrollTop + this.wrap.clientHeight * 0.35;
        let best = this.page;
        for (const s of slots) {
          if (s.offsetTop <= mid) best = Number(s.dataset.page) || best;
          else break;
        }
        if (best !== this.page) {
          this.page = best;
          this.textLayerEl = this.wrap.querySelector(`.pdfpage[data-page="${best}"] .textLayer`) || this.textLayerEl;
          this.onRelocate(this.current());
        }
      }, 90);
    }, { passive: true });
    let page = this.rec.pos?.page;
    if (!page && this.rec.pending?.progress) page = Math.round(this.rec.pending.progress * (this.n - 1)) + 1;
    this.page = Math.min(Math.max(page || 1, 1), this.n);
    try { this.outline = await this.doc.getOutline(); } catch { this.outline = null; }
    await this.render();
  }
  _clearObserver() {
    if (this._io) { try { this._io.disconnect(); } catch {} this._io = null; }
    this._renderedPages.clear();
  }
  async render() {
    const token = (this.token = (this.token || 0) + 1);
    const wantScrolled = settings.flow === 'scrolled' && !this.reflow;
    this.flowMode = wantScrolled ? 'scrolled' : 'paginated';
    this.wrap.classList.toggle('scrolled', wantScrolled);
    if (wantScrolled) return this.renderScrolledStack(token);
    this._clearObserver();
    const page = await this.doc.getPage(this.page);
    if (token !== this.token) return;
    if (this.reflow) return this.renderReflow(page, token);
    const vp1 = page.getViewport({ scale: 1 });
    const W = Math.max(1, this.el.clientWidth - 8), H = Math.max(1, this.el.clientHeight - 4);
    const fit = Math.min(W / vp1.width, H / vp1.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const vp = page.getViewport({ scale: fit * dpr });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    c.style.width = Math.floor(vp.width / dpr) + 'px'; c.style.height = Math.floor(vp.height / dpr) + 'px';
    this.renderTask?.cancel?.();
    this.renderTask = page.render({ canvasContext: c.getContext('2d'), viewport: vp });
    try { await this.renderTask.promise; } catch { return; }
    if (token !== this.token) return;
    const box = document.createElement('div');
    box.className = 'pdfpage';
    box.dataset.page = String(this.page);
    const textLayerEl = document.createElement('div');
    textLayerEl.className = 'textLayer';
    box.append(c, textLayerEl);
    this.wrap.replaceChildren(box);
    this.canvas = c;
    this.textLayerEl = textLayerEl;
    this.wrap.scrollTo(0, 0);
    this.wrap.style.alignItems = 'center';
    this.wrap.style.justifyContent = 'center';
    const vpCss = page.getViewport({ scale: fit });
    try {
      textLayerEl.replaceChildren();
      const textContent = await page.getTextContent();
      if (token !== this.token) return;
      const layer = new this.lib.TextLayer({ textContentSource: textContent, container: textLayerEl, viewport: vpCss });
      this.textTask = layer;
      await layer.render();
    } catch (err) { console.warn(err); }
    if (token !== this.token) return;
    this.paintMarks(textLayerEl, this.page);
    this.onRelocate(this.current());
  }
  async renderScrolledStack(token) {
    this._clearObserver();
    const first = await this.doc.getPage(1);
    if (token !== this.token) return;
    const vp1 = first.getViewport({ scale: 1 });
    const W = Math.max(120, this.el.clientWidth - 16);
    const fitW = W / vp1.width;
    const estH = Math.round(vp1.height * fitW);
    const frag = document.createDocumentFragment();
    for (let p = 1; p <= this.n; p++) {
      const slot = document.createElement('div');
      slot.className = 'pdfpage pdfslot';
      slot.dataset.page = String(p);
      slot.style.width = Math.round(W) + 'px';
      slot.style.minHeight = estH + 'px';
      frag.appendChild(slot);
    }
    this.wrap.style.alignItems = 'center';
    this.wrap.style.justifyContent = 'flex-start';
    this.wrap.replaceChildren(frag);
    const renderSlot = async (pNum) => {
      if (this._renderedPages.has(pNum) || token !== this.token) return;
      this._renderedPages.add(pNum);
      const slot = this.wrap.querySelector(`.pdfpage[data-page="${pNum}"]`);
      if (!slot) return;
      try {
        const pg = await this.doc.getPage(pNum);
        if (token !== this.token) return;
        const pVp1 = pg.getViewport({ scale: 1 });
        const scale = W / pVp1.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const vp = pg.getViewport({ scale: scale * dpr });
        const c = document.createElement('canvas');
        c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
        c.style.width = Math.floor(vp.width / dpr) + 'px'; c.style.height = Math.floor(vp.height / dpr) + 'px';
        slot.style.minHeight = Math.floor(vp.height / dpr) + 'px';
        await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        if (token !== this.token) return;
        const tl = document.createElement('div');
        tl.className = 'textLayer';
        slot.replaceChildren(c, tl);
        const tc = await pg.getTextContent();
        if (token !== this.token) return;
        await new this.lib.TextLayer({ textContentSource: tc, container: tl, viewport: pg.getViewport({ scale }) }).render();
        this.paintMarks(tl, pNum);
        if (pNum === this.page) { this.canvas = c; this.textLayerEl = tl; }
      } catch {}
    };
    await renderSlot(this.page);
    if (this.page + 1 <= this.n) renderSlot(this.page + 1);
    if (typeof IntersectionObserver !== 'undefined') {
      this._io = new IntersectionObserver(entries => {
        for (const en of entries) {
          if (en.isIntersecting) {
            const pNum = Number(en.target.dataset.page);
            if (pNum) renderSlot(pNum);
          }
        }
      }, { root: this.wrap, rootMargin: '600px 0px' });
      this.wrap.querySelectorAll('.pdfpage[data-page]').forEach(el => this._io.observe(el));
    }
    const targetSlot = this.wrap.querySelector(`.pdfpage[data-page="${this.page}"]`);
    if (targetSlot) {
      this._progScroll = true;
      this.wrap.scrollTop = targetSlot.offsetTop;
      setTimeout(() => { this._progScroll = false; }, 80);
    }
    this.onRelocate(this.current());
  }
  paintMarks(root = this.textLayerEl, pageNum = this.page) {
    if (!root) return;
    root.querySelectorAll('.rr-mark').forEach(el => el.classList.remove('rr-mark', 'ex', 'an'));
    const quotes = (this.highlights || []).filter(h => h.kind !== 'copy' && h.text && (h.page == null || h.page === pageNum));
    if (!quotes.length) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let raw = '';
    while (walker.nextNode()) {
      nodes.push({ node: walker.currentNode, start: raw.length });
      raw += walker.currentNode.nodeValue;
    }
    const map = [];
    let norm = '';
    for (let i = 0; i < raw.length; i++) {
      if (/\s/.test(raw[i])) continue;
      map.push(i);
      norm += raw[i];
    }
    for (const h of quotes) {
      const nq = h.text.replace(/\s+/g, '');
      if (!nq) continue;
      const idx = norm.indexOf(nq);
      if (idx < 0 || idx + nq.length > map.length) continue;
      const a = map[idx];
      const b = map[idx + nq.length - 1] + 1;
      for (const { node, start } of nodes) {
        const end = start + node.nodeValue.length;
        if (end <= a || start >= b) continue;
        const span = node.parentElement;
        if (!span || !root.contains(span)) continue;
        span.classList.add('rr-mark');
        if (h.kind === 'excerpt') span.classList.add('ex');
        else if (h.kind === 'annotation') span.classList.add('an');
      }
    }
  }
  setSelectMode(on) { this.selecting = !!on; if (!on) this.clearSelection(); }
  selectAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const span = el?.closest?.('.textLayer span');
    const tl = span?.closest?.('.textLayer');
    if (!span || !tl || !this.wrap?.contains(tl)) return false;
    this.textLayerEl = tl;
    const pgEl = tl.closest('.pdfpage[data-page]');
    if (pgEl?.dataset?.page) this.page = Number(pgEl.dataset.page) || this.page;
    const top = span.getBoundingClientRect().top;
    const line = [...tl.querySelectorAll('span')].filter(s => Math.abs(s.getBoundingClientRect().top - top) < 5);
    if (!line.length) return false;
    const range = document.createRange();
    range.setStartBefore(line[0]);
    range.setEndAfter(line[line.length - 1]);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }
  getSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !this.wrap?.contains(sel.anchorNode)) return null;
    const text = normalizeQuote(sel.toString());
    if (!text) return null;
    const pgEl = sel.anchorNode.parentElement?.closest?.('.pdfpage[data-page]');
    const pNum = pgEl?.dataset?.page ? Number(pgEl.dataset.page) : this.page;
    return { text, pos: { page: pNum }, cfiRange: null, ch: null, page: pNum };
  }
  clearSelection() {
    const sel = window.getSelection();
    if (sel && this.wrap?.contains(sel.anchorNode)) sel.removeAllRanges();
  }
  setHighlights(list) {
    this.highlights = list || [];
    if (this.flowMode === 'scrolled') {
      this.wrap?.querySelectorAll('.pdfpage[data-page]').forEach(slot => {
        const tl = slot.querySelector('.textLayer');
        if (tl) this.paintMarks(tl, Number(slot.dataset.page) || this.page);
      });
    } else {
      this.paintMarks();
    }
  }
  current() { return { pos: { page: this.page }, progress: this.n > 1 ? (this.page - 1) / (this.n - 1) : 1, label: `第 ${this.page} / ${this.n} 页`, atEnd: this.page >= this.n }; }
  async snippet() { return `第 ${this.page} 页`; }
  hasLocations() { return true; }
  next() {
    if (this.flowMode === 'scrolled') {
      this.wrap?.scrollBy({ top: Math.round((this.wrap.clientHeight || 500) * 0.85), behavior: settings.eink ? 'auto' : 'smooth' });
      return Promise.resolve();
    }
    if (this.page < this.n) { this.page++; return this.render(); }
  }
  prev() {
    if (this.flowMode === 'scrolled') {
      this.wrap?.scrollBy({ top: -Math.round((this.wrap.clientHeight || 500) * 0.85), behavior: settings.eink ? 'auto' : 'smooth' });
      return Promise.resolve();
    }
    if (this.page > 1) { this.page--; return this.render(); }
  }
  goTo(pos) {
    this.page = Math.min(Math.max(pos?.page || 1, 1), this.n);
    if (this.flowMode === 'scrolled') {
      const slot = this.wrap?.querySelector(`.pdfpage[data-page="${this.page}"]`);
      if (slot) { this.wrap.scrollTop = slot.offsetTop; this.onRelocate(this.current()); return Promise.resolve(); }
    }
    return this.render();
  }
  goToFraction(f) { return this.goTo({ page: Math.round(f * (this.n - 1)) + 1 }); }
  async toc() {
    const out = [];
    const walk = async (items, depth) => {
      for (const it of items || []) {
        let page = null;
        try {
          let dest = it.dest; if (typeof dest === 'string') dest = await this.doc.getDestination(dest);
          if (dest) page = (await this.doc.getPageIndex(dest[0])) + 1;
        } catch {}
        out.push({ label: it.title, target: page, depth });
        await walk(it.items, depth + 1);
      }
    };
    await walk(this.outline, 0);
    return out;
  }
  goToc(page) { if (page) return this.goTo({ page }); }
  setReadingSize() { this.reflow = true; document.body.classList.remove('pdf-zoom'); return this.render(); }
  async renderReflow(page, token) {
    const content = await page.getTextContent();
    if (token !== this.token) return;
    const paras = pdfParagraphs(content.items || []);
    const col = document.createElement('div');
    col.className = 'pdfreflow';
    const fam = fontStack(true) || '';
    col.style.fontSize = settings.size + 'px';
    col.style.lineHeight = String(settings.lh);
    col.style.fontFamily = fam;
    if (fam) col.style.setProperty('--rr-txt-font', fam);
    else col.style.removeProperty('--rr-txt-font');
    for (const para of paras) {
      const p = document.createElement('p');
      p.textContent = para;
      col.appendChild(p);
    }
    if (!paras.length) { const p = document.createElement('p'); p.textContent = '这一页没有可重排的文字。'; col.appendChild(p); }
    this.wrap.replaceChildren(col);
    this.textLayerEl = null;
    this.canvas = null;
    paintDomHighlights(col, (this.highlights || []).filter(h => h.page == null || h.page === this.page));
    this.onRelocate(this.current());
  }
  selectVisiblePage() {
    const root = this.wrap?.querySelector('.pdfreflow') || this.textLayerEl || this.wrap?.querySelector(`.pdfpage[data-page="${this.page}"] .textLayer`);
    if (!root) return false;
    const range = document.createRange();
    range.selectNodeContents(root);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }
  pageText() {
    const col = this.wrap?.querySelector('.pdfreflow');
    if (col) return [...col.querySelectorAll('p')].map(p => p.textContent.trim()).filter(Boolean).join('\n');
    const root = this.textLayerEl || this.wrap?.querySelector(`.pdfpage[data-page="${this.page}"] .textLayer`);
    if (!root) return '';
    const lines = [];
    let line = '', lastTop = null;
    for (const span of root.querySelectorAll('span')) {
      const t = span.textContent || '';
      if (!t.trim()) continue;
      const top = span.getBoundingClientRect().top;
      if (lastTop != null && Math.abs(top - lastTop) > 5) { if (line.trim()) lines.push(line.trim()); line = ''; }
      line += t;
      lastTop = top;
    }
    if (line.trim()) lines.push(line.trim());
    return lines.join('\n');
  }
  applySettings() { return this.render(); }
  resize() { return this.render(); }
  destroy() {
    this._clearObserver();
    document.body.classList.remove('pdf-zoom');
    try { this.textTask?.cancel?.(); } catch {}
    try { this.doc.destroy(); } catch {}
    this.el.innerHTML = '';
  }
}

function pdfParagraphs(items) {
  const lines = [];
  let line = '', lastY = null;
  for (const it of items) {
    const str = it?.str || '';
    if (!str) continue;
    const y = it.transform ? it.transform[5] : 0;
    if (lastY != null && Math.abs(y - lastY) > 10) {
      if (line.trim()) lines.push(line.trim());
      line = '';
    }
    line += str;
    lastY = y;
  }
  if (line.trim()) lines.push(line.trim());
  const paras = [];
  let buf = '';
  for (const ln of lines) {
    buf = buf ? buf + ' ' + ln : ln;
    if (/[.!?。！？…"”]$/.test(ln) || ln.length > 80) { paras.push(buf); buf = ''; }
  }
  if (buf) paras.push(buf);
  return paras.length ? paras : lines;
}

export function decodeText(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch {}
  return new TextDecoder('gb18030').decode(b);
}
const CH_RE = /^[ \t\u3000]*(第[0-9０-９零〇一二三四五六七八九十百千万两]+[章节回卷集部篇幕][^\n]{0,30}|序章|序言|序|楔子|引子|前言|尾声|后记|番外[^\n]{0,20}|Chapter\s+\d+[^\n]{0,40}|CHAPTER\s+\d+[^\n]{0,40})[ \t\u3000]*$/gm;
export function splitChapters(text) {
  text = text.replace(/\r\n?/g, '\n');
  const marks = [];
  let m; CH_RE.lastIndex = 0;
  while ((m = CH_RE.exec(text))) marks.push({ idx: m.index, title: m[1].trim() });
  const chapters = [];
  if (marks.length >= 2) {
    if (marks[0].idx > 0 && text.slice(0, marks[0].idx).trim()) chapters.push({ title: '开始', start: 0, end: marks[0].idx });
    marks.forEach((mk, i) => chapters.push({ title: mk.title, start: mk.idx, end: i + 1 < marks.length ? marks[i + 1].idx : text.length, heading: true }));
  } else chapters.push({ title: '正文', start: 0, end: text.length });
  const out = [];
  for (const c of chapters) {
    const L = c.end - c.start, MAX = 40000;
    if (L <= MAX) { out.push(c); continue; }
    let s = c.start, k = 1;
    while (s < c.end) {
      let e = Math.min(c.end, s + MAX); const nl = text.indexOf('\n', e); if (nl > 0 && nl < c.end && nl - e < 2000) e = nl;
      out.push({ title: k === 1 ? c.title : `${c.title}（${k}）`, start: s, end: e, heading: k === 1 && c.heading }); s = e; k++;
    }
  }
  return { text, chapters: out };
}
function esc(s) { return s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

export class TxtEngine {
  constructor(el, rec, onRelocate) { this.el = el; this.rec = rec; this.onRelocate = onRelocate; this.highlights = []; this.selecting = false; }
  async open(blob) {
    let raw = decodeText(await blob.arrayBuffer());
    if (this.rec.type === 'html') raw = htmlToPlain(raw).text || raw;
    const { text, chapters } = splitChapters(raw);
    this.text = text; this.chs = chapters; this.total = text.length || 1;
    this.page_ = document.createElement('div'); this.page_.className = 'txtpage';
    this.cols = document.createElement('div'); this.cols.className = 'txtcols';
    this.page_.appendChild(this.cols); this.el.appendChild(this.page_);
    this.page_.addEventListener('scroll', () => {
      if (this.mode === 'paginated') {
        if (this.page_.scrollLeft !== 0) this.page_.scrollLeft = 0;
        if (this.page_.scrollTop !== 0) this.page_.scrollTop = 0;
        return;
      }
      if (this.mode !== 'scrolled' || this._progScroll) return;
      clearTimeout(this._scrollT);
      this._scrollT = setTimeout(() => {
        const max = Math.max(1, this.page_.scrollHeight - this.page_.clientHeight);
        const frac = Math.max(0, Math.min(1, this.page_.scrollTop / max));
        this.p = Math.round(frac * Math.max(0, this.pages - 1));
        this.onRelocate(this.current());
      }, 120);
    }, { passive: true });
    this.page_.addEventListener('wheel', e => {
      if (this.mode !== 'scrolled' || Math.abs(e.deltaY) < 16) return;
      const max = this.page_.scrollHeight - this.page_.clientHeight;
      if (e.deltaY > 0 && this.page_.scrollTop >= max - 6 && this.ch < this.chs.length - 1) {
        e.preventDefault();
        this.show(this.ch + 1, 0);
      } else if (e.deltaY < 0 && this.page_.scrollTop <= 2 && this.ch > 0) {
        e.preventDefault();
        this.show(this.ch - 1, 1, true);
      }
    }, { passive: false });
    let txtTouchY = 0;
    this.page_.addEventListener('touchstart', e => { txtTouchY = e.touches?.[0]?.clientY || 0; }, { passive: true });
    this.page_.addEventListener('touchend', e => {
      if (this.mode !== 'scrolled') return;
      const dy = txtTouchY - (e.changedTouches?.[0]?.clientY || txtTouchY);
      const max = this.page_.scrollHeight - this.page_.clientHeight;
      if (dy > 42 && this.page_.scrollTop >= max - 6 && this.ch < this.chs.length - 1) this.show(this.ch + 1, 0);
      else if (dy < -42 && this.page_.scrollTop <= 2 && this.ch > 0) this.show(this.ch - 1, 1, true);
    }, { passive: true });
    let ch = 0, frac = 0;
    if (this.rec.pos) { ch = this.rec.pos.ch || 0; frac = this.rec.pos.frac || 0; }
    else if (this.rec.pending?.progress) { [ch, frac] = this.locate(this.rec.pending.progress * this.total); }
    this.show(Math.min(ch, this.chs.length - 1), frac);
  }
  isRtl() { return settings.writing === 'vertical-rl'; }
  locate(off) {
    for (let i = 0; i < this.chs.length; i++) { const c = this.chs[i]; if (off < c.end) return [i, (off - c.start) / (c.end - c.start)]; }
    return [this.chs.length - 1, 1];
  }
  layout() {
    const vrl = settings.writing === 'vertical-rl';
    const scrolled = !vrl && settings.flow === 'scrolled';
    this.mode = vrl ? 'vrl' : scrolled ? 'scrolled' : 'paginated';
    this.page_.classList.toggle('scrolled', scrolled);
    this.page_.classList.toggle('vrl', vrl);
    this.cols.classList.toggle('scrolled', scrolled);
    this.cols.classList.toggle('vrl', vrl);
    const fam = fontStack(/[\u3040-\u9fff]/.test(this.text.slice(0, 3000))) || '';
    if (fam) this.cols.style.setProperty('--rr-txt-font', fam);
    else this.cols.style.removeProperty('--rr-txt-font');
    this.cols.style.transition = 'none';
    this.cols.style.width = '';
    this.cols.style.columnWidth = '';
    this.cols.style.columnGap = '';
    this.cols.style.height = '';
    this.cols.style.transform = '';
    if (!scrolled) {
      this._progScroll = true;
      this.page_.scrollTop = 0;
      this.page_.scrollLeft = 0;
      this._progScroll = false;
    }
    const w = Math.max(1, this.page_.clientWidth);
    const h = Math.max(1, this.page_.clientHeight);
    this.gap = 36; this.w = w; this.h = h;
    if (scrolled) {
      Object.assign(this.cols.style, { width: '100%', columnWidth: '', transform: '', fontSize: settings.size + 'px', lineHeight: String(settings.lh), fontFamily: fam });
      void this.cols.offsetHeight;
      this.pages = Math.max(1, Math.ceil(this.page_.scrollHeight / Math.max(1, h * 0.85)));
    } else if (vrl) {
      Object.assign(this.cols.style, { columnWidth: '', transform: '', fontSize: settings.size + 'px', lineHeight: String(settings.lh), fontFamily: fam });
      void this.cols.offsetHeight;
      this.pages = Math.max(1, Math.ceil(this.page_.scrollWidth / w));
    } else {
      Object.assign(this.cols.style, { width: w + 'px', columnWidth: w + 'px', columnGap: this.gap + 'px', height: h + 'px', fontSize: settings.size + 'px', lineHeight: String(settings.lh), fontFamily: fam });
      void this.cols.offsetHeight;
      this.pages = Math.max(1, Math.ceil((this.cols.scrollWidth + this.gap - 4) / (w + this.gap)));
    }
  }
  show(ch, frac = 0, fromEnd = false) {
    this.ch = ch; const c = this.chs[ch];
    const body = this.text.slice(c.start, c.end);
    const rawLines = body.split('\n');
    const cjk = /[\u3040-\u9fff]/.test(body.slice(0, 1200));
    this.cols.classList.toggle('lang-en', !cjk);
    const paras = [];
    let heading = null;
    for (let i = 0; i < rawLines.length; i++) {
      const raw = rawLines[i];
      const indented = /^[ \t\u3000]{2,}/.test(raw);
      const line = raw.replace(/^[ \t\u3000]+/, '').trimEnd();
      if (!line) { paras.push(''); continue; }
      if (heading === null && !paras.length && c.heading) { heading = line; continue; }
      const prev = paras.length ? paras[paras.length - 1] : '';
      const prevEnded = !prev || /[。！？…."”’'!?:;》」】\])]$/.test(prev);
      if (prev && !prevEnded && !indented && prev.length < 480) {
        const joiner = (/[A-Za-z0-9,;:]$/.test(prev) && /^[A-Za-z0-9]/.test(line)) ? ' ' : '';
        paras[paras.length - 1] = prev + joiner + line;
      } else {
        paras.push(line);
      }
    }
    let html = heading ? `<h2>${esc(heading)}</h2>` : '';
    for (const p of paras) if (p) html += `<p>${esc(p)}</p>`;
    this.cols.innerHTML = html || '<p></p>';
    const marks = (this.highlights || []).filter(h => h.kind !== 'copy' && h.text && (h.ch == null || h.ch === ch));
    paintDomHighlights(this.cols, marks);
    this.layout();
    this.p = fromEnd ? this.pages - 1 : Math.max(0, Math.min(this.pages - 1, Math.round(frac * Math.max(0, this.pages - 1))));
    this.paint(fromEnd ? 1 : frac);
  }
  paint(exactFrac = null) {
    if (this.mode === 'scrolled') {
      const max = Math.max(0, this.page_.scrollHeight - this.page_.clientHeight);
      const frac = exactFrac != null ? exactFrac : (this.pages > 1 ? this.p / (this.pages - 1) : 0);
      this._progScroll = true;
      this.page_.scrollTop = Math.round(max * Math.max(0, Math.min(1, frac)));
      setTimeout(() => { this._progScroll = false; }, 60);
    } else if (this.mode === 'vrl') {
      this.page_.scrollTop = 0;
      this.cols.style.transform = '';
      this.page_.scrollLeft = -Math.round(this.p * this.w);
    } else {
      this.page_.scrollTop = 0;
      this.page_.scrollLeft = 0;
      this.cols.style.transform = `translateX(${-Math.round(this.p * (this.w + this.gap))}px)`;
    }
    this.onRelocate(this.current());
  }
  current() {
    const c = this.chs?.[this.ch];
    if (!c) return null;
    let frac = this.pages > 1 ? this.p / (this.pages - 1) : 0;
    if (this.mode === 'scrolled') {
      const max = this.page_.scrollHeight - this.page_.clientHeight;
      frac = max > 0 ? Math.max(0, Math.min(1, this.page_.scrollTop / max)) : 0;
    } else if (this.mode === 'paginated') {
      frac = this.pages > 1 ? this.p / (this.pages - 1) : 0;
    }
    return { pos: { ch: this.ch, frac }, progress: (c.start + frac * (c.end - c.start)) / this.total, label: c.title, atEnd: this.ch === this.chs.length - 1 && (this.mode === 'scrolled' ? frac >= 0.98 : this.p === this.pages - 1) };
  }
  async snippet() {
    const vis = (this.pageText?.() || '').replace(/\s+/g, ' ').trim();
    if (vis) return Array.from(vis).slice(0, 140).join('');
    const c = this.chs[this.ch]; const off = Math.floor(c.start + (this.p / this.pages) * (c.end - c.start));
    return this.text.slice(off, off + 140).replace(/\s+/g, ' ').trim();
  }
  setSelectMode(on) { this.selecting = !!on; if (!on) this.clearSelection(); }
  selectAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || !this.page_?.contains(el)) return false;
    const block = el.closest('p, h1, h2') || el;
    if (!block || block === this.page_ || block === this.cols) return false;
    if (!(block.textContent || '').trim()) return false;
    const range = document.createRange();
    range.selectNodeContents(block);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }
  getSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !this.cols?.contains(sel.anchorNode)) return null;
    const text = normalizeQuote(sel.toString());
    if (!text) return null;
    const cur = this.current();
    let pos = cur?.pos || { ch: this.ch, frac: 0 };
    const c = this.chs[this.ch];
    const body = this.text.slice(c.start, c.end);
    const probe = text.split('\n').map(s => s.trim()).find(Boolean) || '';
    const at = probe ? body.indexOf(probe) : -1;
    if (at >= 0) pos = { ch: this.ch, frac: at / Math.max(1, c.end - c.start) };
    return { text, pos, cfiRange: null, ch: this.ch, page: null };
  }
  clearSelection() {
    const sel = window.getSelection();
    if (sel && this.cols?.contains(sel.anchorNode)) sel.removeAllRanges();
  }
  setHighlights(list) {
    this.highlights = list || [];
    if (!this.chs) return;
    const frac = this.current()?.pos?.frac ?? (this.pages ? this.p / this.pages : 0);
    this.show(this.ch, frac);
  }
  hasLocations() { return true; }
  next() {
    if (this.mode === 'scrolled') {
      const max = this.page_.scrollHeight - this.page_.clientHeight;
      if (this.page_.scrollTop < max - 12) {
        this.page_.scrollBy({ top: Math.round(this.page_.clientHeight * 0.84), behavior: settings.eink ? 'auto' : 'smooth' });
        return;
      }
      if (this.ch < this.chs.length - 1) this.show(this.ch + 1, 0);
      return;
    }
    if (this.p < this.pages - 1) { this.p++; this.paint(); }
    else if (this.ch < this.chs.length - 1) this.show(this.ch + 1, 0);
  }
  prev() {
    if (this.mode === 'scrolled') {
      if (this.page_.scrollTop > 12) {
        this.page_.scrollBy({ top: -Math.round(this.page_.clientHeight * 0.84), behavior: settings.eink ? 'auto' : 'smooth' });
        return;
      }
      if (this.ch > 0) this.show(this.ch - 1, 1, true);
      return;
    }
    if (this.p > 0) { this.p--; this.paint(); }
    else if (this.ch > 0) this.show(this.ch - 1, 0, true);
  }
  goTo(pos) { this.show(pos.ch || 0, pos.frac || 0); }
  goToFraction(f) { const [ch, fr] = this.locate(f * this.total); this.show(ch, fr); }
  toc() { return this.chs.map((c, i) => ({ label: c.title, target: i, depth: 0 })); }
  goToc(i) { this.show(i, 0); }
  selectVisiblePage() {
    const box = this.page_?.getBoundingClientRect();
    if (!box || !this.cols) return false;
    const vis = [];
    for (const el of this.cols.querySelectorAll('h2, p')) {
      const r = el.getBoundingClientRect();
      if (Math.min(r.right, box.right) - Math.max(r.left, box.left) >= 24 && r.bottom >= box.top + 2 && r.top <= box.bottom - 2) vis.push(el);
    }
    if (!vis.length) return false;
    const range = document.createRange();
    range.setStartBefore(vis[0]);
    range.setEndAfter(vis[vis.length - 1]);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }
  pageText() {
    const box = this.page_?.getBoundingClientRect();
    if (!box) return '';
    const parts = [];
    for (const el of this.cols.querySelectorAll('p, h2')) {
      const r = el.getBoundingClientRect();
      const overlap = Math.min(r.right, box.right) - Math.max(r.left, box.left);
      if (overlap < 24 || r.bottom < box.top + 2 || r.top > box.bottom - 2) continue;
      const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) parts.push(t);
    }
    return parts.join('\n');
  }
  applySettings() {
    const frac = this.current()?.pos?.frac ?? (this.pages ? this.p / this.pages : 0);
    this.show(this.ch, frac);
  }
  resize() { this.applySettings(); }
  destroy() { this.el.innerHTML = ''; }
}

export class BookletEngine {
  constructor(el, rec, onRelocate) {
    this.el = el; this.rec = rec; this.onRelocate = onRelocate;
    this.highlights = []; this.wrap = null; this.cols = null;
    this.mode = 'scrolled'; this.p = 0; this.pages = 1; this.w = 1; this.gap = 36;
  }
  async open(blob) {
    const html = await blob.text();
    const wrap = document.createElement('div');
    wrap.className = 'booklet-view';
    const cols = document.createElement('div');
    cols.className = 'booklet-cols';
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, iframe, object, embed, form').forEach(n => n.remove());
    cols.innerHTML = doc.body?.innerHTML || '';
    wrap.appendChild(cols);
    this.el.innerHTML = '';
    this.el.appendChild(wrap);
    this.wrap = wrap;
    this.cols = cols;
    wrap.addEventListener('scroll', () => {
      if (this.mode === 'paginated') {
        if (wrap.scrollLeft !== 0) wrap.scrollLeft = 0;
        if (wrap.scrollTop !== 0) wrap.scrollTop = 0;
        return;
      }
      if (this.mode !== 'scrolled' || this._progScroll) return;
      const max = Math.max(1, wrap.scrollHeight - wrap.clientHeight);
      const frac = Math.max(0, Math.min(1, wrap.scrollTop / max));
      this.onRelocate({ pos: { frac }, progress: frac, label: this.rec.title || '视频小册子', atEnd: frac >= 0.99 });
    }, { passive: true });
    const startFrac = this.rec.pos?.frac || 0;
    this.applySettings(startFrac);
  }
  applySettings(forceFrac = null) {
    if (!this.wrap || !this.cols) return;
    const prevFrac = forceFrac != null ? forceFrac : (this.current()?.pos?.frac || 0);
    const fam = fontStack(true) || '';
    this.cols.style.fontSize = settings.size + 'px';
    this.cols.style.lineHeight = String(settings.lh);
    this.cols.style.fontFamily = fam;
    if (fam) this.cols.style.setProperty('--rr-txt-font', fam);
    else this.cols.style.removeProperty('--rr-txt-font');
    const scrolled = settings.flow === 'scrolled';
    this.mode = scrolled ? 'scrolled' : 'paginated';
    this.wrap.classList.toggle('paginated', !scrolled);
    const w = Math.max(1, this.wrap.clientWidth - 40);
    const h = Math.max(1, this.wrap.clientHeight - 36);
    this.w = w; this.gap = 36;
    if (scrolled) {
      Object.assign(this.cols.style, { width: '100%', columnWidth: '', columnGap: '', height: '', transform: '' });
      this.pages = Math.max(1, Math.ceil(this.wrap.scrollHeight / Math.max(1, h)));
      requestAnimationFrame(() => {
        if (!this.wrap) return;
        this._progScroll = true;
        this.wrap.scrollTop = Math.round(prevFrac * Math.max(0, this.wrap.scrollHeight - this.wrap.clientHeight));
        setTimeout(() => { this._progScroll = false; }, 60);
        this.onRelocate(this.current());
      });
    } else {
      this._progScroll = true;
      this.wrap.scrollTop = 0;
      this._progScroll = false;
      Object.assign(this.cols.style, { width: w + 'px', columnWidth: w + 'px', columnGap: this.gap + 'px', height: h + 'px', transform: '' });
      void this.cols.offsetHeight;
      this.pages = Math.max(1, Math.round((this.cols.scrollWidth + this.gap) / (w + this.gap)));
      this.p = Math.max(0, Math.min(this.pages - 1, Math.floor(prevFrac * this.pages + 1e-6)));
      this.cols.style.transform = `translateX(${-this.p * (this.w + this.gap)}px)`;
      this.onRelocate(this.current());
    }
    this.paintMarks();
  }
  paintMarks() { if (this.cols) paintDomHighlights(this.cols, this.highlights); }
  setHighlights(list) { this.highlights = list || []; this.paintMarks(); }
  setSelectMode(on) { if (!on) try { window.getSelection()?.removeAllRanges(); } catch {} }
  getSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !this.wrap?.contains(sel.anchorNode)) return null;
    const text = normalizeQuote(sel.toString());
    if (!text) return null;
    return { text, pos: this.current()?.pos || { frac: 0 }, cfiRange: null, ch: 0, page: null };
  }
  current() {
    if (!this.wrap) return { pos: { frac: 0 }, progress: 0, label: this.rec.title || '视频小册子', atEnd: false };
    if (this.mode === 'paginated') {
      const frac = this.pages > 1 ? this.p / (this.pages - 1) : 0;
      return { pos: { frac }, progress: frac, label: this.rec.title || '视频小册子', atEnd: this.p >= this.pages - 1 };
    }
    const max = Math.max(1, this.wrap.scrollHeight - this.wrap.clientHeight);
    const frac = Math.max(0, Math.min(1, this.wrap.scrollTop / max));
    return { pos: { frac }, progress: frac, label: this.rec.title || '视频小册子', atEnd: frac >= 0.99 };
  }
  async snippet() { return (this.cols?.innerText || '').trim().slice(0, 140) || this.rec.title || ''; }
  selectVisiblePage() {
    const box = this.wrap?.getBoundingClientRect();
    if (!box || !this.cols) return false;
    const vis = [];
    for (const el of this.cols.querySelectorAll('h1, h2, h3, p, blockquote')) {
      const r = el.getBoundingClientRect();
      if (Math.min(r.right, box.right) - Math.max(r.left, box.left) >= 24 && r.bottom >= box.top + 2 && r.top <= box.bottom - 2) vis.push(el);
    }
    if (!vis.length) return false;
    const range = document.createRange();
    range.setStartBefore(vis[0]);
    range.setEndAfter(vis[vis.length - 1]);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }
  pageText() { return (this.cols?.innerText || '').trim().slice(0, 2400); }
  hasLocations() { return true; }
  next() {
    if (this.mode === 'paginated') {
      if (this.p < this.pages - 1) {
        this.p++;
        this.cols.style.transform = `translateX(${-this.p * (this.w + this.gap)}px)`;
        this.onRelocate(this.current());
      }
      return;
    }
    this.wrap?.scrollBy({ top: Math.round((this.wrap.clientHeight || 500) * 0.85), behavior: settings.eink ? 'auto' : 'smooth' });
  }
  prev() {
    if (this.mode === 'paginated') {
      if (this.p > 0) {
        this.p--;
        this.cols.style.transform = `translateX(${-this.p * (this.w + this.gap)}px)`;
        this.onRelocate(this.current());
      }
      return;
    }
    this.wrap?.scrollBy({ top: -Math.round((this.wrap.clientHeight || 500) * 0.85), behavior: settings.eink ? 'auto' : 'smooth' });
  }
  goTo(pos) { if (pos?.frac != null) this.applySettings(pos.frac); }
  goToFraction(f) { this.goTo({ frac: f }); }
  toc() {
    return [...(this.cols?.querySelectorAll('h1,h2,h3') || [])].map((h, i) => ({ label: h.textContent.trim(), target: i, depth: 0 })).filter(x => x.label);
  }
  goToc(i) {
    const hs = this.cols?.querySelectorAll('h1,h2,h3');
    if (!hs?.[i]) return;
    if (this.mode === 'paginated') {
      const targetLeft = hs[i].offsetLeft || 0;
      this.p = Math.max(0, Math.min(this.pages - 1, Math.floor(targetLeft / Math.max(1, this.w + this.gap))));
      this.cols.style.transform = `translateX(${-this.p * (this.w + this.gap)}px)`;
      this.onRelocate(this.current());
    } else {
      hs[i].scrollIntoView({ behavior: settings.eink ? 'auto' : 'smooth' });
    }
  }
  resize() { this.applySettings(); }
  destroy() { this.el.innerHTML = ''; this.wrap = null; this.cols = null; }
}

export class ImageEngine {
  constructor(el, rec, onRelocate) {
    this.el = el; this.rec = rec; this.onRelocate = onRelocate; this.url = '';
  }
  async open(blob) {
    this.url = URL.createObjectURL(blob);
    const wrap = document.createElement('div');
    wrap.className = 'image-view';
    const img = document.createElement('img');
    img.src = this.url;
    img.alt = this.rec.title || '';
    img.decoding = 'async';
    wrap.appendChild(img);
    this.el.innerHTML = '';
    this.el.appendChild(wrap);
    this.wrap = wrap;
    requestAnimationFrame(() => {
      this.onRelocate(this.current());
    });
  }
  applySettings() {}
  setHighlights() {}
  setSelectMode() {}
  getSelection() { return null; }
  current() { return { pos: { frac: 1 }, progress: 1, label: this.rec.title || '图片', atEnd: true }; }
  async snippet() { return this.rec.title || ''; }
  pageText() { return this.rec.title || ''; }
  hasLocations() { return true; }
  next() {}
  prev() {}
  goTo() {}
  goToFraction() {}
  toc() { return []; }
  goToc() {}
  resize() {}
  destroy() {
    if (this.url) { try { URL.revokeObjectURL(this.url); } catch {} this.url = ''; }
    this.el.innerHTML = '';
  }
}
