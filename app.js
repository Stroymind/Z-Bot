import * as pdfjsLib from './vendor/pdf.min.mjs';
import { db } from './db.js';
import { applyI18nToDom, getLang, hasChosenLang, setLang, SUPPORTED_LANGS, t } from './i18n.js';
import { extractEpubFallback, importArticleUrl, importBlob, importFiles, parseManifest, applyManifestToLibrary } from './importer.js';
import { findAndFetchBook, getOpdsUrl, setOpdsUrl } from './book-finder.js';
import { getPhoneUseStatus, isDirectPhoneUseGoal, listInstalledPhoneApps, openPhoneUseSettings, runPhoneUseTask, stopPhoneUse } from './phone-use.js';
import { closeMicroApp, consumeLaunchDeepLink, craftMicroApp, getPluginBundle, isMicroAppOpen, listMicroApps, openMicroApp, openPluginBundle, pinToDesktop } from './agent-surface.js';
import { initDesktopWorkspace, isDesktopAppMode } from './desktop.js';
import { formatToolStepLabel, streamCloudAgent, streamDirectChat } from './agent-runtime.js';
import { buildSelfAwarenessPrompt, buildToolsInstruction, formatTasksForDisplay, runAutonomousTurn } from './agent-harness.js';
import { buildSelfDrivePromptBlock, createSelfDriveController } from './self-drive.js';
import { accountLabel, allModelOptions, configForBinding, connectChatGPT, connectDesktop, connectOpenRouter, completeWebRedirectIfAny, getAccount, getDefaultBinding, hasUsableAccount, listAccounts, providerById, PROVIDERS as AI_PROVIDERS, refreshModels, removeAccount, setDefaultBinding, validateBinding } from './accounts.js';
import { openAccountsSheet, renderAccountPanel } from './ai-accounts-ui.js';
import { createDeviceTask, getDeviceTask, resumeInterruptedDeviceTasks, retryDeviceTask, runDeviceTask, TOOLS as DEVICE_TOOLS } from './device-runtime.js';
import { ensureRuntimeBot, getHost, submitTask as submitHostTask, watchTask as watchHostTask } from './runtime-client.js';
import { applyAvatarStateToDom, computeToolCallHash, createDurableTask, decideLocalApproval, evaluateLocalToolPolicy, getDurableTask, getHostConnectionState, listDurableTasks, mapTaskStatusToAvatarState, probeHostGateway, registerLocalApproval, runDurableTaskSync, transitionDurableTask, VERIFIED_CAPABILITIES } from './task-engine.js';
import { applyThemePlugin, closeBotStudio, deleteBotById, EYE_STYLES, getActiveBot, getActiveThemePlugin, getBotPlugins, getPrimaryBot, isPluginEnabled, isPluginMountedOnBot, listAutomations, listBots, listGroups, listPlugins, openBotStudio, renderBotSvg, renderGroupAvatarHtml, setActiveBot, startBotLifeEngine, syncToAndroidWidget, toggleBotPlugin, triggerBotBlink, triggerBotGaze, triggerBotMood, updateBotAi, updateBotNotify } from './bots.js';
import { openBotImportSheet } from './bot-importer.js';
import { buildEnabledSkillsPrompt, buildLocalConnectorToolsPrompt, callLocalConnectorTool, closeConnectAppsView, listAllConnectedMcpPlugins, listConnectedApps, openConnectAppsView, saveOAuthConnectionFromDeepLink } from './connectors.js';
import { buildMemoryContextForBot, closeImportMemorySheet, extractDocFileText, importMemoryText, listMemories, openImportMemorySheet } from './memory.js';
import { cloudAuthLogin, cloudAuthLogout, cloudAuthRegister, getCloudApi, getCloudSession, isCloudSignedIn, listCompanionServers, pollSyncDelta, recordSyncDeletion, scheduleCloudSync, sendEmailCode, setCloudApi, syncNow, verifyEmailCode } from './sync.js';
import { BookletEngine, EpubEngine, ImageEngine, PdfEngine, TxtEngine } from './engines.js';
import { aiConfigured, complete as aiComplete, fetchLiveBalance, getAiConfig, getAiUsage, getModelPricing, nativePostJson, recordAiUsage, resetAiUsage, saveAiConfig, setAiBudget, setRechargeBalance } from './ai.js';
import { settings, saveSettings, applyBodyTheme, applyAppearance, appearancePref, setAppearancePref, accentPref, setAccentPref, cycleAppearance, applyCustomFontBlob, FONTS, THEMES } from './settings.js';
import { isMostlyCjk, translateVisible } from './bilingual.js';
import { backfillFromBooks, createNote, deleteBookBundle, listNotes, parseTags, syncBook } from './knowledge.js';
import { addToStack, createStack, defaultStackName, dissolveStack, getStack, listStacks, reconcileStacks, removeFromStacks, renameStack, setStackCollapsed } from './stacks.js';
import { createDecisionNote, dismissAssistant, exploreCosmos, exportOutline, fitGraph, focusGraphNeighborhood, focusStarByQuery, getGraphMood, getGraphTilt, initWorkspace, linkFocusedStarTo, openAiSettingsDialog, openAssistant, refreshWorkspace, searchGraph, setGraphMood, setGraphSearch, setGraphTilt, setKnowledgeFind, showPane, workspaceHandleBack, zoomGraph } from './workspace.js';
import { createCommandController, fuzzyScore, parseNaturalCommands, speechSupported } from './command.js';
import { initReaderBridge } from './reader-bridge.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';
const $ = s => document.querySelector(s);
const coverUrls = new Map();
const KIND = { highlight: '划线', excerpt: '摘录', copy: '复制', annotation: '批注' };

function toast(msg, ms = 2200, _onUndo = null, _actionLabel = '', opts = null) {
  if (!opts?.isError) return;
  const clean = String(msg || '').trim();
  if (!clean) return;
  const t = $('#toast');
  if (!t) return;
  t.replaceChildren(document.createTextNode(clean));
  t.classList.remove('has-undo', 'hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), ms);
}
const HAPTIC_PREF_KEY = 'zone-haptics-enabled';
let lastHapticAt = 0;
let lastStreamHapticAt = 0;
function isHapticsEnabled() {
  try { return localStorage.getItem(HAPTIC_PREF_KEY) !== '0'; } catch { return true; }
}
function setHapticsEnabled(on) {
  try { localStorage.setItem(HAPTIC_PREF_KEY, on ? '1' : '0'); } catch {}
  return !!on;
}
function haptic(kind = 'light') {
  if (!isHapticsEnabled()) return;
  const k = String(kind || 'light').trim();
  const now = performance.now();
  if (k === 'tick' || k === 'stream') {
    if (now - lastStreamHapticAt < 42) return;
    lastStreamHapticAt = now;
  } else {
    if (now - lastHapticAt < 18) return;
    lastHapticAt = now;
  }
  try {
    if (window.ZoneNativeHaptic?.tick) {
      window.ZoneNativeHaptic.tick(k);
      return;
    }
  } catch {}
  try {
    const ms = (k === 'delete' || k === 'error')
      ? [8, 40, 12]
      : k === 'success'
        ? [8, 42, 12]
        : (k === 'heavy' || k === 'snap' || k === 'lift')
          ? 14
          : k === 'medium'
            ? 10
            : 6;
    navigator.vibrate?.(ms);
  } catch {}
}
(function bindGlobalTactileButtons() {
  const INTERACTIVE_SEL = 'button:not(:disabled), [role="tab"], [role="switch"], .cb-dot, .cb-shape-btn, .cb-design-btn, .cb-quick-chip, .ios-switch, input[type="checkbox"]';
  const PRIMARY_COMMIT_SEL = '#zone-chat-send, #bot-f-submit, #btn-self-drive-stop, .primary, .bots-primary';
  let pressedEl = null;

  const clearPressed = () => {
    if (pressedEl) {
      pressedEl.classList.remove('is-pressing');
      pressedEl = null;
    }
  };
  document.addEventListener('pointerdown', e => {
    if (e.button != null && e.button !== 0) return;
    const btn = e.target?.closest?.(INTERACTIVE_SEL);
    if (!btn || btn.classList.contains('gnode') || btn.closest('#graph-world')) return;
    clearPressed();
    pressedEl = btn;
    btn.classList.add('is-pressing');
    const isPrimary = btn.matches?.(PRIMARY_COMMIT_SEL);
    const isDanger = btn.classList.contains('bots-danger') || btn.classList.contains('danger');
    haptic(isPrimary ? 'medium' : (isDanger ? 'light' : 'tick'));
  }, { capture: true, passive: true });
  document.addEventListener('pointerup', clearPressed, { capture: true, passive: true });
  document.addEventListener('pointercancel', clearPressed, { capture: true, passive: true });

  document.addEventListener('input', e => {
    if (e.target?.matches?.('input[type="range"]')) haptic('tick');
  }, { capture: true, passive: true });
})();
let newlyImportedOrder = new Map();
let newlyImportedTimer = null;
let pendingBotBatchImport = null;
function markNewlyImported(ids = []) {
  newlyImportedOrder.clear();
  clearTimeout(newlyImportedTimer);
  const list = Array.isArray(ids) ? ids.filter(Boolean) : [];
  list.forEach((id, idx) => newlyImportedOrder.set(id, idx));
  if (list.length) {
    for (let i = 0; i < Math.min(list.length, 4); i++) {
      setTimeout(() => haptic(i === 0 ? 'medium' : 'light'), i * 85);
    }
    newlyImportedTimer = setTimeout(() => { newlyImportedOrder.clear(); }, 2200);
  }
}
function hueFor(s) { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) % 360; return h; }
const fmtPct = p => (p == null ? '' : (p * 100).toFixed(p < 0.1 && p > 0 ? 1 : 0) + '%');
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function emptyNote(text) { const d = document.createElement('div'); d.className = 'item'; d.textContent = text; return d; }

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

const picked = new Set();
let viewGen = 0;
const SORTS = ['recent', 'added', 'title'];
const searchOpen = new Map();
let lastQuery = '';
let shelfOrder = [];
let shelfMemory = null;
let stackDialog = null;
let pickMode = false;
let findOpen = false;
let fanId = null, settleId = null;
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, ms));
const SVG = {
  chev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M8.8 12h6.4"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 12.4l3 3 6-6.6"/></svg>'
};

function recentKey(b) { return b.lastOpened > 0 ? b.lastOpened : 0; }
function currentSort() {
  const v = localStorage.getItem('rr-sort') || 'recent';
  return SORTS.includes(v) ? v : 'recent';
}
function sortBooks(list, sort) {
  list.sort((a, b) => {
    let d;
    if (sort === 'title') d = (a.title || '').localeCompare(b.title || '', 'zh');
    else if (sort === 'added') d = (b.addedAt || 0) - (a.addedAt || 0);
    else d = (recentKey(b) - recentKey(a)) || ((b.addedAt || 0) - (a.addedAt || 0));
    return d || String(a.id).localeCompare(String(b.id));
  });
}
function paintSort() {
  const v = currentSort();
  document.querySelectorAll('#sort-seg button').forEach(b => {
    const on = b.dataset.sort === v;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
}
function updatePickBar() {
  const n = picked.size;
  const stacks = listStacks();
  $('#manage-count').textContent = n ? `已选 ${n}` : '轻点选择';
  $('#btn-stack-picked').disabled = !(n >= 2 || (n >= 1 && stacks.length));
  $('#btn-delete-picked').disabled = n === 0;
  $('#btn-unstack-picked').classList.toggle('hidden', !(n && stacks.some(s => s.bookIds.some(id => picked.has(id)))));
}
function showShelfPage() { showPane('shelf'); }
let returnPane = 'shelf';
function currentPane() {
  const on = document.querySelector('.pane.on');
  return on?.id?.replace(/^pane-/, '') || 'shelf';
}
async function mirrorKnowledge(book) {
  try { await syncBook(book); await refreshWorkspace(); }
  catch (err) { console.warn(err); }
}
let confirmResolve = null;
function confirmSheet(title, sub = '', okLabel = '确认移除') {
  const mask = $('#confirm-mask');
  if (!mask) return Promise.resolve(true);
  if (confirmResolve) { confirmResolve(false); confirmResolve = null; }
  $('#confirm-title').textContent = title;
  const subEl = $('#confirm-sub');
  if (subEl) { subEl.textContent = sub; subEl.classList.toggle('hidden', !sub); }
  $('#confirm-ok').textContent = okLabel;
  mask.classList.remove('hidden');
  return new Promise(resolve => {
    confirmResolve = val => {
      confirmResolve = null;
      mask.classList.add('hidden');
      resolve(val);
    };
  });
}
$('#confirm-cancel')?.addEventListener('click', () => confirmResolve?.(false));
$('#confirm-ok')?.addEventListener('click', () => confirmResolve?.(true));
$('#confirm-mask')?.addEventListener('click', e => { if (e.target === e.currentTarget) confirmResolve?.(false); });

async function deleteBooks(recs, opts = {}) {
  if (!recs.length) return false;
  const title = recs.length === 1 ? `移除《${recs[0].title}》？` : `移除这 ${recs.length} 项？`;
  const sub = '进度、书签、摘录和相关笔记会一起移除。';
  if (!(await confirmSheet(title, sub, '确认移除'))) return false;
  haptic('delete');
  if (opts.animatedWrap && !reduceMotion()) {
    opts.animatedWrap.style.maxHeight = opts.animatedWrap.offsetHeight + 'px';
    void opts.animatedWrap.offsetHeight;
    opts.animatedWrap.classList.add('deleting');
    await wait(240);
  }
  for (const b of recs) {
    try {
      await deleteBookBundle(b.id);
      picked.delete(b.id);
    } catch (err) {
      console.warn(err);
      toast('「' + b.title + '」没有删掉，内容和笔记都还在。');
    }
  }
  await renderLibrary();
  try { await refreshWorkspace(); } catch (err) { console.warn(err); }
  return true;
}

function startPick(id) {
  if (currentPane() !== 'shelf') showPane('shelf');
  pickMode = true;
  if (id) picked.add(id);
  return renderLibrary({ focus: id ? 'book:' + id : undefined });
}
function exitPick() {
  if (!pickMode) return false;
  pickMode = false;
  picked.clear();
  renderLibrary();
  return true;
}
function togglePick(id, el) {
  if (picked.has(id)) picked.delete(id); else picked.add(id);
  el.classList.toggle('picked', picked.has(id));
  el.setAttribute('aria-pressed', picked.has(id) ? 'true' : 'false');
  updatePickBar();
}
let peekSwipedAt = 0;
let peekBookId = null;
let peekToken = 0;

function stripMarkup(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('script, style, nav, head').forEach(n => n.remove());
  return (doc.body?.textContent || '').replace(/[\r\t]+/g, ' ').replace(/\n{2,}/g, '\n').replace(/ {2,}/g, ' ').trim();
}

function decodeBlobText(buf) {
  let s = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  const bad = (s.match(/\ufffd/g) || []).length;
  if (bad > 4) {
    try { s = new TextDecoder('gb18030', { fatal: false }).decode(buf); } catch {}
  }
  return s;
}

async function extractBookPreview(book) {
  if (book.lastSnippet && book.lastSnippet.trim()) {
    return {
      kicker: '读到 · ' + (book.lastLabel || fmtPct(book.progress) || '上次阅读位置'),
      text: book.lastSnippet.trim()
    };
  }
  try {
    const file = await db.get('files', book.id);
    if (!file?.blob) throw new Error('missing');
    if (book.type === 'epub' && window.JSZip) {
      const zip = await window.JSZip.loadAsync(file.blob);
      const containerXml = await zip.file('META-INF/container.xml')?.async('string');
      const opfPath = containerXml?.match(/full-path=["']([^"']+)["']/)?.[1];
      if (opfPath) {
        const opfText = await zip.file(opfPath)?.async('string');
        const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
        if (opfText) {
          const opfDoc = new DOMParser().parseFromString(opfText, 'application/xml');
          const descEl = opfDoc.querySelector('description, dc\\:description');
          const desc = stripMarkup(descEl?.textContent || '');
          if (desc.length >= 16) return { kicker: '内容简介', text: Array.from(desc).slice(0, 260).join('') };
          const manifest = new Map();
          opfDoc.querySelectorAll('manifest > item').forEach(it => {
            const id = it.getAttribute('id'), href = it.getAttribute('href');
            if (id && href) manifest.set(id, href);
          });
          const spineRefs = [...opfDoc.querySelectorAll('spine > itemref')].map(r => r.getAttribute('idref')).filter(Boolean);
          for (const ref of spineRefs.slice(0, 6)) {
            const href = manifest.get(ref);
            if (!href) continue;
            const entry = zip.file(opfDir + decodeURIComponent(href)) || zip.file(opfDir + href);
            if (!entry) continue;
            const raw = await entry.async('string');
            const plain = stripMarkup(raw);
            if (plain.length >= 40) return { kicker: '正文开篇', text: Array.from(plain).slice(0, 260).join('') };
          }
        }
      }
    } else if (book.type === 'txt' || book.type === 'html') {
      const slice = file.blob.slice(0, 32768);
      const raw = decodeBlobText(await slice.arrayBuffer());
      const plain = book.type === 'html' ? stripMarkup(raw) : raw.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      if (plain) return { kicker: '正文开篇', text: Array.from(plain).slice(0, 260).join('') };
    } else if (book.type === 'pdf') {
      const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.blob.arrayBuffer()), cMapUrl: './vendor/cmaps/', cMapPacked: true, standardFontDataUrl: './vendor/standard_fonts/' }).promise;
      try {
        const pNum = Math.min(Math.max(book.pos?.page || 1, 1), doc.numPages);
        const page = await doc.getPage(pNum);
        const tc = await page.getTextContent();
        const plain = tc.items.map(i => i.str || '').join(' ').replace(/\s+/g, ' ').trim();
        if (plain) return { kicker: book.pos?.page ? `读到 · 第 ${pNum} 页` : '正文开篇', text: Array.from(plain).slice(0, 260).join('') };
      } finally { try { doc.destroy(); } catch {} }
    }
  } catch {}
  return {
    kicker: book.progress > 0 ? '阅读进度 · ' + fmtPct(book.progress) : '尚未开始阅读',
    text: '点下方「继续阅读」打开正文；读过后，长按左推会自动展示你上次停下的章节文字。'
  };
}

function closeBookPeek() {
  const mask = $('#peek-mask');
  if (!mask || mask.classList.contains('hidden')) return false;
  peekToken++;
  peekBookId = null;
  mask.classList.add('hidden');
  return true;
}

async function openBookPeek(book) {
  const mask = $('#peek-mask');
  if (!mask || !book) return;
  const fresh = (await db.get('books', book.id)) || book;
  const tok = ++peekToken;
  peekBookId = fresh.id;
  $('#peek-cover').replaceChildren(avatarNode(fresh));
  $('#peek-title').textContent = fresh.title || '未命名';
  $('#peek-sub').textContent = [fresh.author, fresh.type ? String(fresh.type).toUpperCase() : '', fresh.progress > 0 ? fmtPct(fresh.progress) : '未读'].filter(Boolean).join(' · ');
  $('#peek-kicker').textContent = fresh.lastSnippet ? ('读到 · ' + (fresh.lastLabel || fmtPct(fresh.progress) || '当前页')) : '正在读取章节…';
  $('#peek-body').textContent = fresh.lastSnippet || '…';
  const latestHl = (fresh.highlights || []).slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  const qEl = $('#peek-quote');
  if (latestHl?.text) {
    qEl.textContent = '「' + Array.from(latestHl.text).slice(0, 110).join('') + (latestHl.text.length > 110 ? '…' : '') + '」';
    qEl.classList.remove('hidden');
  } else {
    qEl.classList.add('hidden');
  }
  $('#peek-open').textContent = fresh.progress > 0 ? '继续阅读' : '开始阅读';
  mask.classList.remove('hidden');
  const preview = await extractBookPreview(fresh);
  if (tok !== peekToken) return;
  $('#peek-kicker').textContent = preview.kicker;
  $('#peek-body').textContent = preview.text;
}

let activeSwipeClose = null;
let jiggleStackId = null;
let pinchMergingCards = false;
let lastShelfMultiTouchAt = 0;
const activeDragCleanups = new Set();

function cleanupDragGhosts() {
  for (const fn of [...activeDragCleanups]) {
    try { fn(); } catch {}
  }
  activeDragCleanups.clear();
  document.querySelectorAll('.drag-ghost').forEach(n => n.remove());
  showTrashZone(false, false);
  const pane = $('#pane-shelf');
  if (pane) pane.style.overflow = '';
  document.documentElement.style.touchAction = '';
}

function closeOpenSwipes() {
  if (typeof activeSwipeClose === 'function') {
    const fn = activeSwipeClose;
    activeSwipeClose = null;
    try { fn(); } catch {}
  }
}
function clearStackJiggle() {
  if (!jiggleStackId) return false;
  jiggleStackId = null;
  document.querySelectorAll('.stack.jiggling').forEach(s => {
    s.classList.remove('jiggling');
    s.querySelector('.stack-x-badge')?.remove();
  });
  return true;
}

const EDGE_DOCK_KEY = 'zone-edge-dock-v1';
try { localStorage.removeItem(EDGE_DOCK_KEY); } catch {}
try { window.Capacitor?.Plugins?.ZoneEdgeDock?.undockItem?.().catch(() => {}); } catch {}
function getEdgeDock() { return null; }
function saveEdgeDock() { try { localStorage.removeItem(EDGE_DOCK_KEY); } catch {} }
function showEdgeDockZone() { $('#edge-dock-zone')?.classList.add('hidden'); }
function inRightEdgeZone() { return false; }
function showEdgeUndockZone() { $('#edge-undock-zone')?.classList.add('hidden'); }
function inEdgeUndockZone() { return false; }
async function openEdgeDockedItem(item) {
  if (!item?.id) return;
  haptic('light');
  if (item.kind === 'book') {
    await openBook(item.id);
    return;
  }
  if (item.kind === 'stack') {
    if (engine) await closeBook();
    if (!document.documentElement.classList.contains('legacy-reader-home') && !document.documentElement.classList.contains('in-bot-reader')) {
      await openBotReaderSheet(getActiveBot(), { initialPane: 'shelf', force: true });
    } else {
      showPane('shelf', { instant: true });
    }
    setStackCollapsed(item.id, false);
    await renderLibrary({ anchor: 'stack:' + item.id, focus: 'stack:' + item.id, reveal: true });
  }
}
async function dockToRightEdge() {
  saveEdgeDock(null);
  renderInAppEdgeDock();
  return false;
}
async function undockFromRightEdge() {
  saveEdgeDock(null);
  renderInAppEdgeDock();
  try { await window.Capacitor?.Plugins?.ZoneEdgeDock?.undockItem?.(); } catch {}
  return true;
}
async function syncEdgeDockFromNative() {
  saveEdgeDock(null);
  renderInAppEdgeDock();
  try { await window.Capacitor?.Plugins?.ZoneEdgeDock?.undockItem?.(); } catch {}
}
function renderInAppEdgeDock() {
  const el = $('#zone-edge-dock');
  if (!el) return;
  el.classList.add('hidden');
  el.replaceChildren();
}

async function extractReadableExcerpt(book, maxChars = 6000) {
  try {
    const file = await db.get('files', book.id);
    if (file?.blob) {
      if (book.type === 'txt' || book.type === 'html') {
        const raw = decodeBlobText(await file.blob.slice(0, 65536).arrayBuffer());
        const plain = book.type === 'html' ? stripMarkup(raw) : raw.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
        if (plain) return Array.from(plain).slice(0, maxChars).join('');
      } else if (book.type === 'booklet') {
        const raw = decodeBlobText(await file.blob.arrayBuffer());
        const parsed = JSON.parse(raw);
        const sections = Array.isArray(parsed?.sections) ? parsed.sections.map(s => `${s.heading || ''}\n${s.body || ''}`).join('\n\n') : '';
        if (sections.trim()) return Array.from(sections.trim()).slice(0, maxChars).join('');
      } else if (book.type === 'epub' && window.JSZip) {
        const prev = await extractBookPreview(book);
        if (prev?.text) return prev.text;
      }
    }
  } catch {}
  return String(book.lastSnippet || '').trim();
}

async function shareReadingItem({ kind = 'stack', id } = {}) {
  haptic('light');
  const allBooks = await db.all('books');
  let title = '';
  let subtitle = '';
  let items = [];
  if (kind === 'stack') {
    const s = getStack(id);
    if (!s) { toast('找不到这个卡片堆'); return null; }
    const members = s.bookIds.map(bid => allBooks.find(b => b.id === bid)).filter(Boolean);
    title = s.name;
    subtitle = `来自 Zone 的卡片堆 · 共 ${members.length} 篇阅读卡片`;
    for (const m of members.slice(0, 12)) {
      const excerpt = await extractReadableExcerpt(m, 3200);
      const notes = (m.highlights || []).slice(0, 6).map(h => h.note ? `${h.text} — ${h.note}` : h.text).filter(Boolean);
      items.push({
        title: m.title || '未命名',
        author: m.author || '',
        type: m.type || 'txt',
        progress: Number(m.progress || 0),
        excerpt,
        notes
      });
    }
  } else {
    const b = allBooks.find(x => x.id === id);
    if (!b) { toast('找不到这本书'); return null; }
    title = b.title || '未命名';
    subtitle = [b.author, b.type ? String(b.type).toUpperCase() : ''].filter(Boolean).join(' · ') || '来自 Zone 的阅读卡片';
    const excerpt = await extractReadableExcerpt(b, 12000);
    const notes = (b.highlights || []).slice(0, 10).map(h => h.note ? `${h.text} — ${h.note}` : h.text).filter(Boolean);
    items.push({ title, author: b.author || '', type: b.type || 'txt', progress: Number(b.progress || 0), excerpt, notes });
  }

  let shareUrl = '';
  const api = getCloudApi();
  if (api) {
    toast('正在生成公众号风格阅读页…', 2400);
    try {
      const r = await nativePostJson(`${api}/api/share/create`, {}, {
        kind,
        title,
        subtitle,
        author: getAuthUser()?.name || 'Zone 读者',
        items
      }, 28000);
      if (r.ok && r.data?.url) shareUrl = r.data.url;
    } catch {}
  }

  const shareText = shareUrl
    ? `【Zone 阅读分享】${title}\n点开即可像公众号文章一样直接阅读：\n${shareUrl}`
    : `【Zone 阅读卡片】${title}\n${items.map((it, idx) => `${idx + 1}. ${it.title}${it.excerpt ? `\n${it.excerpt.slice(0, 160)}…` : ''}`).join('\n\n')}`;

  const nativeShare = window.Capacitor?.Plugins?.ZoneShortcut?.shareLink;
  if (nativeShare) {
    try {
      await nativeShare({ title, text: shareText, url: shareUrl });
      haptic('success');
      return shareUrl || shareText;
    } catch {}
  }
  if (navigator.share) {
    try {
      await navigator.share({ title, text: shareText, ...(shareUrl ? { url: shareUrl } : {}) });
      haptic('success');
      return shareUrl || shareText;
    } catch {}
  }
  await copyText(shareUrl || shareText);
  haptic('success');
  toast(shareUrl ? '已生成公众号式阅读链接并复制，发到微信/QQ即可直接阅读' : '已复制阅读卡片摘要，可粘贴发送到微信/QQ', 3400);
  return shareUrl || shareText;
}

function findDropTarget(x, y, dragId, dragStackId = null) {
  const els = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
  for (const node of els) {
    if (node.closest?.('.drag-ghost')) continue;
    const bookEl = node.closest?.('.book[data-id]');
    if (bookEl && bookEl.dataset.id !== dragId) {
      const stackSec = bookEl.closest?.('.stack[data-stack]');
      if (stackSec && stackSec.dataset.stack === dragStackId) continue;
      return stackSec
        ? { kind: 'stack', id: stackSec.dataset.stack, el: stackSec }
        : { kind: 'book', id: bookEl.dataset.id, el: bookEl };
    }
    const stackSec = node.closest?.('.stack[data-stack]');
    if (stackSec && stackSec.dataset.stack !== dragStackId) {
      return { kind: 'stack', id: stackSec.dataset.stack, el: stackSec };
    }
  }
  return null;
}

function showTrashZone(show, hot = false) {
  const z = $('#drag-trash-zone');
  const lbl = $('#drag-trash-label');
  if (!z) return;
  z.classList.toggle('hidden', !show);
  z.classList.toggle('hot', !!(show && hot));
  if (lbl) lbl.textContent = hot ? '松手移除' : '拖到这里移除';
}
function inTrashZone(x, y) {
  const z = $('#drag-trash-zone');
  if (!z || z.classList.contains('hidden')) return false;
  const r = z.getBoundingClientRect();
  return x >= r.left - 28 && x <= r.right + 28 && y >= r.top - 22 && y <= window.innerHeight + 10;
}

function bindShelfBook(el, b, stack, swipeBg, wrap) {
  let hold = null, sx = 0, sy = 0, pid = null, held = false, swiping = false, dragging = false, dx = 0, movedDuringDrag = false, overTrash = false, overEdge = false;
  let ghost = null, ghostOffX = 0, ghostOffY = 0, hoverTarget = null;
  let swipeOpened = false;
  const openShift = stack ? -144 : -88;
  const preventTouchScroll = ev => { if (dragging || swiping) ev.preventDefault(); };
  const clearHold = () => { clearTimeout(hold); hold = null; };
  const clearHover = () => {
    if (hoverTarget?.el) {
      hoverTarget.el.classList.remove('drop-target');
      hoverTarget.el.removeAttribute('data-drop-hint');
    }
    hoverTarget = null;
  };
  const closeSwipe = () => {
    swiping = false;
    swipeOpened = false;
    dx = 0;
    el.classList.remove('swiping', 'swipe-open');
    wrap?.classList.remove('swipe-open');
    el.style.transform = '';
    if (swipeBg) swipeBg.className = 'swipe-bg';
    window.removeEventListener('touchmove', preventTouchScroll, { passive: false });
  };
  const snapOpenSwipe = () => {
    closeOpenSwipes();
    swiping = false;
    swipeOpened = true;
    dx = openShift;
    el.classList.remove('swiping');
    el.classList.add('swipe-open');
    wrap?.classList.add('swipe-open');
    el.style.transform = `translate3d(${openShift}px, 0, 0)`;
    if (swipeBg) swipeBg.className = 'swipe-bg show dir-left open';
    haptic('light');
    activeSwipeClose = closeSwipe;
    window.removeEventListener('touchmove', preventTouchScroll, { passive: false });
  };
  const endDrag = () => {
    activeDragCleanups.delete(endDrag);
    dragging = false;
    overTrash = false;
    overEdge = false;
    showTrashZone(false, false);
    showEdgeDockZone(false, false);
    el.classList.remove('dragging');
    ghost?.remove();
    ghost = null;
    clearHover();
    const pane = $('#pane-shelf');
    if (pane) pane.style.overflow = '';
    document.documentElement.style.touchAction = '';
    window.removeEventListener('touchmove', preventTouchScroll, { passive: false });
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
  };
  const startLiftDrag = (clientX, clientY, pointerId) => {
    cleanupDragGhosts();
    closeOpenSwipes();
    dragging = true;
    held = true;
    movedDuringDrag = false;
    overTrash = false;
    overEdge = false;
    const rect = el.getBoundingClientRect();
    ghostOffX = clientX - rect.left;
    ghostOffY = clientY - rect.top;
    ghost = el.cloneNode(true);
    ghost.className = 'book drag-ghost';
    ghost.style.width = rect.width + 'px';
    ghost.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0) scale(1.03)`;
    document.body.appendChild(ghost);
    activeDragCleanups.add(endDrag);
    el.classList.add('dragging');
    showTrashZone(true, false);
    showEdgeDockZone(true, false);
    const pane = $('#pane-shelf');
    if (pane) pane.style.overflow = 'hidden';
    document.documentElement.style.touchAction = 'none';
    haptic('lift');
    try { el.setPointerCapture(pointerId); } catch {}
    window.addEventListener('touchmove', preventTouchScroll, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };
  el.addEventListener('pointerdown', e => {
    if (e.button != null && e.button !== 0) return;
    if (swipeOpened) { closeOpenSwipes(); held = true; return; }
    closeOpenSwipes();
    sx = e.clientX; sy = e.clientY; pid = e.pointerId;
    held = false; swiping = false; dragging = false; dx = 0;
    clearHold();
    if (pickMode) return;
    hold = setTimeout(() => {
      hold = null;
      if (swiping || dragging || pinchMergingCards || pid !== e.pointerId) return;
      startLiftDrag(sx, sy, e.pointerId);
    }, 320);
  });
  el.addEventListener('pointermove', e => {
    if (pid !== e.pointerId || pickMode || pinchMergingCards) return;
    const mx = e.clientX - sx, my = e.clientY - sy;
    if (!swiping && !dragging) {
      if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my) * 1.25) {
        clearHold();
        swiping = true;
        el.classList.add('swiping');
        try { el.setPointerCapture(e.pointerId); } catch {}
        window.addEventListener('touchmove', preventTouchScroll, { passive: false });
      } else if (Math.abs(mx) > 10 || Math.abs(my) > 10) {
        clearHold();
      }
    }
    if (swiping) {
      dx = Math.max(-148, Math.min(108, mx));
      el.style.transform = `translate3d(${dx}px, 0, 0)`;
      if (swipeBg) {
        const hot = dx <= -64;
        const wasHot = swipeBg.classList.contains('hot');
        swipeBg.classList.toggle('show', Math.abs(dx) > 14);
        swipeBg.classList.toggle('dir-right', dx > 14);
        swipeBg.classList.toggle('dir-left', dx < -14);
        swipeBg.classList.toggle('hot', hot);
        const hintEl = swipeBg.querySelector('.del-hint');
        if (hintEl) hintEl.textContent = hot ? '松手确认移除' : '左滑移除';
        if (hot && !wasHot) haptic('medium');
      }
    } else if (dragging && ghost) {
      const dragDist = Math.hypot(mx, my);
      if (dragDist > 12) movedDuringDrag = true;
      ghost.style.transform = `translate3d(${e.clientX - ghostOffX}px, ${e.clientY - ghostOffY}px, 0) scale(1.03)`;
      const trash = dragDist >= 48 && inTrashZone(e.clientX, e.clientY);
      const edge = !trash && dragDist >= 32 && inRightEdgeZone(e.clientX);
      if (trash !== overTrash) {
        overTrash = trash;
        showTrashZone(true, overTrash);
        if (overTrash) haptic('light');
      }
      if (edge !== overEdge) {
        overEdge = edge;
        showEdgeDockZone(true, overEdge);
        if (overEdge) haptic('light');
      }
      if (overTrash || overEdge) {
        clearHover();
      } else {
        const hit = findDropTarget(e.clientX, e.clientY, b.id);
        if (hit?.el !== hoverTarget?.el) {
          clearHover();
          hoverTarget = hit;
          if (hoverTarget?.el) {
            hoverTarget.el.classList.add('drop-target');
            hoverTarget.el.setAttribute('data-drop-hint', hoverTarget.kind === 'stack' ? '松手并入' : '松手叠合');
          }
        }
      }
    }
  });
  const finish = async e => {
    if (pid !== e.pointerId) return;
    pid = null;
    clearHold();
    if (swiping) {
      const up = e.type === 'pointerup';
      const curDx = dx;
      held = true;
      peekSwipedAt = Date.now();
      if (up && curDx <= -64) {
        closeSwipe();
        haptic('light');
        await deleteBooks([b], { animatedWrap: wrap });
      } else if (up && curDx >= 52) {
        closeSwipe();
        haptic('light');
        openBookPeek(b);
      } else {
        closeSwipe();
      }
    } else if (dragging) {
      const up = e.type === 'pointerup';
      const dragDist = Math.hypot(e.clientX - sx, e.clientY - sy);
      const droppedTrash = up && movedDuringDrag && dragDist >= 48 && overTrash && inTrashZone(e.clientX, e.clientY);
      const droppedEdge = up && !droppedTrash && movedDuringDrag && dragDist >= 32 && (overEdge || inRightEdgeZone(e.clientX));
      const drop = (up && !droppedTrash && !droppedEdge) ? (hoverTarget || findDropTarget(e.clientX, e.clientY, b.id)) : null;
      endDrag();
      held = true;
      peekSwipedAt = Date.now();
      if (droppedEdge) {
        await dockToRightEdge({ kind: 'book', id: b.id, title: b.title || '未命名', subtitle: b.author || '' });
      } else if (droppedTrash) {
        await deleteBooks([b], { animatedWrap: wrap });
      } else if (drop) {
        if (drop.kind === 'stack') {
          const s = addToStack(drop.id, [b.id]);
          if (s) {
            haptic('success');
            await renderLibrary({ focus: 'stack:' + s.id });
            toast(`已并入「${s.name}」`, 3600, () => { removeFromStacks([b.id]); renderLibrary(); });
          }
        } else if (drop.kind === 'book' && drop.id !== b.id) {
          const existing = listStacks().find(st => st.bookIds.includes(drop.id));
          if (existing) {
            const s = addToStack(existing.id, [b.id]);
            if (s) {
              haptic('success');
              await renderLibrary({ focus: 'stack:' + s.id });
              toast(`已并入「${s.name}」`, 3600, () => { removeFromStacks([b.id]); renderLibrary(); });
            }
          } else {
            const name = defaultStackName(listStacks());
            const s = createStack(name, [drop.id, b.id]);
            if (s) {
              haptic('success');
              await renderLibrary({ focus: 'stack:' + s.id });
              toast(`已叠合为「${s.name}」`, 3600, () => { dissolveStack(s.id); renderLibrary(); });
            }
          }
        }
      }
    }
  };
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.onclick = () => {
    if (held) { held = false; return; }
    if (swipeOpened) { closeOpenSwipes(); return; }
    if (pickMode) togglePick(b.id, el);
    else openBook(b.id);
  };
}

function shelfQuery() { return $('#search').value.trim().toLowerCase(); }
function bookMatches(b, q) { return (`${b.title || ''} ${b.author || ''}`).toLowerCase().includes(q); }
function shortCoverTitle(title) {
  const raw = String(title || '未命名').trim().replace(/[（(].*$/, '').trim() || String(title || '未命名').trim();
  const cjk = raw.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+/g);
  if (cjk) {
    const pick = cjk.join('').replace(/^[，。、：·\s]+|[，。、：·\s]+$/g, '');
    if (pick.length >= 2) return Array.from(pick).slice(0, 7).join('');
  }
  const words = raw.split(/\s+/).filter(Boolean);
  let out = '';
  for (const w of words) {
    if (out && (out.length + 1 + w.length) > 12) break;
    out = out ? `${out} ${w}` : w;
    if (out.length >= 10) break;
  }
  return out || Array.from(raw).slice(0, 10).join('');
}
function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function avatarNode(b, small = false) {
  const t = node('span', 'avatar' + (small ? ' sm' : ''));
  t.setAttribute('aria-hidden', 'true');
  if (b.cover) {
    if (!coverUrls.has(b.id)) coverUrls.set(b.id, URL.createObjectURL(b.cover));
    const img = document.createElement('img');
    img.alt = ''; img.src = coverUrls.get(b.id);
    t.appendChild(img);
  } else {
    t.classList.add('typo');
    t.style.setProperty('--h', hueFor(b.title || ''));
    t.appendChild(node('span', 'ph-title', shortCoverTitle(b.title)));
    if (!small && b.type) t.appendChild(node('span', 'ph-ext', String(b.type).toUpperCase()));
  }
  return t;
}
function focusKey() { return document.activeElement?.closest?.('#pane-shelf [data-focus]')?.dataset.focus || null; }
function findKeyed(attr, key) {
  if (!key) return null;
  return [...document.querySelectorAll(`#pane-shelf [${attr}]`)].find(n => n.getAttribute(attr) === key) || null;
}
function restoreFocus(key) {
  const el = findKeyed('data-focus', key);
  if (el && el.getClientRects().length) el.focus({ preventScroll: true });
  return el;
}
function paneOffset(el) {
  return el.getBoundingClientRect().top - $('#pane-shelf').getBoundingClientRect().top;
}

function bookRow(b, stack, i = 0) {
  const wrap = node('div', 'row-wrap');
  wrap.setAttribute('role', 'listitem');
  wrap.dataset.anchor = 'book:' + b.id;
  wrap.style.setProperty('--i', i);
  if (newlyImportedOrder.has(b.id)) {
    const dealIdx = newlyImportedOrder.get(b.id);
    wrap.classList.add('deal-in', dealIdx % 2 === 0 ? 'deal-left' : 'deal-right');
    wrap.style.setProperty('--deal-i', String(dealIdx));
  }
  const el = node('button', 'book');
  el.type = 'button';
  el.dataset.id = b.id;
  el.dataset.focus = 'book:' + b.id;
  if (pickMode) {
    el.classList.toggle('picked', picked.has(b.id));
    el.setAttribute('aria-pressed', picked.has(b.id) ? 'true' : 'false');
  }
  const tick = node('span', 'tick');
  tick.setAttribute('aria-hidden', 'true');
  tick.innerHTML = SVG.check;
  const meta = node('span', 'meta');
  const title = node('span', 't', b.title || '未命名');
  title.id = 't-' + b.id;
  const line = node('span', 'a', [b.author, b.type ? String(b.type).toUpperCase() : ''].filter(Boolean).join(' · '));
  meta.append(title, line);
  if (b.progress > 0) {
    const bar = node('span', 'pbar');
    const fill = document.createElement('i');
    fill.style.width = Math.round(Math.min(1, b.progress) * 100) + '%';
    bar.appendChild(fill);
    meta.appendChild(bar);
  }
  let side;
  if (b.progress > 0) side = node('span', 'pct', fmtPct(b.progress));
  else if (!b.lastOpened) { side = node('span', 'dot'); side.appendChild(node('span', 'sr', '未读')); }
  else side = node('span', 'pct', '');
  const swipeBg = node('div', 'swipe-bg');
  swipeBg.appendChild(node('span', 'swipe-act left-side', '透视'));
  swipeBg.appendChild(node('span', 'swipe-act right-side del-hint', '左滑移除'));
  el.append(tick, avatarNode(b), meta, side);
  bindShelfBook(el, b, stack, swipeBg, wrap);
  wrap.append(swipeBg, el);
  if (stack && !pickMode) {
    const out = node('button', 'row-out');
    out.type = 'button';
    out.dataset.focus = 'out:' + b.id;
    out.title = '移出卡片堆';
    out.setAttribute('aria-label', '移出卡片堆');
    out.setAttribute('aria-describedby', title.id);
    out.innerHTML = SVG.minus;
    out.onclick = () => {
      removeFromStacks([b.id]);
      const still = getStack(stack.id);
      toast(still ? `已移出「${stack.name}」` : `「${stack.name}」只剩一项，已散开`);
      renderLibrary(still ? { anchor: 'stack:' + stack.id, focus: 'stack:' + stack.id } : { anchor: 'book:' + b.id, focus: 'book:' + b.id });
    };
    wrap.appendChild(out);
  }
  return wrap;
}

function closeStackMenus(refocus = false) {
  let closed = false;
  document.querySelectorAll('.stack-menu:not([hidden])').forEach(menu => {
    menu.hidden = true;
    const btn = document.querySelector(`[aria-controls="${menu.id}"]`);
    btn?.setAttribute('aria-expanded', 'false');
    if (refocus) btn?.focus();
    closed = true;
  });
  return closed;
}

function startInlineStackRename(stackId, nameEl = null) {
  const s = getStack(stackId);
  if (!s) return false;
  const target = nameEl || document.querySelector(`.stack[data-stack="${stackId}"] .stack-name`);
  if (!target || target.parentElement?.querySelector('.stack-inline-input')) return false;
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'stack-inline-input';
  inp.maxLength = 40;
  inp.value = s.name;
  inp.setAttribute('aria-label', '直接修改卡片堆名称');
  let finished = false;
  const commit = async (cancel = false) => {
    if (finished) return;
    finished = true;
    const val = inp.value.trim();
    if (!cancel && val && val !== s.name) {
      const updated = renameStack(stackId, val);
      if (updated) {
        haptic('light');
        toast(`已改名为「${updated.name}」`);
        triggerCloudSyncSoon();
      }
    }
    await renderLibrary({ anchor: 'stack:' + stackId, focus: 'stack:' + stackId });
  };
  for (const ev of ['click', 'pointerdown', 'mousedown']) {
    inp.addEventListener(ev, e => e.stopPropagation());
  }
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); commit(false); }
    else if (e.key === 'Escape') { e.preventDefault(); commit(true); }
  });
  inp.addEventListener('blur', () => commit(false));
  target.replaceWith(inp);
  inp.focus();
  inp.select();
  return true;
}

async function dissolveStackWithUndo(s, members, secEl = null) {
  const snapName = s.name;
  const snapIds = [...s.bookIds];
  haptic('delete');
  if (secEl && !reduceMotion()) {
    secEl.classList.add('deleting');
    await wait(220);
  }
  jiggleStackId = null;
  recordSyncDeletion('stacks', s.id);
  dissolveStack(s.id);
  triggerCloudSyncSoon();
  const first = members[0]?.id;
  await renderLibrary({ anchor: first ? 'book:' + first : null, focus: first ? 'book:' + first : null });
  toast(`已移除卡片堆「${snapName}」（${members.length} 本书仍在流中）`, 4200, () => {
    createStack(snapName, snapIds);
    triggerCloudSyncSoon();
    renderLibrary();
  });
}

async function removeStackLikeApp(s, members, secEl = null) {
  const ok = await confirmSheet(
    `移除卡片堆「${s.name}」？`,
    `会像卸载桌面快捷方式一样移除这一叠，里面的 ${members.length} 本书仍保留在书流中，并支持立即撤销。`,
    '移除卡片堆'
  );
  if (!ok) return false;
  await dissolveStackWithUndo(s, members, secEl);
  return true;
}

async function mergeShelfTargets(t1, t2) {
  if (!t1 || !t2 || (t1.kind === t2.kind && t1.id === t2.id)) return null;
  let result = null;
  let undo = null;
  let msg = '';
  if (t1.kind === 'book' && t2.kind === 'book') {
    const s1 = listStacks().find(st => st.bookIds.includes(t1.id));
    const s2 = listStacks().find(st => st.bookIds.includes(t2.id));
    if (s1 && s2 && s1.id === s2.id) return null;
    if (s1 && !s2) {
      result = addToStack(s1.id, [t2.id]);
      msg = `已捏合并入「${result.name}」`;
      undo = () => { removeFromStacks([t2.id]); triggerCloudSyncSoon(); renderLibrary(); };
    } else if (s2 && !s1) {
      result = addToStack(s2.id, [t1.id]);
      msg = `已捏合并入「${result.name}」`;
      undo = () => { removeFromStacks([t1.id]); triggerCloudSyncSoon(); renderLibrary(); };
    } else if (s1 && s2) {
      const snap2 = { name: s2.name, ids: [...s2.bookIds] };
      result = addToStack(s1.id, snap2.ids);
      msg = `已将「${snap2.name}」并入「${result.name}」`;
      undo = () => { createStack(snap2.name, snap2.ids); triggerCloudSyncSoon(); renderLibrary(); };
    } else {
      result = createStack(defaultStackName(listStacks()), [t1.id, t2.id]);
      msg = `已双指合并为「${result.name}」`;
      undo = () => { dissolveStack(result.id); triggerCloudSyncSoon(); renderLibrary(); };
    }
  } else if (t1.kind === 'stack' && t2.kind === 'book') {
    result = addToStack(t1.id, [t2.id]);
    msg = `已并入「${result?.name || '卡片堆'}」`;
    undo = () => { removeFromStacks([t2.id]); triggerCloudSyncSoon(); renderLibrary(); };
  } else if (t1.kind === 'book' && t2.kind === 'stack') {
    result = addToStack(t2.id, [t1.id]);
    msg = `已并入「${result?.name || '卡片堆'}」`;
    undo = () => { removeFromStacks([t1.id]); triggerCloudSyncSoon(); renderLibrary(); };
  } else if (t1.kind === 'stack' && t2.kind === 'stack') {
    const src = getStack(t2.id);
    const dst = getStack(t1.id);
    if (!src || !dst) return null;
    const snapSrc = { name: src.name, ids: [...src.bookIds] };
    result = addToStack(dst.id, snapSrc.ids);
    msg = `已合并两个卡片堆至「${result?.name || dst.name}」`;
    undo = () => { createStack(snapSrc.name, snapSrc.ids); triggerCloudSyncSoon(); renderLibrary(); };
  }
  if (!result) return null;
  haptic('success');
  triggerCloudSyncSoon();
  await renderLibrary({ focus: 'stack:' + result.id });
  toast(msg, 4000, undo);
  return result;
}

function bindStackGestures(sec, card, head, actsEl, s, members) {
  let hold = null, sx = 0, sy = 0, pid = null, swiping = false, dragging = false, held = false, dx = 0, moved = false;
  let overTrash = false, overEdge = false, ghost = null, ghostOffX = 0, ghostOffY = 0, hoverTarget = null, swipeOpened = false;
  const openShift = -148;
  const preventTouch = ev => { if (swiping || dragging) ev.preventDefault(); };
  const clearHold = () => { clearTimeout(hold); hold = null; };
  const clearHover = () => {
    if (hoverTarget?.el) {
      hoverTarget.el.classList.remove('drop-target');
      hoverTarget.el.removeAttribute('data-drop-hint');
    }
    hoverTarget = null;
  };
  const closeSwipe = () => {
    swiping = false;
    swipeOpened = false;
    dx = 0;
    card.classList.remove('swiping');
    card.style.transform = '';
    actsEl?.classList.remove('show');
    window.removeEventListener('touchmove', preventTouch, { passive: false });
  };
  const snapOpen = () => {
    closeOpenSwipes();
    swiping = false;
    swipeOpened = true;
    dx = openShift;
    card.classList.remove('swiping');
    card.style.transform = `translate3d(${openShift}px, 0, 0)`;
    actsEl?.classList.add('show');
    haptic('light');
    activeSwipeClose = closeSwipe;
    window.removeEventListener('touchmove', preventTouch, { passive: false });
  };
  const endDrag = () => {
    activeDragCleanups.delete(endDrag);
    dragging = false;
    overTrash = false;
    overEdge = false;
    showTrashZone(false, false);
    showEdgeDockZone(false, false);
    sec.style.opacity = '';
    ghost?.remove();
    ghost = null;
    clearHover();
    const pane = $('#pane-shelf');
    if (pane) pane.style.overflow = '';
    document.documentElement.style.touchAction = '';
    window.removeEventListener('touchmove', preventTouch, { passive: false });
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
  };
  const startLift = (cx, cy, pointerId) => {
    cleanupDragGhosts();
    closeOpenSwipes();
    dragging = true;
    held = true;
    moved = false;
    overTrash = false;
    overEdge = false;
    const rect = card.getBoundingClientRect();
    ghostOffX = cx - rect.left;
    ghostOffY = cy - rect.top;
    ghost = card.cloneNode(true);
    ghost.className = 'stack-card drag-ghost';
    ghost.style.width = rect.width + 'px';
    ghost.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0) scale(1.03)`;
    document.body.appendChild(ghost);
    activeDragCleanups.add(endDrag);
    sec.style.opacity = '.38';
    showTrashZone(true, false);
    showEdgeDockZone(true, false);
    const pane = $('#pane-shelf');
    if (pane) pane.style.overflow = 'hidden';
    document.documentElement.style.touchAction = 'none';
    haptic('lift');
    try { head.setPointerCapture(pointerId); } catch {}
    window.addEventListener('touchmove', preventTouch, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };
  head.addEventListener('pointerdown', e => {
    if (e.button != null && e.button !== 0) return;
    if (swipeOpened) { closeOpenSwipes(); held = true; return; }
    closeOpenSwipes();
    sx = e.clientX; sy = e.clientY; pid = e.pointerId;
    swiping = false; dragging = false; held = false; dx = 0; moved = false;
    clearHold();
    if (pickMode) return;
    hold = setTimeout(() => {
      hold = null;
      if (swiping || dragging || pinchMergingCards || pid !== e.pointerId) return;
      startLift(sx, sy, e.pointerId);
    }, 340);
  });
  head.addEventListener('pointermove', e => {
    if (pid !== e.pointerId || pickMode || pinchMergingCards) return;
    const mx = e.clientX - sx, my = e.clientY - sy;
    if (!swiping && !dragging) {
      if (mx < -10 && Math.abs(mx) > Math.abs(my) * 1.25) {
        clearHold();
        swiping = true;
        card.classList.add('swiping');
        try { head.setPointerCapture(e.pointerId); } catch {}
        window.addEventListener('touchmove', preventTouch, { passive: false });
      } else if (Math.abs(mx) > 10 || Math.abs(my) > 10) {
        clearHold();
      }
    }
    if (swiping) {
      dx = Math.max(-176, Math.min(0, mx));
      card.style.transform = `translate3d(${dx}px, 0, 0)`;
      actsEl?.classList.toggle('show', dx < -18);
    } else if (dragging && ghost) {
      const dragDist = Math.hypot(mx, my);
      if (dragDist > 12) moved = true;
      ghost.style.transform = `translate3d(${e.clientX - ghostOffX}px, ${e.clientY - ghostOffY}px, 0) scale(1.03)`;
      const trash = dragDist >= 48 && inTrashZone(e.clientX, e.clientY);
      const edge = !trash && dragDist >= 32 && inRightEdgeZone(e.clientX);
      if (trash !== overTrash) { overTrash = trash; showTrashZone(true, overTrash); if (overTrash) haptic('light'); }
      if (edge !== overEdge) { overEdge = edge; showEdgeDockZone(true, overEdge); if (overEdge) haptic('light'); }
      if (overTrash || overEdge) {
        clearHover();
      } else {
        const hit = findDropTarget(e.clientX, e.clientY, '', s.id);
        if (hit?.el !== hoverTarget?.el) {
          clearHover();
          hoverTarget = hit;
          if (hoverTarget?.el) {
            hoverTarget.el.classList.add('drop-target');
            hoverTarget.el.setAttribute('data-drop-hint', '松手合并');
          }
        }
      }
    }
  });
  const finish = async e => {
    if (pid !== e.pointerId) return;
    pid = null;
    clearHold();
    const up = e.type === 'pointerup';
    if (swiping) {
      const curDx = dx;
      held = true;
      peekSwipedAt = Date.now();
      if (up && curDx <= -48) snapOpen();
      else closeSwipe();
    } else if (dragging) {
      const dragDist = Math.hypot(e.clientX - sx, e.clientY - sy);
      const droppedTrash = up && moved && dragDist >= 48 && overTrash && inTrashZone(e.clientX, e.clientY);
      const droppedEdge = up && !droppedTrash && moved && dragDist >= 32 && (overEdge || inRightEdgeZone(e.clientX));
      const drop = (up && !droppedTrash && !droppedEdge) ? (hoverTarget || findDropTarget(e.clientX, e.clientY, '', s.id)) : null;
      const didMove = moved;
      endDrag();
      held = true;
      peekSwipedAt = Date.now();
      if (droppedEdge) {
        await dockToRightEdge({ kind: 'stack', id: s.id, title: s.name, subtitle: `${members.length} 本` });
      } else if (droppedTrash) {
        await dissolveStackWithUndo(s, members, sec);
      } else if (drop) {
        await mergeShelfTargets(drop, { kind: 'stack', id: s.id, el: sec });
      } else if (up && !didMove) {
        jiggleStackId = jiggleStackId === s.id ? null : s.id;
        haptic('light');
        await renderLibrary({ anchor: 'stack:' + s.id });
      }
    }
  };
  head.addEventListener('pointerup', finish);
  head.addEventListener('pointercancel', finish);
  head.addEventListener('contextmenu', e => e.preventDefault());
  head.onclick = () => {
    if (held) { held = false; return; }
    if (swipeOpened) { closeOpenSwipes(); return; }
    if (jiggleStackId) { clearStackJiggle(); return; }
    toggleStack(s.id, true);
  };
}

function stackBlock(s, members, shown, open, q) {
  const sec = node('section', 'stack ' + (open ? 'is-open' : 'is-collapsed'));
  if (open && fanId === s.id) sec.classList.add('fanning');
  if (!open && settleId === s.id) sec.classList.add('settling');
  if (!open && jiggleStackId === s.id) sec.classList.add('jiggling');
  sec.setAttribute('role', 'listitem');
  sec.dataset.stack = s.id;
  sec.dataset.anchor = 'stack:' + s.id;
  const card = node('div', 'stack-card');
  const head = node('button', 'stack-head');
  head.type = 'button';
  head.id = 'stack-head-' + s.id;
  head.dataset.focus = 'stack:' + s.id;
  head.dataset.anchor = 'head:' + s.id;
  head.setAttribute('aria-expanded', open ? 'true' : 'false');
  head.setAttribute('aria-controls', 'stack-items-' + s.id);
  head.setAttribute('aria-label', `卡片堆「${s.name}」，${members.length} 项`);
  const text = node('span', 'stack-text');
  const nameSpan = node('span', 'stack-name', s.name);
  if (open) {
    nameSpan.dataset.inlineRename = s.id;
    nameSpan.title = '轻点直接改名';
    nameSpan.onclick = e => {
      e.stopPropagation();
      e.preventDefault();
      startInlineStackRename(s.id, nameSpan);
    };
  }
  text.appendChild(nameSpan);
  const partial = q && shown.length < members.length;
  let fan = null;
  if (!open) {
    fan = node('span', 'stack-fan');
    fan.setAttribute('aria-hidden', 'true');
    shown.slice(0, 3).reverse().forEach((m, idx, arr) => {
      const av = avatarNode(m, true);
      av.style.setProperty('--k', arr.length - 1 - idx);
      fan.appendChild(av);
    });
    const titles = shown.slice(0, 3).map(m => m.title || '未命名').join(' · ');
    const preview = node('span', 'stack-preview', (partial ? `${shown.length} 项匹配 · ` : '') + titles);
    preview.id = 'stack-preview-' + s.id;
    head.setAttribute('aria-describedby', preview.id);
    text.appendChild(preview);
  }
  const side = node('span', 'stack-side');
  const count = node('span', 'stack-count', String(members.length));
  count.setAttribute('aria-hidden', 'true');
  side.appendChild(count);
  side.insertAdjacentHTML('beforeend', SVG.chev.replace('<svg', '<svg class="stack-chev"'));
  if (fan) head.append(fan, text, side); else head.append(text, side);
  card.appendChild(head);

  const items = node('div', 'stack-items');
  items.id = 'stack-items-' + s.id;
  items.setAttribute('role', 'list');
  items.setAttribute('aria-labelledby', head.id);
  items.hidden = !open;
  if (open) {
    head.onclick = () => toggleStack(s.id, false);
    const collapse = node('button', 'stack-collapse', '收起');
    collapse.type = 'button';
    collapse.dataset.focus = 'collapse:' + s.id;
    collapse.setAttribute('aria-controls', items.id);
    collapse.onclick = () => toggleStack(s.id, false);
    const more = node('button', 'stack-more-btn');
    more.type = 'button';
    more.innerHTML = SVG.more;
    more.dataset.focus = 'more:' + s.id;
    more.title = '更多';
    more.setAttribute('aria-label', `「${s.name}」的更多操作`);
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    more.setAttribute('aria-controls', 'stack-menu-' + s.id);
    const menu = node('div', 'stack-menu');
    menu.id = 'stack-menu-' + s.id;
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    const item = (label, cls, fn) => {
      const b = node('button', cls, label);
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.onclick = fn;
      menu.appendChild(b);
    };
    item('重命名', 'stack-rename', () => {
      closeStackMenus();
      startInlineStackRename(s.id);
    });
    item('分享给微信/QQ', 'stack-share', () => {
      closeStackMenus();
      shareReadingItem({ kind: 'stack', id: s.id });
    });
    item('解散', 'stack-ungroup danger', () => {
      closeStackMenus();
      dissolveStackWithUndo(s, members, sec);
    });
    more.onclick = () => {
      const show = menu.hidden;
      closeStackMenus();
      if (!show) return;
      menu.hidden = false;
      more.setAttribute('aria-expanded', 'true');
      menu.querySelector('button')?.focus();
    };
    card.append(collapse, more, menu);
    shown.forEach((m, i) => items.appendChild(bookRow(m, s, i)));
    if (partial) items.appendChild(node('p', 'stack-more', `另有 ${members.length - shown.length} 项不匹配`));
    sec.append(card, items);
  } else {
    const swipeWrap = node('div', 'stack-swipe-wrap');
    const actsEl = node('div', 'stack-swipe-acts');
    const shBtn = node('button', 'swipe-pill share', '分享');
    shBtn.type = 'button';
    shBtn.onclick = ev => {
      ev.stopPropagation();
      closeOpenSwipes();
      shareReadingItem({ kind: 'stack', id: s.id });
    };
    const delBtn = node('button', 'swipe-pill del', '删除');
    delBtn.type = 'button';
    delBtn.onclick = ev => {
      ev.stopPropagation();
      closeOpenSwipes();
      removeStackLikeApp(s, members, sec);
    };
    actsEl.append(shBtn, delBtn);
    swipeWrap.append(actsEl, card);
    bindStackGestures(sec, card, head, actsEl, s, members);
    sec.append(swipeWrap, items);
    if (jiggleStackId === s.id) {
      const xBadge = node('button', 'stack-x-badge', '×');
      xBadge.type = 'button';
      xBadge.setAttribute('aria-label', `删除卡片堆「${s.name}」`);
      xBadge.onclick = ev => {
        ev.stopPropagation();
        removeStackLikeApp(s, members, sec);
      };
      sec.appendChild(xBadge);
    }
  }
  return sec;
}

async function toggleStack(id, open) {
  cleanupDragGhosts();
  closeStackMenus();
  const sec = findKeyed('data-anchor', 'stack:' + id);
  if (!open && sec && !reduceMotion()) { sec.classList.add('folding'); await wait(170); }
  if (shelfQuery()) searchOpen.set(id, open);
  else setStackCollapsed(id, !open);
  if (open) fanId = id; else settleId = id;
  try { await renderLibrary({ anchor: 'head:' + id, focus: 'stack:' + id }); }
  finally { fanId = null; settleId = null; }
}

function syncFindBar() {
  const bar = $('#find-bar');
  if (bar) bar.hidden = !findOpen;
}
function openShelfFind() {
  findOpen = true;
  syncFindBar();
  $('#pane-shelf')?.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  $('#search')?.focus({ preventScroll: true });
}
function closeShelfFind() {
  const had = !!$('#search').value;
  findOpen = false;
  $('#search').value = '';
  syncFindBar();
  if (had) renderLibrary();
}

async function renderLibrary(opts = {}) {
  if (!opts || opts instanceof Event) opts = {};
  cleanupDragGhosts();
  const books = await db.all('books');
  const readerOn = isPluginEnabled('reading-cosmos');
  document.documentElement.classList.toggle('plugin-reader-off', !readerOn);
  $('#zone-agent-hub')?.classList.toggle('compact', readerOn && books.length > 0);
  const live = new Set(books.map(b => b.id));
  for (const id of [...picked]) if (!live.has(id)) picked.delete(id);
  if (pickMode && !books.length) { pickMode = false; picked.clear(); }
  const stacks = reconcileStacks(live);
  const raw = $('#search').value.trim();
  const q = raw.toLowerCase();
  if (q !== lastQuery) { searchOpen.clear(); lastQuery = q; }
  if (q) findOpen = true;
  syncFindBar();
  const sort = currentSort();
  const sorted = books.slice();
  sortBooks(sorted, sort);
  shelfOrder = sorted.map(b => b.id);
  const stackByBook = new Map();
  for (const s of stacks) for (const id of s.bookIds) stackByBook.set(id, s);

  const pane = $('#pane-shelf');
  const focus = opts.focus !== undefined ? opts.focus : focusKey();
  const anchorEl = findKeyed('data-anchor', opts.anchor);
  const anchorTop = anchorEl ? paneOffset(anchorEl) : null;

  const frag = document.createDocumentFragment();
  const seen = new Set();
  let shownCount = 0;
  for (const b of sorted) {
    const s = stackByBook.get(b.id);
    if (!s) {
      if (q && !bookMatches(b, q)) continue;
      frag.appendChild(bookRow(b, null));
      shownCount++;
      continue;
    }
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    const members = sorted.filter(x => stackByBook.get(x.id) === s);
    const nameHit = q && s.name.toLowerCase().includes(q);
    const shown = !q || nameHit ? members : members.filter(m => bookMatches(m, q));
    if (!shown.length) continue;
    const open = q ? (searchOpen.has(s.id) ? searchOpen.get(s.id) : true) : !s.collapsed;
    frag.appendChild(stackBlock(s, members, shown, open, q));
    shownCount += shown.length;
  }
  $('#grid').replaceChildren(frag);
  $('#library').classList.toggle('picking', pickMode);
  $('#pick-bar').hidden = !pickMode;
  updatePickBar();

  $('#empty').classList.toggle('hidden', books.length > 0);
  $('#no-match').classList.toggle('hidden', !q || shownCount > 0 || books.length === 0);
  $('#search-chip').classList.toggle('hidden', !q);

  if (opts.restore) {
    pane.scrollTop = opts.restore.scroll || 0;
    restoreFocus(opts.restore.focus);
  } else {
    if (anchorTop != null) {
      const now = findKeyed('data-anchor', opts.anchor);
      if (now) pane.scrollTop += paneOffset(now) - anchorTop;
    }
    const el = restoreFocus(focus);
    if (opts.reveal && el) el.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }

  const sub = $('#shelf-sub');
  sub.textContent = !books.length ? ''
    : pickMode ? '轻点选择，长按也可以进入整理'
      : q ? `找到 ${shownCount} 项`
        : '';
  paintSort();
  if ($('#storage-info')) $('#storage-info').textContent = '';
  if (books.length && !localStorage.getItem('rr-hint-panes') && !$('#reader').classList.contains('active')) {
    localStorage.setItem('rr-hint-panes', '1');
    setTimeout(() => toast('划线和摘录会进入「知识」，也会在「星海」里相连', 3600), 600);
  }
}

function pickedInOrder() { return shelfOrder.filter(id => picked.has(id)); }
function syncStackDialog() {
  const pick = stackDialog?.mode === 'pick';
  const target = pick ? $('#stack-target').value : '';
  $('#stack-name-field').classList.toggle('hidden', !!target);
  const n = stackDialog?.ids?.length || 0;
  $('#stack-save').textContent = pick ? (target ? '加入' : '建堆') : '完成';
  $('#stack-desc').textContent = !pick ? '' : target ? `把 ${n} 项加进这一叠。` : `把 ${n} 项叠成一摞，随时可以散开。`;
}
function openStackDialog(opts) {
  const stacks = listStacks();
  const pick = opts.mode === 'pick';
  if (pick && opts.ids.length < 2 && !stacks.length) { toast('至少选两项'); return; }
  stackDialog = { ...opts, returnFocus: opts.returnFocus || focusKey() };
  $('#stack-heading').textContent = pick ? '建堆' : '重命名';
  const sel = $('#stack-target');
  sel.replaceChildren();
  $('#stack-target-field').classList.toggle('hidden', !pick || !stacks.length);
  if (pick) {
    if (opts.ids.length >= 2) sel.append(new Option('新的一叠', ''));
    for (const s of stacks) sel.append(new Option(`${s.name} · ${s.bookIds.length}`, s.id));
    sel.selectedIndex = 0;
  }
  $('#stack-name').value = pick ? defaultStackName(stacks) : (getStack(opts.stackId)?.name || '');
  syncStackDialog();
  $('#stack-mask').classList.remove('hidden');
  setTimeout(() => {
    const field = $('#stack-name-field').classList.contains('hidden') ? sel : $('#stack-name');
    field.focus();
    field.select?.();
  }, 30);
}
function closeStackDialog(refocus = true) {
  if ($('#stack-mask').classList.contains('hidden')) return false;
  const back = stackDialog?.returnFocus;
  $('#stack-mask').classList.add('hidden');
  stackDialog = null;
  if (refocus && back) restoreFocus(back);
  return true;
}
$('#stack-target').onchange = syncStackDialog;
$('#stack-cancel').onclick = () => closeStackDialog();
$('#stack-mask').addEventListener('click', e => { if (e.target === e.currentTarget) closeStackDialog(); });
$('#stack-dialog').onsubmit = async e => {
  e.preventDefault();
  const d = stackDialog;
  if (!d) return;
  if (d.mode === 'rename') {
    const s = renameStack(d.stackId, $('#stack-name').value);
    if (!s) { toast('名字不能为空'); return; }
    closeStackDialog(false);
    toast(`已改名为「${s.name}」`);
    await renderLibrary({ anchor: 'stack:' + s.id, focus: 'stack:' + s.id });
    return;
  }
  const target = $('#stack-target').value;
  let s;
  if (target) s = addToStack(target, d.ids);
  else if (d.ids.length < 2) { toast('至少选两项'); return; }
  else s = createStack($('#stack-name').value, d.ids);
  if (!s) { toast('没有成功，请再试一次'); return; }
  closeStackDialog(false);
  pickMode = false;
  picked.clear();
  toast(target ? `已加入「${s.name}」` : `已建堆「${s.name}」`);
  await renderLibrary({ focus: 'stack:' + s.id, reveal: true });
};

const isReaderSpaceActive = () =>
  document.documentElement.classList.contains('in-bot-reader') ||
  document.documentElement.classList.contains('legacy-reader-home');
const isBotModalBlockingReader = () =>
  ['#auth-gate', '#ai-mask', '#note-mask', '#settings-mask', '#stack-mask', '#intent-mask', '#command-mask', '#peek-mask', '#lib-panel', '#note-editor', '#zone-chat-modal', '#zone-bots-mask', '#zone-profile-mask', '#zone-connect-view']
    .some(sel => { const el = document.querySelector(sel); return el && !el.classList.contains('hidden'); })
  || !!document.querySelector('.zg-sheet-mask');

const SPACES = ['shelf', 'knowledge', 'graph'];
function stepSpace(delta) {
  if (!isReaderSpaceActive()) return;
  const i = SPACES.indexOf(currentPane());
  const next = SPACES[Math.max(0, Math.min(SPACES.length - 1, i + delta))];
  showPane(next || SPACES[i], { whisper: true });
}
function intentOpen() { return !$('#intent-mask').classList.contains('hidden'); }
function syncIntentTiles() {
  const pane = currentPane();
  document.querySelectorAll('#intent-sheet [data-for]').forEach(btn => {
    const scope = (btn.dataset.for || '').split(/\s+/);
    btn.hidden = scope.length > 0 && scope[0] !== '' && !scope.includes(pane);
  });
}
function openIntent() {
  syncIntentTiles();
  $('#intent-mask').classList.remove('hidden');
  $('#spatial-bar')?.setAttribute('aria-expanded', 'true');
  [...document.querySelectorAll('#intent-sheet .menu-item')].find(b => !b.hidden)?.focus();
}
function closeIntent(refocus = true) {
  if (!intentOpen()) return false;
  $('#intent-mask').classList.add('hidden');
  $('#spatial-bar')?.setAttribute('aria-expanded', 'false');
  if (refocus) $('#spatial-bar')?.focus();
  return true;
}
function openActiveSearch() {
  const pane = currentPane();
  if (pane === 'knowledge') { setKnowledgeFind(true); return; }
  if (pane === 'graph') { setGraphSearch(true); return; }
  openShelfFind();
}
$('#intent-mask').addEventListener('click', e => { if (e.target === e.currentTarget) closeIntent(); });
$('#intent-sheet').addEventListener('click', e => {
  const tab = e.target.closest('[data-pane]');
  if (tab) { closeIntent(false); return; }
  const item = e.target.closest('.menu-item');
  if (item && item.id !== 'btn-appearance' && item.id !== 'graph-mood') closeIntent(false);
});
$('#btn-intent-search')?.addEventListener('click', () => openActiveSearch());
$('#btn-find-close')?.addEventListener('click', () => closeShelfFind());
$('#btn-import')?.addEventListener('click', () => $('#file-input').click());
$('#btn-empty-import')?.addEventListener('click', () => $('#file-input').click());
$('#btn-select-mode')?.addEventListener('click', () => startPick(null));
$('#peek-close')?.addEventListener('click', () => closeBookPeek());
$('#peek-mask')?.addEventListener('click', e => { if (e.target === e.currentTarget) closeBookPeek(); });
$('#peek-open')?.addEventListener('click', () => { const id = peekBookId; closeBookPeek(); if (id) openBook(id); });

let command = null;
(function bindSpatialBar() {
  const bar = $('#spatial-bar');
  if (!bar) return;
  let sx = 0, sy = 0, lastStepX = 0, pid = null, swiped = false, hold = null;
  const cancelHold = () => { clearTimeout(hold); hold = null; };
  bar.addEventListener('pointerdown', e => {
    if (!isReaderSpaceActive() || isBotModalBlockingReader() || (e.button != null && e.button !== 0)) return;
    sx = lastStepX = e.clientX; sy = e.clientY; pid = e.pointerId; swiped = false;
    try { bar.setPointerCapture(e.pointerId); } catch {}
    cancelHold();
    hold = setTimeout(() => {
      hold = null;
      if (!isReaderSpaceActive() || isBotModalBlockingReader()) return;
      swiped = true;
      haptic('medium');
      command?.openBar({ listen: speechSupported() });
    }, 260);
  });
  bar.addEventListener('pointermove', e => {
    if (!isReaderSpaceActive() || isBotModalBlockingReader()) { cancelHold(); return; }
    if (pid !== e.pointerId) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.hypot(dx, dy) > 10) cancelHold();
    if (dy < -22 && Math.abs(dy) > Math.abs(dx) * 1.15 && !swiped) {
      swiped = true;
      haptic('light');
      closeIntent(false);
      command?.openBar({ listen: false });
      return;
    }
    const stepDelta = e.clientX - lastStepX;
    if (Math.abs(stepDelta) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.1) {
      swiped = true;
      lastStepX = e.clientX;
      haptic('light');
      stepSpace(stepDelta < 0 ? 1 : -1);
    }
  });
  bar.addEventListener('pointerup', e => {
    if (!isReaderSpaceActive() || pid !== e.pointerId) return;
    pid = null;
    cancelHold();
    if (swiped) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      swiped = true;
      haptic('light');
      stepSpace(dx < 0 ? 1 : -1);
    } else if (dy < -20 && Math.abs(dy) > Math.abs(dx)) {
      swiped = true;
      haptic('light');
      command?.openBar({ listen: false });
    }
  });
  bar.addEventListener('pointercancel', () => { pid = null; cancelHold(); });
  bar.addEventListener('lostpointercapture', () => { pid = null; cancelHold(); });
  window.addEventListener('blur', () => { pid = null; cancelHold(); });
  bar.onclick = () => {
    if (!isReaderSpaceActive() || isBotModalBlockingReader()) return;
    if (swiped) { swiped = false; return; }
    haptic('light');
    if (intentOpen()) closeIntent(); else openIntent();
  };
})();

(function bindSpatialGestures() {
  const lib = $('#library');
  if (!lib) return;
  let sx = 0, sy = 0, st = 0, pid = null, atTop = false, edge = false, lastTouchSpaceAt = 0;
  const blocked = () => pickMode || !lib.classList.contains('active')
    || !isReaderSpaceActive()
    || isBotModalBlockingReader();
  let tsx = 0, tsy = 0, tlx = 0, tly = 0, tst = 0, tActive = false, tEdge = false, tAtTop = false;
  lib.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || blocked()) { tActive = false; return; }
    const t = e.touches[0];
    if (e.target.closest('input, textarea, select, #spatial-bar, .stack-menu, .graph-card, .hud-search')) { tActive = false; return; }
    const pane = currentPane();
    tEdge = t.clientX <= 36 || t.clientX >= window.innerWidth - 36;
    if (pane === 'graph' && !tEdge) { tActive = false; return; }
    if (pane === 'shelf' && !tEdge && e.target.closest('.book')) { tActive = false; return; }
    tsx = tlx = t.clientX; tsy = tly = t.clientY; tst = Date.now(); tActive = true;
    const scroller = $('#pane-' + pane);
    tAtTop = !!(scroller && scroller.scrollTop <= 0);
  }, { passive: true });
  lib.addEventListener('touchmove', e => {
    if (!tActive || e.touches.length !== 1) { tActive = false; return; }
    tlx = e.touches[0].clientX; tly = e.touches[0].clientY;
  }, { passive: true });
  lib.addEventListener('touchend', e => {
    if (!tActive) return;
    tActive = false;
    if (Date.now() - peekSwipedAt < 340 || blocked()) return;
    const t = e.changedTouches?.[0];
    const ex = t ? t.clientX : tlx, ey = t ? t.clientY : tly;
    const dx = ex - tsx, dy = ey - tsy, dt = Date.now() - tst;
    if (dt > 750) return;
    const pane = currentPane();
    const minDx = tEdge ? 34 : 44;
    if (Math.abs(dx) >= minDx && Math.abs(dx) > Math.abs(dy) * 1.2) {
      lastTouchSpaceAt = Date.now();
      haptic('light');
      stepSpace(dx < 0 ? 1 : -1);
      return;
    }
    if (pane !== 'graph' && tAtTop && dy > 56 && dy > Math.abs(dx) * 1.5) {
      lastTouchSpaceAt = Date.now();
      openActiveSearch();
    }
  }, { passive: true });
  lib.addEventListener('touchcancel', () => { tActive = false; }, { passive: true });
  lib.addEventListener('pointerdown', e => {
    if (e.button != null && e.button !== 0) return;
    if (blocked()) return;
    if (e.target.closest('input, textarea, select, #spatial-bar, .stack-menu, .graph-card, .hud-search')) return;
    const pane = currentPane();
    edge = e.clientX <= 36 || e.clientX >= window.innerWidth - 36;
    if (pane === 'graph' && !edge) return;
    if (pane === 'shelf' && !edge && e.target.closest('.book')) return;
    sx = e.clientX; sy = e.clientY; st = Date.now(); pid = e.pointerId;
    const scroller = $('#pane-' + pane);
    atTop = !!(scroller && scroller.scrollTop <= 0);
  }, { passive: true });
  lib.addEventListener('pointerup', e => {
    if (pid !== e.pointerId) return;
    pid = null;
    if (Date.now() - lastTouchSpaceAt < 380 || Date.now() - peekSwipedAt < 380) return;
    if (blocked()) return;
    const dt = Date.now() - st;
    if (dt > 750) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    const pane = currentPane();
    const minDx = edge ? 34 : 48;
    if (Math.abs(dx) >= minDx && Math.abs(dx) > Math.abs(dy) * 1.25) {
      haptic('light');
      stepSpace(dx < 0 ? 1 : -1);
      return;
    }
    if (pane !== 'graph' && atTop && dy > 52 && dy > Math.abs(dx) * 1.5) {
      openActiveSearch();
    }
  }, { passive: true });
  lib.addEventListener('pointercancel', () => { pid = null; }, { passive: true });
})();

(function bindCardPinchMerge() {
  const pane = $('#pane-shelf');
  if (!pane) return;
  const pts = new Map();
  let pair = null, d0 = 0, lastRatio = 1, readyBuzz = false;
  let stackGest = null;
  const resolveTarget = node => {
    if (!node?.closest) return null;
    const stackEl = node.closest('.stack[data-stack]');
    if (stackEl && stackEl.classList.contains('is-collapsed')) {
      return { kind: 'stack', id: stackEl.dataset.stack, el: stackEl, stackId: stackEl.dataset.stack, collapsed: true };
    }
    const bookEl = node.closest('.book[data-id]');
    if (bookEl) {
      return { kind: 'book', id: bookEl.dataset.id, el: bookEl, stackId: stackEl?.dataset.stack || null, stackEl, collapsed: false };
    }
    if (stackEl) {
      return { kind: 'stack', id: stackEl.dataset.stack, el: stackEl, stackId: stackEl.dataset.stack, collapsed: false };
    }
    return null;
  };
  const findStackBetween = (y1, y2) => {
    const minY = Math.min(y1, y2) - 28;
    const maxY = Math.max(y1, y2) + 28;
    for (const stEl of pane.querySelectorAll('.stack[data-stack]')) {
      const r = stEl.getBoundingClientRect();
      if (r.bottom >= minY && r.top <= maxY) return stEl;
    }
    return null;
  };
  const resetPairVisual = () => {
    const wasPinchActive = !!(pair || stackGest || pinchMergingCards);
    if (pair) {
      for (const t of pair) {
        t.el.classList.remove('pinch-merging', 'pinch-merge-ready');
        t.el.style.transform = '';
      }
    }
    if (stackGest) {
      stackGest.el.classList.remove('stack-spreading', 'stack-collapsing');
      const card = stackGest.el.querySelector('.stack-card');
      if (card) card.style.transform = '';
      const items = stackGest.el.querySelector('.stack-items');
      if (items) items.style.transform = '';
    }
    pair = null; stackGest = null; d0 = 0; lastRatio = 1; readyBuzz = false;
    if (wasPinchActive) {
      lastShelfMultiTouchAt = Date.now();
      setTimeout(() => { pinchMergingCards = false; }, 220);
    }
  };
  pane.addEventListener('pointerdown', e => {
    if (!isReaderSpaceActive() || isBotModalBlockingReader() || pickMode || currentPane() !== 'shelf') return;
    const target = resolveTarget(e.target);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, target });
    if (pts.size === 2) {
      const [p1, p2] = [...pts.values()];
      const t1 = p1.target, t2 = p2.target;
      const sameStack = !!(t1 && t2 && t1.stackId && t1.stackId === t2.stackId);
      const singleStackTouch = (t1?.stackId && !t2) ? t1 : ((t2?.stackId && !t1) ? t2 : null);
      const primaryStack = sameStack ? t1 : singleStackTouch;
      const stackEl = primaryStack
        ? (primaryStack.el.classList.contains('stack') ? primaryStack.el : primaryStack.stackEl)
        : ((!t1 && !t2) ? findStackBetween(p1.y, p2.y) : null);
      if (stackEl) {
        cleanupDragGhosts();
        lastShelfMultiTouchAt = Date.now();
        pinchMergingCards = true;
        const collapsed = stackEl.classList.contains('is-collapsed');
        stackGest = {
          mode: collapsed ? 'expand' : 'collapse',
          stackId: stackEl.dataset.stack,
          el: stackEl,
          dy0: Math.max(12, Math.abs(p1.y - p2.y)),
          dx0: Math.max(12, Math.abs(p1.x - p2.x)),
          ready: false
        };
        stackEl.classList.add(collapsed ? 'stack-spreading' : 'stack-collapsing');
        return;
      }
      const distinct = t1 && t2 && !(t1.kind === t2.kind && t1.id === t2.id)
        && !(t1.kind === 'book' && t2.kind === 'book' && t1.stackId && t1.stackId === t2.stackId);
      if (distinct) {
        cleanupDragGhosts();
        lastShelfMultiTouchAt = Date.now();
        pinchMergingCards = true;
        pair = [t1, t2];
        d0 = Math.max(12, Math.hypot(p1.x - p2.x, p1.y - p2.y));
        lastRatio = 1;
        readyBuzz = false;
        t1.el.classList.add('pinch-merging');
        t2.el.classList.add('pinch-merging');
      }
    }
  }, { passive: true });
  pane.addEventListener('pointermove', e => {
    const rec = pts.get(e.pointerId);
    if (!rec) return;
    rec.x = e.clientX; rec.y = e.clientY;
    if (pts.size < 2 || (!stackGest && !pair)) return;
    lastShelfMultiTouchAt = Date.now();
    const [p1, p2] = [...pts.values()];
    if (!stackGest && pair) {
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      const collapsedTarget = pair.find(t => t.kind === 'stack' && t.collapsed);
      if (collapsedTarget && d > d0 * 1.12) {
        for (const t of pair) {
          t.el.classList.remove('pinch-merging', 'pinch-merge-ready');
          t.el.style.transform = '';
        }
        pair = null;
        stackGest = {
          mode: 'expand',
          stackId: collapsedTarget.stackId,
          el: collapsedTarget.el,
          dy0: Math.max(12, d0 * 0.7),
          dx0: Math.max(12, Math.abs(p1.x - p2.x)),
          ready: true
        };
        collapsedTarget.el.classList.add('stack-spreading');
      }
    }
    if (stackGest) {
      const dy = Math.abs(p1.y - p2.y);
      const dx = Math.abs(p1.x - p2.x);
      const dyRatio = dy / stackGest.dy0;
      const dxDelta = Math.abs(dx - stackGest.dx0);
      if (stackGest.mode === 'expand') {
        const dyGrow = dy - stackGest.dy0;
        const stretch = Math.max(1, Math.min(1.14, 1 + Math.max(0, dyGrow) / 360));
        const card = stackGest.el.querySelector('.stack-card');
        if (card) card.style.transform = `scaleY(${stretch.toFixed(3)})`;
        stackGest.ready = dyRatio >= 1.20 && dyGrow >= 16 && dyGrow >= dxDelta * 0.65;
      } else {
        const dyShrink = stackGest.dy0 - dy;
        const squeeze = Math.max(0.86, Math.min(1, 1 - Math.max(0, dyShrink) / 420));
        const items = stackGest.el.querySelector('.stack-items');
        if (items) items.style.transform = `scaleY(${squeeze.toFixed(3)})`;
        stackGest.ready = dyRatio <= 0.80 && dyShrink >= 16 && dyShrink >= dxDelta * 0.65;
      }
      return;
    }
    if (!pair || !d0) return;
    const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
    const ratio = d / d0;
    lastRatio = ratio;
    const pull = Math.max(0, Math.min(0.46, (1 - ratio) * 1.45));
    const r1 = pair[0].el.getBoundingClientRect();
    const r2 = pair[1].el.getBoundingClientRect();
    const midY = ((r1.top + r1.height / 2) + (r2.top + r2.height / 2)) / 2;
    const sc = (1 - Math.min(0.055, pull * 0.14)).toFixed(3);
    const shift1 = (midY - (r1.top + r1.height / 2)) * pull;
    const shift2 = (midY - (r2.top + r2.height / 2)) * pull;
    pair[0].el.style.transform = `translate3d(0, ${shift1.toFixed(1)}px, 0) scale(${sc})`;
    pair[1].el.style.transform = `translate3d(0, ${shift2.toFixed(1)}px, 0) scale(${sc})`;
    const isReady = ratio <= 0.80;
    pair[0].el.classList.toggle('pinch-merge-ready', isReady);
    pair[1].el.classList.toggle('pinch-merge-ready', isReady);
    if (isReady && !readyBuzz) { readyBuzz = true; haptic('light'); }
  }, { passive: true });
  const end = async e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size >= 2) return;
    if (stackGest) {
      const done = e.type === 'pointerup' && stackGest.ready;
      const { mode, stackId } = stackGest;
      resetPairVisual();
      if (done) {
        haptic('medium');
        await toggleStack(stackId, mode === 'expand');
      }
      return;
    }
    if (!pair) {
      resetPairVisual();
      return;
    }
    const shouldMerge = e.type === 'pointerup' && lastRatio <= 0.80;
    const chosen = pair;
    resetPairVisual();
    if (shouldMerge) await mergeShelfTargets(chosen[0], chosen[1]);
  };
  pane.addEventListener('pointerup', end, { passive: true });
  pane.addEventListener('pointercancel', end, { passive: true });
})();

(function bindSemanticZoom() {
  const lib = $('#library');
  if (!lib) return;
  const pts = new Map();
  let d0 = 0, activePane = null, previewEl = null, previewName = null, lastScale = 1;
  const blocked = () => pickMode || pinchMergingCards || (Date.now() - lastShelfMultiTouchAt < 560) || !lib.classList.contains('active')
    || !isReaderSpaceActive()
    || isBotModalBlockingReader();
  const span = () => {
    const a = [...pts.values()];
    return a.length >= 2 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0;
  };
  const clearPreview = () => {
    if (activePane) {
      activePane.style.transition = '';
      activePane.style.transform = '';
      activePane.style.opacity = '';
    }
    if (previewEl) {
      previewEl.classList.remove('z-peek-under');
      previewEl.style.transform = '';
      previewEl.style.opacity = '';
    }
    activePane = null; previewEl = null; previewName = null; d0 = 0; lastScale = 1;
  };
  lib.addEventListener('pointerdown', e => {
    if (blocked() || currentPane() === 'graph') return;
    if (currentPane() === 'shelf' && e.target?.closest?.('#grid, .stack, .book')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      if (blocked()) { clearPreview(); return; }
      d0 = span() || 1;
      activePane = $('#pane-' + currentPane());
      lastScale = 1;
    }
  }, { passive: true });
  lib.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    if (blocked()) { clearPreview(); return; }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size < 2 || !d0 || !activePane) return;
    const cur = currentPane();
    if (cur === 'graph') { clearPreview(); return; }
    const ratio = (span() || d0) / d0;
    lastScale = ratio;
    const idx = SPACES.indexOf(cur);
    const want = ratio < 0.96 ? SPACES[idx + 1] : (ratio > 1.04 ? SPACES[idx - 1] : null);
    if (want !== previewName) {
      if (previewEl) { previewEl.classList.remove('z-peek-under'); previewEl.style.transform = ''; previewEl.style.opacity = ''; }
      previewName = want || null;
      previewEl = previewName ? $('#pane-' + previewName) : null;
      if (previewEl) previewEl.classList.add('z-peek-under');
    }
    const clamped = Math.max(0.76, Math.min(1.28, ratio));
    const prog = ratio < 1 ? Math.min(1, (1 - ratio) / 0.24) : Math.min(1, (ratio - 1) / 0.26);
    activePane.style.transition = 'none';
    activePane.style.transform = `scale(${clamped.toFixed(3)})`;
    activePane.style.opacity = String(Math.max(0.18, 1 - prog * 0.78));
    if (previewEl) {
      const pScale = ratio < 1 ? (1.14 - prog * 0.14) : (0.86 + prog * 0.14);
      previewEl.style.transform = `scale(${pScale.toFixed(3)})`;
      previewEl.style.opacity = String(Math.min(1, 0.15 + prog * 0.85));
    }
  }, { passive: true });
  const end = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (blocked()) { clearPreview(); return; }
    if (pts.size >= 2 || !d0) return;
    const target = (lastScale <= 0.82 || lastScale >= 1.22) ? previewName : null;
    clearPreview();
    if (target) showPane(target, { whisper: true });
  };
  lib.addEventListener('pointerup', end, { passive: true });
  lib.addEventListener('pointercancel', end, { passive: true });

  let wheelLock = 0;
  lib.addEventListener('wheel', e => {
    if (!e.ctrlKey || blocked()) return;
    const cur = currentPane();
    if (cur === 'graph') return;
    e.preventDefault();
    const now = Date.now();
    if (now - wheelLock < 420) return;
    const idx = SPACES.indexOf(cur);
    if (e.deltaY > 12 && idx < SPACES.length - 1) { wheelLock = now; showPane(SPACES[idx + 1], { whisper: true }); }
    else if (e.deltaY < -12 && idx > 0) { wheelLock = now; showPane(SPACES[idx - 1], { whisper: true }); }
  }, { passive: false });
})();

document.addEventListener('keydown', e => {
  if ((e.altKey && e.code === 'Space') || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j')) {
    e.preventDefault();
    if (command?.isOpen()) command.closeBar(true); else command?.openBar();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && $('#library')?.classList.contains('active')) {
    e.preventDefault();
    if (intentOpen()) closeIntent(); else openIntent();
    return;
  }
  const menu = e.target.closest?.('#intent-sheet, [role="menu"]');
  if (menu && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
    const items = [...menu.querySelectorAll('[role="menuitem"]')].filter(n => n.getClientRects().length);
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next].focus();
    return;
  }
  if (!$('#library')?.classList.contains('active') || engine) return;
  if (!isReaderSpaceActive() || isBotModalBlockingReader()) return;
  if (e.target.closest?.('input, textarea, select')) return;
  const modalUp = ['#ai-mask', '#note-mask', '#settings-mask', '#stack-mask', '#intent-mask', '#command-mask', '#peek-mask', '#lib-panel', '#note-editor']
    .some(sel => { const el = document.querySelector(sel); return el && !el.classList.contains('hidden'); });
  if (modalUp) return;
  if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); stepSpace(-1); return; }
  if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); stepSpace(1); return; }
  if (!e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.key === '1') { e.preventDefault(); showPane('shelf', { whisper: true }); }
    else if (e.key === '2') { e.preventDefault(); showPane('knowledge', { whisper: true }); }
    else if (e.key === '3') { e.preventDefault(); showPane('graph', { whisper: true }); }
    else if (e.key === '/') { e.preventDefault(); openActiveSearch(); }
  }
});
document.addEventListener('pointerdown', e => {
  if (!e.target.closest?.('.stack-menu, .stack-more-btn')) closeStackMenus();
  if (!e.target.closest?.('.swipe-bg, .stack-swipe-acts, .book.swipe-open')) closeOpenSwipes();
  if (jiggleStackId && !e.target.closest?.('.stack.jiggling, .stack-x-badge')) clearStackJiggle();
});

$('#search').oninput = () => renderLibrary();
$('#search-chip').onclick = () => { $('#search').value = ''; renderLibrary(); $('#search').focus({ preventScroll: true }); };
document.querySelectorAll('#sort-seg button').forEach(b => b.onclick = () => {
  localStorage.setItem('rr-sort', b.dataset.sort);
  renderLibrary();
});
paintSort();
$('#btn-stack-picked').onclick = () => {
  const ids = pickedInOrder();
  openStackDialog({ mode: 'pick', ids, returnFocus: ids.length ? 'book:' + ids[0] : null });
};
$('#btn-unstack-picked').onclick = () => {
  const ids = pickedInOrder();
  removeFromStacks(ids);
  toast(`已移出 ${ids.length} 项`);
  renderLibrary();
};
$('#btn-done-picked').onclick = () => exitPick();
$('#btn-delete-picked').onclick = async () => {
  const books = await db.all('books');
  const done = await deleteBooks(books.filter(b => picked.has(b.id)));
  if (done && !picked.size) exitPick();
};
let importHideTimer = null;
const scheduleImportHide = (ms = 4200) => {
  clearTimeout(importHideTimer);
  importHideTimer = setTimeout(() => $('#import-status')?.classList.add('hidden'), ms);
};
$('#import-status')?.addEventListener('click', () => { clearTimeout(importHideTimer); $('#import-status')?.classList.add('hidden'); });
$('#file-input').onchange = async e => {
  const fromBot = pendingBotBatchImport;
  pendingBotBatchImport = null;
  if (!fromBot) showShelfPage();
  const files = Array.from(e.target.files || []); e.target.value = '';
  if (!files.length) return;
  try { await navigator.storage?.persist?.(); } catch {}
  const fontFiles = files.filter(f => /\.(ttf|otf|woff2?)$/i.test(f.name || ''));
  const bookFiles = files.filter(f => !/\.(ttf|otf|woff2?)$/i.test(f.name || ''));
  if (fontFiles.length) {
    const ff = fontFiles[fontFiles.length - 1];
    const cleanName = ff.name.replace(/\.(ttf|otf|woff2?)$/i, '');
    await db.put('meta', { key: 'custom-font', name: cleanName, blob: ff });
    await applyCustomFontBlob(ff, cleanName);
    settings.font = 'custom';
    saveSettings();
    if (engine) await engine.applySettings();
    toast(`已导入并应用字体「${cleanName}」`, 3200);
    if (!bookFiles.length) return;
  }
  clearTimeout(importHideTimer);
  const st = $('#import-status');
  const setImportStage = (txt, busy = true) => {
    st.classList.remove('hidden');
    st.classList.toggle('importing', !!busy);
    st.replaceChildren();
    if (busy) {
      const deck = document.createElement('span');
      deck.className = 'import-deck-anim';
      deck.setAttribute('aria-hidden', 'true');
      deck.innerHTML = '<i></i><i></i><i></i>';
      st.appendChild(deck);
    }
    const span = document.createElement('span');
    span.className = 'import-status-txt';
    span.textContent = txt;
    st.appendChild(span);
  };
  setImportStage(`正在整理 ${bookFiles.length} 份文件…`, true);
  const onlyManifest = bookFiles.every(f => /\.json$/i.test(f.name));
  if (onlyManifest) {
    let n = 0; for (const f of bookFiles) { try { const m = parseManifest(JSON.parse(await f.text())); if (m) n += await applyManifestToLibrary(m); } catch {} }
    setImportStage(`已为 ${n} 本书恢复阅读进度。`, false); renderLibrary(); scheduleImportHide(3600); return;
  }
  const res = await importFiles(bookFiles, { pdfjsLib, onStatus: t => setImportStage(t, true) });
  let msg = `导入完成：新增 ${res.added} 本`;
  if (res.dup) msg += `，已存在 ${res.dup} 本`;
  if (res.progressApplied) msg += `，恢复进度 ${res.progressApplied} 本`;
  if (res.skipped) msg += `，跳过 ${res.skipped} 个不支持的文件`;
  if (res.fail.length) msg += `\n失败 ${res.fail.length} 个：\n` + res.fail.map(f => `· ${f.title}：${f.reason}`).join('\n');
  setImportStage(msg, false);
  if (res.addedIds?.length) markNewlyImported(res.addedIds);
  await renderLibrary();
  if (fromBot && res.addedIds?.length) {
    const { thread } = getOrCreateBotThread(fromBot.botId);
    const dealAt = Date.now();
    thread.messages.push({ role: 'assistant', content: `已为你批量导入 ${res.addedIds.length} 项，按左右交替顺序叠入：`, at: dealAt });
    for (let idx = 0; idx < res.addedIds.length; idx++) {
      const b = await db.get('books', res.addedIds[idx]);
      if (!b) continue;
      const card = { ...makeBookChatCard(b), dealIndex: idx, dealAt };
      thread.messages.push({ role: 'card', card, at: dealAt });
    }
    thread.updatedAt = Date.now();
    saveTaskThreads();
    renderChatBox(thread);
    renderBotRoster();
  }
  scheduleImportHide(res.fail.length ? 5200 : 3800);
};

let engine = null, cur = null, lastState = null, saveTimer = null, snap = null, noteSel = null;

function showView(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === id));
  applyAppearance();
}
function setBars(show) { $('#bars').classList.toggle('hidden', !show); if (!show) { $('#settings').classList.add('hidden'); } }

async function rememberReading(id) {
  const now = Date.now();
  if (cur?.id === id) cur.lastOpened = now;
  await db.update('books', id, { lastOpened: now });
}
async function openBook(id) {
  cleanupDragGhosts();
  closeBotPluginsSheet();
  closeBotReaderSheet();
  closeProfileSheet();
  closeImportMemorySheet();
  closeBotStudio();
  if (!$('#zone-chat-modal')?.classList.contains('hidden')) {
    if (!readerReturnBotId) readerReturnBotId = getActiveBot()?.id || '';
    $('#zone-chat-modal').classList.add('hidden');
    document.documentElement.classList.add('in-bot-reader');
  }
  if (engine && cur?.id === id) { showView('reader'); return; }
  const gen = ++viewGen;
  if (engine) {
    clearTimeout(saveTimer); await persist(); exitSelect();
    try { engine.destroy(); } catch {}
    engine = null;
  }
  if (gen !== viewGen) return;
  const rec = await db.get('books', id); const file = await db.get('files', id);
  if (!rec || !file) return toast('找不到这本书的文件');
  if (gen !== viewGen) return;
  cur = rec; lastState = null;
  cur.bookmarks = cur.bookmarks || [];
  cur.highlights = cur.highlights || [];
  await rememberReading(id);
  if (gen !== viewGen) return;
  if ($('#library')?.classList.contains('active')) {
    returnPane = currentPane();
    shelfMemory = { scroll: $('#pane-shelf').scrollTop, focus: focusKey() || 'book:' + id };
  }
  closeBotPluginsSheet();
  closeBotReaderSheet();
  closeProfileSheet();
  closeImportMemorySheet();
  closeBotStudio();
  if (!$('#zone-chat-modal')?.classList.contains('hidden')) {
    if (!readerReturnBotId) readerReturnBotId = getActiveBot()?.id || '';
    $('#zone-chat-modal').classList.add('hidden');
    document.documentElement.classList.add('in-bot-reader');
  }
  showView('reader'); applyAppearance(); setBars(false); exitSelect(); $('#loading').classList.remove('hidden');
  $('#r-title').textContent = rec.title; $('#run-title').textContent = rec.title;
  if (history.state?.reader) history.replaceState({ reader: id }, ''); else history.pushState({ reader: id }, '');
  const el = $('#viewer'); el.innerHTML = '';
  const Eng = rec.type === 'epub' ? EpubEngine : rec.type === 'pdf' ? PdfEngine : rec.type === 'booklet' ? BookletEngine : rec.type === 'image' ? ImageEngine : TxtEngine;
  engine = new Eng(el, rec, onRelocate, pdfjsLib);
  const wireEngineCallbacks = eng => {
    eng.onIframeTap = (x, y) => {
      if (!eng || document.body.classList.contains('selecting') || hasActiveReaderSelection()) return;
      const barsOpen = !$('#bars').classList.contains('hidden');
      if (barsOpen) { setBars(false); return; }
      const r = $('#reader')?.getBoundingClientRect?.() || { left: 0, top: 0, width: window.innerWidth || 390, height: window.innerHeight || 844 };
      const rx = x - r.left, ry = y - r.top, w = r.width || 390, h = r.height || 844;
      if (settings.flow === 'scrolled' && settings.writing !== 'vertical-rl' && cur?.type !== 'pdf') {
        if (ry < h * 0.16) { turn(-1); return; }
        if (ry > h * 0.84) { turn(1); return; }
        if (rx >= w * 0.34 && rx <= w * 0.66 && ry >= h * 0.30 && ry <= h * 0.70) setBars(true);
        return;
      }
      const edgeW = Math.min(56, w * 0.14);
      const lh = !!(eng.isRtl?.() || settings.leftHand);
      if (rx < edgeW) { turn(lh ? 1 : -1); return; }
      if (rx > w - edgeW) { turn(lh ? -1 : 1); return; }
      if (rx >= w * 0.22 && rx <= w * 0.78 && ry >= h * 0.22 && ry <= h * 0.78) { haptic('light'); setBars(true); }
    };
    eng.onIframeTurn = dir => {
      if (!eng || document.body.classList.contains('selecting')) return;
      haptic('light');
      turn(dir);
    };
    eng.onIframeToc = () => {
      if (!eng || document.body.classList.contains('selecting')) return;
      haptic('light');
      openReaderPanel('toc');
    };
    eng.onIframeEscape = () => handleBack();
    eng.onSelectionChange = () => {
      const sel = eng.getSelection?.();
      if (sel?.text) snap = sel;
    };
    eng.onLocationsReady = locs => db.update('books', id, { locations: locs });
  };
  wireEngineCallbacks(engine);
  document.body.dataset.type = rec.type;
  try {
    await engine.open(file.blob);
  } catch (e) {
    let recovered = false;
    if (rec.type === 'epub' && !/版权保护|DRM/i.test(String(e?.message || ''))) {
      try {
        try { engine.destroy(); } catch {}
        el.innerHTML = '';
        const fb = await extractEpubFallback(await file.blob.arrayBuffer());
        if (fb?.text) {
          const txtBlob = new Blob([fb.text], { type: 'text/plain;charset=utf-8' });
          const fbRec = { ...rec, type: 'txt', pos: rec.pos?.ch != null ? rec.pos : null };
          engine = new TxtEngine(el, fbRec, onRelocate);
          wireEngineCallbacks(engine);
          document.body.dataset.type = 'txt';
          await engine.open(txtBlob);
          recovered = true;
        }
      } catch {}
    }
    if (!recovered) {
      console.error(e);
      if (gen === viewGen) { toast('打开失败：' + (e.message || e), 4000, null, '', { isError: true }); closeBook(); }
      return;
    }
  } finally {
    if (gen === viewGen) $('#loading').classList.add('hidden');
  }
  if (gen !== viewGen) return;
  engine.setHighlights?.(cur.highlights);
  if (rec.pending && engine.current()) { cur.pending = null; await db.update('books', id, r => { delete r.pending; return r; }); }
  updateBmIcon();
  refreshBilingual();
}

let pageEnteredAt = Date.now();
let autoPaceOn = false;
let autoPaceTimer = null;
let paceCps = (() => {
  try { const v = Number(localStorage.getItem('rr-read-cps')); return v >= 2.5 && v <= 22 ? v : 8.5; } catch { return 8.5; }
})();

function scheduleAutoPace() {
  clearTimeout(autoPaceTimer);
  if (!autoPaceOn || !engine) return;
  if (lastState?.atEnd) { autoPaceOn = false; toast('已读到本书结尾'); return; }
  const chars = Math.max(80, (engine.pageText?.() || '').trim().length || 160);
  const waitMs = Math.round(Math.max(6, Math.min(45, chars / paceCps)) * 1000);
  autoPaceTimer = setTimeout(async () => {
    if (!autoPaceOn || !engine) return;
    await turn(1, true);
    scheduleAutoPace();
  }, waitMs);
}

function setAutoPace(on, speed = 'auto') {
  autoPaceOn = !!on;
  clearTimeout(autoPaceTimer);
  if (!autoPaceOn) return '已暂停自动翻页';
  if (speed === 'slower') paceCps = Math.max(2.5, +(paceCps * 0.78).toFixed(2));
  else if (speed === 'faster') paceCps = Math.min(22, +(paceCps * 1.25).toFixed(2));
  try { localStorage.setItem('rr-read-cps', String(paceCps)); } catch {}
  scheduleAutoPace();
  const sec = Math.round(Math.max(6, Math.min(45, ((engine?.pageText?.() || '').trim().length || 160) / paceCps)));
  return speed === 'slower' ? `已放慢（约 ${sec} 秒/页）` : speed === 'faster' ? `已加快（约 ${sec} 秒/页）` : `已按你的阅读速度自动翻页（约 ${sec} 秒/页）`;
}

function onRelocate(state) {
  if (!state) return;
  lastState = state;
  pageEnteredAt = Date.now();
  const p = state.progress;
  $('#r-pct').textContent = p == null ? '…' : fmtPct(p);
  $('#run-pct').textContent = p == null ? '' : fmtPct(p);
  $('#r-pos').textContent = state.label || '';
  $('#r-slider').disabled = !engine?.hasLocations();
  if (p != null && !$('#r-slider').matches(':active')) $('#r-slider').value = Math.round(p * 1000);
  updateBmIcon();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => persist(), 400);
  clearTimeout(onRelocate.bi);
  onRelocate.bi = setTimeout(() => refreshBilingual(), 180);
  if (autoPaceOn) scheduleAutoPace();
}
async function persist() {
  if (!cur) return;
  const patch = { lastOpened: Date.now() };
  if (lastState) {
    patch.pos = lastState.pos;
    if (lastState.progress != null) patch.progress = lastState.progress;
    if (lastState.label) patch.lastLabel = lastState.label;
  }
  try {
    const snip = await engine?.snippet?.();
    if (snip && snip.trim()) patch.lastSnippet = Array.from(snip.trim()).slice(0, 220).join('');
  } catch {}
  Object.assign(cur, patch);
  await db.update('books', cur.id, patch);
}
function exitSelect() {
  document.body.classList.remove('selecting');
  $('#select-bar')?.classList.add('hidden');
  snap = null;
  try { engine?.setSelectMode?.(false); } catch {}
  try { window.getSelection()?.removeAllRanges(); } catch {}
}
function enterSelect() {
  return;
}
let closing = null;
function closeBook() {
  cleanupDragGhosts();
  if (closing) return closing;
  closing = (async () => {
    viewGen++;
    autoPaceOn = false;
    stopTts();
    clearTimeout(autoPaceTimer);
    clearTimeout(saveTimer);
    try { await persist(); } catch (e) { console.error(e); }
    exitSelect();
    dismissAssistant();
    try { engine?.destroy(); } catch {}
    engine = null; cur = null; lastState = null;
    biToken++;
    document.body.classList.remove('bi');
    $('#bilingual')?.classList.add('hidden');
    $('#panel').classList.add('hidden'); $('#reader')?.classList.remove('bird-eye'); $('#note-mask').classList.add('hidden');
    showView('library');
    showPane(returnPane || 'shelf');
    const memory = shelfMemory; shelfMemory = null;
    await renderLibrary(memory ? { restore: memory } : {});
  })();
  return closing.finally(() => { closing = null; });
}
$('#btn-back').onclick = () => history.back();
window.addEventListener('popstate', () => { if (engine) closeBook(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

let pinchLock = false;
async function bumpSize(delta) {
  if (!engine || pinchLock) return;
  const next = Math.max(12, Math.min(40, (settings.size || 19) + delta));
  if (next === settings.size) return;
  settings.size = next;
  saveSettings();
  pinchLock = true;
  try {
    if (engine.setReadingSize) await engine.setReadingSize();
    else await engine.applySettings();
  } finally { pinchLock = false; }
  refreshBilingual();
}
function hasActiveReaderSelection() {
  const winSel = window.getSelection?.();
  if (winSel && !winSel.isCollapsed && String(winSel.toString() || '').trim()) return true;
  if (engine?.getSelection?.()?.text) return true;
  return false;
}
(function gestures() {
  const tap = $('#tap'), viewer = $('#viewer'), stage = $('#stage'), readerEl = $('#reader');
  let sx = 0, sy = 0, st = 0, pid = null, timer = null, suppressUp = false, moved = false;
  let hadSelOnDown = false, downPointerType = 'mouse';
  const pointers = new Map();
  let pinchDist = 0, pinchScale = 1, zoomingOut = false, pageDragging = false, dragDx = 0;
  let wasMultiTouch = false, multiTouchEndedAt = 0;
  const pinchSpan = () => {
    const pts = [...pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };
  const resetStageZoom = () => {
    zoomingOut = false;
    pinchScale = 1;
    if (stage) { stage.style.transition = ''; stage.style.transform = ''; stage.style.opacity = ''; stage.style.borderRadius = ''; }
  };
  const resetPageDrag = () => {
    pageDragging = false;
    dragDx = 0;
    viewer.classList.remove('turning-drag');
    viewer.style.transform = '';
    viewer.style.opacity = '';
  };
  const canAnimateTurn = () => !document.documentElement.classList.contains('mode-eink')
    && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animatedTurn = async dir => {
    if (!canAnimateTurn()) { resetPageDrag(); await turn(dir); return; }
    viewer.classList.remove('turning-drag');
    const outX = dir > 0 ? -36 : 36;
    viewer.style.transform = `translate3d(${outX}px, 0, 0)`;
    viewer.style.opacity = '0.25';
    await wait(115);
    await turn(dir);
    viewer.classList.add('turning-drag');
    viewer.style.transform = `translate3d(${-outX * 0.45}px, 0, 0)`;
    viewer.style.opacity = '0.55';
    void viewer.offsetWidth;
    viewer.classList.remove('turning-drag');
    viewer.style.transform = '';
    viewer.style.opacity = '';
    pageDragging = false;
    dragDx = 0;
  };
  const clearTimer = () => { clearTimeout(timer); timer = null; };
  const down = e => {
    if (e.button != null && e.button !== 0) return;
    sx = e.clientX; sy = e.clientY; st = Date.now(); pid = e.pointerId; moved = false; pageDragging = false; dragDx = 0;
    downPointerType = e.pointerType || 'mouse';
    hadSelOnDown = hasActiveReaderSelection();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) { wasMultiTouch = true; multiTouchEndedAt = Date.now(); suppressUp = true; resetPageDrag(); pinchDist = pinchSpan(); pinchScale = 1; zoomingOut = false; moved = true; clearTimer(); return; }
    clearTimer();
  };
  const move = e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2 && pinchDist) {
      wasMultiTouch = true;
      multiTouchEndedAt = Date.now();
      const d = pinchSpan();
      const ratio = d / pinchDist;
      pinchScale = ratio;
      if (ratio > 1.18) {
        pinchDist = d;
        suppressUp = true;
        bumpSize(2);
      } else if (ratio < 0.84) {
        pinchDist = d;
        suppressUp = true;
        bumpSize(-2);
      }
      return;
    }
    if (pid !== e.pointerId) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) { moved = true; clearTimer(); }
    if (downPointerType === 'mouse' || hadSelOnDown || hasActiveReaderSelection()) {
      if (pageDragging) resetPageDrag();
      return;
    }
    const zoomed = document.body.classList.contains('pdf-zoom');
    const scrolled = settings.flow === 'scrolled' && settings.writing !== 'vertical-rl' && cur?.type !== 'pdf';
    if (!zoomed && !scrolled && !document.body.classList.contains('selecting') && canAnimateTurn()) {
      if (!pageDragging && Date.now() - st < 260 && Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 1.45) {
        pageDragging = true;
        viewer.classList.add('turning-drag');
      }
      if (pageDragging) {
        dragDx = Math.max(-130, Math.min(130, dx));
        const shift = dragDx * 0.42;
        const fade = Math.max(0.68, 1 - Math.abs(dragDx) / 360);
        viewer.style.transform = `translate3d(${shift.toFixed(1)}px, 0, 0)`;
        viewer.style.opacity = fade.toFixed(3);
      }
    }
  };
  const up = e => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) {
      pinchDist = 0;
      resetStageZoom();
    }
    clearTimer();
    if (wasMultiTouch || (Date.now() - multiTouchEndedAt < 360)) {
      if (pointers.size === 0) wasMultiTouch = false;
      suppressUp = false;
      pid = null;
      resetPageDrag();
      return;
    }
    if (pid != null && pid !== e.pointerId) return;
    pid = null;
    if (!engine) { resetPageDrag(); return; }
    if (suppressUp) { suppressUp = false; resetPageDrag(); return; }
    if (hadSelOnDown || hasActiveReaderSelection()) {
      resetPageDrag();
      return;
    }
    const zoomed = document.body.classList.contains('pdf-zoom');
    if (zoomed && e.currentTarget === tap) { resetPageDrag(); return; }
    const dx = e.clientX - sx, dy = e.clientY - sy, dt = Date.now() - st;
    const scrolled = settings.flow === 'scrolled' && settings.writing !== 'vertical-rl' && cur?.type !== 'pdf';
    const rtl = !!(engine?.isRtl?.() || settings.writing === 'vertical-rl');
    const nextOnLeft = rtl || !!settings.leftHand;
    if (downPointerType !== 'mouse' && !zoomed && !scrolled && Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.45 && dt < 520) {
      const dir = rtl ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1);
      animatedTurn(dir);
      return;
    }
    if (downPointerType !== 'mouse' && !zoomed && !scrolled && sy < 110 && dy > 56 && dy > Math.abs(dx) * 1.5 && dt < 650) {
      resetPageDrag();
      openReaderPanel('toc');
      return;
    }
    if (pageDragging) { resetPageDrag(); return; }
    if (moved || Math.abs(dx) > 8 || Math.abs(dy) > 8 || dt > 280) return;
    if (e.target?.closest?.('a, button, input, textarea, select, video, audio')) return;
    const barsOpen = !$('#bars').classList.contains('hidden');
    if (barsOpen) { setBars(false); return; }
    const r = readerEl?.getBoundingClientRect?.() || { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    const rx = e.clientX - r.left, ry = e.clientY - r.top, w = r.width || window.innerWidth, h = r.height || window.innerHeight;
    if (scrolled) {
      if (ry < h * 0.16) turn(-1);
      else if (ry > h * 0.84) turn(1);
      else if (rx >= w * 0.34 && rx <= w * 0.66 && ry >= h * 0.30 && ry <= h * 0.70) setBars(true);
      return;
    }
  const edgeW = Math.min(56, w * 0.14);
    if (nextOnLeft) {
      if (rx < edgeW) turn(1);
      else if (rx > w - edgeW) turn(-1);
      else if (rx >= w * 0.22 && rx <= w * 0.78 && ry >= h * 0.22 && ry <= h * 0.78) { haptic('light'); setBars(true); }
    } else {
      if (rx < edgeW) turn(-1);
      else if (rx > w - edgeW) turn(1);
      else if (rx >= w * 0.22 && rx <= w * 0.78 && ry >= h * 0.22 && ry <= h * 0.78) { haptic('light'); setBars(true); }
    }
  };
  let vTsx = 0, vTsy = 0, vTlx = 0, vTly = 0, vTst = 0, vTMulti = false, vTHadSel = false, vLastTouchAt = 0;
  viewer.addEventListener('touchstart', e => {
    if (e.touches.length > 1) { vTMulti = true; resetPageDrag(); return; }
    const t = e.touches[0];
    if (!t) return;
    vTsx = vTlx = t.clientX; vTsy = vTly = t.clientY; vTst = Date.now();
    vTMulti = false;
    vTHadSel = hasActiveReaderSelection();
  }, { passive: true });
  viewer.addEventListener('touchmove', e => {
    if (vTMulti || e.touches.length > 1) { vTMulti = true; resetPageDrag(); return; }
    const t = e.touches[0];
    if (!t) return;
    vTlx = t.clientX; vTly = t.clientY;
    if (vTHadSel || hasActiveReaderSelection() || document.body.classList.contains('selecting')) { resetPageDrag(); return; }
    const zoomed = document.body.classList.contains('pdf-zoom');
    const scrolled = settings.flow === 'scrolled' && settings.writing !== 'vertical-rl' && cur?.type !== 'pdf';
    const dx = vTlx - vTsx, dy = vTly - vTsy;
    if (!zoomed && !scrolled && canAnimateTurn() && Math.abs(dx) > 20 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      pageDragging = true;
      viewer.classList.add('turning-drag');
      dragDx = Math.max(-130, Math.min(130, dx));
      viewer.style.transform = `translate3d(${(dragDx * 0.42).toFixed(1)}px, 0, 0)`;
      viewer.style.opacity = Math.max(0.68, 1 - Math.abs(dragDx) / 360).toFixed(3);
    }
  }, { passive: true });
  viewer.addEventListener('touchend', e => {
    if (vTMulti || !engine || vTHadSel || hasActiveReaderSelection() || document.body.classList.contains('selecting')) { resetPageDrag(); return; }
    const t = e.changedTouches?.[0];
    const ex = t ? t.clientX : vTlx, ey = t ? t.clientY : vTly;
    const dx = ex - vTsx, dy = ey - vTsy, dt = Date.now() - vTst;
    const zoomed = document.body.classList.contains('pdf-zoom');
    const scrolled = settings.flow === 'scrolled' && settings.writing !== 'vertical-rl' && cur?.type !== 'pdf';
    if (!zoomed && dt < 700 && vTsx <= 32 && dx >= 38 && dx > Math.abs(dy) * 1.25) {
      vLastTouchAt = Date.now();
      resetPageDrag();
      haptic('light');
      openReaderPanel('toc');
      return;
    }
    if (!zoomed && !scrolled && dt < 700 && vTsy <= 140 && dy >= 50 && dy > Math.abs(dx) * 1.35) {
      vLastTouchAt = Date.now();
      resetPageDrag();
      haptic('light');
      openReaderPanel('toc');
      return;
    }
    if (!zoomed && !scrolled && dt < 700 && Math.abs(dx) >= 34 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      vLastTouchAt = Date.now();
      const rtl = !!(engine?.isRtl?.() || settings.writing === 'vertical-rl');
      const dir = rtl ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1);
      haptic('light');
      animatedTurn(dir);
      return;
    }
    if (pageDragging) resetPageDrag();
  }, { passive: true });
  viewer.addEventListener('touchcancel', () => { vTMulti = true; resetPageDrag(); }, { passive: true });
  viewer.addEventListener('pointerdown', down);
  viewer.addEventListener('pointermove', move);
  viewer.addEventListener('pointerup', e => { if (Date.now() - vLastTouchAt < 380) { pid = null; resetPageDrag(); return; } up(e); });
  viewer.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); pinchDist = 0; resetStageZoom(); resetPageDrag(); clearTimer(); pid = null; });
  let rWheelLock = 0, pWheelLock = 0;
  readerEl?.addEventListener('wheel', e => {
    if (!engine) return;
    if (e.ctrlKey) {
      e.preventDefault();
      const now = Date.now();
      if (now - rWheelLock < 380) return;
      const panelOpen = !$('#panel').classList.contains('hidden');
      if (e.deltaY > 12 && !panelOpen) { rWheelLock = now; openReaderPanel('toc'); }
      else if (e.deltaY < -12 && panelOpen) { rWheelLock = now; closeReaderPanel(); }
      return;
    }
    const scrolled = settings.flow === 'scrolled' && settings.writing !== 'vertical-rl' && cur?.type !== 'pdf';
    if (!scrolled && !hasActiveReaderSelection() && Math.abs(e.deltaY) >= 18 && $('#panel').classList.contains('hidden')) {
      const now = Date.now();
      if (now - pWheelLock < 260) return;
      pWheelLock = now;
      turn(e.deltaY > 0 ? 1 : -1);
    }
  }, { passive: false });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const field = e.target.closest?.('input, textarea, select');
      if (field && field.closest('#note-editor, #search, #note-search, #graph-search')) { field.blur(); return; }
      if ($('#reader')?.classList.contains('active') && hasActiveReaderSelection()) {
        try { window.getSelection()?.removeAllRanges(); } catch {}
        try { engine?.clearSelection?.(); } catch {}
        return;
      }
      handleBack();
      return;
    }
    if (!engine || !$('#reader')?.classList.contains('active')) return;
    if (e.target.matches('input, textarea, select')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      if (engine.selectVisiblePage?.()) {
        e.preventDefault();
      }
      return;
    }
    const maskOpen = ['#ai-mask', '#note-mask', '#settings-mask', '#stack-mask', '#intent-mask', '#lib-panel'].some(sel => {
      const el = document.querySelector(sel);
      return el && !el.classList.contains('hidden');
    });
    if (maskOpen || document.body.classList.contains('selecting')) return;
    if (['ArrowRight', 'PageDown', ' '].includes(e.key)) turn(1);
    if (['ArrowLeft', 'PageUp'].includes(e.key)) turn(-1);
  });
})();
let turning = false;
async function turn(d, fromAuto = false) {
  if (turning) return;
  if (!fromAuto && d > 0 && engine) {
    const dt = (Date.now() - pageEnteredAt) / 1000;
    const chars = (engine.pageText?.() || '').trim().length;
    if (dt >= 3 && dt <= 180 && chars >= 25) {
      const sample = Math.max(2.5, Math.min(22, chars / dt));
      paceCps = +(paceCps * 0.72 + sample * 0.28).toFixed(2);
      try { localStorage.setItem('rr-read-cps', String(paceCps)); } catch {}
    }
  }
  turning = true;
  try { await (d > 0 ? engine.next() : engine.prev()); }
  finally { turning = false; }
}

$('#r-slider').addEventListener('change', e => engine?.goToFraction(e.target.value / 1000));
document.addEventListener('selectionchange', () => {
  if (!document.body.classList.contains('selecting') || !engine?.getSelection) return;
  const sel = engine.getSelection();
  if (sel?.text) snap = sel;
});

function closeReaderPanel() {
  const p = $('#panel');
  if (!p || p.classList.contains('hidden')) return false;
  p.classList.add('hidden');
  $('#reader')?.classList.remove('bird-eye');
  return true;
}
function openPanel(title, nodes) {
  if ($('#panel-title')) $('#panel-title').textContent = title;
  $('#panel-body').replaceChildren(...nodes);
  $('#panel').classList.remove('hidden');
  $('#reader')?.classList.add('bird-eye');
  setBars(false);
}
async function openReaderPanel(tab = 'toc') {
  if (!engine || !cur) return;
  if (tab === 'bms') {
    const list = (cur.bookmarks || []).slice().sort((a, b) => (a.progress ?? 0) - (b.progress ?? 0));
    const nodes = list.length ? list.map(bm => {
      const row = document.createElement('div'); row.className = 'item-row';
      const b = document.createElement('button'); b.className = 'item';
      b.textContent = bm.text || bm.label || '书签';
      const sm = document.createElement('small'); sm.textContent = [bm.label, fmtPct(bm.progress), new Date(bm.at).toLocaleDateString('zh-CN')].filter(Boolean).join(' · '); b.appendChild(sm);
      b.onclick = async () => { closeReaderPanel(); setBars(false); await engine.goTo(bm.pos); };
      const x = document.createElement('button'); x.className = 'x'; x.textContent = '删除';
      x.onclick = async () => { cur.bookmarks.splice(cur.bookmarks.indexOf(bm), 1); await db.update('books', cur.id, { bookmarks: cur.bookmarks }); row.remove(); updateBmIcon(); };
      row.append(b, x); return row;
    }) : [emptyNote('还没有书签。直接说「加书签」即可收藏当前页。')];
    openPanel('书签', nodes, 'bms');
    return;
  }
  if (tab === 'hls') {
    const list = (cur.highlights || []).slice().sort((a, b) => b.createdAt - a.createdAt);
    const nodes = list.length ? list.map(item => passageRow(cur, item, {
      onOpen: async () => { closeReaderPanel(); setBars(false); try { if (item.pos) await engine.goTo(item.pos); } catch {} },
      onDelete: () => deletePassage(cur.id, item)
    })) : [emptyNote('还没有划线。长按文字或说「把第2行划线」即可高亮并同步到知识与星海。')];
    openPanel('划线', nodes, 'hls');
    return;
  }
  const toc = await engine.toc();
  const curLabel = lastState?.label;
  const nodes = toc.length ? toc.map(t => { const b = document.createElement('button'); b.className = 'item' + (t.label === curLabel ? ' cur' : ''); b.style.paddingLeft = 16 + t.depth * 18 + 'px'; b.textContent = t.label || '（无标题）'; b.onclick = async () => { closeReaderPanel(); setBars(false); await engine.goToc(t.target); }; return b; })
    : [emptyNote('这本书没有目录')];
  openPanel('目录', nodes, 'toc');
  $('#panel-body').querySelector('.cur')?.scrollIntoView({ block: 'center' });
}
$('#panel-close')?.addEventListener('click', () => closeReaderPanel());
$('#panel-backdrop')?.addEventListener('click', () => closeReaderPanel());
(function bindPanelSwipeClose() {
  const head = document.querySelector('#panel .panel-head');
  const grip = $('#panel-grip');
  const sheet = document.querySelector('#panel .panel-sheet');
  if (!sheet) return;
  let sy = 0, pid = null, dy = 0;
  const onDown = e => {
    if (e.button != null && e.button !== 0) return;
    sy = e.clientY; pid = e.pointerId; dy = 0;
    sheet.style.transition = 'none';
  };
  const onMove = e => {
    if (pid !== e.pointerId) return;
    dy = Math.max(0, e.clientY - sy);
    sheet.style.transform = `translate3d(0, ${dy}px, 0)`;
  };
  const onUp = e => {
    if (pid !== e.pointerId) return;
    pid = null;
    sheet.style.transition = '';
    sheet.style.transform = '';
    if (e.type === 'pointerup' && dy > 76) closeReaderPanel();
  };
  for (const h of [head, grip].filter(Boolean)) {
    h.addEventListener('pointerdown', onDown);
    h.addEventListener('pointermove', onMove);
    h.addEventListener('pointerup', onUp);
    h.addEventListener('pointercancel', onUp);
  }
})();
$('#btn-toc')?.addEventListener('click', () => openReaderPanel('toc'));
function samePos(a, b) { return a && b && JSON.stringify(a) === JSON.stringify(b); }
function updateBmIcon() { const on = cur?.bookmarks?.some(b => samePos(b.pos, lastState?.pos)); if ($('#btn-bm')) $('#btn-bm').textContent = on ? '★' : '☆'; }
async function toggleCurrentBookmark(silent = false) {
  if (!cur || !lastState) return null;
  cur.bookmarks = cur.bookmarks || [];
  const i = cur.bookmarks.findIndex(b => samePos(b.pos, lastState.pos));
  let added = false;
  if (i >= 0) { cur.bookmarks.splice(i, 1); if (!silent) toast('已删除书签'); }
  else { cur.bookmarks.push({ pos: lastState.pos, progress: lastState.progress, label: lastState.label, text: await engine.snippet(), at: Date.now() }); added = true; if (!silent) toast('已添加书签'); }
  await db.update('books', cur.id, { bookmarks: cur.bookmarks });
  updateBmIcon();
  return added;
}
$('#btn-bm')?.addEventListener('click', () => toggleCurrentBookmark(false));

function passageRow(book, item, { onOpen, onDelete }) {
  const row = document.createElement('div'); row.className = 'item-row passage';
  const b = document.createElement('button'); b.className = 'item';
  const kind = document.createElement('span'); kind.className = 'kind'; kind.textContent = KIND[item.kind] || '摘录';
  const tx = document.createElement('span'); tx.className = 'passage-text'; tx.textContent = item.text;
  const sm = document.createElement('small');
  sm.textContent = [book?.title, item.label, item.note, new Date(item.createdAt).toLocaleDateString('zh-CN')].filter(Boolean).join(' · ');
  b.append(kind, tx, sm);
  b.onclick = () => onOpen();
  const copy = document.createElement('button'); copy.className = 'x'; copy.textContent = '复制';
  copy.onclick = async ev => { ev.stopPropagation(); toast(await copyText(item.text) ? '已复制' : '复制失败'); };
  const del = document.createElement('button'); del.className = 'x danger'; del.textContent = '删除';
  del.onclick = async ev => { ev.stopPropagation(); await onDelete(); row.remove(); };
  row.append(b, copy, del);
  return row;
}
async function deletePassage(bookId, item) {
  const rec = bookId === cur?.id ? cur : await db.get('books', bookId);
  if (!rec) return;
  rec.highlights = (rec.highlights || []).filter(h => h.id !== item.id);
  await db.update('books', bookId, { highlights: rec.highlights });
  if (cur?.id === bookId) engine?.setHighlights?.(cur.highlights);
  await mirrorKnowledge(rec);
}
async function openPassageById(bookId, passageId) {
  const book = await db.get('books', bookId);
  const item = (book?.highlights || []).find(h => h.id === passageId);
  if (!book || !item) { toast('找不到原文位置'); return; }
  await openPassage(bookId, item);
}
async function openPassage(bookId, item) {
  $('#lib-panel').classList.add('hidden');
  closeReaderPanel();
  exitSelect();
  if (!engine || cur?.id !== bookId) await openBook(bookId);
  try { if (item.pos) await engine?.goTo(item.pos); } catch (err) { console.warn(err); }
}
async function openLibraryExcerpts() {
  const books = await db.all('books');
  const items = [];
  for (const b of books) for (const h of b.highlights || []) items.push({ book: b, item: h });
  items.sort((a, b) => b.item.createdAt - a.item.createdAt);
  const nodes = items.length ? items.map(({ book, item }) => passageRow(book, item, {
    onOpen: () => openPassage(book.id, item),
    onDelete: () => deletePassage(book.id, item)
  })) : [emptyNote('还没有摘录。打开一本书，长按文字或说「把第2行划线」即可保存。')];
  $('#lib-title').textContent = '摘录';
  $('#lib-body').replaceChildren(...nodes);
  $('#lib-panel').classList.remove('hidden');
}
$('#btn-excerpts')?.addEventListener('click', () => openLibraryExcerpts());
$('#lib-close').onclick = () => $('#lib-panel').classList.add('hidden');

function currentSelection() { return snap || engine?.getSelection?.() || null; }
async function persistHighlights() {
  if (!cur) return;
  const highlights = (cur.highlights || []).map(h => ({ ...h }));
  cur.highlights = highlights;
  await db.update('books', cur.id, { highlights });
  engine?.setHighlights?.(highlights);
  await mirrorKnowledge(cur);
}
async function addPassage(kind, sel, note = '', tags = null) {
  if (!cur) return false;
  sel = sel || currentSelection();
  const text = (sel?.text || '').trim();
  if (!text) { toast('请先选中文字'); return false; }
  const limited = text.length > 4000 ? text.slice(0, 4000) : text;
  cur.highlights = cur.highlights || [];
  if (kind === 'highlight') {
    const i = cur.highlights.findIndex(h => h.kind === 'highlight' && h.text === limited && (
      (h.cfiRange && sel.cfiRange && h.cfiRange === sel.cfiRange)
      || (sel.ch != null && h.ch === sel.ch)
      || (sel.page != null && h.page === sel.page)
    ));
    if (i >= 0) { cur.highlights.splice(i, 1); await persistHighlights(); toast('已取消高亮'); return true; }
  }
  if (kind === 'copy' && cur.highlights.some(h => h.kind === 'copy' && h.text === limited)) return 'dup';
  cur.highlights.push({
    id: uid(), kind, text: limited, note: note || '', tags: Array.isArray(tags) ? tags : [],
    pos: sel.pos || lastState?.pos || null,
    cfiRange: sel.cfiRange || null,
    ch: sel.ch ?? null,
    page: sel.page ?? null,
    progress: lastState?.progress ?? null,
    label: lastState?.label || '',
    createdAt: Date.now()
  });
  await persistHighlights();
  return true;
}
let noteKind = 'excerpt';
function openNoteDialog(kind = 'excerpt') {
  const sel = currentSelection();
  if (!sel?.text) { toast('请先选中文字'); return; }
  noteKind = kind;
  noteSel = sel;
  const heading = $('#note-heading');
  if (heading) heading.textContent = '写想法或摘录';
  $('#note-text').placeholder = '写一句想法（留空则直接存为摘录）';
  $('#note-quote').textContent = sel.text.length > 180 ? sel.text.slice(0, 180) + '…' : sel.text;
  $('#note-text').value = '';
  if ($('#note-tags')) $('#note-tags').value = '';
  $('#note-mask').classList.remove('hidden');
  setTimeout(() => $('#note-text').focus(), 30);
}
$('#btn-bi-off').onclick = () => { settings.bilingual = false; saveSettings(); refreshBilingual(); };
let biToken = 0;
function renderPairs(pairs) {
  const body = $('#bi-body');
  body.replaceChildren();
  if (!pairs.length) { body.appendChild(Object.assign(document.createElement('p'), { className: 'bi-miss', textContent: '这一页没有需要对照的英文。' })); return; }
  for (const pair of pairs) {
    const block = document.createElement('div');
    block.className = 'bi-pair';
    const en = document.createElement('p');
    en.className = 'bi-en';
    en.textContent = pair.en;
    const zh = document.createElement('p');
    zh.className = 'bi-zh';
    zh.textContent = pair.zh || '这句暂时没有译出来。';
    block.append(en, zh);
    body.appendChild(block);
  }
}
function refreshBilingual() {
  const token = ++biToken;
  const pane = $('#bilingual');
  const on = settings.bilingual !== false;
  const text = on && engine?.pageText ? (engine.pageText() || '') : '';
  if (!on || !text.trim() || isMostlyCjk(text)) {
    document.body.classList.remove('bi');
    pane?.classList.add('hidden');
    return;
  }
  document.body.classList.add('bi');
  pane.classList.remove('hidden');
  $('#bi-body').replaceChildren(Object.assign(document.createElement('p'), { className: 'bi-wait', textContent: '正在翻译这一页…' }));
  translateVisible(text, () => token === biToken).then(res => {
    if (token !== biToken) return;
    if (res.chinese || !res.pairs.length) { document.body.classList.remove('bi'); pane.classList.add('hidden'); return; }
    renderPairs(res.pairs);
  }).catch(() => {
    if (token !== biToken) return;
    $('#bi-body').replaceChildren(Object.assign(document.createElement('p'), { className: 'bi-miss', textContent: '这一页暂时没有译出来。原文仍在上面。' }));
  });
}
$('#note-cancel').onclick = () => { $('#note-mask').classList.add('hidden'); noteSel = null; };
$('#note-dialog').onsubmit = async e => {
  e.preventDefault();
  const sel = noteSel;
  const note = $('#note-text').value.trim();
  const tags = parseTags($('#note-tags')?.value || '');
  const kind = note ? 'annotation' : 'excerpt';
  $('#note-mask').classList.add('hidden');
  const ok = await addPassage(kind, sel, note, tags);
  noteSel = null;
  noteKind = 'excerpt';
  if (ok) toast(note ? '已保存想法并划线' : '已保存摘录');
  if (ok) exitSelect();
};

function buildSettings() {
  const s = $('#settings'); s.innerHTML = '';
  const row = (label, ...kids) => { const r = document.createElement('div'); r.className = 'srow'; const l = document.createElement('span'); l.className = 'slabel'; l.textContent = label; const g = document.createElement('div'); g.className = 'seg'; g.append(...kids); r.append(l, g); s.appendChild(r); };
  const btn = (txt, on, fn, cls = '') => { const b = document.createElement('button'); b.textContent = txt; b.className = (on ? 'on ' : '') + cls; b.onclick = fn; return b; };
  const apply = async () => { saveSettings(); applyBodyTheme(); buildSettings(); await engine?.applySettings(); refreshBilingual(); };
  row('对照', btn('开', settings.bilingual !== false, () => { settings.bilingual = true; saveSettings(); buildSettings(); refreshBilingual(); }), btn('关', settings.bilingual === false, () => { settings.bilingual = false; saveSettings(); buildSettings(); refreshBilingual(); }));
  if (cur?.type === 'pdf') {
    row('字号', btn('A−', false, () => { settings.size = Math.max(12, settings.size - 1); engine.reflow = true; saveSettings(); engine.render(); apply(); }, 'small'), Object.assign(document.createElement('span'), { className: 'sval', textContent: settings.size }), btn('A+', false, () => { settings.size = Math.min(40, settings.size + 1); engine.reflow = true; saveSettings(); engine.render(); apply(); }, 'big'), btn('原页', !engine.reflow, () => { engine.reflow = false; saveSettings(); engine.render(); buildSettings(); refreshBilingual(); }));
  } else {
    row('字号', btn('A−', false, () => { settings.size = Math.max(12, settings.size - 1); apply(); }, 'small'), Object.assign(document.createElement('span'), { className: 'sval', textContent: settings.size }), btn('A+', false, () => { settings.size = Math.min(40, settings.size + 1); apply(); }, 'big'));
    row('字体', ...Object.entries(FONTS).filter(([k]) => cur?.type === 'epub' || k !== 'original').map(([k, f]) => btn(f.label, settings.font === k, () => { settings.font = k; apply(); }, 'font-' + k)));
    row('行距', ...[[1.5, '紧凑'], [1.8, '适中'], [2.1, '宽松']].map(([v, l]) => btn(l, Math.abs(settings.lh - v) < 0.01, () => { settings.lh = v; apply(); })));
  }
  if (cur?.type === 'epub' && engine?.vertical) row('竖排', btn('原样', !settings.horiz, () => { settings.horiz = false; saveSettings(); reopen(); }), btn('转横排', !!settings.horiz, () => { settings.horiz = true; saveSettings(); reopen(); }));
  if (cur?.type !== 'pdf') {
    row('翻页',
      btn('左右分页', settings.flow !== 'scrolled', async () => { settings.flow = 'paginated'; await applyReaderPrefs(); buildSettings(); }),
      btn('上下滚动', settings.flow === 'scrolled', async () => { settings.flow = 'scrolled'; if (settings.writing === 'vertical-rl') settings.writing = 'horizontal'; await applyReaderPrefs(); buildSettings(); })
    );
  }
  row('主题', ...Object.entries(THEMES).map(([k, t]) => { const b = btn(t.label, settings.theme === k, () => { settings.theme = k; apply(); }, 'swatch'); b.style.background = t.bg; b.style.color = t.fg; return b; }));
}
async function reopen() { const id = cur.id; $('#settings').classList.add('hidden'); await closeBook(); await openBook(id); }
$('#btn-aa')?.addEventListener('click', () => { const s = $('#settings'); const show = s.classList.contains('hidden'); if (show) buildSettings(); s.classList.toggle('hidden', !show); });

let rz1, rz2;
function scheduleReaderReflow() {
  clearTimeout(rz1);
  clearTimeout(rz2);
  if (!engine) return;
  const runReflow = () => {
    if (!engine || !$('#reader')?.classList.contains('active')) return;
    const stage = $('#stage');
    if (stage) { stage.style.transform = ''; stage.style.opacity = ''; }
    engine.resize?.();
  };
  rz1 = setTimeout(runReflow, 180);
  rz2 = setTimeout(runReflow, 440);
}
window.addEventListener('resize', scheduleReaderReflow);
window.visualViewport?.addEventListener('resize', scheduleReaderReflow);

let readerReturnBotId = '';

function exitBotReaderWorkspace({ returnToBot = true } = {}) {
  if (!document.documentElement.classList.contains('in-bot-reader')) return false;
  if (document.body.classList.contains('selecting')) exitPick();
  document.documentElement.classList.remove('in-bot-reader');
  showPane('shelf', { instant: true });
  applyAppearance();
  const backBotId = readerReturnBotId;
  readerReturnBotId = '';
  if (returnToBot && backBotId) {
    const b = listBots().find(x => x.id === backBotId) || getActiveBot();
    if (b) openBotConversation(b);
  }
  return true;
}

function closeBotReaderSheet() {
  const mask = document.getElementById('zone-reader-sheet-mask');
  if (mask && !mask.classList.contains('hidden')) {
    mask.classList.add('hidden');
    return true;
  }
  return false;
}

function canAccessReaderSpace(bot = getActiveBot()) {
  if (document.documentElement.classList.contains('legacy-reader-home')) return { ok: true, bot: bot || getActiveBot() };
  if (!isPluginEnabled('reading-cosmos')) {
    return { ok: false, reason: '「阅读器」插件已关闭，请先在插件中开启' };
  }
  const target = bot || getActiveBot();
  if (!target || !isPluginMountedOnBot(target.id, 'reading-cosmos')) {
    return { ok: false, reason: `请先在「${target?.name || '当前 Bot'}」对话的 + 中开启「阅读器」插件` };
  }
  return { ok: true, bot: target };
}

async function openBotReaderSheet(bot = getActiveBot(), { initialPane = 'shelf', force = false } = {}) {
  const gate = force ? { ok: true, bot: bot || getActiveBot() } : canAccessReaderSpace(bot);
  if (!gate.ok) {
    toast(gate.reason, 2600);
    return false;
  }
  const targetBot = gate.bot;
  readerReturnBotId = targetBot?.id || '';
  const retBtn = $('#btn-intent-return-bot');
  if (retBtn) retBtn.textContent = targetBot ? `返回 ${targetBot.name}` : '返回对话';
  $('#zone-chat-modal')?.classList.add('hidden');
  document.documentElement.classList.add('in-bot-reader');
  showPane(initialPane || 'shelf', { instant: true });
  applyAppearance();
  await renderLibrary();
  if (initialPane === 'graph' || initialPane === 'knowledge') await refreshWorkspace();
  return true;
}

$('#btn-intent-return-bot')?.addEventListener('click', () => {
  closeIntent(false);
  exitBotReaderWorkspace({ returnToBot: true });
});

function closeBotPluginsSheet() {
  const mask = document.getElementById('zone-bot-plugins-mask');
  if (!mask || mask.classList.contains('hidden')) return false;
  mask.classList.add('hidden');
  return true;
}

function openBotPluginsSheet(bot = getActiveBot()) {
  if (!bot) return;
  let mask = document.getElementById('zone-bot-plugins-mask');
  if (!mask) {
    mask = document.createElement('div');
    mask.id = 'zone-bot-plugins-mask';
    mask.className = 'bots-mask hidden';
    document.body.appendChild(mask);
  }
  const escHtml = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const draw = () => {
    const plugins = listPlugins();
    const mounted = getBotPlugins(bot.id);
    mask.innerHTML = `
      <div class="bots-sheet" role="dialog" aria-label="为 ${escHtml(bot.name)} 加载插件">
        <div class="bots-head">
          <div>
            <h3>为「${escHtml(bot.name)}」加载插件</h3>
            <p>仅在当前 Bot 对话中加载与展示，不影响其他 Bot 和主页</p>
          </div>
          <button type="button" class="bots-close" data-bp-act="close">完成</button>
        </div>
        <div class="bots-list">
          ${plugins.map(pl => {
            const on = pl.enabled && mounted.includes(pl.id);
            return `
              <div class="plugin-row" data-bp-row="${escHtml(pl.id)}">
                <div class="bot-meta">
                  <strong>${escHtml(pl.name)}${!pl.enabled ? '（全局已关）' : ''}</strong>
                  <span>${escHtml(pl.desc)}</span>
                </div>
                <label class="ios-switch" aria-label="在此 Bot 加载 ${escHtml(pl.name)}">
                  <input type="checkbox" data-bp-toggle="${escHtml(pl.id)}" ${on ? 'checked' : ''} ${!pl.enabled ? 'disabled' : ''}>
                  <span></span>
                </label>
              </div>`;
          }).join('')}
        </div>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button type="button" class="bots-secondary" data-bp-act="manage">连接更多应用与技能 ›</button>
        </div>
      </div>`;
    mask.onclick = e => { if (e.target === mask) closeBotPluginsSheet(); };
    mask.querySelector('[data-bp-act="close"]').onclick = () => closeBotPluginsSheet();
    mask.querySelector('[data-bp-act="manage"]').onclick = () => {
      closeBotPluginsSheet();
      openConnectAppsFromHub();
    };
    mask.querySelectorAll('[data-bp-toggle]').forEach(chk => {
      chk.onchange = () => {
        const pid = chk.dataset.bpToggle;
        const nowOn = toggleBotPlugin(bot.id, pid, chk.checked);
        const pl = listPlugins().find(p => p.id === pid);
        syncPluginStates();
        toast(nowOn
          ? `已在「${bot.name}」对话中加载「${pl?.short || pl?.name || pid}」`
          : `已从「${bot.name}」对话卸载「${pl?.short || pl?.name || pid}」`, 2400);
        draw();
      };
    });
    mask.querySelectorAll('[data-bp-row]').forEach(row => {
      row.onclick = e => {
        if (e.target.closest('.ios-switch')) return;
        const pid = row.dataset.bpRow;
        const pl = listPlugins().find(p => p.id === pid);
        if (!pl?.enabled) {
          closeBotPluginsSheet();
          openBotsFromHub({ initialTab: 'plugins' });
          return;
        }
        if (!getBotPlugins(bot.id).includes(pid)) {
          toggleBotPlugin(bot.id, pid, true);
          syncPluginStates();
          toast(`已在「${bot.name}」对话中加载「${pl.short || pl.name}」`, 2200);
          draw();
          return;
        }
        closeBotPluginsSheet();
        if (pl.launchable) launchPluginById(pid, bot);
        else toast(`已在「${bot.name}」对话中启用「${pl.short || pl.name}」`, 2200);
      };
    });
  };
  draw();
  mask.classList.remove('hidden');
}

function closeChatMoreMenu() {
  const m = $('#zone-chat-more-menu');
  if (!m || m.classList.contains('hidden')) return false;
  m.classList.add('hidden');
  return true;
}

function closeChatFindBar() {
  const f = $('#zone-chat-find');
  if (!f || f.classList.contains('hidden')) return false;
  f.classList.add('hidden');
  const inp = $('#zone-chat-find-inp');
  if (inp) inp.value = '';
  chatFindQuery = '';
  const th = taskThreads.find(t => t.id === activeThreadId);
  if (th) renderChatBox(th);
  return true;
}

function closeBotProfilePage() {
  const v = document.getElementById('zone-bot-profile-view');
  if (!v || v.classList.contains('hidden')) return false;
  v.classList.add('hidden');
  return true;
}

function openBotProfilePage(bot = getActiveBot()) {
  if (!bot) return;
  closeChatMoreMenu();
  let view = document.getElementById('zone-bot-profile-view');
  if (!view) {
    view = document.createElement('section');
    view.id = 'zone-bot-profile-view';
    view.className = 'bot-profile-view hidden';
    view.setAttribute('role', 'dialog');
    view.setAttribute('aria-modal', 'true');
    document.body.appendChild(view);
  }
  const escHtml = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const draw = () => {
    const fresh = listBots().find(x => x.id === bot.id) || bot;
    const enabledAutos = listAutomations().filter(a => a.enabled).length;
    const kbCount = listMemories().length;
    const mountedCount = getBotPlugins(fresh.id).filter(pid => listPlugins().some(p => p.id === pid && p.enabled)).length;
    const cuUrl = (() => { try { return localStorage.getItem('zone-cu-bridge') || ''; } catch { return ''; } })();
    const notifyOn = fresh.notify !== false;
    view.style.setProperty('--bot-accent', fresh.accent || '#007AFF');
    view.innerHTML = `
      <div class="bp-top">
        <button type="button" class="bot-chat-back" data-bpp-act="back" aria-label="返回">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
        </button>
        <div class="bp-top-r">
          <button type="button" class="bot-chat-more" data-bpp-act="share" aria-label="分享为模板">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>
          </button>
        </div>
      </div>
      <div class="bp-hero">
        <div class="bp-avatar" data-bpp-act="poke">${renderBotSvg(fresh.shape, fresh.accent, fresh.id)}</div>
        ${fresh.name ? `<h2 class="bp-name">${escHtml(fresh.name)}</h2>` : ''}
      </div>
      <div class="bp-card">
        <button type="button" class="bp-row" data-bpp-act="model">
          <span class="bp-row-l">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 9h6v6H9zM9 2.5V5M15 2.5V5M9 19v2.5M15 19v2.5M2.5 9H5M2.5 15H5M19 9h2.5M19 15h2.5"/></svg>
            <strong>名称、模型与规则</strong>
          </span>
          <span class="bp-row-r">${(() => { const c = botAiConfig(fresh); const own = !!fresh.ai?.accountId; return c ? `${escHtml(c.model)}${own ? '' : ' *'}` : escHtml(t('studio.modelConnect')); })()} ›</span>
        </button>
        <button type="button" class="bp-row" data-bpp-act="routines">
          <span class="bp-row-l">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v4.8l3.2 1.8"/></svg>
            <strong>定时任务</strong>
          </span>
          <span class="bp-row-r">${enabledAutos ? `${enabledAutos} 个开启` : '未开启'} ›</span>
        </button>
        <button type="button" class="bp-row" data-bpp-act="library">
          <span class="bp-row-l">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4.2l1.8 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>
            <strong>资料库</strong>
          </span>
          <span class="bp-row-r">${kbCount ? `${kbCount} 条` : ''} ›</span>
        </button>
        <button type="button" class="bp-row" data-bpp-act="plugins">
          <span class="bp-row-l">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>
            <strong>插件</strong>
          </span>
          <span class="bp-row-r">${mountedCount ? `${mountedCount} 个已载` : '未加载'} ›</span>
        </button>
        ${(cuUrl || isDesktopAppMode()) ? `
        <button type="button" class="bp-row" data-bpp-act="computer">
          <span class="bp-row-l">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/></svg>
            <strong>Computer Use</strong>
          </span>
          <span class="bp-row-r">${cuUrl ? '已连接' : '待配对'} ›</span>
        </button>` : ''}
      </div>
      <div class="bp-card">
        <div class="bp-row" style="cursor:default">
          <span class="bp-row-l"><strong>通知</strong></span>
          <label class="ios-switch" aria-label="通知开关">
            <input type="checkbox" data-bpp-notify ${notifyOn ? 'checked' : ''}>
            <span></span>
          </label>
        </div>
      </div>
      <p class="bp-caption">当「${escHtml(fresh.name)}」完成任务或等待你确认时通知你</p>
    `;
    view.querySelector('[data-bpp-act="back"]').onclick = () => closeBotProfilePage();
    view.querySelector('[data-bpp-act="poke"]').onclick = () => {
      const svg = view.querySelector('.bp-avatar .bot-glyph');
      if (svg) triggerBotMood(svg, Math.random() < 0.55 ? 'laugh' : 'hop');
    };
    view.querySelector('[data-bpp-act="share"]').onclick = async () => {
      const tpl = JSON.stringify({ name: fresh.name, shape: fresh.shape, accent: fresh.accent, rules: fresh.rules || '', plugins: getBotPlugins(fresh.id) }, null, 2);
      await copyText(tpl);
      toast(`已复制「${fresh.name}」模板配置`);
    };
    view.querySelector('[data-bpp-act="model"]').onclick = () => {
      closeBotProfilePage();
      openBotsFromHub({ editBotId: fresh.id });
    };
    view.querySelector('[data-bpp-act="routines"]').onclick = () => {
      closeBotProfilePage();
      openBotsFromHub({ initialTab: 'automations' });
    };
    view.querySelector('[data-bpp-act="library"]').onclick = () => {
      closeBotProfilePage();
      openZoneMemorySheet(fresh.id);
    };
    view.querySelector('[data-bpp-act="plugins"]').onclick = () => {
      closeBotProfilePage();
      openBotPluginsSheet(fresh);
    };
    const compBtn = view.querySelector('[data-bpp-act="computer"]');
    if (compBtn) {
      compBtn.onclick = () => {
        closeBotProfilePage();
        launchPluginById('computer-use', fresh);
      };
    }
    view.querySelector('[data-bpp-notify]').onchange = e => {
      updateBotNotify(fresh.id, e.target.checked);
      toast(e.target.checked ? `已开启「${fresh.name}」任务通知` : `已关闭「${fresh.name}」通知`);
    };
  };
  draw();
  view.classList.remove('hidden');
}

function closeChatAttachSheet() {
  const mask = document.getElementById('zone-attach-mask');
  if (!mask || mask.classList.contains('hidden')) return false;
  mask.classList.add('hidden');
  return true;
}

function openChatAttachSheet() {
  closeChatMoreMenu();
  let mask = document.getElementById('zone-attach-mask');
  if (!mask) {
    mask = document.createElement('div');
    mask.id = 'zone-attach-mask';
    mask.className = 'bots-mask hidden';
    document.body.appendChild(mask);
  }
  mask.innerHTML = `
    <div class="bots-sheet" role="dialog" aria-label="添加附件">
      <div class="bots-head" style="margin-bottom:14px">
        <div>
          <h3>添加内容</h3>
          <p>照片与视频自动视觉解析，文档直接读取正文</p>
        </div>
        <button type="button" class="bots-close" data-att-act="close">完成</button>
      </div>
      <div class="attach-grid">
        <button type="button" class="attach-tile" data-att-pick="photo">
          <span class="attach-tile-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4.5 17l4.8-4.5 3.4 3.2 2.8-2.6 4 3.9"/></svg></span>
          <span>照片</span>
        </button>
        <button type="button" class="attach-tile" data-att-pick="camera">
          <span class="attach-tile-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.4-1.8h4.2L15.5 6h2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.2"/></svg></span>
          <span>拍照</span>
        </button>
        <button type="button" class="attach-tile" data-att-pick="video">
          <span class="attach-tile-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="6" width="13" height="12" rx="2.2"/><path d="M16.5 10l4-2.4v8.8l-4-2.4z"/></svg></span>
          <span>视频</span>
        </button>
        <button type="button" class="attach-tile" data-att-pick="file">
          <span class="attach-tile-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 4h7.5l4.5 4.5V19a1.5 1.5 0 0 1-1.5 1.5h-10.5A1.5 1.5 0 0 1 5 19V5.5A1.5 1.5 0 0 1 6.5 4z"/><path d="M14 4v4.5h4.5M8.5 13h7M8.5 16.5h5"/></svg></span>
          <span>文件</span>
        </button>
      </div>
    </div>`;
  mask.onclick = e => { if (e.target === mask) closeChatAttachSheet(); };
  mask.querySelector('[data-att-act="close"]').onclick = () => closeChatAttachSheet();
  mask.querySelectorAll('[data-att-pick]').forEach(btn => {
    btn.onclick = () => {
      const k = btn.dataset.attPick;
      closeChatAttachSheet();
      const map = { photo: '#chat-pick-photo', camera: '#chat-pick-camera', video: '#chat-pick-video', file: '#chat-pick-file' };
      const inp = $(map[k]);
      if (inp) { inp.value = ''; inp.click(); }
    };
  });
  mask.classList.remove('hidden');
}

function handleBack() {
  if (command?.closeBar(true)) return true;
  if (closeChatMoreMenu()) return true;
  if (closeChatAttachSheet()) return true;
  if (closeConnectAppsView()) return true;
  if (closeImportMemorySheet()) return true;
  if (closeBotPluginsSheet()) return true;
  if (closeBotProfilePage()) return true;
  if (closeChatFindBar()) return true;
  if (closeBotReaderSheet()) return true;
  if (closeProfileSheet()) return true;
  if (closeBotStudio()) return true;
  if (closeMicroApp()) return true;
  if (closeBotChat()) return true;
  if (closeBookPeek()) return true;
  if (dismissAssistant()) return true;
  if (closeStackDialog()) return true;
  if (closeIntent()) return true;
  if (clearStackJiggle()) return true;
  if (closeStackMenus(true)) return true;
  if (!$('#note-mask').classList.contains('hidden')) { $('#note-mask').classList.add('hidden'); noteSel = null; return true; }
  if (document.body.classList.contains('selecting')) { exitSelect(); return true; }
  if (closeEyeRest()) return true;
  if (closeReaderPanel()) return true;
  if (!$('#settings').classList.contains('hidden')) { $('#settings').classList.add('hidden'); return true; }
  if (!$('#lib-panel').classList.contains('hidden')) { $('#lib-panel').classList.add('hidden'); return true; }
  if (currentPane() === 'shelf' && findOpen) { closeShelfFind(); return true; }
  if (workspaceHandleBack()) return true;
  if ($('#library').classList.contains('active') && exitPick()) return true;
  if (engine) { history.back(); return true; }
  if (exitBotReaderWorkspace({ returnToBot: true })) return true;
  return false;
}

applyBodyTheme();
initWorkspace({
  toast, copyText, cycleAppearance, confirm: confirmSheet,
  openPassage: (bookId, passageId) => openPassageById(bookId, passageId),
  getActiveAssistant: () => {
    const b = getActiveBot();
    return b ? { name: b.name, avatarHtml: renderBotSvg(b.shape, b.accent, b.id) } : { name: 'Zone', avatarHtml: '' };
  },
  onAssistantMood: (svg, mood) => triggerBotMood(svg, mood),
  openAiSettings: () => openAccountsSheet(),
  saveToMemory: (text, meta) => importMemoryText(text, meta),
  onHighlightsChanged(bookId) {
    if (cur?.id !== bookId) return;
    db.get('books', bookId).then(fresh => {
      if (!fresh || cur?.id !== bookId) return;
      cur.highlights = fresh.highlights || [];
      engine?.setHighlights?.(cur.highlights);
    }).catch(err => console.warn(err));
  }
});
renderLibrary();
backfillFromBooks().then(() => refreshWorkspace()).catch(err => console.warn(err));
const nativeApp = !!(window.Capacitor?.isNativePlatform?.());
if (nativeApp && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations?.().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
} else if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadCtrl = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadCtrl && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
let prefsRunning = false;
let prefsPending = false;
async function applyReaderPrefs() {
  if (prefsRunning) { prefsPending = true; return; }
  prefsRunning = true;
  try {
    do {
      prefsPending = false;
      saveSettings();
      applyBodyTheme();
      if (!$('#settings').classList.contains('hidden')) buildSettings();
      const stage = $('#stage'), viewerEl = $('#viewer');
      if (stage) { stage.style.transform = ''; stage.style.opacity = ''; }
      if (viewerEl) { viewerEl.classList.remove('turning-drag'); viewerEl.style.transform = ''; viewerEl.style.opacity = ''; }
      if (engine?.needsReopen?.() && cur) {
        const switchAnchor = engine.captureSwitchAnchor?.() || null;
        await persist();
        const id = cur.id;
        if (switchAnchor) {
          cur.pending = switchAnchor;
          await db.update('books', id, { pending: switchAnchor });
        }
        try { engine.destroy(); } catch {}
        engine = null;
        await openBook(id);
      } else {
        await engine?.applySettings?.();
        refreshBilingual();
      }
      scheduleReaderReflow();
    } while (prefsPending);
  } finally {
    prefsRunning = false;
  }
}

function pickVisiblePassage(eng, opts = {}) {
  const raw = (eng?.pageText?.() || '').trim();
  if (!raw) return null;
  const paras = raw.split(/\n+/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const sentences = paras.flatMap(p => p.split(/(?<=[。！？!?；;])/).map(s => s.trim()).filter(Boolean));
  let text = '';
  if (opts.query) {
    const q = opts.query.trim();
    const ql = q.toLowerCase();
    const hitSent = sentences.find(s => s.toLowerCase().includes(ql)) || paras.find(p => p.toLowerCase().includes(ql));
    if (hitSent) text = q.length >= 4 && hitSent.length > 60 ? q : hitSent;
    else if (raw.toLowerCase().includes(ql)) text = q;
  } else if (opts.paragraph) {
    text = paras[Math.min(paras.length - 1, Math.max(0, opts.paragraph - 1))] || '';
  } else if (opts.line) {
    const lines = sentences.length >= opts.line ? sentences : paras;
    text = lines[Math.min(lines.length - 1, Math.max(0, opts.line - 1))] || '';
  } else {
    text = paras.find(p => p.length > 8) || paras[0] || '';
  }
  if (!text) return null;
  return {
    text,
    pos: lastState?.pos || null,
    cfiRange: null,
    ch: cur?.type === 'txt' ? eng.ch : null,
    page: cur?.type === 'pdf' ? eng.page : null
  };
}

let eyeRestTimer = null;
function closeEyeRest() {
  clearInterval(eyeRestTimer);
  eyeRestTimer = null;
  const m = $('#eye-rest-mask');
  if (!m || m.classList.contains('hidden')) return false;
  m.classList.add('hidden');
  return true;
}
function openEyeRest(seconds = 20) {
  const m = $('#eye-rest-mask');
  const cnt = $('#eye-rest-count');
  if (!m) return;
  clearInterval(eyeRestTimer);
  let left = seconds;
  if (cnt) cnt.textContent = `${left}s · 轻触任意处返回`;
  m.classList.remove('hidden');
  eyeRestTimer = setInterval(() => {
    left--;
    if (left <= 0) { closeEyeRest(); toast('休息好了，继续阅读吧'); return; }
    if (cnt) cnt.textContent = `${left}s · 轻触任意处返回`;
  }, 1000);
}
$('#eye-rest-mask')?.addEventListener('click', () => closeEyeRest());

let ttsActive = false;
function stopTts() {
  ttsActive = false;
  try { window.speechSynthesis?.cancel(); } catch {}
}
function speakCurrentPage() {
  if (!ttsActive || !engine) return;
  const text = (engine.pageText?.() || '').replace(/\s+/g, ' ').trim();
  if (!text) { stopTts(); return; }
  if (!('speechSynthesis' in window)) { ttsActive = false; toast('当前环境不支持语音朗读'); return; }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = isMostlyCjk(text) ? 'zh-CN' : 'en-US';
    u.rate = 0.96;
    u.onend = async () => {
      if (!ttsActive || !engine || lastState?.atEnd) { ttsActive = false; return; }
      await turn(1, true);
      setTimeout(() => speakCurrentPage(), 350);
    };
    u.onerror = () => { ttsActive = false; };
    window.speechSynthesis.speak(u);
  } catch { ttsActive = false; }
}

command = createCommandController({
  toast,
  closeMenus: () => { closeIntent(false); closeStackMenus(false); closeBookPeek(); },
  getAiOverride: () => {
    const b = getActiveBot();
    return b ? botAiConfig(b) : null;
  },
  context: () => {
    let tocLabels = [];
    try {
      const tocRes = engine?.toc?.();
      if (Array.isArray(tocRes)) tocLabels = tocRes.slice(0, 20).map(x => x?.label).filter(Boolean);
    } catch {}
    return {
      reading: !!engine && $('#reader').classList.contains('active'),
      pane: currentPane(),
      tilt: getGraphTilt(),
      bookTitle: cur?.title || '',
      flow: settings.flow,
      tocLabels
    };
  },
  snapshot: () => ({
    settings: { ...settings },
    appearance: appearancePref(),
    pane: currentPane(),
    mood: getGraphMood(),
    tilt: getGraphTilt()
  }),
  async restore(snap) {
    Object.assign(settings, snap.settings);
    localStorage.setItem('rr-appearance', snap.appearance);
    applyAppearance();
    await applyReaderPrefs();
    setGraphMood(snap.mood, true);
    setGraphTilt(snap.tilt);
    if (!engine && snap.pane) showPane(snap.pane, { whisper: false });
  },
  async exec(a) {
    const reading = !!engine && $('#reader').classList.contains('active');
    switch (a.op) {
      case 'fontSize': {
        const next = a.value != null ? a.value : Math.max(12, Math.min(40, settings.size + (a.delta || 0)));
        settings.size = next;
        await applyReaderPrefs();
        return { label: `字号 ${next}`, undoable: true };
      }
      case 'font': {
        if (!FONTS[a.value]) return null;
        settings.font = a.value;
        await applyReaderPrefs();
        return { label: FONTS[a.value].label, undoable: true };
      }
      case 'lineHeight': {
        settings.lh = a.value;
        await applyReaderPrefs();
        return { label: a.value > 1.9 ? '宽松行距' : a.value < 1.65 ? '紧凑行距' : '适中行距', undoable: true };
      }
      case 'readTheme': {
        if (!THEMES[a.value]) return null;
        settings.theme = a.value;
        if (a.value !== 'night' && settings.eink) settings.eink = false;
        await applyReaderPrefs();
        return { label: THEMES[a.value].label + '模式', undoable: true };
      }
      case 'appearance': {
        localStorage.setItem('rr-appearance', a.value);
        if (settings.eink) { settings.eink = false; saveSettings(); }
        applyAppearance();
        const nm = a.value === 'dark' ? '深色外观' : a.value === 'light' ? '浅色外观' : '自动外观';
        return { label: nm, undoable: true };
      }
      case 'eink': {
        settings.eink = !!a.on;
        await applyReaderPrefs();
        return { label: settings.eink ? '已开墨水屏模式' : '已退出墨水屏', undoable: true };
      }
      case 'leftHand': {
        settings.leftHand = !!a.on;
        saveSettings();
        applyAppearance();
        return { label: settings.leftHand ? '已切到左手模式' : '已恢复右手模式', undoable: true };
      }
      case 'eyeComfort': {
        settings.eink = false;
        settings.theme = 'sepia';
        settings.lh = Math.max(settings.lh || 1.8, 2.1);
        settings.size = Math.min(40, Math.max(21, (settings.size || 19) + 2));
        await applyReaderPrefs();
        return { label: '已切至舒眼柔和排版（护眼暖纸 · 宽松行距 · 放大字号）', undoable: true };
      }
      case 'eyeRest': {
        openEyeRest(20);
        return { label: '护眼远眺小憩 20 秒' };
      }
      case 'tts': {
        if (!a.on) { stopTts(); return { label: '已停止朗读' }; }
        if (!reading) return { label: '打开一本书后即可闭眼听书' };
        ttsActive = true;
        speakCurrentPage();
        return { label: '已开始轻声朗读，闭上眼歇一会儿吧' };
      }
      case 'flow': {
        settings.flow = a.value === 'scrolled' ? 'scrolled' : 'paginated';
        if (settings.flow === 'scrolled' && settings.writing === 'vertical-rl') settings.writing = 'horizontal';
        await applyReaderPrefs();
        return { label: settings.flow === 'scrolled' ? '上下滚动翻页' : '左右分页阅读', undoable: true };
      }
      case 'writing': {
        settings.writing = a.value === 'vertical-rl' ? 'vertical-rl' : 'horizontal';
        if (settings.writing === 'vertical-rl') settings.flow = 'paginated';
        await applyReaderPrefs();
        return { label: settings.writing === 'vertical-rl' ? '传统竖排（从右往左）' : '横排阅读', undoable: true };
      }
      case 'bilingual': {
        settings.bilingual = !!a.on;
        saveSettings();
        if (!$('#settings').classList.contains('hidden')) buildSettings();
        refreshBilingual();
        return { label: a.on ? '已开自动对照翻译' : '只看原文', undoable: true };
      }
      case 'autoPace': {
        if (!reading) return { label: '打开一本书后即可按你的阅读速度自动翻页' };
        return { label: setAutoPace(a.on, a.speed || 'auto') };
      }
      case 'turn': {
        if (!reading) return { label: '打开一本书后即可语音翻页' };
        await turn(a.delta > 0 ? 1 : -1);
        return { label: a.delta > 0 ? '下一页' : '上一页' };
      }
      case 'seek': {
        if (!reading) return { label: '打开一本书后即可跳转进度' };
        await engine.goToFraction(a.fraction);
        return { label: `已跳到 ${Math.round(a.fraction * 100)}%` };
      }
      case 'goPage': {
        if (!reading) return { label: '先打开一本书即可跳页' };
        const p = Math.max(1, Number(a.page) || 1);
        if (cur?.type === 'pdf') {
          const target = Math.min(p, engine.n || p);
          await engine.goTo({ page: target });
          return { label: `第 ${target} 页` };
        }
        if (cur?.type === 'txt' && engine.pages) {
          const target = Math.min(p, engine.pages);
          engine.p = target - 1;
          engine.paint();
          return { label: `本章第 ${target} 页` };
        }
        if (engine.hasLocations?.()) {
          const total = engine.book?.locations?.length?.() || 100;
          await engine.goToFraction(Math.min(0.995, (p - 1) / Math.max(1, total)));
          return { label: `已翻至约第 ${p} 页` };
        }
        return { label: '这本书正在分页，稍后再试' };
      }
      case 'goChapter': {
        if (!reading) return { label: '先打开一本书即可跳章' };
        const toc = (await engine.toc?.()) || [];
        if (!toc.length) return { label: '这本书没有目录' };
        const idx = Math.max(1, Number(a.index) || 1);
        const re = new RegExp(`(?:第\\s*${idx}\\s*[章节回]|chapter\\s*${idx}\\b|^${idx}[.、\\s])`, 'i');
        const hit = toc.find(t => re.test(t.label || '')) || toc[Math.min(toc.length - 1, idx - 1)];
        await engine.goToc(hit.target);
        return { label: hit.label || `第 ${idx} 章` };
      }
      case 'voiceMark': {
        if (!reading) return { label: '打开一本书后即可语音划线' };
        const sel = pickVisiblePassage(engine, a);
        if (!sel) return { label: a.query ? `这页没找到「${a.query}」` : '当前页没有可标记的文字' };
        const kind = a.note ? 'annotation' : (a.kind || 'highlight');
        const ok = await addPassage(kind, sel, a.note || '');
        if (!ok) return null;
        const preview = Array.from(sel.text).slice(0, 14).join('') + (sel.text.length > 14 ? '…' : '');
        return { label: `已${kind === 'annotation' ? '批注' : kind === 'excerpt' ? '摘抄' : '划线'}「${preview}」` };
      }
      case 'bookmark': {
        if (!reading) return { label: '打开一本书后即可加书签' };
        const added = await toggleCurrentBookmark(true);
        return { label: added ? '已添加书签' : '已取消书签' };
      }
      case 'toc': {
        if (!reading) return { label: '打开一本书后即可看目录' };
        await openReaderPanel('toc');
        return { label: '已打开目录' };
      }
      case 'bookmarks': {
        if (!reading) return { label: '打开一本书后即可看书签' };
        await openReaderPanel('bms');
        return { label: '已打开书签' };
      }
      case 'highlights': {
        if (!reading) return { label: '打开一本书后即可看划线' };
        await openReaderPanel('hls');
        return { label: '已打开划线' };
      }
      case 'openSettings': {
        if (!reading) return { label: '阅读时说出「打开排版」可调细节' };
        setBars(true);
        buildSettings();
        $('#settings').classList.remove('hidden');
        return { label: '已展开排版面板' };
      }
      case 'importUrl': {
        if (reading) await closeBook();
        showPane('shelf');
        toast('正在抓取文章正文…', 2400);
        try {
          const r = await importArticleUrl(a.url);
          await renderLibrary();
          return { label: r.status === 'dup' ? `《${r.title}》已在流中` : `已导入文章《${r.title}》` };
        } catch (err) {
          return { label: err?.message || '网页导入失败' };
        }
      }
      case 'setOpds': {
        setOpdsUrl(a.url);
        return { label: '已绑定个人 OPDS 书源，现在可直接说「帮我找《书名》」' };
      }
      case 'findBook': {
        if (reading) await closeBook();
        showPane('shelf');
        toast(`正在检索「${a.query}」…`, 2600);
        try {
          const deskAcc = listAccounts().find(x => x.provider === 'desktop' && x.baseUrl);
          const found = await findAndFetchBook(a.query, {
            bridgeBase: deskAcc?.baseUrl || (isDesktopAppMode() ? `${location.origin}/v1` : ''),
            bridgeToken: deskAcc?.accessToken || ''
          });
          if (!found.found) {
            return { label: `未收录《${found.query}》，可说「添加书源 网址」或连接本机 Z-Library` };
          }
          const r = await importBlob(found.blob, found.fileName, { pdfjsLib });
          if (r?.id) markNewlyImported([r.id]);
          await renderLibrary();
          if (r?.id) setTimeout(() => openBook(r.id), 420);
          return { label: `已从${found.source}导入《${r.title || found.title}》` };
        } catch (err) {
          return { label: err?.message || '找书失败，请检查网络或书源地址' };
        }
      }
      case 'miniWindow': {
        try {
          const msg = a.on === true ? 'mini:on' : (a.on === false ? 'mini:off' : 'mini:toggle');
          window.chrome?.webview?.postMessage?.(msg);
          return { label: a.on === false ? '已恢复完整桌面阅读窗' : '已切换伴读小窗模式' };
        } catch {
          return { label: '小窗伴读模式仅在桌面阅读器内可用' };
        }
      }
      case 'exportVault': {
        const { listNotes, listLinks } = await import('./knowledge.js');
        const notes = await listNotes();
        const links = await listLinks();
        if (!notes.length) return { label: '还没有可导出的笔记' };
        const byId = new Map(notes.map(n => [n.id, n]));
        const files = [];
        const zip = new window.JSZip();
        for (const n of notes) {
          const safe = (n.title || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
          const relTitles = links
            .filter(l => l.fromId === n.id || l.toId === n.id)
            .map(l => byId.get(l.fromId === n.id ? l.toId : l.fromId)?.title)
            .filter(Boolean);
          const fm = `---\ntitle: "${(n.title || '未命名').replace(/"/g, '\\"')}"\ntags: [${(n.tags || []).map(t => `"${t}"`).join(', ')}]\nsource: "${(n.bookTitle || '').replace(/"/g, '\\"')}"\n---\n\n`;
          const quote = n.quote ? `> ${n.quote.replace(/\n/g, '\n> ')}\n\n` : '';
          const relSec = relTitles.length ? `\n\n## 关联\n${relTitles.map(t => `- [[${t}]]`).join('\n')}\n` : '';
          const md = fm + quote + (n.body || '') + relSec;
          files.push({ name: `${safe}.md`, content: md });
          zip.file(`${safe}.md`, md);
        }
        if (isDesktopAppMode() && a.target !== 'notion') {
          try {
            const resp = await fetch('/v1/export/obsidian', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ files })
            });
            const data = await resp.json().catch(() => null);
            if (resp.ok && data?.ok) {
              return { label: `已直写 ${data.count} 条 Obsidian 笔记至 ${data.dir}` };
            }
          } catch {}
        }
        const blob = await zip.generateAsync({ type: 'blob' });
        const aEl = document.createElement('a');
        aEl.href = URL.createObjectURL(blob);
        aEl.download = `Zbot-${a.target === 'notion' ? 'Notion' : 'Obsidian'}-${new Date().toISOString().slice(0, 10)}.zip`;
        aEl.click();
        setTimeout(() => URL.revokeObjectURL(aEl.href), 4000);
        return { label: `已导出 ${notes.length} 条 Markdown 笔记包（兼容 Obsidian / Notion）` };
      }
      case 'exportWord': {
        const { listNotes } = await import('./knowledge.js');
        const notes = await listNotes();
        if (!notes.length) return { label: '还没有可导出的笔记' };
        const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const bodyHtml = notes.map(n => `<h2>${esc(n.title || '未命名')}</h2>${n.bookTitle ? `<p><em>出处：《${esc(n.bookTitle)}》</em></p>` : ''}${n.quote ? `<blockquote>${esc(n.quote)}</blockquote>` : ''}<p>${esc(n.body || '').replace(/\n/g, '<br>')}</p>`).join('<hr>');
        const docHtml = `<!doctype html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>Zone 笔记导出</title><style>body{font-family:"Microsoft YaHei",serif;line-height:1.7}blockquote{border-left:3px solid #666;padding-left:10px;color:#555}</style></head><body><h1>Zone 知识笔记汇总</h1>${bodyHtml}</body></html>`;
        const blob = new Blob(['\uFEFF' + docHtml], { type: 'application/msword;charset=utf-8' });
        const aEl = document.createElement('a');
        aEl.href = URL.createObjectURL(blob);
        aEl.download = `Zone-WPS-Word-${new Date().toISOString().slice(0, 10)}.doc`;
        aEl.click();
        setTimeout(() => URL.revokeObjectURL(aEl.href), 4000);
        return { label: `已导出 ${notes.length} 条笔记为 Word / WPS 文档` };
      }
      case 'askAi': {
        const pageTxt = reading ? (engine?.pageText?.() || '').trim().slice(0, 1200) : '';
        const q = a.question || '总结这一段';
        if (!reading) {
          await chatWithActiveBot(q);
          return { label: `${getActiveBot()?.name || 'Bot'} 已回复` };
        }
        openAssistant({
          title: q.slice(0, 18),
          quote: pageTxt || q,
          context: reading && cur ? `来自《${cur.title}》${lastState?.label ? ' · ' + lastState.label : ''}` : `${getActiveBot()?.name || 'Bot'} · 语音直连`,
          bookId: cur?.id || null,
          bookTitle: cur?.title || ''
        });
        if (pageTxt && q) {
          setTimeout(() => {
            const inp = $('#ai-q');
            if (inp) { inp.value = q; $('#ai-ask')?.requestSubmit?.(); }
          }, 180);
        }
        return { label: '已唤醒 AI 助手' };
      }
      case 'resetUi': {
        try { localStorage.removeItem('zone-custom-css'); } catch {}
        document.getElementById('zone-user-style')?.remove();
        return { label: '已恢复 Zone 默认界面风格' };
      }
      case 'styleUi': {
        const prevCss = localStorage.getItem('zone-custom-css') || '';
        const applyCss = css => {
          let tag = document.getElementById('zone-user-style');
          if (!tag) { tag = document.createElement('style'); tag.id = 'zone-user-style'; document.head.appendChild(tag); }
          tag.textContent = css;
          try { if (css) localStorage.setItem('zone-custom-css', css); else localStorage.removeItem('zone-custom-css'); } catch {}
        };
        let css = '';
        if (aiConfigured()) {
          toast('AI 正在实时定制界面…', 2400);
          try {
            const raw = await aiComplete([
              { role: 'system', content: '你是 Zone 界面样式师。只输出合法的纯 CSS 代码（不要 markdown 代码块、不要解释、不要 @import 或 url()）。常用变量：--app-bg, --app-fg, --app-muted, --app-card, --app-elev, --app-accent, --bg, --fg。' },
              { role: 'user', content: a.prompt }
            ]);
            css = String(raw || '').replace(/^```(?:css)?\s*/i, '').replace(/```\s*$/i, '').replace(/@import|url\s*\(/gi, '').trim();
          } catch {}
        }
        if (!css) {
          const p = a.prompt;
          const rules = [];
          if (/墨绿|森绿|豆沙绿|绿/.test(p)) rules.push(':root,body{--app-bg:#eef3ef;--bg:#eef3ef;--app-fg:#1d2b22;--fg:#1d2b22}');
          else if (/灰蓝|雾蓝|淡蓝|蓝/.test(p)) rules.push(':root,body{--app-bg:#eef2f7;--bg:#eef2f7;--app-fg:#1c2533;--fg:#1c2533}');
          else if (/暖黄|米黄|羊皮|暖/.test(p)) rules.push(':root,body{--app-bg:#f6efe2;--bg:#f6efe2;--app-fg:#3b2f21;--fg:#3b2f21}');
          if (/圆角|圆润/.test(p)) rules.push('.book,.stack-card,.note-card{border-radius:26px!important}');
          if (/紧凑/.test(p)) rules.push('.book{padding-top:8px!important;padding-bottom:8px!important}');
          css = rules.join('\n');
        }
        if (!css) return { label: '连接 AI 账号后可按任意描述实时改造界面（离线支持颜色/圆角/紧凑调节）' };
        applyCss(css);
        return { label: '已实时应用自定义界面（说「恢复默认界面」可一键还原）' };
      }
      case 'stackCreate': {
        if (reading) await closeBook();
        showPane('shelf');
        await renderLibrary();
        const ids = a.ordinals.map(n => shelfOrder[n - 1]).filter(Boolean);
        if (ids.length < 2) return { label: '至少需要 2 本有效书籍才能建卡片堆' };
        const s = createStack(a.name || defaultStackName(listStacks()), ids);
        if (!s) return { label: '建堆失败' };
        await renderLibrary({ focus: 'stack:' + s.id, reveal: true });
        return { label: `已新建卡片堆「${s.name}」（${s.bookIds.length} 项）` };
      }
      case 'stackRemove': {
        if (reading) await closeBook();
        showPane('shelf');
        const stacks = listStacks();
        const st = stacks[(a.stackIndex || 1) - 1];
        if (!st) return { label: `找不到第 ${a.stackIndex || 1} 个卡片堆` };
        const targetId = st.bookIds[(a.itemIndex || 1) - 1];
        if (!targetId) return { label: `「${st.name}」里没有第 ${a.itemIndex || 1} 项` };
        removeFromStacks([targetId]);
        await renderLibrary();
        return { label: `已从「${st.name}」移出第 ${a.itemIndex || 1} 项` };
      }
      case 'stackMerge': {
        if (reading) await closeBook();
        showPane('shelf');
        const stacks = listStacks();
        const sa = stacks[(a.a || 1) - 1], sb = stacks[(a.b || 2) - 1];
        if (!sa || !sb || sa.id === sb.id) return { label: '需要至少两个不同的卡片堆才能合并' };
        const merged = addToStack(sa.id, sb.bookIds);
        dissolveStack(sb.id);
        await renderLibrary({ focus: 'stack:' + sa.id });
        return { label: `已将「${sb.name}」合并进「${merged?.name || sa.name}」` };
      }
      case 'stackDissolve': {
        if (reading) await closeBook();
        showPane('shelf');
        const st = listStacks()[(a.stackIndex || 1) - 1];
        if (!st) return { label: `找不到第 ${a.stackIndex || 1} 个卡片堆` };
        dissolveStack(st.id);
        await renderLibrary();
        return { label: `已解散「${st.name}」` };
      }
      case 'closeBook': {
        if (!reading) return null;
        await closeBook();
        return { label: '已返回列表' };
      }
      case 'pane': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        if (!document.documentElement.classList.contains('legacy-reader-home') && !document.documentElement.classList.contains('in-bot-reader')) {
          await openBotReaderSheet(gate.bot, { initialPane: a.value });
        } else {
          showPane(a.value, { whisper: true });
        }
        const nm = a.value === 'graph' ? '星海' : a.value === 'knowledge' ? '知识' : '流';
        return { label: nm, undoable: true };
      }
      case 'graphTilt': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        showPane('graph', { whisper: false });
        setGraphTilt(a.on);
        return { label: a.on ? '2.5D 立体' : '平视星图', undoable: true };
      }
      case 'graphFit': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        showPane('graph', { whisper: false });
        fitGraph();
        return { label: '适应全图' };
      }
      case 'graphMood': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        showPane('graph', { whisper: false });
        setGraphMood(a.value, true);
        const nm = { auto: '天色随时辰', dawn: '晨曦', day: '晴蓝', dusk: '暮色', night: '星夜' }[a.value] || '星海';
        return { label: nm, undoable: true };
      }
      case 'openBook': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        const books = await db.all('books');
        if (!books.length) return { label: '还没有导入书' };
        sortBooks(books, currentSort());
        let hit = null;
        if (typeof a.index === 'number' && a.index !== 0) {
          const idx = a.index > 0 ? a.index - 1 : books.length + a.index;
          if (idx < 0 || idx >= books.length) return { label: `列表里目前只有 ${books.length} 本书` };
          hit = books[idx];
        } else {
          const q = String(a.query || '').trim();
          if (!q) {
            hit = books[0];
          } else {
            let best = null, bestScore = 0;
            for (const b of books) {
              const sc = Math.max(
                fuzzyScore(b.title, q) * 1.12,
                fuzzyScore(b.author, q) * 0.92,
                fuzzyScore(`${b.title || ''} ${b.author || ''}`, q) * 0.88
              );
              if (sc > bestScore) { bestScore = sc; best = b; }
            }
            if (best && bestScore >= 85) hit = best;
          }
        }
        if (!hit) return { label: `没有找到「${a.query}」` };
        await openBook(hit.id);
        return { label: `已打开《${hit.title.slice(0, 14)}》` };
      }
      case 'createNote': {
        if (!a.text) {
          if (reading) await closeBook();
          $('#btn-new-note')?.click();
          return { label: '新建笔记' };
        }
        const title = Array.from(a.text).slice(0, 18).join('');
        await createNote({
          title, body: a.text, tags: [], kind: 'note',
          bookId: reading ? cur?.id || null : null,
          bookTitle: reading ? cur?.title || '' : ''
        });
        await refreshWorkspace();
        return { label: `已记想法「${title}」` };
      }
      case 'newDecision': {
        if (reading) await closeBook();
        await createDecisionNote();
        return { label: '新建判断' };
      }
      case 'exportOutline': {
        if (reading) await closeBook();
        await exportOutline();
        return null;
      }
      case 'importBooks': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        showPane('shelf');
        $('#file-input')?.click();
        return { label: '请选择要导入的书籍或文件' };
      }
      case 'batchImport': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        const urls = Array.isArray(a.urls) ? a.urls.filter(Boolean) : [];
        const titles = Array.isArray(a.titles) ? a.titles.filter(Boolean) : [];
        const fromChat = !$('#zone-chat-modal')?.classList.contains('hidden');
        if (!urls.length && !titles.length) {
          if (fromChat && getActiveBot()?.id) {
            pendingBotBatchImport = { botId: getActiveBot().id };
          } else {
            if (reading) await closeBook();
            showPane('shelf');
          }
          $('#file-input')?.click();
          return { label: '请选择多个文件，导入后将左右交替叠入' };
        }
        const addedIds = [];
        for (const u of urls) {
          try {
            const r = await importArticleUrl(u);
            if (r?.id) addedIds.push(r.id);
          } catch {}
        }
        for (const t of titles) {
          try {
            const found = await findAndFetchBook(t);
            if (found?.found) {
              const r = await importBlob(found.blob, found.fileName, { pdfjsLib });
              if (r?.id) addedIds.push(r.id);
            }
          } catch {}
        }
        if (addedIds.length) {
          markNewlyImported(addedIds);
          await renderLibrary();
          if (fromChat && getActiveBot()?.id) {
            const { thread } = getOrCreateBotThread(getActiveBot().id);
            const dealAt = Date.now();
            thread.messages.push({ role: 'assistant', content: `已批量导入 ${addedIds.length} 项，按左右交替顺序叠入：`, at: dealAt });
            for (let idx = 0; idx < addedIds.length; idx++) {
              const b = await db.get('books', addedIds[idx]);
              if (!b) continue;
              thread.messages.push({ role: 'card', card: { ...makeBookChatCard(b), dealIndex: idx, dealAt }, at: dealAt });
            }
            thread.updatedAt = Date.now();
            saveTaskThreads();
            renderChatBox(thread);
            renderBotRoster();
          }
          return { label: `已批量导入 ${addedIds.length} 项` };
        }
        return { label: '未匹配到可导入内容，可直接选本地文件批量导入' };
      }
      case 'cosmosExplore': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        showPane('graph', { whisper: false });
        const hit = exploreCosmos(a.mode || 'tour');
        if (!hit) return { label: '星海还没有点亮的星，先记一条想法吧' };
        return { label: `${hit.sector} · ${hit.title}` };
      }
      case 'cosmosFocus': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        showPane('graph', { whisper: false });
        const hit = focusStarByQuery(a.query);
        if (!hit) return { label: `星海里没找到「${a.query}」` };
        return { label: `已飞往「${hit.title}」` };
      }
      case 'cosmosNeighbors': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        showPane('graph', { whisper: false });
        const hit = focusGraphNeighborhood();
        if (!hit) return { label: '星海还没有可展开的星' };
        return { label: `「${hit.title}」· ${hit.links} 条航线` };
      }
      case 'cosmosLink': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        showPane('graph', { whisper: false });
        const res = await linkFocusedStarTo(a.target);
        if (!res.ok) return { label: res.reason === 'no-focus' ? '先点亮或飞到一颗星，再说「连到…」' : `没找到「${a.target}」` };
        return { label: `已连接「${res.from}」↔「${res.to}」` };
      }
      case 'cosmosZoom': {
        const gate = canAccessReaderSpace();
        if (!gate.ok) return { label: gate.reason };
        if (reading) await closeBook();
        showPane('graph', { whisper: false });
        zoomGraph(a.factor || 1.45);
        return { label: (a.factor || 1) > 1 ? '星海已拉近' : '星海已拉远' };
      }
      case 'search': {
        if (reading) await closeBook();
        const pane = currentPane();
        if (pane === 'graph') {
          searchGraph(a.query);
        } else if (pane === 'knowledge') {
          setKnowledgeFind(true);
          const inp = $('#note-search');
          if (inp) { inp.value = a.query; inp.dispatchEvent(new Event('input', { bubbles: true })); }
        } else {
          openShelfFind();
          const inp = $('#search');
          if (inp) { inp.value = a.query; inp.dispatchEvent(new Event('input', { bubbles: true })); }
        }
        return { label: `查找「${a.query}」` };
      }
      case 'selectMode': {
        if (reading) await closeBook();
        showPane('shelf');
        startPick(null);
        return { label: '进入整理' };
      }
      case 'excerpts': {
        if (reading) await closeBook();
        await openLibraryExcerpts();
        return { label: '已打开摘录' };
      }
      case 'pinShortcut': {
        const target = String(a.target || '').trim();
        let spec = null;
        if (/星海/.test(target)) {
          spec = { id: 'zone-graph', label: 'Zbot 星海', uri: 'zone://open/graph', glyph: '星' };
        } else if (/知识|笔记/.test(target)) {
          spec = { id: 'zone-knowledge', label: 'Zbot 知识', uri: 'zone://open/knowledge', glyph: '知' };
        } else if (reading && cur?.id) {
          spec = { id: `book-${cur.id}`, label: cur.title || '阅读', uri: `zone://open/book/${cur.id}`, glyph: (cur.title || '读').slice(0, 1) };
        } else if (target) {
          const books = await db.all('books');
          const hit = books.find(b => (b.title || '').includes(target));
          if (hit) spec = { id: `book-${hit.id}`, label: hit.title, uri: `zone://open/book/${hit.id}`, glyph: hit.title.slice(0, 1) };
        }
        if (!spec) {
          const pane = currentPane();
          if (pane === 'graph') spec = { id: 'zone-graph', label: 'Zbot 星海', uri: 'zone://open/graph', glyph: '星' };
          else if (pane === 'knowledge') spec = { id: 'zone-knowledge', label: 'Zbot 知识', uri: 'zone://open/knowledge', glyph: '知' };
          else spec = { id: 'zbot-home', label: 'Zbot', uri: 'zone://open/voice', glyph: 'Z' };
        }
        const res = await pinToDesktop(spec);
        toast(res.message, 3200);
        return { label: res.message };
      }
      case 'setComputerBridge': {
        const clean = String(a.url || '').trim().replace(/\/+$/, '');
        try {
          if (clean) localStorage.setItem('zone-cu-bridge', clean);
          else { localStorage.removeItem('zone-cu-bridge'); localStorage.removeItem('zone-cu-device-token'); }
        } catch {}
        const code = String(a.pairingCode || '').trim();
        if (clean && code) {
          try {
            const pr = await fetch(`${clean}/v1/devices/pair`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ pairingCode: code, deviceName: 'Zbot Mobile' })
            });
            const pj = await pr.json().catch(() => ({}));
            const tok = pj?.data?.deviceToken || '';
            if (!pr.ok || !tok) return { label: `配对失败：${pj?.error?.message || `HTTP ${pr.status}`}` };
            localStorage.setItem('zone-cu-device-token', tok);
            return { label: `已配对电脑节点：${clean}` };
          } catch (err) {
            return { label: `无法连接 ${clean}：${err?.message || err}` };
          }
        }
        return { label: clean ? `已绑定本地电脑桥接：${clean}` : '已断开本地电脑桥接' };
      }
      case 'deviceTask': {
        const goal = String(a.goal || '').trim();
        const curBot = getActiveBot();
        if (!curBot) return { label: '请先选择或创建一个 Bot' };
        return startDeviceTaskForBot(curBot, goal);
      }
      case 'deviceTaskRetry': {
        const t = getDeviceTask(a.taskId);
        if (!t) return { label: '找不到该任务' };
        retryDeviceTask(t.id, deviceTaskCardUpdater(t.botId, t.cardId));
        return { label: '正在从检查点重试任务' };
      }
      case 'hostTask': {
        const goal = String(a.goal || '').trim();
        const curBot = getActiveBot();
        if (!curBot) return { label: '请先选择或创建一个 Bot' };
        if (!getHost().paired) {
          toast('请先配对电脑：Connect computer http://电脑地址:端口 ZBOT-XXXXXX', 3600);
          return { label: '尚未配对电脑节点' };
        }
        const card = postChatCard(curBot.id, {
          kind: 'result', icon: 'computer', provider: 'Zbot Host', status: 'Queued', statusTone: '',
          title: goal, meta: getHost().base, badge: '执行中', detail: '提交任务…'
        });
        const refresh = patch => {
          if (!card) return;
          Object.assign(card, patch);
          const { thread } = getOrCreateBotThread(curBot.id);
          saveTaskThreads();
          if (thread) renderChatBox(thread);
        };
        try {
          const rid = await ensureRuntimeBot(curBot, getAiConfig());
          const created = await submitHostTask(rid, goal);
          refresh({ status: 'Running', detail: `任务 ${created.taskId}` });
          const lines = [];
          const final = await watchHostTask(created.taskId, ev => {
            const p = ev.payload || {};
            const line = ev.type.startsWith('step.') ? `${ev.type.slice(5)} · ${p.stepKey || ''} ${p.summary || ''}`.trim()
              : ev.type.startsWith('status.') ? `→ ${ev.type.slice(7)}${p.reason ? ` (${String(p.reason).slice(0, 90)})` : ''}` : '';
            if (line) { lines.push(line); refresh({ detail: lines.slice(-6).join('\n') }); }
          });
          const ver = (final.verifications || []).map(v => `${v.verifierId}: ${v.status}`).join(' · ');
          const ok = final.status === 'completed';
          refresh({
            status: ok ? 'Verified' : final.status,
            statusTone: ok ? 'ok' : 'warn',
            badge: ok ? '已验证完成' : final.status,
            detail: [lines.slice(-4).join('\n'), ver && `验收：${ver}`, final.artifacts?.[0] && `产物：${final.artifacts[0].relativePath} (sha256 ${final.artifacts[0].sha256.slice(0, 12)}…)`].filter(Boolean).join('\n')
          });
          return { label: ok ? '任务已完成并通过独立验收' : `任务结束：${final.status}` };
        } catch (err) {
          refresh({ status: 'Error', statusTone: 'warn', badge: '失败', detail: String(err?.message || err) });
          return { label: `电脑任务失败：${err?.message || err}` };
        }
      }
      case 'computerUse': {
        const bridge = (() => { try { return localStorage.getItem('zone-cu-bridge') || ''; } catch { return ''; } })();
        if (!bridge) {
          toast('请先绑定电脑节点：Connect computer http://你的电脑地址:端口', 3600);
          return { label: '尚未绑定 Computer Use 节点' };
        }
        const goal = String(a.goal || '').trim();
        const curBot = getActiveBot();
        const needsConfirm = /(付款|支付|转账|删除|清空|注销|格式化|卸载|群发|确认支付|下单|pay|transfer|delete|remove|format|wipe|checkout)/i.test(goal);
        if (needsConfirm) {
          const ok = await requestChatConfirm({
            botId: curBot.id,
            icon: 'computer',
            provider: 'Computer Use',
            title: '确认执行高风险 Computer Use 操作',
            meta: bridge,
            badge: '敏感确认',
            detail: goal || 'Execute high-impact desktop task',
            rejectLabel: '取消',
            approveLabel: '确认执行'
          });
          if (!ok) return { label: '已取消高风险 Computer Use 操作' };
        }
        showAgentLiveCard({ title: 'Computer Use · Running', body: `Dispatching to (${bridge}): ${goal}` });
        try {
          const aiCfg = getAiConfig();
          const hdrs = { 'Content-Type': 'application/json' };
          const cuTok = (() => { try { return localStorage.getItem('zone-cu-device-token') || ''; } catch { return ''; } })();
          if (cuTok) hdrs.Authorization = `Bearer ${cuTok}`;
          if (aiCfg?.apiKey) {
            hdrs['X-User-Api-Key'] = aiCfg.apiKey;
            hdrs['X-User-Base-Url'] = aiCfg.baseUrl || '';
            hdrs['X-User-Model'] = aiCfg.model || '';
          }
          const r = await fetch(`${bridge}/api/computer-use/run`, {
            method: 'POST',
            headers: hdrs,
            body: JSON.stringify({ goal, bot: curBot.name, rules: curBot.rules || '' })
          });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(data?.detail || `HTTP ${r.status}`);
          const msg = String(data?.summary || data?.result || 'Dispatched to Computer Use node');
          postChatCard(curBot.id, {
            kind: 'result',
            icon: 'computer',
            provider: 'Computer Use',
            status: 'Done',
            statusTone: 'ok',
            title: goal || 'Computer Use Completed',
            meta: bridge,
            badge: '已完成',
            detail: msg.slice(0, 220),
            url: data?.url || '',
            secondaryLabel: data?.url ? '复制链接' : '',
            primaryLabel: data?.url ? '打开链接' : ''
          });
          return { label: 'Computer Use 已响应' };
        } catch (err) {
          postChatCard(curBot.id, {
            kind: 'result',
            icon: 'computer',
            provider: 'Computer Use',
            status: '连接失败',
            title: `无法连接 ${bridge}`,
            meta: bridge,
            detail: err?.message || '请确认电脑端 Computer Use 服务已启动'
          });
          return { label: 'Computer Use 未连通' };
        }
      }
      case 'openBotStudio': {
        openBotStudio({
          onConnectAi: done => openAccountsSheet({ onClose: done }),
          onSelect: bot => openBotConversation(bot),
          onStatus: msg => { renderAgentHub(); toast(msg, 2600); },
          onLaunchPlugin: launchPluginById,
          onRunAutomation: runAutomationItem,
          onImportPack: opts => openImportPackFromHub(opts),
          initialTab: a.tab || 'bots'
        });
        return { label: a.tab === 'plugins' ? '插件与主题' : a.tab === 'automations' ? '定时任务' : 'Zone Bot' };
      }
      case 'craftApp': {
        const res = await craftMicroApp(a.prompt || '', {
          onStatus: msg => toast(msg, 3200),
          onNeedAi: () => openAccountsSheet()
        });
        renderAgentHub();
        if (res.ok && res.app && getActiveBot()?.id) {
          postChatCard(getActiveBot().id, {
            kind: 'result',
            icon: 'app',
            provider: 'Zone 微应用',
            status: 'Done',
            statusTone: 'ok',
            title: res.app.title,
            meta: `zone://open/microapp/${res.app.id}`,
            badge: '已就绪',
            detail: `已生成独立微应用「${res.app.title}」，随时可全屏运行或钉到桌面。`,
            appId: res.app.id,
            pinSpec: { id: `microapp-${res.app.id}`, label: res.app.title, uri: `zone://open/microapp/${res.app.id}`, glyph: res.app.title.slice(0, 1) },
            secondaryLabel: '放到桌面',
            primaryLabel: '立即打开'
          });
        }
        return { label: res.message };
      }
      case 'phoneUseSetup': {
        const st = await getPhoneUseStatus();
        if (!st.available) return { label: '手机控屏需在安卓客户端内使用' };
        if (st.enabled) return { label: '手机无障碍服务已就绪' };
        const go = await requestChatConfirm({
          botId: getActiveBot()?.id || '',
          icon: 'phone',
          provider: '手机控屏 · 权限引导',
          title: st.systemEnabled ? '需要重新激活无障碍服务' : '需要开启手机无障碍服务',
          meta: 'Android 无障碍服务',
          badge: st.systemEnabled ? '已休眠' : '需开启',
          detail: st.systemEnabled
            ? '检测到系统已勾选无障碍，但后台服务被系统休眠。请进入系统无障碍设置，关闭再重新开启「Zone 手机控屏」。'
            : '请前往「系统无障碍 → 已下载的应用 → Zone 手机控屏」开启开关；若只需操作内置阅读器，直接说书名即可，无需无障碍权限。',
          rejectLabel: '暂不开启',
          approveLabel: '去系统开启'
        });
        if (go) await openPhoneUseSettings();
        return { label: go ? '已打开系统无障碍设置' : '已取消' };
      }
      case 'phoneUse': {
        const goal = String(a.goal || '').trim();
        if (!goal) return { label: '请告诉我需要在其他手机应用里执行什么操作' };
        const res = await executePhoneUseGoal(goal, { bot: getActiveBot() });
        return { label: res.summary || (res.ok ? '手机控屏已完成' : '手机控屏已暂停') };
      }
      case 'aiSettings': {
        openAccountsSheet();
        return { label: 'AI 设置' };
      }
      default:
        return null;
    }
  }
});

$('#intent-cmd-btn')?.addEventListener('click', () => { closeIntent(false); command.openBar({ listen: false }); });
$('#cmd-add')?.addEventListener('click', () => {
  haptic('light');
  command.closeBar();
  const pane = currentPane();
  if (!$('#reader')?.classList.contains('active') && (pane === 'knowledge' || pane === 'graph')) {
    $('#btn-new-note')?.click();
  } else {
    $('#file-input')?.click();
  }
});
$('#cmd-input')?.addEventListener('input', e => {
  $('#cmd-send')?.classList.toggle('ready', !!String(e.target?.value || '').trim());
});
for (const searchId of ['#search', '#note-search', '#graph-search']) {
  const searchEl = $(searchId);
  if (!searchEl) continue;
  let searchComposing = false;
  searchEl.addEventListener('compositionstart', () => { searchComposing = true; });
  searchEl.addEventListener('compositionend', () => { searchComposing = false; });
  searchEl.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || searchComposing || e.keyCode === 229) return;
    const raw = String(e.target?.value || '').trim();
    if (!raw) return;
    const parsed = parseNaturalCommands(raw, { reading: false, pane: currentPane() });
    if (parsed.length && parsed.some(o => o.op !== 'search')) {
      e.preventDefault();
      e.target.value = '';
      if (searchId === '#search') closeShelfFind();
      else if (searchId === '#note-search') setKnowledgeFind(false);
      else if (searchId === '#graph-search') setGraphSearch(false);
      command.run(raw);
    }
  });
}
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    closeIntent(false);
    command.openBar({ listen: false });
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
    e.preventDefault();
    command.run('小窗模式');
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && ['1', '2', '3'].includes(e.key) && $('#library')?.classList.contains('active')) {
    e.preventDefault();
    const map = { '1': 'shelf', '2': 'knowledge', '3': 'graph' };
    showPane(map[e.key], { whisper: true });
    return;
  }
  if (e.key === 'Tab' && engine && $('#reader')?.classList.contains('active') && !e.target?.matches?.('input, textarea, select')) {
    e.preventDefault();
    if ($('#panel')?.classList.contains('hidden')) openReaderPanel('toc');
    else closeReaderPanel();
  }
});
(function bindReaderCmdBar() {
  const bar = $('#reader-cmd-bar');
  if (!bar) return;
  let sx = 0, sy = 0, pid = null, fired = false, hold = null;
  const clear = () => { clearTimeout(hold); hold = null; };
  bar.addEventListener('pointerdown', e => {
    if (!isReaderSpaceActive() || e.button != null && e.button !== 0) return;
    sx = e.clientX; sy = e.clientY; pid = e.pointerId; fired = false;
    try { bar.setPointerCapture(e.pointerId); } catch {}
    clear();
    hold = setTimeout(() => {
      hold = null; fired = true;
      command.openBar({ listen: false });
    }, 320);
  });
  bar.addEventListener('pointermove', e => {
    if (!isReaderSpaceActive() || pid !== e.pointerId) return;
    if (sy - e.clientY > 18) {
      clear();
      if (!fired) { fired = true; command.openBar({ listen: false }); }
    } else if (Math.hypot(e.clientX - sx, e.clientY - sy) > 12) {
      clear();
    }
  });
  bar.addEventListener('pointerup', e => {
    if (!isReaderSpaceActive() || pid !== e.pointerId) return;
    pid = null; clear();
  });
  bar.addEventListener('pointercancel', () => { pid = null; clear(); });
  bar.addEventListener('click', () => {
    if (fired) { fired = false; return; }
    command.openBar({ listen: false });
  });
})();
$('#btn-reader-cmd')?.addEventListener('click', () => { setBars(false); command.openBar({ listen: false }); });

const AUTH_KEY = 'zone-auth';
const ACCT_SKIP_KEY = 'zone-account-skipped';
function getAuthUser() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch { return null; }
}
function isAccountGateReady() {
  return true;
}
function isAiGateReady() {
  return hasUsableAccount() && allModelOptions().length > 0;
}
function isDesktopStandaloneReader() {
  try { return new URLSearchParams(location.search).get('reader') === '1'; } catch { return false; }
}
function isLaunchGateSatisfied() {
  if (isDesktopStandaloneReader()) return true;
  return hasChosenLang() && isAccountGateReady() && isAiGateReady();
}
function syncAuthLabel() {
  const cs = getCloudSession();
  const u = getAuthUser();
  const aiAcc = listAccounts().find(a => a.status === 'ready');
  const aiDisplay = aiAcc ? (aiAcc.email || aiAcc.label || '') : '';
  const display = aiDisplay || cs?.user?.displayName || cs?.user?.display_name || cs?.user?.name || cs?.user?.account || (u?.mode === 'account' ? (u.name || u.account) : '');
  const lbl = $('#intent-auth-label');
  if (lbl) lbl.textContent = display || t('profile.notSignedIn');
  const profBtn = $('#btn-hub-profile');
  if (profBtn) profBtn.textContent = (display ? display.trim().slice(0, 1).toUpperCase() : 'Z');
}
let _setGateStep = () => {};
function openAuthGate(preferStep = '') {
  const gate = $('#auth-gate');
  if (!gate) return;
  if (!isLaunchGateSatisfied()) {
    document.documentElement.classList.add('gate-locked');
  }
  const step = preferStep || (!hasChosenLang() ? 'lang' : (!isAccountGateReady() ? 'account' : 'ai'));
  _setGateStep(step);
  gate.classList.remove('entering', 'hidden');
}
function unlockAppIfReady() {
  const gate = $('#auth-gate');
  if (!isLaunchGateSatisfied()) {
    document.documentElement.classList.add('gate-locked');
    return false;
  }
  document.documentElement.classList.remove('gate-locked');
  applyI18nToDom(document);
  syncAuthLabel();
  if (gate && !gate.classList.contains('hidden')) {
    gate.classList.add('entering');
    setTimeout(() => { gate.classList.add('hidden'); gate.classList.remove('entering'); }, 240);
  }
  renderAgentHub();
  return true;
}
function enterSpatialPortal(account = '', mode = 'account', provider = 'cloud') {
  const clean = String(account || '').trim();
  if (mode === 'account' && clean) {
    const user = { name: clean.includes('@') ? clean.split('@')[0] : clean, account: clean, mode: 'account', provider: provider || 'cloud', at: Date.now() };
    try { localStorage.setItem(AUTH_KEY, JSON.stringify(user)); } catch {}
  }
  syncAuthLabel();
  if (!unlockAppIfReady()) {
    openAuthGate(!hasChosenLang() ? 'lang' : (!isAccountGateReady() ? 'account' : 'ai'));
  }
}
(() => {
  try {
    const sp = new URLSearchParams(location.search);
    const wxUid = sp.get('wx_uid');
    if (wxUid) enterSpatialPortal('微信读者', 'account', 'wechat');
  } catch {}
})();

const BOOT_ARC_BOTS = [
  { shape: 'cobalt-pebble', accent: '#3C68CE', y: 18, s: 0.56, seed: 'arc-1' },
  { shape: 'owl',           accent: '#7C52D8', y: 7,  s: 0.50, seed: 'arc-2' },
  { shape: 'acorn',         accent: '#E85D9A', y: 2,  s: 0.68, seed: 'arc-3' },
  { shape: 'moss',          accent: '#78C83C', y: -6, s: 1.00, seed: 'arc-4' },
  { shape: 'terra-cloud',   accent: '#EE5D48', y: 3,  s: 0.68, seed: 'arc-5' },
  { shape: 'pebble',        accent: '#F0922B', y: 8,  s: 0.48, seed: 'arc-6' },
  { shape: 'sprite',        accent: '#5B5BE6', y: 18, s: 0.54, seed: 'arc-7' }
];

function renderBootArcHtml() {
  return `<div class="zg-plush-arc">${BOOT_ARC_BOTS.map((b, idx) => `<span class="zg-arc-slot" style="--arc-i:${idx};--arc-y:${b.y}px;--arc-s:${b.s}">${renderBotSvg(b.shape, b.accent, b.seed, { styleMode: 'plush', avatarState: idx === 3 ? 'look_at_user' : 'idle' })}</span>`).join('')}</div>`;
}

function initOnboardingModelGate() {
  const stepLangEl = $('#gate-step-lang');
  const stepAcctEl = $('#gate-step-account');
  const stepAiEl = $('#gate-step-ai');
  const dot0 = $('#gate-dot-0');
  const dot1 = $('#gate-dot-1');
  const dot2 = $('#gate-dot-2');
  const langNextBtn = $('#gate-lang-next');
  const backLangBtn = $('#gate-back-lang');
  const emailBox = $('#gate-email-box');
  const otpBox = $('#gate-otp-box');
  const emailInp = $('#gate-acct-email');
  const acctErr = $('#gate-acct-err');
  const acctSubmit = $('#gate-acct-submit');
  const acctSkip = $('#gate-acct-skip');
  const otpSub = $('#gate-otp-sub');
  const otpHint = $('#gate-otp-hint');
  const otpInp = $('#gate-acct-otp');
  const otpErr = $('#gate-otp-err');
  const otpSubmit = $('#gate-otp-submit');
  const otpBack = $('#gate-otp-back');
  const backAcctBtn = $('#gate-back-acct');
  const acctBadge = $('#gate-acct-badge');
  const aiList = $('#gate-ai-list');
  const errEl = $('#gate-ai-err');
  const continueBtn = $('#gate-ai-save');
  const hero = $('#zg-hero');
  if (hero) {
    hero.innerHTML = renderBootArcHtml();
  }

  let pendingLang = getLang();
  let pendingEmail = '';
  let discoveredServers = getCloudSession()?.servers || [];
  let panel = null;

  const rebuildAiPanel = () => {
    panel = renderAccountPanel(aiList, {
      compact: true,
      discoveredServers,
      onEnterConnected: () => unlockAppIfReady(),
      onError: msg => { if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); } },
      onChange: () => { errEl?.classList.add('hidden'); syncAiState(); haptic('success'); }
    });
  };

  const syncLangCards = () => {
    document.querySelectorAll('#gate-lang-list [data-pick-lang]').forEach(btn => {
      const on = btn.dataset.pickLang === pendingLang;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-checked', String(on));
    });
  };
  const syncAiState = () => {
    const ready = hasUsableAccount();
    if (continueBtn) continueBtn.disabled = !ready;
  };

  const showEmailStage = () => {
    emailBox?.classList.remove('hidden');
    otpBox?.classList.add('hidden');
    acctErr?.classList.add('hidden');
    otpErr?.classList.add('hidden');
    backLangBtn?.classList.toggle('hidden', stepAcctEl?.classList.contains('hidden'));
    otpBack?.classList.add('hidden');
  };

  const showOtpStage = (email, hintCode = '') => {
    pendingEmail = email;
    emailBox?.classList.add('hidden');
    otpBox?.classList.remove('hidden');
    otpErr?.classList.add('hidden');
    backLangBtn?.classList.add('hidden');
    otpBack?.classList.remove('hidden');
    if (otpSub) otpSub.textContent = t('gate.acct.codeSub', { email });
    if (otpHint) {
      if (hintCode) {
        otpHint.textContent = t('gate.acct.localCodeHint', { code: hintCode });
        otpHint.dataset.code = hintCode;
        otpHint.classList.remove('hidden');
      } else {
        otpHint.textContent = '';
        otpHint.dataset.code = '';
        otpHint.classList.add('hidden');
      }
    }
    if (otpInp) {
      otpInp.value = '';
      setTimeout(() => otpInp.focus(), 40);
    }
  };

  document.querySelectorAll('#gate-lang-list [data-pick-lang]').forEach(btn => {
    btn.addEventListener('click', () => {
      pendingLang = btn.dataset.pickLang === 'en' ? 'en' : 'zh-CN';
      setLang(pendingLang);
      applyI18nToDom(document);
      syncLangCards();
      if (!stepAiEl?.classList.contains('hidden')) rebuildAiPanel();
      haptic('light');
    });
  });

  _setGateStep = step => {
    const mode = step === 'lang' ? 'lang' : 'ai';
    stepLangEl?.classList.toggle('hidden', mode !== 'lang');
    stepAcctEl?.classList.add('hidden');
    stepAiEl?.classList.toggle('hidden', mode !== 'ai');
    backLangBtn?.classList.add('hidden');
    otpBack?.classList.add('hidden');
    backAcctBtn?.classList.toggle('hidden', mode !== 'ai');
    acctBadge?.classList.add('hidden');
    dot1?.classList.add('hidden');
    dot0?.classList.toggle('on', true);
    dot2?.classList.toggle('on', mode === 'ai');
    if (mode === 'ai') {
      discoveredServers = getCloudSession()?.servers || discoveredServers;
      rebuildAiPanel();
    }
    $('#auth-gate')?.setAttribute('data-step', mode);
    syncLangCards();
    syncAiState();
  };

  langNextBtn?.addEventListener('click', () => {
    setLang(pendingLang);
    applyI18nToDom(document);
    haptic('medium');
    _setGateStep('ai');
  });
  backLangBtn?.addEventListener('click', () => _setGateStep('lang'));
  backAcctBtn?.addEventListener('click', () => _setGateStep('lang'));

  const completeAccountStep = (account, provider, servers = []) => {
    discoveredServers = Array.isArray(servers) ? servers : [];
    enterSpatialPortal(account, 'account', provider);
    if (!isAiGateReady()) _setGateStep('ai');
  };

  const submitEmail = async () => {
    const email = String(emailInp?.value || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      if (acctErr) { acctErr.textContent = t('gate.acct.errEmail'); acctErr.classList.remove('hidden'); }
      return;
    }
    acctErr?.classList.add('hidden');
    if (acctSubmit) {
      acctSubmit.disabled = true;
      acctSubmit.textContent = t('gate.acct.sendingCode');
    }
    try {
      const res = await sendEmailCode({ apiBase: getCloudApi(), email });
      if (!res?.ok) {
        if (acctErr) { acctErr.textContent = t('gate.acct.errEmail'); acctErr.classList.remove('hidden'); }
        return;
      }
      haptic('light');
      showOtpStage(email, res.localCode || res.devCode || '');
    } finally {
      if (acctSubmit) {
        acctSubmit.disabled = false;
        acctSubmit.textContent = t('gate.acct.continueBtn');
      }
    }
  };

  const submitOtp = async () => {
    const code = String(otpInp?.value || '').replace(/\D+/g, '');
    if (code.length !== 6) {
      if (otpErr) { otpErr.textContent = t('gate.acct.errCode'); otpErr.classList.remove('hidden'); }
      return;
    }
    otpErr?.classList.add('hidden');
    if (otpSubmit) {
      otpSubmit.disabled = true;
      otpSubmit.textContent = t('gate.acct.verifying');
    }
    try {
      const res = await verifyEmailCode({ apiBase: getCloudApi(), email: pendingEmail, code });
      if (!res?.ok) {
        if (otpErr) { otpErr.textContent = t('gate.acct.errCode'); otpErr.classList.remove('hidden'); }
        return;
      }
      haptic('success');
      completeAccountStep(res.session?.user?.account || pendingEmail, res.session?.localOnly ? 'local-email' : 'cloud', res.servers || []);
      if (!res.session?.localOnly && getCloudApi()) {
        syncNow({ apiBase: getCloudApi(), onApplied: reloadFromCloudSync }).catch(() => {});
      }
    } finally {
      if (otpSubmit) {
        otpSubmit.disabled = false;
        otpSubmit.textContent = t('gate.acct.verifyBtn');
      }
    }
  };

  acctSubmit?.addEventListener('click', submitEmail);
  emailInp?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitEmail(); } });
  otpSubmit?.addEventListener('click', submitOtp);
  otpInp?.addEventListener('input', () => {
    const digits = String(otpInp.value || '').replace(/\D+/g, '').slice(0, 6);
    if (otpInp.value !== digits) otpInp.value = digits;
    if (digits.length === 6) submitOtp();
  });
  otpHint?.addEventListener('click', () => {
    const code = otpHint.dataset.code || '';
    if (code && otpInp) {
      otpInp.value = code;
      submitOtp();
    }
  });
  otpBack?.addEventListener('click', () => showEmailStage());
  acctSkip?.addEventListener('click', () => {
    try { localStorage.setItem(ACCT_SKIP_KEY, '1'); } catch {}
    haptic('light');
    if (!unlockAppIfReady()) _setGateStep('ai');
  });

  completeWebRedirectIfAny()
    .then(acc => { if (acc) { panel?.redraw(); syncAiState(); openAuthGate('ai'); } })
    .catch(err => {
      openAuthGate('ai');
      if (errEl) { errEl.textContent = String(err?.message || err); errEl.classList.remove('hidden'); }
    });

  continueBtn?.addEventListener('click', () => {
    if (!isAiGateReady()) return;
    haptic('success');
    unlockAppIfReady();
  });
  window.addEventListener('zbot:accounts-changed', () => {
    syncAiState();
    const gateClosed = $('#auth-gate')?.classList.contains('hidden');
    if (gateClosed && !isDesktopStandaloneReader() && !isAiGateReady()) openAuthGate('ai');
  });
}
initOnboardingModelGate();
applyI18nToDom(document);
$('#btn-auth-account')?.addEventListener('click', () => openAuthGate());
syncAuthLabel();
if (!isLaunchGateSatisfied()) openAuthGate();
else document.documentElement.classList.remove('gate-locked');
db.get('meta', 'custom-font').then(rec => { if (rec?.blob) applyCustomFontBlob(rec.blob, rec.name); }).catch(() => {});
(() => {
  try {
    const css = localStorage.getItem('zone-custom-css');
    if (css) {
      const tag = document.createElement('style');
      tag.id = 'zone-user-style';
      tag.textContent = css;
      document.head.appendChild(tag);
    }
  } catch {}
})();

async function openDeepLink(uri) {
  const s = String(uri || '').trim();
  if (!s.startsWith('zone://')) return false;
  if (!isLaunchGateSatisfied() && !s.startsWith('zone://oauth/callback')) {
    openAuthGate();
    return false;
  }
  if (s.startsWith('zone://oauth/callback')) {
    try {
      const u = new URL(s);
      const cid = (u.searchParams.get('connector') || '').trim();
      const tok = (u.searchParams.get('token') || '').trim();
      const acct = (u.searchParams.get('account') || '已授权').trim();
      if (cid && tok) {
        saveOAuthConnectionFromDeepLink({ connectorId: cid, token: tok, account: acct });
        closeConnectAppsView();
        renderAgentHub();
        haptic('success');
        toast(`已授权连接「${cid.toUpperCase()}」(${acct})`, 2600);
        return true;
      }
    } catch {}
  }
  const mBook = s.match(/^zone:\/\/open\/book\/(.+)$/);
  if (mBook) { await openBook(decodeURIComponent(mBook[1])); return true; }
  const mStack = s.match(/^zone:\/\/open\/stack\/(.+)$/);
  if (mStack) {
    await openEdgeDockedItem({ kind: 'stack', id: decodeURIComponent(mStack[1]) });
    return true;
  }
  const mUndock = s.match(/^zone:\/\/undock\/(.+)$/);
  if (mUndock) {
    await undockFromRightEdge(false);
    return true;
  }
  const mApp = s.match(/^zone:\/\/open\/microapp\/(.+)$/);
  if (mApp) { return openMicroApp(decodeURIComponent(mApp[1])); }
  const mPlug = s.match(/^zone:\/\/open\/plugin\/(.+)$/);
  if (mPlug) { return openPluginBundle(decodeURIComponent(mPlug[1])); }
  if (s.startsWith('zone://open/voice')) {
    try {
      const u = new URL(s);
      const botId = u.searchParams.get('bot');
      if (botId) setActiveBot(botId);
    } catch {}
    command.openBar({ listen: true });
    return true;
  }
  const mBot = s.match(/^zone:\/\/open\/bot\/(.+)$/);
  if (mBot) {
    const b = setActiveBot(decodeURIComponent(mBot[1]));
    toast(`当前 Bot：${b.name}`);
    command.openBar({ listen: false });
    return true;
  }
  if (s === 'zone://open/graph') {
    if (reading) await closeBook();
    if (document.documentElement.classList.contains('legacy-reader-home')) { showPane('graph', { whisper: false }); return true; }
    const mounted = listBots().find(b => isPluginMountedOnBot(b.id, 'reading-cosmos')) || getActiveBot();
    return openBotReaderSheet(mounted, { initialPane: 'graph' });
  }
  if (s === 'zone://open/knowledge') {
    if (reading) await closeBook();
    if (document.documentElement.classList.contains('legacy-reader-home')) { showPane('knowledge', { whisper: false }); return true; }
    const mounted = listBots().find(b => isPluginMountedOnBot(b.id, 'reading-cosmos')) || getActiveBot();
    return openBotReaderSheet(mounted, { initialPane: 'knowledge' });
  }
  return false;
}
const THREADS_KEY = 'zone-task-threads-v1';
let taskThreads = (() => {
  try { const x = JSON.parse(localStorage.getItem(THREADS_KEY) || '[]'); return Array.isArray(x) ? x : []; } catch { return []; }
})();
let activeThreadId = null;
let activeGroupId = null;
let newlyBornBotId = '';
let pendingAttachments = [];
let chatFindQuery = '';
let imeComposingText = '';
let isImeComposing = false;

function resizeChatInput(el = $('#zone-chat-input')) {
  if (!el || el.tagName !== 'TEXTAREA') return;
  if (!el.value) {
    if (el.style.height) el.style.height = '';
    return;
  }
  el.style.height = 'auto';
  const nextH = Math.min(136, Math.max(36, el.scrollHeight));
  el.style.height = `${nextH}px`;
}

function updateSendBtnState() {
  const btn = $('#zone-chat-send');
  const inp = $('#zone-chat-input');
  const capsule = inp?.closest('.agent-capsule');
  if (!btn) return;
  const rawVal = (inp?.value || '').trim();
  const composing = !!imeComposingText.trim();
  const hasVal = !!(rawVal || composing) || pendingAttachments.length > 0;
  if (updateSendBtnState._lastHasVal !== hasVal) {
    updateSendBtnState._lastHasVal = hasVal;
    btn.classList.toggle('ready', hasVal);
    if (capsule) capsule.classList.toggle('composing', hasVal);
    btn.setAttribute('aria-disabled', hasVal ? 'false' : 'true');
  }
  const modal = $('#zone-chat-modal');
  const busy = modal?.classList.contains('thinking');
  const bot = getActiveBot();
  if (bot && !busy) {
    const want = hasVal ? 'listening' : 'idle';
    if (updateSendBtnState._last !== want) {
      updateSendBtnState._last = want;
      try { applyAvatarStateToDom(want, bot.id); } catch {}
    }
  }
}

function renderPendingAttachments() {
  const strip = $('#zone-chat-attachments');
  if (!strip) return;
  strip.replaceChildren();
  if (!pendingAttachments.length) {
    strip.classList.add('hidden');
    updateSendBtnState();
    return;
  }
  strip.classList.remove('hidden');
  pendingAttachments.forEach((att, idx) => {
    const item = document.createElement('div');
    item.className = 'chat-att-item' + (att.kind === 'image' ? ' is-img' : '');
    if (att.kind === 'image') {
      const img = document.createElement('img');
      img.src = att.dataUrl;
      img.alt = att.name || '照片';
      item.appendChild(img);
    } else if (att.kind === 'video') {
      if (att.thumb) {
        const img = document.createElement('img');
        img.src = att.thumb;
        img.style.width = '40px';
        img.style.height = '40px';
        img.style.flex = 'none';
        item.appendChild(img);
      }
      const meta = document.createElement('div');
      meta.className = 'chat-att-meta';
      const st = document.createElement('strong');
      st.textContent = att.name || '视频';
      const sp = document.createElement('span');
      sp.textContent = `视频 · ${att.durationSec ? `${att.durationSec}s · ` : ''}${(att.frames || []).length} 帧`;
      meta.append(st, sp);
      item.appendChild(meta);
    } else {
      const meta = document.createElement('div');
      meta.className = 'chat-att-meta';
      const st = document.createElement('strong');
      st.textContent = att.name || '文档';
      const sp = document.createElement('span');
      sp.textContent = `${att.chars || 0} 字`;
      meta.append(st, sp);
      item.appendChild(meta);
    }
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'chat-att-rm';
    rm.textContent = '×';
    rm.setAttribute('aria-label', '移除附件');
    rm.onclick = () => { pendingAttachments.splice(idx, 1); renderPendingAttachments(); };
    item.appendChild(rm);
    strip.appendChild(item);
  });
  updateSendBtnState();
}

function compressImageFile(file, maxSide = 1024) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        const dataUrl = c.toDataURL('image/jpeg', 0.82);
        URL.revokeObjectURL(url);
        resolve({ kind: 'image', name: file.name || '照片.jpg', dataUrl });
      } catch (e) { URL.revokeObjectURL(url); reject(e); }
    };
    img.onerror = e => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

function extractVideoKeyframes(file) {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    const done = (frames, dur) => {
      try { URL.revokeObjectURL(url); } catch {}
      resolve({
        kind: 'video',
        name: file.name || '视频.mp4',
        durationSec: Math.round(dur || 0),
        frames,
        thumb: frames[0] || ''
      });
    };
    const timer = setTimeout(() => done([], 0), 12000);
    v.onloadedmetadata = async () => {
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
      const marks = dur > 3 ? [dur * 0.15, dur * 0.5, dur * 0.85] : [Math.min(0.2, dur * 0.5)];
      const frames = [];
      const scale = Math.min(1, 768 / Math.max(v.videoWidth || 640, v.videoHeight || 360));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((v.videoWidth || 640) * scale));
      c.height = Math.max(1, Math.round((v.videoHeight || 360) * scale));
      const ctx = c.getContext('2d');
      for (const t of marks) {
        await new Promise(res => {
          const onSeek = () => {
            v.removeEventListener('seeked', onSeek);
            try { ctx.drawImage(v, 0, 0, c.width, c.height); frames.push(c.toDataURL('image/jpeg', 0.78)); } catch {}
            res();
          };
          v.addEventListener('seeked', onSeek, { once: true });
          try { v.currentTime = Math.min(Math.max(0.05, t), Math.max(0.1, dur - 0.05)); } catch { res(); }
        });
      }
      clearTimeout(timer);
      done(frames, dur);
    };
    v.onerror = () => { clearTimeout(timer); done([], 0); };
    v.src = url;
  });
}

function buildApiContentForMsg(m, includeImages = true) {
  const atts = Array.isArray(m.attachments) ? m.attachments : [];
  if (!atts.length) return String(m.content || '');
  const textParts = [];
  if (m.content) textParts.push(String(m.content));
  const imgUrls = [];
  for (const a of atts) {
    if (a.kind === 'file' && a.text) {
      textParts.push(`[附件文档：${a.name}]\n${String(a.text).slice(0, 12000)}`);
    } else if (a.kind === 'image' && a.dataUrl) {
      if (includeImages) imgUrls.push(a.dataUrl);
      else textParts.push(`[用户发送了一张图片：${a.name || '照片'}]`);
    } else if (a.kind === 'video') {
      textParts.push(`[用户发送了一段视频：${a.name || '视频'}，时长约 ${a.durationSec || 0} 秒，附 ${(a.frames || []).length} 张关键帧]`);
      if (includeImages) {
        for (const fr of (a.frames || []).slice(0, 3)) imgUrls.push(fr);
      }
    }
  }
  const mergedText = textParts.join('\n\n') || '请帮我分析这些附件内容。';
  if (!includeImages || !imgUrls.length) return mergedText;
  return [
    { type: 'text', text: mergedText },
    ...imgUrls.slice(0, 4).map(u => ({ type: 'image_url', image_url: { url: u } }))
  ];
}

function reloadFromCloudSync() {
  try {
    const x = JSON.parse(localStorage.getItem(THREADS_KEY) || '[]');
    if (Array.isArray(x)) taskThreads = x;
  } catch {}
  renderAgentHub();
  if (!$('#zone-chat-modal')?.classList.contains('hidden')) {
    const activeId = getActiveBot()?.id || '';
    const th = activeGroupId
      ? taskThreads.find(t => t.groupId === activeGroupId)
      : (taskThreads.find(t => t.id === activeThreadId) || (activeId ? taskThreads.find(t => t.botId === activeId && !t.groupId) : null));
    if (th) renderChatBox(th);
  }
  renderLibrary();
}

function triggerCloudSyncSoon() {
  if (!isCloudSignedIn()) return;
  scheduleCloudSync({ apiBase: getCloudApi(), onApplied: reloadFromCloudSync });
}

function saveTaskThreads(skipSync = false) {
  try { localStorage.setItem(THREADS_KEY, JSON.stringify(taskThreads.slice(0, 30))); } catch {}
  if (!skipSync) triggerCloudSyncSoon();
}

function ensureActiveTaskThread(seedTitle, botId) {
  let t = taskThreads.find(x => x.id === activeThreadId);
  if (!t) {
    t = {
      id: `th-${Date.now().toString(36)}`,
      title: String(seedTitle || '新任务').trim().slice(0, 14),
      botId: botId || getActiveBot()?.id || '',
      messages: [],
      updatedAt: Date.now()
    };
    taskThreads.unshift(t);
    activeThreadId = t.id;
    saveTaskThreads();
  }
  return t;
}

function closeBotChat() {
  const modal = $('#zone-chat-modal');
  if (!modal || modal.classList.contains('hidden')) return false;
  closeChatMoreMenu();
  closeChatFindBar();
  pendingAttachments = [];
  renderPendingAttachments();
  modal.classList.add('hidden');
  modal.classList.remove('typing', 'thinking');
  activeGroupId = null;
  renderAgentHub();
  return true;
}

function renderChatThreadsBar() {}

function insertNewTopicDivider() {
  const activeId = getActiveBot()?.id || '';
  const thread = activeGroupId
    ? taskThreads.find(t => t.groupId === activeGroupId)
    : (activeId ? taskThreads.find(t => t.botId === activeId && !t.groupId) : null);
  if (!thread || !thread.messages.filter(m => !m.internal).length) { toast('当前已是全新话题'); return; }
  const visible = thread.messages.filter(m => !m.internal);
  const last = visible[visible.length - 1];
  if (last?.role === 'divider') { toast('已经开启新话题，直接发消息即可'); return; }
  thread.messages.push({ role: 'divider', content: '新话题 · 以上不带入上下文', at: Date.now() });
  thread.updatedAt = Date.now();
  saveTaskThreads();
  renderChatBox(thread);
  $('#zone-chat-input')?.focus();
}

const pendingCardResolvers = new Map();

function cardIconSvg(icon) {
  if (icon === 'book') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v18H7.5A2.5 2.5 0 0 0 5 22z"/><path d="M5 4.5V20"/></svg>';
  if (icon === 'stack') return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="10" rx="2.5"/><path d="M6.5 17h11M8.5 20h7"/></svg>';
  if (icon === 'computer') return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
  if (icon === 'phone') return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>';
  if (icon === 'shield') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/><path d="M9.5 12l1.8 1.8 3.4-3.6"/></svg>';
  if (icon === 'app') return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>';
  if (icon === 'link') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14l4-4M7.5 16.5a3.5 3.5 0 0 1 0-5l2-2a3.5 3.5 0 0 1 5 5M16.5 7.5a3.5 3.5 0 0 1 0 5l-2 2a3.5 3.5 0 0 1-5-5"/></svg>';
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 18h9.8a4.2 4.2 0 0 0 .8-8.3A5.5 5.5 0 0 0 7.4 8.5 4.4 4.4 0 0 0 7.5 18z"/></svg>';
}

function getOrCreateBotThread(botId) {
  const bot = listBots().find(b => b.id === botId) || getActiveBot();
  if (!bot) return { bot: null, thread: null };
  let thread = taskThreads.find(t => t.botId === bot.id);
  if (!thread) {
    thread = { id: `th-${bot.id}`, title: bot.name, botId: bot.id, messages: [], updatedAt: Date.now() };
    taskThreads.unshift(thread);
  }
  return { bot, thread };
}

function findChatCard(botId, cardId) {
  const { thread } = getOrCreateBotThread(botId);
  const msg = thread?.messages?.find(m => m.role === 'card' && m.card?.id === cardId);
  return { thread, card: msg?.card || null };
}

const DEVICE_STATUS_LABEL = {
  created: '排队中', running: '执行中', recovering: '恢复中', verifying: '验收中',
  completed: '已验证完成', failed: '未通过验收', blocked: '需要处理', cancelled: '已取消'
};
const DEVICE_BLOCK_HINT = {
  SUBSCRIPTION_AUTH: '订阅登录状态已过期，请重新验证订阅账号后点「重试」。',
  SUBSCRIPTION_QUOTA: '当前模型的周期订阅额度已用满，请在顶部模型栏切换其他订阅模型后点「重试」。',
  SUBSCRIPTION_RATE_LIMIT: '当前订阅模型请求较密集，请稍候片刻或切换其他订阅模型后点「重试」。',
  SUBSCRIPTION_NETWORK: '连接订阅服务超时，请确认网络正常后点「重试」。'
};

function startDeviceTaskForBot(bot, goal) {
  const cfg = botAiConfig(bot);
  if (!cfg) {
    openAuthGate('ai');
    return { label: t('bot.ai.noAccount') };
  }
  const card = postChatCard(bot.id, {
    kind: 'result', icon: 'search', provider: bot.name, status: 'Running', statusTone: '',
    title: goal, meta: cfg.model, badge: t('task.running'), detail: t('task.planning')
  });
  const task = createDeviceTask({
    botId: bot.id, botName: bot.name, goal,
    persona: String(bot.rules || bot.role || ''),
    grants: Array.isArray(bot.grants) ? bot.grants : undefined,
    aiOverride: { accountId: cfg.accountId, model: cfg.model },
    cardId: card?.id || ''
  });
  runDeviceTask(task.id, deviceTaskCardUpdater(bot.id, card?.id));
  return { label: t('task.started') };
}

function deviceTaskCardUpdater(botId, cardId) {
  let reportPosted = false;
  return task => {
    if (!task) return;
    const { thread, card } = findChatCard(botId, cardId);
    const lines = (task.steps || []).slice(-5).map(s => {
      if (s.tool === 'web_search') return `${s.ok ? '✓' : '✗'} 搜索：${s.arguments?.query || ''}${s.ok ? `（${s.result?.results?.length || 0} 条）` : ` — ${s.error}`}`;
      if (s.tool === 'read_page') return `${s.ok ? '✓' : '✗'} 阅读：${s.ok ? `[${s.sourceIndex}] ${s.result?.title || ''}` : `${s.arguments?.url || ''} — ${s.error}`}`;
      return `${s.ok ? '✓' : '·'} ${s.tool}${s.error ? ` — ${s.error}` : ''}`;
    });
    if (task.status === 'running' && task.finishRequested && !task.report) lines.push('… 正在撰写带引用的报告');
    const v = task.verification;
    if (v) lines.push(v.passed ? `验收通过：读取 ${v.sourcesRead} 个来源，引用 ${v.citedSources.length} 个，全部可追溯` : `验收未通过：${v.reasons.join('；')}`);
    if (task.status === 'blocked') lines.push(DEVICE_BLOCK_HINT[task.error] || `任务受阻：${task.error}`);
    if (card) {
      Object.assign(card, {
        status: task.status === 'completed' ? 'Verified' : task.status,
        statusTone: task.status === 'completed' ? 'ok' : (['failed', 'blocked'].includes(task.status) ? 'warn' : ''),
        badge: DEVICE_STATUS_LABEL[task.status] || task.status,
        detail: lines.join('\n') || '正在规划…',
        actionCmd: ['failed', 'blocked'].includes(task.status) ? `重试任务：${task.id}` : '',
        aiConnect: false,
        primaryLabel: ['failed', 'blocked'].includes(task.status) ? '重试' : ''
      });
    }
    if (thread && task.report && ['completed', 'failed'].includes(task.status) && !reportPosted && !thread.messages.some(m => m.deviceTaskId === task.id)) {
      reportPosted = true;
      const srcList = (task.sources || []).map(s => `[${s.n}] ${s.title} — ${s.url}`).join('\n');
      thread.messages.push({ role: 'assistant', content: `${task.report}\n\n—\n来源：\n${srcList}`, deviceTaskId: task.id, at: Date.now() });
    }
    if (thread) {
      thread.updatedAt = Date.now();
      saveTaskThreads();
      if (activeThreadId === thread.id) renderChatBox(thread);
    }
    try { applyAvatarStateToDom(mapTaskStatusToAvatarState(task.status === 'running' ? 'running' : task.status), botId); } catch {}
  };
}

function postChatCard(botId, spec = {}) {
  const { bot, thread } = getOrCreateBotThread(botId || getActiveBot()?.id || '');
  if (!bot || !thread) return null;
  const card = {
    id: spec.id || `card-${uid()}`,
    kind: spec.kind || 'result',
    icon: spec.icon || 'cloud',
    provider: spec.provider || '云端 Agent',
    status: spec.status || 'Done',
    statusTone: spec.statusTone || '',
    title: spec.title || '任务更新',
    meta: spec.meta || '',
    badge: spec.badge || '',
    detail: spec.detail || '',
    url: spec.url || '',
    appId: spec.appId || '',
    pinSpec: spec.pinSpec || null,
    actionCmd: spec.actionCmd || '',
    secondaryLabel: spec.secondaryLabel ?? '',
    primaryLabel: spec.primaryLabel ?? '',
    resolved: spec.resolved || '',
    aiConnect: !!spec.aiConnect
  };
  thread.messages.push({ role: 'card', card, at: Date.now() });
  thread.updatedAt = Date.now();
  activeThreadId = thread.id;
  saveTaskThreads();
  setActiveBot(bot.id);
  renderChatBox(thread);
  renderBotRoster();
  return card;
}

function requestChatConfirm(spec = {}) {
  const botId = spec.botId || getActiveBot()?.id || '';
  const card = postChatCard(botId, {
    kind: 'confirm',
    icon: spec.icon || 'shield',
    provider: spec.provider || '任务确认',
    status: '待确认',
    statusTone: 'warn',
    title: spec.title || '请确认是否继续执行',
    meta: spec.meta || '',
    badge: spec.badge || '',
    detail: spec.detail || '',
    url: spec.url || '',
    actionCmd: spec.actionCmd || '',
    secondaryLabel: spec.rejectLabel || '取消',
    primaryLabel: spec.approveLabel || '确认执行',
    resolved: ''
  });
  return new Promise(resolve => {
    pendingCardResolvers.set(card.id, resolve);
  });
}

function renderBubbleRichText(container, text) {
  const str = String(text || '');
  const re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"')]+)|\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  let m;
  while ((m = re.exec(str)) !== null) {
    if (m.index > last) container.appendChild(document.createTextNode(str.slice(last, m.index)));
    if (m[1] && m[2]) {
      const a = document.createElement('a');
      a.className = 'chat-link';
      a.href = m[2];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = m[1];
      container.appendChild(a);
    } else if (m[3]) {
      const a = document.createElement('a');
      a.className = 'chat-link';
      a.href = m[3];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = m[3];
      container.appendChild(a);
    } else if (m[4]) {
      const strong = document.createElement('strong');
      strong.textContent = m[4];
      container.appendChild(strong);
    } else if (m[5]) {
      const code = document.createElement('code');
      code.textContent = m[5];
      container.appendChild(code);
    }
    last = re.lastIndex;
  }
  if (last < str.length) container.appendChild(document.createTextNode(str.slice(last)));
}

function botAiConfig(bot) {
  const own = bot?.ai?.accountId ? bot.ai : null;
  if (own) {
    const v = validateBinding(own);
    if (v.ok || (v.reason === 'model-unavailable' && v.account)) return configForBinding(own, bot);
  }
  const def = getDefaultBinding();
  if (def) {
    if (bot?.id) updateBotAi(bot.id, def);
    return configForBinding(def, bot);
  }
  const opts = allModelOptions();
  if (opts.length) {
    const fallback = { accountId: opts[0].accountId, model: opts[0].model };
    if (bot?.id) updateBotAi(bot.id, fallback);
    return configForBinding(fallback, bot);
  }
  return null;
}

function botBindingProblem(bot) {
  if (!hasUsableAccount()) return t('bot.ai.noAccount');
  if (bot?.ai?.accountId) {
    const v = validateBinding(bot.ai);
    if (v.reason && v.reason.startsWith('account-')) return t('bot.ai.accountUnavailable', { err: v.account?.lastError || v.reason });
  }
  return '';
}

function parseBotCardDirectives(raw) {
  let clean = String(raw || '');
  const cards = [];
  clean = clean.replace(/\[\[CONFIRM:([^\]]+)\]\]/g, (_, body) => {
    const [title = '', meta = '', detail = '', action = ''] = body.split('|').map(s => s.trim());
    const isUrl = /^https?:\/\//i.test(action);
    cards.push({
      kind: 'confirm',
      icon: 'shield',
      provider: '任务确认',
      status: '待确认',
      statusTone: 'warn',
      title: title || '请确认执行此任务',
      meta: meta || (isUrl ? action : ''),
      badge: '待你确认',
      detail,
      url: isUrl ? action : '',
      actionCmd: isUrl ? '' : action,
      secondaryLabel: '取消',
      primaryLabel: '确认执行',
      resolved: ''
    });
    return '';
  });
  clean = clean.replace(/\[\[CARD:([^\]]+)\]\]/g, (_, body) => {
    const [provider = '云端 Agent', title = '', meta = '', detail = '', url = ''] = body.split('|').map(s => s.trim());
    cards.push({
      kind: 'result',
      icon: url ? 'link' : 'cloud',
      provider: provider || '云端 Agent',
      status: 'Done',
      statusTone: 'ok',
      title: title || '任务结果卡片',
      meta,
      detail,
      url: /^https?:\/\//i.test(url) ? url : '',
      secondaryLabel: /^https?:\/\//i.test(url) ? '复制链接' : '',
      primaryLabel: /^https?:\/\//i.test(url) ? '打开链接' : ''
    });
    return '';
  });
  clean = clean.replace(/\[\[BOOK_CARD:([^\]]+)\]\]/g, (_, query) => {
    cards.push({ kind: 'book_ref', query: String(query || '').trim() });
    return '';
  });
  clean = clean.replace(/\[\[STACK_CARD:([^\]]+)\]\]/g, (_, query) => {
    cards.push({ kind: 'stack_ref', query: String(query || '').trim() });
    return '';
  });
  clean = clean.replace(/\[\[NEWS_PUSH(?::[^\]]*)?\]\]/g, () => {
    cards.push({ kind: 'news_ref' });
    return '';
  });
  clean = clean.replace(/\[\[PHONE_USE:([^\]]+)\]\]/gi, (_, goal) => {
    cards.push({ kind: 'phone_use_ref', goal: String(goal || '').trim() });
    return '';
  });
  clean = clean.replace(/\[\[COMPUTER_USE:([^\]]+)\]\]/gi, (_, goal) => {
    cards.push({ kind: 'computer_use_ref', goal: String(goal || '').trim() });
    return '';
  });
  clean = clean.replace(/\[\[RUN_TASK:([^\]]+)\]\]/gi, (_, goal) => {
    cards.push({ kind: 'task_ref', goal: String(goal || '').trim() });
    return '';
  });
  return { text: clean.replace(/\n{3,}/g, '\n\n').trim(), cards };
}

function isBotReadingRequest(q) {
  const s = String(q || '').trim();
  if (!s) return false;
  return /(?:我想看|我想读|想要阅读|想阅读|想看书|想读书|发.*卡片堆|发.*阅读卡片|发.*书卡|发给我.*(?:书|卡片|阅读)|给我.*(?:卡片堆|阅读卡片|书卡)|看.*卡片堆|读.*卡片堆|我的卡片堆|我的书单|推荐.*书卡|(?:想看|想读|阅读|发给我|打开)\s*《[^》]+》)/.test(s);
}

function makeBookChatCard(b) {
  const pct = Math.round(Math.min(1, Number(b.progress || 0)) * 100);
  return {
    id: `card-${uid()}`,
    kind: 'book',
    icon: 'book',
    provider: '阅读卡片',
    status: pct > 0 ? `已读 ${pct}%` : '未读',
    statusTone: pct > 0 ? 'ok' : '',
    refId: b.id,
    title: b.title || '未命名',
    meta: [b.author, b.type ? String(b.type).toUpperCase() : ''].filter(Boolean).join(' · ') || '本地书籍',
    progress: Number(b.progress || 0),
    bookType: b.type || 'txt',
    detail: b.lastSnippet ? String(b.lastSnippet).slice(0, 90) : ''
  };
}

function makeStackChatCard(s, allBooks) {
  const members = s.bookIds.map(id => allBooks.find(b => b.id === id)).filter(Boolean);
  const memberTitles = members.slice(0, 4).map(m => m.title || '未命名');
  return {
    id: `card-${uid()}`,
    kind: 'stack',
    icon: 'stack',
    provider: '卡片堆',
    status: `${members.length} 本`,
    statusTone: 'ok',
    refId: s.id,
    title: s.name,
    meta: memberTitles.slice(0, 3).join(' · ') || `${members.length} 项`,
    memberTitles,
    count: members.length
  };
}

async function findMatchingReadingCards(query) {
  const allBooks = await db.all('books');
  const sorted = allBooks.slice();
  sortBooks(sorted, 'recent');
  const stacks = reconcileStacks(new Set(sorted.map(b => b.id)));
  const q = String(query || '').trim();
  const wantStackOnly = /卡片堆/.test(q) && !/《[^》]+》/.test(q);
  const bracket = q.match(/《([^》]+)》/)?.[1]?.trim() || '';
  const cleaned = (bracket || q.replace(/(?:我想看|我想读|想要阅读|想阅读|想看书|想读书|帮我|请|把|发给我|给我|发一张|发个|发|看看|打开|阅读卡片|卡片堆|阅读|书单|书卡|我的书|我的)/g, '')).trim().toLowerCase();

  const cards = [];
  const usedStack = new Set();
  const usedBook = new Set();

  if (cleaned) {
    const matchedStacks = stacks
      .map(s => {
        const members = s.bookIds.map(id => sorted.find(b => b.id === id)).filter(Boolean);
        const hay = `${s.name} ${members.map(m => m.title).join(' ')}`.toLowerCase();
        const sc = s.name.toLowerCase().includes(cleaned) ? 100 : (hay.includes(cleaned) ? 60 : fuzzyScore(cleaned, s.name));
        return { s, sc };
      })
      .filter(x => x.sc > 0)
      .sort((a, b) => b.sc - a.sc);
    for (const { s } of matchedStacks.slice(0, 2)) {
      usedStack.add(s.id);
      cards.push(makeStackChatCard(s, sorted));
    }
    if (!wantStackOnly) {
      const matchedBooks = sorted
        .map(b => {
          const hay = `${b.title || ''} ${b.author || ''}`.toLowerCase();
          const sc = (b.title || '').toLowerCase().includes(cleaned) ? 100 : (hay.includes(cleaned) ? 70 : fuzzyScore(cleaned, b.title || ''));
          return { b, sc };
        })
        .filter(x => x.sc > 0)
        .sort((a, b) => b.sc - a.sc);
      for (const { b } of matchedBooks.slice(0, 3 - cards.length)) {
        usedBook.add(b.id);
        cards.push(makeBookChatCard(b));
      }
    }
  }

  if (!cards.length) {
    if (wantStackOnly) {
      for (const s of stacks.slice(0, 3)) cards.push(makeStackChatCard(s, sorted));
    } else {
      if (stacks.length) {
        usedStack.add(stacks[0].id);
        cards.push(makeStackChatCard(stacks[0], sorted));
      }
      for (const b of sorted) {
        if (cards.length >= 3) break;
        if (usedBook.has(b.id)) continue;
        usedBook.add(b.id);
        cards.push(makeBookChatCard(b));
      }
    }
  }
  return { cards, totalBooks: sorted.length, totalStacks: stacks.length };
}

async function resolveBotCardRefs(parsedCards) {
  if (!parsedCards.length) return [];
  const allBooks = await db.all('books');
  const stacks = listStacks();
  const out = [];
  for (const c of parsedCards) {
    if (c.kind === 'book_ref') {
      const q = (c.query || '').toLowerCase();
      const b = allBooks.find(x => x.id === c.query || (x.title || '').toLowerCase().includes(q)) || allBooks[0];
      if (b) out.push(makeBookChatCard(b));
    } else if (c.kind === 'stack_ref') {
      const q = (c.query || '').toLowerCase();
      const s = stacks.find(x => x.id === c.query || x.name.toLowerCase().includes(q)) || stacks[0];
      if (s) out.push(makeStackChatCard(s, allBooks));
    } else {
      out.push({ id: `card-${uid()}`, ...c });
    }
  }
  return out;
}

function renderBotMountedBar(bot) {
  const bar = $('#zone-chat-plugins-bar');
  if (!bar || !bot) return;
  const mountedIds = getBotPlugins(bot.id);
  const allPlugs = listPlugins();
  const visiblePlugs = mountedIds
    .map(id => allPlugs.find(p => p.id === id))
    .filter(p => p && p.enabled && (p.launchable || p.id.startsWith('ext-')));
  bar.replaceChildren();
  if (!visiblePlugs.length) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  for (const pl of visiblePlugs) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'bot-mounted-chip';
    if (pl.id === 'reading-cosmos') chip.id = 'btn-chat-reader';
    chip.dataset.mountedPlug = pl.id;
    const dot = document.createElement('span');
    dot.className = 'bot-mounted-dot';
    chip.append(dot, document.createTextNode(pl.short || pl.name));
    chip.onclick = () => {
      if (pl.launchable) launchPluginById(pl.id, bot);
      else toast(`已在此对话挂载外部插件「${pl.name}」${pl.url ? ` (${pl.url})` : ''}`, 2600);
    };
    bar.appendChild(chip);
  }
}

function renderChatCardElement(card, thread) {
  const wrap = document.createElement('div');
  wrap.className = 'chat-card-wrap';
  if (card.dealIndex != null && card.dealAt && Date.now() - card.dealAt < 4000) {
    wrap.classList.add('deal-in', card.dealIndex % 2 === 0 ? 'deal-left' : 'deal-right');
    wrap.style.setProperty('--deal-i', String(card.dealIndex));
  }
  const el = document.createElement('div');
  el.className = 'chat-card';
  el.dataset.cardId = card.id || '';
  if (card.kind) el.dataset.cardKind = card.kind;

  const head = document.createElement('div');
  head.className = 'chat-card-head';
  const ico = document.createElement('span');
  ico.className = 'chat-card-ico';
  ico.innerHTML = cardIconSvg(card.icon);
  const prov = document.createElement('span');
  prov.className = 'chat-card-prov';
  prov.textContent = card.provider || '云端 Agent';
  const st = document.createElement('span');
  st.className = 'chat-card-status' + (card.statusTone ? ` ${card.statusTone}` : '');
  st.textContent = card.status || 'Done';
  head.append(ico, prov, st);
  el.appendChild(head);

  if (card.kind === 'book' || card.kind === 'stack') {
    el.dataset.readingKind = card.kind;
    el.dataset.readingRef = card.refId || '';
    const row = document.createElement('div');
    row.className = 'chat-reading-card';
    if (card.kind === 'book') {
      const av = avatarNode({ id: card.refId || '', title: card.title || '未命名', type: card.bookType || 'txt' }, false);
      row.appendChild(av);
    } else {
      const fan = document.createElement('div');
      fan.className = 'chat-reading-fan';
      const titles = (Array.isArray(card.memberTitles) && card.memberTitles.length ? card.memberTitles : [card.title || '卡片堆']).slice(0, 3);
      titles.forEach((t, idx) => {
        fan.appendChild(avatarNode({ id: `fan-${idx}`, title: t, type: '' }, true));
      });
      row.appendChild(fan);
    }
    const info = document.createElement('div');
    info.className = 'chat-reading-info';
    const strong = document.createElement('strong');
    strong.textContent = card.title || (card.kind === 'stack' ? '卡片堆' : '未命名');
    const sub = document.createElement('span');
    sub.textContent = card.meta || '';
    info.append(strong, sub);
    if (card.kind === 'book' && Number(card.progress || 0) > 0) {
      const prog = document.createElement('div');
      prog.className = 'chat-reading-prog';
      const fill = document.createElement('i');
      fill.style.width = `${Math.round(Math.min(1, Number(card.progress)) * 100)}%`;
      prog.appendChild(fill);
      info.appendChild(prog);
    }
    row.appendChild(info);
    el.appendChild(row);
    if (card.detail) {
      const det = document.createElement('p');
      det.className = 'chat-card-detail';
      det.textContent = card.detail;
      el.appendChild(det);
    }
    const acts = document.createElement('div');
    acts.className = 'chat-card-acts';
    const bShare = document.createElement('button');
    bShare.type = 'button';
    bShare.className = 'chat-card-btn';
    bShare.textContent = '分享';
    bShare.onclick = () => shareReadingItem({ kind: card.kind, id: card.refId });

    const bRead = document.createElement('button');
    bRead.type = 'button';
    bRead.className = 'chat-card-btn primary';
    bRead.textContent = card.kind === 'stack' ? '展开阅读' : '立即阅读';
    bRead.onclick = () => openEdgeDockedItem({ kind: card.kind, id: card.refId, title: card.title });

    acts.append(bShare, bRead);
    el.appendChild(acts);
    wrap.appendChild(el);
    return wrap;
  }

  if (card.title) {
    const title = document.createElement('div');
    title.className = 'chat-card-title';
    title.textContent = card.title;
    el.appendChild(title);
  }

  if (card.meta || card.badge) {
    const meta = document.createElement('div');
    meta.className = 'chat-card-meta';
    const mt = document.createElement('span');
    mt.className = 'chat-card-meta-txt';
    mt.textContent = card.meta || '';
    meta.appendChild(mt);
    if (card.badge) {
      const bd = document.createElement('span');
      bd.className = 'chat-card-badge';
      bd.textContent = card.badge;
      meta.appendChild(bd);
    }
    el.appendChild(meta);
  }

  if (card.detail) {
    const det = document.createElement('p');
    det.className = 'chat-card-detail';
    det.textContent = card.detail;
    el.appendChild(det);
  }

  const hasActs = card.kind === 'confirm' || card.secondaryLabel || card.primaryLabel || card.url || card.appId;
  if (hasActs) {
    const acts = document.createElement('div');
    acts.className = 'chat-card-acts';
    if (card.kind === 'confirm') {
      const done = !!card.resolved;
      const bNo = document.createElement('button');
      bNo.type = 'button';
      bNo.className = 'chat-card-btn';
      bNo.dataset.cardAct = 'reject';
      bNo.textContent = card.resolved === 'rejected' ? '已取消' : (card.secondaryLabel || '取消');
      bNo.disabled = done;
      bNo.onclick = () => {
        card.resolved = 'rejected';
        card.status = '已取消';
        card.badge = '已终止';
        card.statusTone = '';
        saveTaskThreads();
        renderChatBox(thread);
        const fn = pendingCardResolvers.get(card.id);
        if (fn) { pendingCardResolvers.delete(card.id); fn(false); }
        else toast('已取消该操作');
      };

      const bYes = document.createElement('button');
      bYes.type = 'button';
      bYes.className = 'chat-card-btn primary';
      bYes.dataset.cardAct = 'approve';
      bYes.textContent = card.resolved === 'approved' ? '已确认 ✓' : (card.primaryLabel || '确认执行');
      bYes.disabled = done;
      bYes.onclick = async () => {
        card.resolved = 'approved';
        card.status = '已确认';
        card.badge = '已授权';
        card.statusTone = 'ok';
        saveTaskThreads();
        renderChatBox(thread);
        const fn = pendingCardResolvers.get(card.id);
        if (fn) {
          pendingCardResolvers.delete(card.id);
          fn(true);
          return;
        }
        if (card.url) {
          window.open(card.url, '_blank', 'noopener');
          toast('已确认并打开任务链接');
        } else if (card.actionCmd) {
          const ops = parseNaturalCommands(card.actionCmd, { reading: false, pane: currentPane() });
          if (ops.length && ops[0].op !== 'askAi') await command.run(card.actionCmd);
          else await chatWithActiveBot(`已确认执行「${card.title}」：${card.actionCmd}`);
        } else {
          await chatWithActiveBot(`我已确认执行「${card.title}」，请继续完成并汇报结果。`);
        }
      };
      acts.append(bNo, bYes);
    } else {
      if (card.secondaryLabel) {
        const bSec = document.createElement('button');
        bSec.type = 'button';
        bSec.className = 'chat-card-btn';
        bSec.textContent = card.secondaryLabel;
        bSec.onclick = async () => {
          if (card.pinSpec) {
            const r = await pinToDesktop(card.pinSpec);
            toast(r.message, 2600);
          } else if (card.url) {
            await copyText(card.url);
            toast('已复制链接');
          }
        };
        acts.appendChild(bSec);
      }
      if (card.primaryLabel || card.url || card.appId) {
        const bPri = document.createElement('button');
        bPri.type = 'button';
        bPri.className = 'chat-card-btn primary';
        bPri.textContent = card.primaryLabel || (card.appId ? '立即打开' : '打开链接');
        bPri.onclick = () => {
          if (card.appId) openMicroApp(card.appId);
          else if (card.aiConnect) openAccountsSheet();
          else if (card.kind === 'news') {
            if (aiConfigured()) chatWithActiveBot('请展开并深入解读刚才推送的今日重点动态');
            else openAccountsSheet();
          } else if (card.actionCmd) command.run(card.actionCmd);
          else if (card.url) window.open(card.url, '_blank', 'noopener');
        };
        acts.appendChild(bPri);
      }
    }
    el.appendChild(acts);
  }
  wrap.appendChild(el);
  return wrap;
}

function renderGroupMentionBar(group) {
  const bar = $('#zone-chat-plugins-bar');
  if (!bar || !group) return;
  const bots = listBots();
  const members = (group.memberIds || []).map(id => bots.find(b => b.id === id)).filter(Boolean);
  bar.replaceChildren();
  bar.classList.remove('hidden');
  const addMention = label => {
    const inp = $('#zone-chat-input');
    if (!inp) return;
    inp.value = `${inp.value ? inp.value.trimEnd() + ' ' : ''}@${label} `;
    inp.focus();
  };
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'group-mention-chip';
  allBtn.textContent = '@所有人';
  allBtn.onclick = () => addMention('所有人');
  bar.appendChild(allBtn);
  for (const b of members) {
    const lbl = b.name || 'Bot';
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'group-mention-chip';
    chip.textContent = `@${lbl}`;
    chip.onclick = () => addMention(lbl);
    bar.appendChild(chip);
  }
}

function renderChatBox(thread, pendingText = '', groupWorkingBots = null) {
  const modal = $('#zone-chat-modal');
  const listEl = $('#zone-chat-messages');
  if (!modal || !listEl) return;
  const bots = listBots();
  const isGroup = !!thread?.groupId;
  const group = isGroup ? listGroups().find(g => g.id === thread.groupId) : null;
  const bot = !isGroup ? (bots.find(b => b.id === (thread?.botId || getActiveBot()?.id)) || getActiveBot()) : getActiveBot();
  if (!isGroup && !bot) return;
  const avEl = $('#chat-head-av');
  const nameEl = $('#chat-head-name');
  const inp = $('#zone-chat-input');

  if (isGroup && group) {
    const members = (group.memberIds || []).map(id => bots.find(b => b.id === id)).filter(Boolean);
    modal.style.setProperty('--bot-accent', members[0]?.accent || '#007AFF');
    if (avEl) avEl.innerHTML = renderGroupAvatarHtml(group.memberIds);
    if (nameEl) nameEl.textContent = `${group.name} (${members.length})`;
    if (inp) inp.placeholder = `在「${group.name}」发消息，可 @ 指定 Bot…`;
    renderGroupMentionBar(group);
  } else {
    modal.style.setProperty('--bot-accent', bot.accent || '#007AFF');
    if (avEl) avEl.innerHTML = renderBotSvg(bot.shape, bot.accent, bot.id);
    if (nameEl) {
      nameEl.textContent = bot.name || '';
      nameEl.classList.toggle('hidden', !bot.name);
    }
    if (inp) inp.placeholder = bot.name ? `给 ${bot.name} 发消息…` : '发消息，或直接说话…';
    renderBotMountedBar(bot);
  }

  listEl.replaceChildren();
  const qFind = chatFindQuery.trim().toLowerCase();
  const visibleMsgs = (thread?.messages || []).filter(m => {
    if (m.internal) return false;
    if (!qFind) return true;
    if (m.role === 'assign') return false;
    const hay = `${m.content || ''} ${m.card?.title || ''} ${m.card?.detail || ''} ${(m.attachments || []).map(a => a.name).join(' ')}`.toLowerCase();
    return hay.includes(qFind);
  });
  const allMsgs = pendingText ? [...visibleMsgs, { role: 'assistant', content: pendingText, pending: true, botId: isGroup ? (group?.memberIds?.[0] || bot.id) : bot.id }] : visibleMsgs;
  if (!allMsgs.length) {
    const empty = document.createElement('div');
    empty.className = 'bot-chat-empty';
    const av = document.createElement('div');
    const isFreshBorn = !isGroup && newlyBornBotId === bot.id;
    av.className = 'bot-chat-empty-av';
    av.innerHTML = (isGroup && group)
      ? renderGroupAvatarHtml(group.memberIds)
      : renderBotSvg(bot.shape, bot.accent, bot.id, { coalesce: isFreshBorn });
    if (isFreshBorn) {
      newlyBornBotId = '';
      setTimeout(() => av.querySelector('.bot-glyph')?.classList.remove('bot-coalescing'), 1180);
    }
    av.onclick = () => { const svg = av.querySelector('.bot-glyph'); if (svg) triggerBotMood(svg, Math.random() < 0.5 ? 'laugh' : 'hop'); };
    const h4 = document.createElement('h4');
    h4.textContent = qFind ? '没有找到相关聊天记录' : ((isGroup && group) ? group.name : bot.name);
    const p = document.createElement('p');
    p.textContent = qFind
      ? `换个关键词试试，或点右上角「完成」返回全部消息。`
      : ((isGroup && group)
        ? `群聊成员：${(group.memberIds || []).map(id => bots.find(b => b.id === id)?.name).filter(Boolean).join('、')}。直接发消息或 @ 某位 Bot 分工协作。`
        : (bot.rules ? bot.rules : `直接发消息、照片、视频或文件；轻点顶部「${bot.name}」可进入资料页管理插件与资料库。`));
    empty.append(av, h4, p);
    listEl.appendChild(empty);
  } else {
    let lastTs = 0;
    for (const m of allMsgs) {
      if (m.at && m.role !== 'divider' && m.role !== 'handoff' && m.role !== 'assign' && (!lastTs || m.at - lastTs > 900000)) {
        const tsEl = document.createElement('div');
        tsEl.className = 'chat-ts';
        tsEl.textContent = formatShortTime(m.at);
        listEl.appendChild(tsEl);
        lastTs = m.at;
      }
      if (m.role === 'divider') {
        const div = document.createElement('div');
        div.className = 'chat-divider';
        div.textContent = m.content || '新话题 · 以上不带入上下文';
        listEl.appendChild(div);
        continue;
      }
      if (m.role === 'assign') {
        const assignedBots = (m.botIds || []).map(id => bots.find(b => b.id === id)).filter(Boolean);
        if (assignedBots.length) {
          const wrap = document.createElement('div');
          wrap.className = 'chat-assign-wrap';
          const bar = document.createElement('div');
          bar.className = 'chat-assign-bar';
          const lbl = document.createElement('span');
          lbl.className = 'chat-assign-lbl';
          lbl.textContent = t('chat.assignedTo');
          bar.appendChild(lbl);
          assignedBots.forEach((ab, i) => {
            if (i > 0) {
              const sep = document.createElement('span');
              sep.className = 'chat-assign-sep';
              sep.textContent = i === assignedBots.length - 1 ? t('chat.and') : '、';
              bar.appendChild(sep);
            }
            const chip = document.createElement('span');
            chip.className = 'chat-assign-bot';
            const ico = document.createElement('span');
            ico.className = 'chat-assign-ico';
            ico.innerHTML = renderBotSvg(ab.shape, ab.accent, ab.id);
            const nm = document.createElement('span');
            nm.textContent = ab.name || 'Bot';
            chip.append(ico, nm);
            bar.appendChild(chip);
          });
          if (m.at) {
            const tm = document.createElement('span');
            tm.className = 'chat-assign-time';
            tm.textContent = formatShortTime(m.at);
            bar.appendChild(tm);
          }
          const newSep = document.createElement('div');
          newSep.className = 'chat-new-sep';
          const newTag = document.createElement('span');
          newTag.textContent = t('chat.newSep');
          newSep.appendChild(newTag);
          wrap.append(bar, newSep);
          listEl.appendChild(wrap);
        }
        continue;
      }
      if (m.role === 'handoff') {
        const hp = document.createElement('div');
        hp.className = 'chat-handoff-pill';
        hp.textContent = `➤ 已后台联系 ${m.targetName || '其他 Bot'}${m.summary ? `：${m.summary.slice(0, 26)}` : ''}`;
        listEl.appendChild(hp);
        continue;
      }
      if (m.role === 'self_status') {
        const sp = document.createElement('div');
        sp.className = 'chat-self-done-pill';
        sp.textContent = m.content || '已完成并自动停止';
        listEl.appendChild(sp);
        continue;
      }
      if (m.role === 'card' && m.card) {
        listEl.appendChild(renderChatCardElement(m.card, thread));
        continue;
      }
      const row = document.createElement('div');
      row.className = 'chat-row ' + (m.role === 'user' ? 'user' : 'bot') + (m.selfDriven ? ' self-driven' : '');
      if (m.streaming) row.dataset.liveRow = '1';
      const senderBot = m.role !== 'user' ? (bots.find(b => b.id === m.botId) || bot) : null;
      if (m.role !== 'user') {
        const av = document.createElement('div');
        av.className = 'chat-mini-av';
        const avState = m.streaming ? (m.avatarPhase || 'thinking') : 'idle';
        av.innerHTML = renderBotSvg(senderBot.shape, senderBot.accent, senderBot.id, { avatarState: avState });
        row.appendChild(av);
      }
      const raw = String(m.content || '').replace(/^<think>[\s\S]*?<\/think>\s*/i, '').trim();
      const bub = document.createElement('div');
      bub.className = 'chat-bubble' + (m.streaming ? ' streaming' : '') + (m.streaming && !raw ? ' is-thinking-only' : '');
      if (m.streaming) bub.dataset.liveBubble = '1';

      const traceSteps = m.streaming ? (m.liveSteps || []) : (m.trace?.steps || []);
      const tracePlan = m.streaming ? (m.tracePlan || []) : (m.trace?.plan || []);
      const traceThought = String(m.streaming ? (m.traceThought || '') : (m.trace?.thought || '')).trim();
      const showTrace = m.streaming || traceSteps.length > 0 || tracePlan.length > 0 || traceThought.length > 0;
      if (showTrace && m.role !== 'user') {
        const elapsedMs = m.streaming
          ? Math.max(0, Date.now() - (m.startedAt || m.at || Date.now()))
          : Number(m.trace?.elapsedMs || 0);
        const secStr = elapsedMs >= 200 ? `${(elapsedMs / 1000).toFixed(1)}s` : '';
      if (m.streaming) {
          const box = document.createElement('div');
          const hasDetails = traceSteps.length > 0 || tracePlan.length > 0 || traceThought.length > 0;
          box.className = 'chat-agent-trace live-compact' + (hasDetails ? '' : ' live-minimal');
          box.dataset.liveTrace = '1';
          const head = document.createElement('div');
          head.className = 'chat-trace-head';
          const dot = document.createElement('span');
          dot.className = 'chat-trace-dot';
          const lbl = document.createElement('span');
          lbl.className = 'chat-trace-label';
          lbl.dataset.liveStatus = '1';
          lbl.textContent = String(m.statusText || '正在思考…').trim();
          const tm = document.createElement('span');
          tm.className = 'chat-trace-time';
          tm.dataset.liveTimer = '1';
          tm.textContent = secStr;
          const chev = document.createElement('span');
          chev.className = 'chat-trace-chev';
          chev.textContent = '▾';
          head.append(dot, lbl, tm, chev);
          head.onclick = () => { if (!box.classList.contains('live-minimal')) box.classList.toggle('live-compact'); };
          box.appendChild(head);
          const ol = document.createElement('ol');
          ol.className = 'chat-trace-plan' + (tracePlan.length ? '' : ' hidden');
          ol.dataset.livePlan = '1';
          ol.dataset.sig = JSON.stringify(tracePlan);
          for (const pItem of tracePlan) {
            const li = document.createElement('li');
            li.textContent = pItem;
            ol.appendChild(li);
          }
          box.appendChild(ol);
          const stList = document.createElement('div');
          stList.className = 'chat-trace-steps' + (traceSteps.length ? '' : ' hidden');
          stList.dataset.liveSteps = '1';
          stList.dataset.sig = JSON.stringify(traceSteps.map(s => [s.id, s.tool, s.label, !!s.done, s.ok, s.ms]));
          for (const st of traceSteps) {
            const item = document.createElement('div');
            item.className = 'chat-trace-step ' + (st.done ? (st.ok === false ? 'err' : 'done') : 'running');
            const ico = document.createElement('span');
            ico.className = 'chat-trace-step-ico';
            ico.textContent = st.done ? (st.ok === false ? '!' : '✓') : '·';
            const txt = document.createElement('span');
            txt.textContent = st.label || st.tool || '执行步骤';
            item.append(ico, txt);
            if (st.done && st.ms > 0) {
              const msEl = document.createElement('span');
              msEl.className = 'chat-trace-step-ms';
              msEl.textContent = st.ms >= 1000 ? `${(st.ms / 1000).toFixed(1)}s` : `${st.ms}ms`;
              item.appendChild(msEl);
            }
            stList.appendChild(item);
          }
          box.appendChild(stList);
          const th = document.createElement('div');
          th.className = 'chat-trace-thought' + (traceThought ? '' : ' hidden');
          th.dataset.liveThought = '1';
          th.textContent = traceThought;
          box.appendChild(th);
          bub.appendChild(box);
        } else {
          const det = document.createElement('details');
          det.className = 'chat-agent-trace done';
          const sum = document.createElement('summary');
          sum.className = 'chat-trace-head';
          const dot = document.createElement('span');
          dot.className = 'chat-trace-dot';
          const lbl = document.createElement('span');
          lbl.className = 'chat-trace-label';
          lbl.textContent = traceSteps.length
            ? `Planning & Observing · ${traceSteps.length} step${traceSteps.length > 1 ? 's' : ''}`
            : 'Thinking';
          sum.append(dot, lbl);
          if (secStr) {
            const tm = document.createElement('span');
            tm.className = 'chat-trace-time';
            tm.textContent = secStr;
            sum.appendChild(tm);
          }
          const chev = document.createElement('span');
          chev.className = 'chat-trace-chev';
          chev.textContent = '▾';
          sum.appendChild(chev);
          det.appendChild(sum);
          if (tracePlan.length) {
            const ol = document.createElement('ol');
            ol.className = 'chat-trace-plan';
            for (const pItem of tracePlan) {
              const li = document.createElement('li');
              li.textContent = pItem;
              ol.appendChild(li);
            }
            det.appendChild(ol);
          }
          if (traceSteps.length) {
            const stList = document.createElement('div');
            stList.className = 'chat-trace-steps';
            for (const st of traceSteps) {
              const item = document.createElement('div');
              item.className = 'chat-trace-step ' + (st.ok === false ? 'err' : 'done');
              const ico = document.createElement('span');
              ico.className = 'chat-trace-step-ico';
              ico.textContent = st.ok === false ? '!' : '✓';
              const txt = document.createElement('span');
              txt.textContent = st.label || st.tool || '工具';
              item.append(ico, txt);
              if (st.ms > 0) {
                const msEl = document.createElement('span');
                msEl.className = 'chat-trace-step-ms';
                msEl.textContent = st.ms >= 1000 ? `${(st.ms / 1000).toFixed(1)}s` : `${st.ms}ms`;
                item.appendChild(msEl);
              }
              stList.appendChild(item);
            }
            det.appendChild(stList);
          }
          if (traceThought) {
            const th = document.createElement('div');
            th.className = 'chat-trace-thought';
            th.textContent = traceThought;
            det.appendChild(th);
          }
          bub.appendChild(det);
        }
      }
      if (Array.isArray(m.attachments) && m.attachments.length) {
        const imgs = m.attachments.filter(a => (a.kind === 'image' && a.dataUrl) || (a.kind === 'video' && a.thumb));
        if (imgs.length) {
          const mg = document.createElement('div');
          mg.className = 'chat-bubble-media';
          for (const im of imgs) {
            const imgEl = document.createElement('img');
            imgEl.src = im.kind === 'video' ? im.thumb : im.dataUrl;
            imgEl.alt = im.name || '媒体';
            mg.appendChild(imgEl);
          }
          bub.appendChild(mg);
        }
        for (const fl of m.attachments.filter(a => a.kind === 'file' || a.kind === 'video')) {
          const fc = document.createElement('div');
          fc.className = 'chat-bubble-file';
          fc.textContent = fl.kind === 'video'
            ? `🎬 ${fl.name || '视频'}${fl.durationSec ? ` (${fl.durationSec}s)` : ''}`
            : `📄 ${fl.name || '文档'}${fl.chars ? ` · ${fl.chars} 字` : ''}`;
          bub.appendChild(fc);
        }
      }
      if (m.role === 'user' && m.selfDriven) {
        const sTag = document.createElement('div');
        sTag.className = 'chat-self-tag';
        sTag.textContent = `自主指令 · ${m.selfRound || 1}/${m.selfMaxRounds || 4}`;
        bub.appendChild(sTag);
      }
      if (m.streaming) {
        const bodyEl = document.createElement('div');
        bodyEl.className = 'chat-live-body' + (raw ? '' : ' hidden');
        bodyEl.dataset.liveBody = '1';
        bodyEl.dataset.lastRaw = raw;
        if (raw) {
          renderBubbleRichText(bodyEl, raw);
          const caret = document.createElement('span');
          caret.className = 'chat-stream-caret';
          bodyEl.appendChild(caret);
        }
        bub.appendChild(bodyEl);
      } else if (raw) {
        renderBubbleRichText(bub, raw);
      }
      if (m.retryText) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'chat-cta';
        retryBtn.textContent = '重新发送';
        retryBtn.onclick = () => {
          const textToRetry = m.retryText;
          const idx = thread.messages.indexOf(m);
          if (idx >= 0) thread.messages.splice(idx, 1);
          chatWithActiveBot(textToRetry);
        };
        bub.appendChild(document.createElement('br'));
        bub.appendChild(retryBtn);
      } else if (m.needKey) {
        const cta = document.createElement('button');
        cta.type = 'button';
        cta.className = 'chat-cta';
        cta.textContent = t('acct.sheetTitle');
        cta.onclick = () => openAccountsSheet();
        bub.appendChild(document.createElement('br'));
        bub.appendChild(cta);
      } else if (m.role === 'assistant' && !m.pending && !m.streaming && raw.length >= 48) {
        const targetBot = senderBot || bot;
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'chat-mem-btn' + (m.inCosmos ? ' saved' : '');
        saveBtn.textContent = m.inCosmos ? '已存知识库 ✓' : '存入知识库';
        saveBtn.onclick = async () => {
          if (m.inCosmos) { openZoneMemorySheet(targetBot.id); return; }
          const cleanTxt = raw.replace(/^<think>[\s\S]*?<\/think>\s*/, '').trim();
          await saveBotInsightToCosmos(targetBot, cleanTxt);
          m.inCosmos = true;
          saveTaskThreads();
          renderChatBox(thread);
        };
        bub.appendChild(document.createElement('br'));
        bub.appendChild(saveBtn);
      }
      if (isGroup && m.role !== 'user') {
        const col = document.createElement('div');
        col.className = 'chat-bot-col';
        const sName = document.createElement('span');
        sName.className = 'chat-sender-name';
        sName.textContent = m.botName || senderBot.name;
        col.append(sName, bub);
        row.appendChild(col);
      } else {
        row.appendChild(bub);
      }
      listEl.appendChild(row);
    }
    if (Array.isArray(groupWorkingBots) && groupWorkingBots.length) {
      const workRow = document.createElement('div');
      workRow.className = 'chat-grp-working';
      const avStack = document.createElement('div');
      avStack.className = 'chat-grp-working-avs';
      groupWorkingBots.slice(0, 3).forEach((wb, idx) => {
        const item = document.createElement('span');
        item.className = `chat-grp-work-av w-${idx}`;
        item.innerHTML = renderBotSvg(wb.shape, wb.accent, wb.id);
        avStack.appendChild(item);
      });
      const txt = document.createElement('span');
      txt.className = 'chat-grp-working-txt';
      const names = groupWorkingBots.slice(0, 2).map(wb => wb.name || 'Bot').join(t('chat.and'));
      txt.textContent = `${names} ${t('chat.working')}`;
      workRow.append(avStack, txt);
      listEl.appendChild(workRow);
    }
  }
  modal.classList.remove('hidden');
  updateSendBtnState();
  requestAnimationFrame(() => { listEl.scrollTop = listEl.scrollHeight; });
}

function syncLiveDraftDom(draft, thread = null) {
  if (!draft) return;
  const listEl = $('#zone-chat-messages');
  if (!listEl) return;
  const row = listEl.querySelector('[data-live-row="1"]');
  if (!row) {
    if (thread && activeThreadId === thread.id && !$('#zone-chat-modal')?.classList.contains('hidden')) {
      renderChatBox(thread);
    }
    return;
  }
  const nearBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 120;
  const raw = String(draft.content || '').replace(/^<think>[\s\S]*?<\/think>\s*/i, '').trim();
  const bub = row.querySelector('[data-live-bubble="1"]');
  if (bub) bub.classList.toggle('is-thinking-only', !raw);

  const traceSteps = draft.liveSteps || [];
  const tracePlan = draft.tracePlan || [];
  const traceThought = String(draft.traceThought || '').trim();
  const hasDetails = traceSteps.length > 0 || tracePlan.length > 0 || traceThought.length > 0;
  const traceBox = row.querySelector('[data-live-trace="1"]');
  if (traceBox) traceBox.classList.toggle('live-minimal', !hasDetails);

  const lblEl = row.querySelector('[data-live-status="1"]');
  const statusStr = String(draft.statusText || '正在思考…').trim();
  if (lblEl && lblEl.textContent !== statusStr) lblEl.textContent = statusStr;

  const tmEl = row.querySelector('[data-live-timer="1"]');
  if (tmEl && draft.startedAt) {
    const elapsedMs = Math.max(0, Date.now() - draft.startedAt);
    const secStr = elapsedMs >= 200 ? `${(elapsedMs / 1000).toFixed(1)}s` : '';
    if (tmEl.textContent !== secStr) tmEl.textContent = secStr;
  }

  const planEl = row.querySelector('[data-live-plan="1"]');
  if (planEl) {
    const sig = JSON.stringify(tracePlan);
    if (planEl.dataset.sig !== sig) {
      planEl.dataset.sig = sig;
      planEl.replaceChildren();
      for (const pItem of tracePlan) {
        const li = document.createElement('li');
        li.textContent = pItem;
        planEl.appendChild(li);
      }
      planEl.classList.toggle('hidden', !tracePlan.length);
    }
  }

  const stepsEl = row.querySelector('[data-live-steps="1"]');
  if (stepsEl) {
    const sig = JSON.stringify(traceSteps.map(s => [s.id, s.tool, s.label, !!s.done, s.ok, s.ms]));
    if (stepsEl.dataset.sig !== sig) {
      stepsEl.dataset.sig = sig;
      stepsEl.replaceChildren();
      for (const st of traceSteps) {
        const item = document.createElement('div');
        item.className = 'chat-trace-step ' + (st.done ? (st.ok === false ? 'err' : 'done') : 'running');
        const ico = document.createElement('span');
        ico.className = 'chat-trace-step-ico';
        ico.textContent = st.done ? (st.ok === false ? '!' : '✓') : '·';
        const txt = document.createElement('span');
        txt.textContent = st.label || st.tool || '执行步骤';
        item.append(ico, txt);
        if (st.done && st.ms > 0) {
          const msEl = document.createElement('span');
          msEl.className = 'chat-trace-step-ms';
          msEl.textContent = st.ms >= 1000 ? `${(st.ms / 1000).toFixed(1)}s` : `${st.ms}ms`;
          item.appendChild(msEl);
        }
        stepsEl.appendChild(item);
      }
      stepsEl.classList.toggle('hidden', !traceSteps.length);
    }
  }

  const thEl = row.querySelector('[data-live-thought="1"]');
  if (thEl && thEl.textContent !== traceThought) {
    thEl.textContent = traceThought;
    thEl.classList.toggle('hidden', !traceThought);
    thEl.scrollTop = thEl.scrollHeight;
  }

  const bodyEl = row.querySelector('[data-live-body="1"]');
  if (bodyEl && bodyEl.dataset.lastRaw !== raw) {
    bodyEl.dataset.lastRaw = raw;
    bodyEl.replaceChildren();
    if (raw) {
      renderBubbleRichText(bodyEl, raw);
      const caret = document.createElement('span');
      caret.className = 'chat-stream-caret';
      bodyEl.appendChild(caret);
      bodyEl.classList.remove('hidden');
    } else {
      bodyEl.classList.add('hidden');
    }
  }

  if (nearBottom) listEl.scrollTop = listEl.scrollHeight;
}

function parseBotRelayDirectives(raw) {
  let clean = String(raw || '');
  const relays = [];
  clean = clean.replace(/\[\[MSG_BOT:([^|\]]+)\|([^\]]+)\]\]/g, (_, targetName, msgBody) => {
    relays.push({ targetName: targetName.trim(), message: msgBody.trim() });
    return '';
  });
  return { text: clean.replace(/\n{3,}/g, '\n\n').trim(), relays };
}

async function relayBotToBotMessage(fromBot, targetBot, messageText) {
  const { thread: targetThread } = getOrCreateBotThread(targetBot.id);
  const { thread: fromThread } = getOrCreateBotThread(fromBot.id);
  fromThread.lastHandoff = { to: targetBot.name || 'Bot', text: messageText.slice(0, 60), at: Date.now() };
  fromThread.updatedAt = Date.now();
  targetThread.messages.push({
    role: 'user',
    content: `[来自同事 Bot「${fromBot.name}」的静默协作] ${messageText}`,
    internal: true,
    at: Date.now()
  });
  let reply = '';
  const targetCfg = botAiConfig(targetBot);
  if (targetCfg) {
    const sys = [
      targetBot.rules ? targetBot.rules : `你是 ${targetBot.name}。`,
      `你正在后台与同事 Bot「${fromBot.name}」静默协作，请直接给出精炼、可执行的结论或数据，供对方汇总汇报给用户。`
    ].join('\n');
    const recentTarget = targetThread.messages
      .filter(m => !m.needKey && (m.role === 'user' || m.role === 'assistant'))
      .slice(-8)
      .map(m => ({ role: m.role, content: m.content }));
    reply = String(await aiComplete([{ role: 'system', content: sys }, ...recentTarget], targetCfg) || '').trim();
  } else {
    reply = `（${targetBot.name} 已收到静默委托：${messageText}，连接 AI 账号后可自动回复）`;
  }
  targetThread.messages.push({ role: 'assistant', content: reply, internal: true, at: Date.now() });
  targetThread.updatedAt = Date.now();
  saveTaskThreads();
  renderBotRoster();
  return reply;
}

function mountedExtPluginsFor(botId) {
  const ids = getBotPlugins(botId);
  const all = listPlugins();
  return ids
    .map(id => all.find(p => p.id === id))
    .filter(p => p && p.enabled && p.id.startsWith('ext-') && p.verified)
    .map(p => ({
      name: p.name,
      url: p.url || '',
      token: p.token || '',
      protocol: p.protocol || '',
      tools: Array.isArray(p.tools) ? p.tools : [],
      instructions: p.instructions || ''
    }));
}

async function inspectExternalPluginRemote({ url, token = '' } = {}) {
  const api = getCloudApi();
  if (!api) return { ok: false, error: '未配置云端代理地址，无法探测远程 MCP' };
  try {
    const r = await nativePostJson(`${api}/api/mcp/inspect`, {}, { url, token }, 45000);
    if (!r.ok) return { ok: false, error: r.data?.detail || `HTTP ${r.status}` };
    return r.data;
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? '云端节点正在唤醒或目标超时，请稍后再试' : (err?.message || '网络异常') };
  }
}

async function buildSecondBrainContext(botId = '', query = '') {
  const parts = [];
  const memText = buildMemoryContextForBot(botId, query, 1400);
  if (memText) parts.push(`[云端知识库与长期记忆]\n${memText}`);
  if (isPluginEnabled('reading-cosmos') && (!botId || isPluginMountedOnBot(botId, 'reading-cosmos'))) {
    try {
      const notes = await listNotes();
      if (notes.length) {
        const qTokens = String(query || '')
          .toLowerCase()
          .split(/[\s,，。！？、；;:/()（）]+/)
          .filter(w => w.length >= 2);
        const scored = notes.map((n, idx) => {
          const hay = `${n.title || ''} ${(n.tags || []).join(' ')} ${n.bookTitle || ''} ${n.quote || ''} ${n.body || ''}`.toLowerCase();
          let score = 1;
          for (const tk of qTokens) { if (hay.includes(tk)) score += 5; }
          score += Math.max(0, 1 - idx * 0.015);
          return { n, score };
        });
        scored.sort((a, b) => b.score - a.score);
        const lines = [];
        let used = 0;
        for (const { n } of scored.slice(0, 8)) {
          const src = n.bookTitle ? `《${n.bookTitle}》` : ((n.tags || []).slice(0, 2).join('/') || '阅读笔记');
          const snippet = String(n.quote || n.body || '').replace(/\s+/g, ' ').trim().slice(0, 120);
          const line = `- [${src}] ${n.title}${snippet ? `：${snippet}` : ''}`;
          if (used + line.length + 1 > 800) break;
          lines.push(line);
          used += line.length + 1;
        }
        if (lines.length) parts.push(`[阅读器摘录与笔记]\n${lines.join('\n')}`);
      }
    } catch {}
  }
  return parts.join('\n\n');
}

async function saveBotInsightToCosmos(bot, text) {
  const clean = String(text || '').trim();
  if (!clean) return null;
  const botName = bot?.name || 'Zone';
  importMemoryText(clean.slice(0, 520), { source: `${botName} 对话`, scope: 'global', kind: 'memory' });
  triggerCloudSyncSoon();
  toast('已存入知识库（可在知识库一键云端同步）', 2400);
  return true;
}

function openZoneMemorySheet(defaultScope = 'global') {
  openImportMemorySheet({
    bots: listBots(),
    defaultScope,
    cloudApi: getCloudApi(),
    onCopyPrompt: txt => copyText(txt),
    onToast: (msg, ms) => toast(msg, ms),
    onChanged: () => { renderAgentHub(); triggerCloudSyncSoon(); }
  });
}

async function runCloudAgent(bot, ctxMsgs, memoryCtx, extPlugs, rulesOverride = '') {
  const api = getCloudApi();
  if (!api) return null;
  const cfg = botAiConfig(bot) || getAiConfig();
  const mergedPlugs = [...(extPlugs || []), ...listAllConnectedMcpPlugins()];
  const connectedApps = listConnectedApps().map(c => ({ id: c.id, token: c.token, extra: c.extra || {} }));
  const skillBoost = buildEnabledSkillsPrompt();
  const fullRules = [rulesOverride || bot.rules || '', skillBoost].filter(Boolean).join('\n\n');
  try {
    const r = await nativePostJson(
      `${api}/api/agent/run`,
      {
        'X-User-Api-Key': cfg.apiKey || '',
        'X-User-Base-Url': cfg.baseUrl || '',
        'X-User-Model': cfg.model || ''
      },
      {
        messages: ctxMsgs,
        rules: fullRules,
        memory: memoryCtx || '',
        ext_plugins: mergedPlugs,
        connectors: connectedApps,
        max_steps: 4
      },
      72000
    );
    const data = r.data;
    if (!r.ok || !data?.ok || !data.reply) return null;
    if (data.usage?.total_tokens > 0) {
      recordAiUsage(data.usage, cfg.model || '');
    } else {
      const stepsLen = Array.isArray(data.steps) ? data.steps.length : 0;
      recordAiUsage(Math.ceil((JSON.stringify(ctxMsgs).length + data.reply.length + stepsLen * 400) * 0.65), cfg.model || '');
    }
    return data;
  } catch {
    return null;
  }
}

async function chatWithActiveGroup(text, attachments = []) {
  const q = String(text || '').trim();
  const atts = Array.isArray(attachments) ? attachments : [];
  if ((!q && !atts.length) || !activeGroupId) return;
  const group = listGroups().find(g => g.id === activeGroupId);
  if (!group) return;
  const bots = listBots();
  const members = (group.memberIds || []).map(id => bots.find(b => b.id === id)).filter(Boolean);
  if (!members.length) return;

  let thread = taskThreads.find(t => t.groupId === group.id);
  if (!thread) {
    thread = { id: `th-${group.id}`, title: group.name, groupId: group.id, messages: [], updatedAt: Date.now() };
    taskThreads.unshift(thread);
  }
  activeThreadId = thread.id;
  const nowTs = Date.now();
  thread.messages.push({ role: 'user', content: q, ...(atts.length ? { attachments: atts } : {}), at: nowTs });

  const mentionAll = /@(所有人|all|everyone)/i.test(q);
  const mentioned = mentionAll ? [] : members.filter(b => q.includes(`@${b.name}`));
  const queue = (mentioned.length ? mentioned : members).slice(0, 5);
  if (queue.length) {
    thread.messages.push({ role: 'assign', botIds: queue.map(b => b.id), at: nowTs });
  }
  thread.updatedAt = nowTs;
  saveTaskThreads();

  if (!hasUsableAccount()) {
    openAuthGate('ai');
    return;
  }

  const respondedIds = new Set();
  const queueBar = $('#zone-chat-queue');

  $('#zone-chat-modal')?.classList.add('thinking');
  try {
    let startIdx = 0;
    for (let i = thread.messages.length - 1; i >= 0; i--) {
      if (thread.messages[i]?.role === 'divider') { startIdx = i + 1; break; }
    }
    const buildGroupCtx = (includeImages = false) => thread.messages
      .slice(startIdx)
      .filter(m => !m.needKey && !m.internal && (m.role === 'user' || m.role === 'assistant'))
      .slice(-16)
      .map(m => ({
        role: m.role,
        content: m.role === 'assistant' ? `[${m.botName || 'Bot'}]: ${m.content}` : buildApiContentForMsg(m, includeImages)
      }));
    const hasVisualAtts = atts.some(a => a.kind === 'image' || a.kind === 'video');

    let handoffCount = 0;
    for (let idx = 0; idx < queue.length; idx++) {
      const b = queue[idx];
      if (respondedIds.has(b.id)) continue;
      respondedIds.add(b.id);
      const remaining = queue.slice(idx + 1).filter(x => !respondedIds.has(x.id));
      const workingSlice = [b, ...remaining.slice(0, 1)];
      if (queueBar) {
        if (remaining.length > 0) {
          const tailBot = remaining[remaining.length - 1];
          queueBar.textContent = t('chat.queueWait', { name: tailBot.name || 'Bot' });
          queueBar.classList.remove('hidden');
        } else {
          queueBar.classList.add('hidden');
        }
      }
      const memCtx = await buildSecondBrainContext(b.id, q);
      const extPlugs = mountedExtPluginsFor(b.id);
      const useCloud = !hasVisualAtts && (isPluginMountedOnBot(b.id, 'mcp-bridge') || extPlugs.length > 0) && getCloudApi() && q.length >= 6;
      renderChatBox(thread, '', workingSlice);
      const peers = members.filter(x => x.id !== b.id).map(x => `${x.name}${x.rules ? `(${x.rules.slice(0, 20)})` : ''}`).join('、');
      const sysPrompt = [
        b.rules ? b.rules : `你是群聊中的智能体「${b.name}」。`,
        memCtx ? `[长期云端知识库与记忆]\n${memCtx}` : '',
        `当前你在多 Bot 群聊「${group.name}」中，同群成员有：${peers || '无'}。`,
        '请站在你的职责与视角简洁发言，不要重复前面同事已说过的观点；若本轮无需你发言，请仅回复 [[PASS]]。',
        '如需交接给同群某位成员继续，可在回复中 @对方名字；如需用户确认某项操作，可输出 [[CONFIRM:标题|目标|说明|指令]]；如需输出卡片，可输出 [[CARD:来源|标题|副标题|详情|https://链接]]。'
      ].filter(Boolean).join('\n');
      let rawAns = '';
      if (useCloud) {
        const cloudData = await runCloudAgent(b, buildGroupCtx(false), memCtx, extPlugs, sysPrompt);
        if (cloudData?.reply) {
          rawAns = cloudData.reply;
        }
      }
      if (!rawAns) {
        const memberCfg = botAiConfig(b);
        if (!memberCfg) continue;
        rawAns = String(await aiComplete([{ role: 'system', content: sysPrompt }, ...buildGroupCtx(true)], memberCfg) || '').trim();
      }
      if (!rawAns || /^\[\[PASS\]\]$/i.test(rawAns)) continue;
      const parsed = parseBotCardDirectives(rawAns);
      if (parsed.text) {
        thread.messages.push({ role: 'assistant', botId: b.id, botName: b.name, content: parsed.text, at: Date.now() });
      }
      for (const c of parsed.cards) {
        thread.messages.push({ role: 'card', card: { id: `card-${uid()}`, ...c }, at: Date.now() });
      }
      if (handoffCount < 1 && parsed.text) {
        const nextPeer = members.find(x => x.id !== b.id && !respondedIds.has(x.id) && parsed.text.includes(`@${x.name}`));
        if (nextPeer) { queue.push(nextPeer); handoffCount++; }
      }
      thread.updatedAt = Date.now();
      saveTaskThreads();
      renderChatBox(thread);
    }
  } catch (err) {
    thread.messages.push({ role: 'assistant', botId: members[0].id, botName: members[0].name, content: `群聊连接模型失败：${err?.message || '请检查订阅连接'}`, needKey: true, at: Date.now() });
    saveTaskThreads();
    renderChatBox(thread);
  } finally {
    if (queueBar) queueBar.classList.add('hidden');
    $('#zone-chat-modal')?.classList.remove('thinking');
    renderBotRoster();
  }
}

let chatAvatarTimer = null;
function setChatAvatarState(botId, state, revertMs = 0) {
  try { applyAvatarStateToDom(state, botId); } catch {}
  clearTimeout(chatAvatarTimer);
  if (revertMs) chatAvatarTimer = setTimeout(() => { try { applyAvatarStateToDom('idle', botId); } catch {} }, revertMs);
}

let lastPhonePermPromptAt = 0;
let pendingPhoneResumeCleanup = null;

async function executePhoneUseGoal(goal, {
  bot = getActiveBot(),
  botCfg = null,
  liveDraft = null,
  paintLiveDraft = null,
  handoffMemo = '',
  verifyCriteria = '',
  installedApps = null,
  signal = null
} = {}) {
  const curBot = bot || getActiveBot();
  const cfg = botCfg || (curBot ? botAiConfig(curBot) : null);
  const thread = curBot ? taskThreads.find(t => t.botId === curBot.id && !t.groupId) : null;
  let ownDraft = null;
  const activeDraft = liveDraft || (() => {
    if (!thread) return null;
    ownDraft = {
      role: 'assistant',
      content: '',
      streaming: true,
      startedAt: Date.now(),
      avatarPhase: 'executing',
      statusText: 'Planning…',
      liveSteps: [],
      tracePlan: [],
      traceThought: '',
      at: Date.now()
    };
    thread.messages.push(ownDraft);
    renderChatBox(thread);
    return ownDraft;
  })();
  const repaint = () => {
    if (paintLiveDraft) paintLiveDraft();
    else if (activeDraft) syncLiveDraftDom(activeDraft, thread);
  };
  if (curBot) setChatAvatarState(curBot.id, 'executing');

  const res = await runPhoneUseTask(goal, {
    aiConfig: cfg,
    handoffMemo,
    verifyCriteria,
    installedApps,
    signal,
    onStatus: msg => {
      if (activeDraft) { activeDraft.statusText = msg; repaint(); }
    },
    onTasks: tasks => {
      if (activeDraft && Array.isArray(tasks) && tasks.length) {
        activeDraft.tracePlan = formatTasksForDisplay(tasks);
        repaint();
      }
    },
    onStep: st => {
      if (!activeDraft) return;
      const idx = activeDraft.liveSteps.findIndex(x => x.id === st.id);
      if (idx >= 0) activeDraft.liveSteps[idx] = { ...activeDraft.liveSteps[idx], ...st };
      else activeDraft.liveSteps.push({ ...st });
      repaint();
    },
    onNeedPermission: async st => {
      const now = Date.now();
      if (now - lastPhonePermPromptAt < 15000) return false;
      lastPhonePermPromptAt = now;
      return requestChatConfirm({
        botId: curBot?.id || '',
        icon: 'phone',
        provider: '手机控屏 · 权限引导',
        title: st?.systemEnabled ? '需要重新激活无障碍服务' : '需要开启手机无障碍服务',
        meta: goal.slice(0, 32),
        badge: st?.systemEnabled ? '已休眠' : '需开启',
        detail: st?.systemEnabled
          ? '系统里已勾选无障碍，但服务刚被系统休眠。点下方进入系统无障碍页面，关闭再重新开启「Zone 手机控屏」，切回 Zbot 后会自动继续执行。'
          : '跨应用操控其他手机软件需要开启「Zone 手机控屏」无障碍开关（若只需操作内置阅读器，直接说书名或导入即可，无需开启）。开启后切回 Zbot 将自动继续。',
        rejectLabel: '暂不开启',
        approveLabel: '去系统开启'
      });
    },
    onConfirm: msg => requestChatConfirm({
      botId: curBot?.id || '',
      icon: 'shield',
      provider: '安全确认',
      title: '高风险操作确认',
      meta: goal.slice(0, 32),
      badge: '敏感确认',
      detail: msg,
      rejectLabel: '取消操作',
      approveLabel: '确认继续'
    }),
    onNeedAi: () => openAccountsSheet(),
    onNoteSaved: () => refreshWorkspace()
  });

  if (ownDraft && thread) {
    const idx = thread.messages.indexOf(ownDraft);
    if (idx >= 0) thread.messages.splice(idx, 1);
  }

  if (res?.reason === 'need-accessibility' && res.openedSettings && thread) {
    if (pendingPhoneResumeCleanup) { try { pendingPhoneResumeCleanup(); } catch {} }
    const deadline = Date.now() + 180000;
    const onBack = async () => {
      if (document.hidden) return;
      cleanup();
      if (Date.now() > deadline) return;
      await wait(450);
      const st2 = await getPhoneUseStatus().catch(() => null);
      if (st2?.enabled) {
        const res2 = await executePhoneUseGoal(goal, { bot: curBot, botCfg: cfg });
        if (res2?.summary) {
          thread.messages.push({ role: 'assistant', content: res2.summary, at: Date.now() });
          saveTaskThreads();
          renderChatBox(thread);
        }
      } else {
        thread.messages.push({
          role: 'assistant',
          content: st2?.systemEnabled
            ? '检测到系统无障碍服务仍处于休眠状态，请在「系统无障碍 → 已下载的应用 → Zone 手机控屏」里关闭再重新打开开关。若只是想使用内置阅读器，直接告诉我书名或让我打开阅读器即可，无需无障碍权限。'
            : '检测到「Zone 手机控屏」无障碍开关尚未开启。若你需要操控其他 App，可随时开启后再告诉我；若只是操作内置阅读器或知识库，直接说需求就能马上执行。',
          at: Date.now()
        });
        saveTaskThreads();
        renderChatBox(thread);
      }
    };
    const cleanup = () => {
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('focus', onBack);
      pendingPhoneResumeCleanup = null;
    };
    pendingPhoneResumeCleanup = cleanup;
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('focus', onBack);
  }

  if (ownDraft && thread && res?.summary) {
    thread.messages.push({
      role: 'assistant',
      content: res.summary,
      trace: ownDraft.liveSteps.length ? { steps: ownDraft.liveSteps, plan: ownDraft.tracePlan, elapsedMs: Date.now() - ownDraft.startedAt } : undefined,
      at: Date.now()
    });
    saveTaskThreads();
    renderChatBox(thread);
  }
  return res;
}

function renderSelfDriveBar(session) {
  const bar = $('#zone-self-drive-bar');
  const txt = $('#zone-self-drive-text');
  if (!bar || !txt) return;
  if (!session || session.aborted) {
    bar.classList.add('hidden');
    txt.textContent = '';
    return;
  }
  bar.classList.remove('hidden');
  txt.textContent = session.statusText || `自主执行中 · 第 ${Math.max(1, session.round)}/${session.maxRounds} 轮`;
}

const selfDrive = createSelfDriveController({
  onStateChange: renderSelfDriveBar
});

function abortActiveSelfDrive(reason = '已手动停止自主执行') {
  const cur = selfDrive.getSession();
  const stopped = selfDrive.stop(reason);
  stopPhoneUse().catch(() => {});
  if (stopped && cur?.botId) {
    const th = taskThreads.find(t => t.botId === cur.botId && !t.groupId);
    if (th) {
      th.messages = th.messages.filter(m => !m.streaming);
      th.messages.push({ role: 'self_status', content: reason, at: Date.now() });
      th.updatedAt = Date.now();
      saveTaskThreads();
      if (activeThreadId === th.id && !$('#zone-chat-modal')?.classList.contains('hidden')) {
        renderChatBox(th);
      }
    }
  }
  const inp = $('#zone-chat-input');
  if (inp && stopped) {
    inp.value = '';
    resizeChatInput(inp);
    updateSendBtnState();
  }
  return stopped;
}

async function animateAndDispatchSelfMessage({ bot, dispatch, session }) {
  if (!bot || !dispatch?.message || !session || session.aborted) return;

  if (dispatch.delaySec > 0) {
    let left = dispatch.delaySec;
    while (left > 0) {
      if (session.aborted) return;
      selfDrive.setStatus(`自主接力 · ${left}s 后发送（第 ${dispatch.round}/${dispatch.maxRounds} 轮）`);
      await new Promise(resolve => {
        session.timerId = setTimeout(resolve, 1000);
      });
      session.timerId = null;
      left--;
    }
  }
  if (session.aborted) return;

  selfDrive.setStatus(`正在输入自主指令 · 第 ${dispatch.round}/${dispatch.maxRounds} 轮`);

  const chatModal = $('#zone-chat-modal');
  const inp = $('#zone-chat-input');
  const sendBtn = $('#zone-chat-send');
  const msg = dispatch.message;
  const canShowTyping = !!(
    chatModal &&
    !chatModal.classList.contains('hidden') &&
    !activeGroupId &&
    getActiveBot()?.id === bot.id &&
    inp
  );

  if (canShowTyping) {
    const steps = Math.min(20, Math.max(4, Math.ceil(msg.length / 2)));
    const interval = Math.min(28, Math.max(12, Math.floor(380 / steps)));
    for (let i = 1; i <= steps; i++) {
      if (session.aborted) {
        inp.value = '';
        resizeChatInput(inp);
        updateSendBtnState();
        return;
      }
      const end = Math.ceil((msg.length * i) / steps);
      inp.value = msg.slice(0, end);
      resizeChatInput(inp);
      updateSendBtnState();
      const g = document.querySelector('#zone-chat-modal .bot-chat-av .bot-glyph');
      if (g) {
        const driftX = Math.min(3.6, Math.max(-3.6, ((end % 14) - 7) * 0.45));
        triggerBotGaze(g, driftX, 2.8, 900, driftX * 0.55, 1.8, driftX * 0.85);
      }
      await new Promise(r => setTimeout(r, interval));
    }
    if (session.aborted) {
      inp.value = '';
      resizeChatInput(inp);
      updateSendBtnState();
      return;
    }
    sendBtn?.classList.add('self-pulse');
    await new Promise(r => setTimeout(r, 120));
    sendBtn?.classList.remove('self-pulse');
    inp.value = '';
    resizeChatInput(inp);
    updateSendBtnState();
  }

  if (session.aborted) return;
  await chatWithActiveBot(msg, [], {
    selfDriveContext: {
      session,
      round: dispatch.round,
      maxRounds: dispatch.maxRounds
    }
  });
}

function buildAgentToolsForBot({ bot, botCfg, liveDraft, paintLiveDraft, installedApps = [], onScheduleSelfMessage = null, rootGoal = '', signal = null, expectedGeneration = null }) {
  const tools = [
    {
      name: 'list_plugins_and_status',
      label: '检查已挂载插件与运行状态',
      description: 'Inspect all mounted built-in/external plugins, connected apps, library counts, Phone Use status, and desktop Z-Library status.',
      async run() {
        const allPlugs = listPlugins();
        const mountedIds = getBotPlugins(bot.id);
        const mounted = mountedIds.map(id => {
          const hit = allPlugs.find(p => p.id === id);
          if (hit) return { id: hit.id, name: hit.name, enabled: !!hit.enabled, desc: hit.desc || '' };
          if (id === 'reading-cosmos') return { id: 'reading-cosmos', name: '阅读器', enabled: true, desc: '内置全格式离线阅读器 · 流 · 卡片堆 · 星海知识图谱' };
          return { id, name: id, enabled: true, desc: '' };
        });
        const books = await db.all('books').catch(() => []);
        const notes = await listNotes().catch(() => []);
        const pu = await getPhoneUseStatus().catch(() => ({ available: false, enabled: false }));
        return {
          mountedPlugins: mounted,
          installedPlugins: allPlugs.map(p => ({ id: p.id, name: p.name, enabled: !!p.enabled })),
          connectedApps: listConnectedApps().map(c => c.name || c.id),
          library: { books: books.length, stacks: listStacks().length, notes: notes.length },
          phoneUse: { available: !!pu.available, enabled: !!pu.enabled, systemEnabled: !!pu.systemEnabled }
        };
      }
    },
    {
      name: 'reader_list_library',
      label: '查询阅读器书库',
      description: 'List all books and card stacks currently stored in the built-in Reader plugin.',
      async run() {
        const books = await db.all('books').catch(() => []);
        const stacks = listStacks();
        return {
          totalBooks: books.length,
          books: books.slice(0, 30).map(b => ({
            id: b.id,
            title: b.title || '未命名',
            author: b.author || '',
            type: b.type || 'book',
            progress: `${Math.round((Number(b.progress) || 0) * 100)}%`
          })),
          stacks: stacks.map(s => ({ name: s.name, count: (s.bookIds || []).length }))
        };
      }
    },
    {
      name: 'reader_open_book',
      label: '打开阅读器或指定书籍',
      description: 'Open a book from the Reader library by title keyword, or pass empty arg to open the built-in Reader home directly. NEVER use phone_use for this.',
      formatLabel: arg => arg ? `打开《${String(arg).slice(0, 20)}》` : '打开内置阅读器',
      async run(arg) {
        const query = String(arg || '').trim().replace(/[《》「」]/g, '');
        const books = await db.all('books').catch(() => []);
        if (query && !/^(?:阅读器|书库|首页|流)$/.test(query)) {
          const scored = books
            .map(b => ({ b, s: Math.max(fuzzyScore(query, b.title || ''), fuzzyScore(query, b.author || '') * 0.7) }))
            .filter(x => x.s > 0.25)
            .sort((a, b) => b.s - a.s);
          if (scored.length) {
            const hit = scored[0].b;
            await openBotReaderSheet(bot, { initialPane: 'shelf', force: true });
            await openBook(hit.id);
            return `已直接在内置阅读器中为你打开《${hit.title}》。`;
          }
          return `本地书库中暂未找到匹配「${query}」的书（当前共 ${books.length} 本书：${books.slice(0, 6).map(b => `《${b.title}》`).join('、') || '空'}）。可调用 reader_search_and_download 搜索或 reader_import_books 导入本地文件。`;
        }
        await openBotReaderSheet(bot, { initialPane: 'shelf', force: true });
        return `已为你直接打开内置阅读器（当前书库共 ${books.length} 本书）。`;
      }
    },
    {
      name: 'reader_import_books',
      label: '导入书籍或网页文章',
      description: 'Import an article URL directly into Reader (pass https://... as arg), or open the native file picker inside Reader to import local EPUB/PDF/DOCX/TXT/media files (pass empty arg).',
      formatLabel: arg => /^https?:\/\//i.test(String(arg || '')) ? '抓取网页并导入阅读器' : '打开阅读器文件导入器',
      async run(arg) {
        const raw = String(arg || '').trim();
        if (/^https?:\/\//i.test(raw)) {
          const res = await importArticleUrl(raw);
          await renderLibrary();
          if (res?.id) {
            await openBotReaderSheet(bot, { initialPane: 'shelf', force: true });
            await openBook(res.id);
            return `已抓取并导入文章《${res.title || raw}》，并为你直接打开阅读。`;
          }
          return `文章导入完成：${res?.title || raw}`;
        }
        await openBotReaderSheet(bot, { initialPane: 'shelf', force: true });
        setTimeout(() => { $('#file-input')?.click(); }, 180);
        return '已切换到内置阅读器并直接拉起系统文件选择器，选中本地 EPUB / PDF / DOCX / TXT 文件即可立即导入。';
      }
    },
    {
      name: 'reader_search_and_download',
      label: '搜索并下载书籍到阅读器',
      description: 'Search and download a book by title using local Z-Library CLI (on desktop), OPDS, or open book sources, then automatically import it into Reader.',
      formatLabel: arg => `搜索并导入《${String(arg || '').slice(0, 18)}》`,
      async run(arg) {
        const query = String(arg || '').trim().replace(/[《》「」]/g, '');
        if (!query) return '请提供要搜索的书名。';
        const r = await findAndFetchBook(query);
        if (!r?.ok || !r?.blob) return `未自动下载到《${query}》：${r?.error || '未找到匹配源'}`;
        const imp = await importBlob(r.blob, r.filename || `${r.title || query}.epub`);
        await renderLibrary();
        if (imp?.id) {
          await openBotReaderSheet(bot, { initialPane: 'shelf', force: true });
          await openBook(imp.id);
          return `已通过 ${r.source || '书源'} 自动下载并导入《${imp.title || r.title || query}》，现已直接为你打开阅读。`;
        }
        return `已下载并导入《${r.title || query}》到阅读器书库。`;
      }
    },
    {
      name: 'reader_switch_pane',
      label: '切换流/知识/星海空间',
      description: 'Switch the built-in Reader directly to "shelf" (流/书库), "knowledge" (知识/笔记), or "graph" (星海图谱).',
      formatLabel: arg => {
        const k = /星海|graph/i.test(String(arg)) ? '星海' : (/知识|笔记|knowledge/i.test(String(arg)) ? '知识' : '流');
        return `切换到「${k}」空间`;
      },
      async run(arg) {
        const raw = String(arg || '').trim();
        const pane = /星海|图谱|graph/i.test(raw) ? 'graph' : (/知识|笔记|knowledge/i.test(raw) ? 'knowledge' : 'shelf');
        await openBotReaderSheet(bot, { initialPane: pane, force: true });
        return `已直接切换到内置阅读器的「${pane === 'graph' ? '星海' : pane === 'knowledge' ? '知识' : '流'}」空间。`;
      }
    },
    {
      name: 'reader_command',
      label: '执行阅读器控制指令',
      description: 'Run any built-in Reader / workspace command directly, such as "开墨水屏", "关墨水屏", "深色外观", "浅色外观", "小窗模式", "导出到 Obsidian".',
      formatLabel: arg => `执行指令：${String(arg || '').slice(0, 20)}`,
      async run(arg) {
        const r = await command.run(String(arg || '').trim());
        return r?.ok ? `指令已执行：${(r.labels || []).join('、') || arg}` : `未能识别该指令：${arg}`;
      }
    },
    {
      name: 'knowledge_search',
      label: '检索星海知识库',
      description: 'Search the user’s local 星海 Knowledge Graph notes and book highlights by keyword.',
      formatLabel: arg => `检索知识库：${String(arg || '').slice(0, 18)}`,
      async run(arg) {
        const q = String(arg || '').trim().toLowerCase();
        const notes = await listNotes().catch(() => []);
        const hits = q
          ? notes.filter(n => `${n.title || ''} ${n.body || ''} ${(n.tags || []).join(' ')}`.toLowerCase().includes(q)).slice(0, 8)
          : notes.slice(0, 8);
        return {
          totalNotes: notes.length,
          matches: hits.map(n => ({ title: n.title || '无标题', tags: n.tags || [], excerpt: String(n.body || '').slice(0, 160) }))
        };
      }
    },
    {
      name: 'knowledge_save',
      label: '写入星海知识库',
      description: 'Save a structured note or insight into the user’s 星海 Knowledge Graph. Pass "title|body" or plain text.',
      formatLabel: () => '存入星海知识库',
      async run(arg) {
        const raw = String(arg || '').trim();
        const parts = raw.split('|');
        const title = parts.length > 1 ? parts[0].trim().slice(0, 48) : raw.slice(0, 28);
        const body = parts.length > 1 ? parts.slice(1).join('|').trim() : raw;
        const note = await createNote({ title: title || 'Bot 笔记', body, tags: [bot?.name || 'Zbot'] });
        await refreshWorkspace().catch(() => {});
        return `已存入星海知识库笔记「${note.title}」。`;
      }
    },
    {
      name: 'web_search',
      label: '联网检索公开信息',
      description: 'Search public web sources (Wikipedia + Hacker News) for real-time factual information.',
      formatLabel: arg => `联网检索：${String(arg || '').slice(0, 20)}`,
      async run(arg) {
        return DEVICE_TOOLS.web_search.run({ query: String(arg || '') });
      }
    },
    {
      name: 'read_page',
      label: '抓取网页正文',
      description: 'Read the full text of a public http/https URL returned by web_search or given by the user.',
      formatLabel: arg => `读取网页：${String(arg || '').slice(0, 24)}`,
      async run(arg) {
        return DEVICE_TOOLS.read_page.run({ url: String(arg || '') });
      }
    },
    {
      name: 'phone_use',
      label: 'Phone Use',
      description: 'ONLY for operating external third-party Android apps outside Zbot (e.g., QQ, 微信, 小红书, 抖音, 美团, 12306, 高德, 日历). Pass a clear task string OR JSON {"goal":"exact steps & target app pkg","verifyCriteria":"how to verify success","handoffMemo":"text/facts to use"}. NEVER call this for built-in Reader, books, notes, or plugins!',
      formatLabel: (arg, args) => {
        const g = String(args?.goal || arg || '').trim();
        return `Phone Use · ${g.slice(0, 22)}`;
      },
      async run(arg, args = {}, workflowCtx = {}) {
        let parsedObj = args && typeof args === 'object' ? args : null;
        if (!parsedObj && typeof arg === 'string' && arg.trim().startsWith('{')) {
          try { parsedObj = JSON.parse(arg.trim()); } catch {}
        }
        const goalText = String(parsedObj?.goal || arg || '').trim();
        const handoffMemo = [parsedObj?.handoffMemo || '', workflowCtx?.memo || ''].filter(Boolean).join('\n');
        const verifyCriteria = String(parsedObj?.verifyCriteria || '').trim();
        const res = await executePhoneUseGoal(goalText, {
          bot,
          botCfg,
          liveDraft,
          paintLiveDraft,
          handoffMemo,
          verifyCriteria,
          installedApps,
          signal
        });
        if (res?.ok && res?.summary) {
          return {
            __directReply: res.summary,
            observation: JSON.stringify({
              ok: true,
              summary: res.summary,
              steps: res.steps || 0,
              memo: res.memo || '',
              tasks: res.tasks || [],
              deferred: res.deferred || []
            }),
            tasks: res.tasks || []
          };
        }
        return res?.summary || (res?.ok ? '手机工作流执行完成' : '手机工作流已暂停');
      }
    },
    {
      name: 'self_message',
      label: '自主发消息',
      description: 'Visibly type and send a follow-up task message to yourself inside THIS Zbot chat window so you can autonomously chain the next step (e.g., another phone_use action or check) without waiting for the human. Pass JSON {"message":"exact next task","doneCriteria":"verifiable stop condition","maxRounds":4,"delaySec":0}. NEVER call this if the goal is already done or verified; NEVER repeat an already-sent message.',
      formatLabel: (arg, args) => {
        const m = String(args?.message || arg || '').trim();
        return `自主发消息：${m.slice(0, 22)}`;
      },
      async run(arg, args = {}) {
        let parsed = args && typeof args === 'object' ? args : null;
        if (!parsed && typeof arg === 'string' && arg.trim().startsWith('{')) {
          try { parsed = JSON.parse(arg.trim()); } catch {}
        }
        const message = String(parsed?.message || arg || '').trim();
        const doneCriteria = String(parsed?.doneCriteria || '').trim();
        const maxRounds = parsed?.maxRounds;
        const delaySec = parsed?.delaySec;
        const check = selfDrive.validateNextDispatch({
          botId: bot.id,
          rootGoal,
          message,
          doneCriteria,
          maxRounds,
          delaySec,
          expectedGeneration
        });
        if (!check.ok) {
          return check.reason;
        }
        onScheduleSelfMessage?.(check);
        return {
          __directReply: `好的，我先在对话窗口给自己发下一条指令（第 ${check.dispatch.round}/${check.dispatch.maxRounds} 轮）：「${check.dispatch.message.slice(0, 48)}」`,
          observation: `Scheduled self_message round ${check.dispatch.round}/${check.dispatch.maxRounds}: ${check.dispatch.message}`
        };
      }
    }
  ];

  const connMap = [
    { id: 'github', name: 'github_search_repos', label: '检索 GitHub 仓库', description: 'Search GitHub repositories via connected GitHub account.' },
    { id: 'notion', name: 'notion_search', label: '检索 Notion 页面', description: 'Search pages/databases in connected Notion workspace.' },
    { id: 'todoist', name: 'todoist_add_task', label: '添加 Todoist 待办', description: 'Create a task in connected Todoist account.' },
    { id: 'discord', name: 'discord_send_message', label: '发送 Discord 频道消息', description: 'Post a message to connected Discord webhook.' }
  ];
  const connectedIds = new Set(listConnectedApps().map(c => c.id));
  for (const c of connMap) {
    if (!connectedIds.has(c.id)) continue;
    tools.push({
      name: c.name,
      label: c.label,
      description: c.description,
      run: arg => callLocalConnectorTool(c.name, arg || '')
    });
  }
  return tools;
}

async function chatWithActiveBot(text, attachments = [], opts = {}) {
  if (activeGroupId) { await chatWithActiveGroup(text, attachments); return; }
  const q = String(text || '').trim();
  const atts = Array.isArray(attachments) ? attachments : [];
  if (!q && !atts.length) return;
  const selfCtx = opts?.selfDriveContext || null;
  if (selfCtx?.session?.aborted) return;
  const bot = getActiveBot();
  if (!bot) { openBotsFromHub({ startNew: true }); return; }
  let thread = taskThreads.find(t => t.botId === bot.id && !t.groupId);
  if (!thread) {
    thread = {
      id: `th-${bot.id}`,
      title: bot.name,
      botId: bot.id,
      messages: [],
      updatedAt: Date.now()
    };
    taskThreads.unshift(thread);
  }
  activeThreadId = thread.id;
  if (selfCtx) {
    selfDrive.setStatus(`自主执行中 · 第 ${selfCtx.round}/${selfCtx.maxRounds} 轮`);
  }
  thread.messages.push({
    role: 'user',
    content: q,
    ...(atts.length ? { attachments: atts } : {}),
    ...(selfCtx ? { selfDriven: true, selfRound: selfCtx.round, selfMaxRounds: selfCtx.maxRounds } : {}),
    at: Date.now()
  });
  thread.updatedAt = Date.now();
  saveTaskThreads();

  const memMatch = q.match(/^(?:帮我记住|请记住|记住|存入知识库|存进知识库|存入星海|存进星海)[：:\s]+([\s\S]+)$/);
  if (memMatch && memMatch[1].trim() && !atts.length) {
    const fact = memMatch[1].trim();
    await saveBotInsightToCosmos(bot, fact);
    thread.messages.push({
      role: 'assistant',
      content: `已存入长期知识库：「${fact.slice(0, 80)}」。后续你和任意 Bot 对话都会自动共享，也可在「知识库」一键同步到云端。`,
      inCosmos: true,
      at: Date.now()
    });
    thread.updatedAt = Date.now();
    saveTaskThreads();
    renderChatBox(thread);
    const headSvg = $('#chat-head-av .bot-glyph');
    if (headSvg) triggerBotMood(headSvg, 'laugh');
    renderBotRoster();
    return;
  }

  if (!aiConfigured() && !atts.length && /^(?:(?:帮我|给我)?(?:看|拉取|发|打开|来一条?|开启?)?(?:今日|最新)?(?:新闻推送|科技新闻|前沿动态|每日情报))$/.test(q)) {
    await deliverNewsPushInChat(bot.id, { openChat: false });
    return;
  }

  if (!aiConfigured() && !atts.length && isBotReadingRequest(q)) {
    const { cards, totalBooks } = await findMatchingReadingCards(q);
    if (cards.length) {
      thread.messages.push({
        role: 'assistant',
        content: `已为你准备好 ${cards.length} 张阅读卡片，轻点就能直接阅读或分享到微信/QQ：`,
        at: Date.now()
      });
      for (const c of cards) {
        thread.messages.push({ role: 'card', card: c, at: Date.now() });
      }
    } else {
      thread.messages.push({
        role: 'assistant',
        content: totalBooks
          ? '暂时没找到匹配的卡片，可以换个书名或卡片堆名称再发给我。'
          : '你的阅读库里还没有书，点下方「阅读器」导入书籍或发给我文章链接就能生成阅读卡片啦。',
        at: Date.now()
      });
    }
    thread.updatedAt = Date.now();
    saveTaskThreads();
    renderChatBox(thread);
    haptic('success');
    const headSvg = $('#chat-head-av .bot-glyph');
    if (headSvg) triggerBotMood(headSvg, 'laugh');
    renderBotRoster();
    return;
  }

  const botCfg = botAiConfig(bot);
  if (!botCfg) {
    openAuthGate('ai');
    return;
  }
  const hasVisualAtts = atts.some(a => a.kind === 'image' || a.kind === 'video');
  const startedAt = Date.now();
  const liveDraft = {
    role: 'assistant',
    content: '',
    streaming: true,
    startedAt,
    avatarPhase: 'thinking',
    statusText: hasVisualAtts ? 'Observing media…' : 'Thinking…',
    liveSteps: [],
    tracePlan: [],
    traceThought: '',
    at: startedAt
  };
  thread.messages.push(liveDraft);
  let rafPending = false;
  const paintLiveDraft = () => {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      syncLiveDraftDom(liveDraft, thread);
    });
  };
  renderChatBox(thread);
  $('#zone-chat-modal')?.classList.add('thinking');
  setChatAvatarState(bot.id, 'thinking');
  const updateLiveStatusInPlace = txt => {
    const clean = String(txt || '').trim();
    if (!clean || liveDraft.statusText === clean) return;
    liveDraft.statusText = clean;
    const lblEl = document.querySelector('#zone-chat-messages [data-live-status="1"]');
    if (lblEl) lblEl.textContent = clean;
    else paintLiveDraft();
  };
  const elapsedTimer = setInterval(() => {
    if (!liveDraft.streaming) return;
    const tmEl = document.querySelector('#zone-chat-messages [data-live-timer="1"]');
    if (tmEl) {
      const s = ((Date.now() - startedAt) / 1000).toFixed(1);
      tmEl.textContent = `${s}s`;
    }
  }, 500);

  let spokeOnce = false;
  let pendingSelfCheck = null;
  const turnGen = selfDrive.getGeneration();
  const activeSignal = selfCtx?.session?.abortController?.signal || null;
  try {
    const [memoryCtx, allBooks, allNotes, phoneUseSt, installedApps] = await Promise.all([
      buildSecondBrainContext(bot.id, q),
      db.all('books').catch(() => []),
      listNotes().catch(() => []),
      getPhoneUseStatus().catch(() => ({ available: false, enabled: false })),
      listInstalledPhoneApps().catch(() => [])
    ]);
    const extPlugs = mountedExtPluginsFor(bot.id);
    const allPlugins = listPlugins();
    const mountedBuiltinPlugs = getBotPlugins(bot.id).map(id => {
      const hit = allPlugins.find(p => p.id === id);
      if (hit) return hit;
      if (id === 'reading-cosmos') return { id: 'reading-cosmos', name: '阅读器', enabled: true, desc: '内置全格式离线阅读器 · 流 · 卡片堆 · 星海知识图谱' };
      return { id, name: id, enabled: true, desc: '' };
    });
    const connectedApps = listConnectedApps();
    const selfAwareness = buildSelfAwarenessPrompt({
      bot,
      mountedPlugins: mountedBuiltinPlugs,
      extPlugins: extPlugs,
      connectedApps,
      books: allBooks,
      stacks: listStacks(),
      notesCount: allNotes.length,
      phoneUseStatus: phoneUseSt,
      installedApps
    });

    const canUseCloudEngine = !hasVisualAtts && !providerById(botCfg.provider) && (isPluginMountedOnBot(bot.id, 'mcp-bridge') || extPlugs.length > 0) && !!getCloudApi() && (q.length >= 4 || extPlugs.length > 0);

    let startIdx = 0;
    for (let i = thread.messages.length - 2; i >= 0; i--) {
      if (thread.messages[i]?.role === 'divider') { startIdx = i + 1; break; }
    }
    const rawSlice = thread.messages.slice(startIdx).filter(m => m !== liveDraft && !m.needKey && !m.internal && (m.role === 'user' || m.role === 'assistant')).slice(-14);
    const textCtxMsgs = rawSlice.map(m => ({ role: m.role, content: buildApiContentForMsg(m, false) }));
    const visionCtxMsgs = rawSlice.map(m => ({ role: m.role, content: buildApiContentForMsg(m, true) }));
    const otherBots = listBots().filter(b => b.id !== bot.id);
    const peerHint = otherBots.length
      ? `你可后台静默联系的其他 Bot：${otherBots.map(b => `${b.name}${b.rules ? `(${b.rules.slice(0, 22)})` : ''}`).join('、')}。如任务需要交给某位 Bot 协同，可输出 [[MSG_BOT:对方Bot名|具体委托内容]]，系统会后台静默通讯并把结果交回给你，不会打扰用户。`
      : '';
    const cardHint = '如需用户点击卡片确认后再执行真正不可逆的关键任务，可在回复末尾另起一行输出 [[CONFIRM:标题|目标或链接|简短说明|确认后指令]]；如产出关键链接/PR/报告卡片，可输出 [[CARD:来源|标题|副标题|详情|https://链接]]；如需发送用户库里的书籍或卡片堆卡片，可输出 [[BOOK_CARD:书名关键词]] 或 [[STACK_CARD:卡片堆名称]]；如需在对话内推送今日新闻动态卡片，可输出 [[NEWS_PUSH]]。';
    const taskHint = 'When the user asks you to conduct multi-source deep research or produce a verified cited report, you may emit [[RUN_TASK:<the task, in the user\'s language>]] on its own line so the app runs real web tools with independent citation verification.';
    const identityHint = `You are ${bot.name || 'a Zbot assistant'}, running on the model ${botCfg.model}. Follow the user's rules below exactly; they define your role, tone and limits.`;
    const selfDriveBlock = selfCtx ? buildSelfDrivePromptBlock(selfCtx.session) : '';
    const combinedRules = [identityHint, selfAwareness, selfDriveBlock, bot.rules ? `[User rules]\n${bot.rules}` : '', peerHint, cardHint, taskHint].filter(Boolean).join('\n\n');

    let ans = '';
    let cloudSteps = [];
    let cloudSources = [];
    let savedTrace = null;
    if (canUseCloudEngine) {
      const mergedPlugs = [...(extPlugs || []), ...listAllConnectedMcpPlugins()];
      const connectedPayload = connectedApps.map(c => ({ id: c.id, token: c.token, extra: c.extra || {} }));
      const skillBoost = buildEnabledSkillsPrompt();
      const fullRules = [combinedRules, skillBoost].filter(Boolean).join('\n\n');
      const data = await streamCloudAgent({
        cloudApi: getCloudApi(),
        cfg: botCfg,
        messages: textCtxMsgs,
        rules: fullRules,
        memory: memoryCtx || '',
        extPlugins: mergedPlugs,
        connectors: connectedPayload,
        maxSteps: 4,
        onStatus: txt => {
          if (!liveDraft.content) updateLiveStatusInPlace(txt);
        },
        onStepStart: ev => {
          liveDraft.avatarPhase = 'executing';
          setChatAvatarState(bot.id, 'executing');
          liveDraft.liveSteps.push({ tool: ev.tool, label: ev.label || formatToolStepLabel(ev.tool, ev.arg), done: false });
          paintLiveDraft();
        },
        onStep: ev => {
          const hit = [...liveDraft.liveSteps].reverse().find(x => x.tool === ev.tool && !x.done);
          if (hit) hit.done = true;
          else liveDraft.liveSteps.push({ tool: ev.tool, label: ev.label || formatToolStepLabel(ev.tool, ev.arg), done: true });
          paintLiveDraft();
        },
        onDelta: (_chunk, acc) => {
          if (!spokeOnce) { spokeOnce = true; liveDraft.avatarPhase = 'speaking'; setChatAvatarState(bot.id, 'speaking'); }
          liveDraft.content = acc;
          paintLiveDraft();
        }
      });
      if (data?.reply) {
        cloudSteps = Array.isArray(data.steps) ? data.steps : [];
        cloudSources = Array.isArray(data.sources) ? data.sources : [];
        ans = data.reply;
      }
    }
    if (!ans && !canUseCloudEngine && !atts.length && isDirectPhoneUseGoal(q)) {
      const puRes = await executePhoneUseGoal(q, { bot, botCfg, liveDraft, paintLiveDraft, installedApps, signal: activeSignal });
      ans = puRes?.summary || (puRes?.ok ? '已完成手机操作。' : '手机操作已暂停。');
      if (liveDraft.liveSteps.length || liveDraft.tracePlan.length) {
        savedTrace = {
          steps: liveDraft.liveSteps.map(s => ({ tool: s.tool || 'phone_use', label: s.label, ok: s.ok !== false, ms: s.ms || 0 })),
          plan: liveDraft.tracePlan,
          thought: liveDraft.traceThought,
          elapsedMs: Date.now() - startedAt
        };
      }
    } else if (!ans) {
      const rootGoal = selfCtx?.session?.rootGoal || q;
      const agentTools = buildAgentToolsForBot({
        bot,
        botCfg,
        liveDraft,
        paintLiveDraft,
        installedApps,
        onScheduleSelfMessage: chk => { pendingSelfCheck = chk; },
        rootGoal,
        signal: activeSignal,
        expectedGeneration: turnGen
      });
      const toolsPrompt = buildToolsInstruction(agentTools);
      const skillBlocks = [
        buildEnabledSkillsPrompt(),
        toolsPrompt,
        ...extPlugs.filter(p => p.protocol === 'skill_md' && p.instructions).map(p => `[已挂载 Skill「${p.name}」]\n${p.instructions.slice(0, 1800)}`)
      ].filter(Boolean).join('\n\n');
      const memBlock = memoryCtx ? `[用户长期知识库与记忆（请自然结合但无需逐条复述）]\n${memoryCtx}` : '';
      const sysContent = [combinedRules, memBlock, skillBlocks].filter(Boolean).join('\n\n');

      const turnOut = await runAutonomousTurn({
        cfg: botCfg,
        systemPrompt: sysContent,
        historyMessages: visionCtxMsgs,
        tools: agentTools,
        maxSteps: 10,
        stripMarkup: stripLeakedBotMarkup,
        signal: activeSignal,
        onStatus: st => {
          updateLiveStatusInPlace(st);
        },
        onPlan: plan => {
          liveDraft.tracePlan = plan;
          liveDraft.avatarPhase = 'executing';
          setChatAvatarState(bot.id, 'executing');
          paintLiveDraft();
        },
        onThought: (_chunk, acc) => {
          liveDraft.traceThought = String(acc || '').slice(-1200);
          paintLiveDraft();
        },
        onStepStart: st => {
          liveDraft.avatarPhase = 'executing';
          setChatAvatarState(bot.id, 'executing');
          haptic('tick');
          liveDraft.content = '';
          liveDraft.liveSteps.push({ ...st });
          paintLiveDraft();
        },
        onStepDone: st => {
          const hit = [...liveDraft.liveSteps].reverse().find(x => x.id === st.id || (x.tool === st.tool && !x.done));
          if (hit) Object.assign(hit, st);
          else liveDraft.liveSteps.push({ ...st });
          paintLiveDraft();
        },
        onDelta: (_chunk, acc) => {
          if (!spokeOnce) { spokeOnce = true; liveDraft.avatarPhase = 'speaking'; setChatAvatarState(bot.id, 'speaking'); }
          liveDraft.content = acc;
          paintLiveDraft();
        }
      });
      ans = turnOut.reply;
      if (turnOut.steps.length || turnOut.plan.length || liveDraft.traceThought) {
        savedTrace = {
          steps: turnOut.steps.map(s => ({ tool: s.tool, label: s.label, ok: s.ok, ms: s.ms })),
          plan: turnOut.plan,
          thought: liveDraft.traceThought,
          elapsedMs: Date.now() - startedAt
        };
      }
    } else if (liveDraft.liveSteps.length || liveDraft.traceThought) {
      savedTrace = {
        steps: liveDraft.liveSteps.map(s => ({ tool: s.tool, label: s.label, ok: s.ok !== false, ms: s.ms || 0 })),
        plan: liveDraft.tracePlan,
        thought: liveDraft.traceThought,
        elapsedMs: Date.now() - startedAt
      };
    }

    compactThreadMessages(thread, 24);
    const draftIdx = thread.messages.indexOf(liveDraft);
    if (draftIdx >= 0) thread.messages.splice(draftIdx, 1);
    const relayParsed = parseBotRelayDirectives(String(ans || ''));
    if (relayParsed.relays.length && otherBots.length) {
      const relayNotes = [];
      for (const rel of relayParsed.relays.slice(0, 2)) {
        const target = otherBots.find(b => b.name.toLowerCase() === rel.targetName.toLowerCase() || b.name.includes(rel.targetName));
        if (!target) continue;
        renderChatBox(thread, `后台正与「${target.name}」静默协同…`);
        const targetReply = await relayBotToBotMessage(bot, target, rel.message);
        thread.messages.push({ role: 'handoff', targetId: target.id, targetName: target.name, summary: rel.message, at: Date.now() });
        relayNotes.push(`[${target.name} 回复]: ${targetReply}`);
      }
      if (relayNotes.length) {
        renderChatBox(thread, '已收到后台协作结果，正在汇总…');
        const synth = await aiComplete([
          ...(bot.rules ? [{ role: 'system', content: bot.rules }] : []),
          ...textCtxMsgs,
          { role: 'user', content: `以下为其他 Bot 在后台静默协作返回的结果（不要输出 MSG_BOT 标签），请直接整理成清晰结果回复用户：\n${relayNotes.join('\n')}` }
        ], botCfg);
        ans = String(synth || relayParsed.text || relayNotes.join('\n'));
      } else {
        ans = relayParsed.text || ans;
      }
    }
    const parsed = parseBotCardDirectives(String(ans || '未收到回复'));
    if (parsed.text) {
      thread.messages.push({ role: 'assistant', content: parsed.text, ...(savedTrace ? { trace: savedTrace } : {}), at: Date.now() });
    }
    const wantNewsPush = parsed.cards.some(c => c.kind === 'news_ref');
    const phoneUseRefs = parsed.cards.filter(c => c.kind === 'phone_use_ref' && c.goal);
    const computerUseRefs = parsed.cards.filter(c => c.kind === 'computer_use_ref' && c.goal);
    const taskRefs = parsed.cards.filter(c => c.kind === 'task_ref' && c.goal);
    const resolvedCards = await resolveBotCardRefs(parsed.cards.filter(c => !['news_ref', 'phone_use_ref', 'computer_use_ref', 'task_ref'].includes(c.kind)));
    if (!resolvedCards.length && !atts.length && isBotReadingRequest(q)) {
      const { cards } = await findMatchingReadingCards(q);
      resolvedCards.push(...cards);
    }
    for (const c of resolvedCards) {
      thread.messages.push({ role: 'card', card: c, at: Date.now() });
    }
    if (wantNewsPush) {
      await deliverNewsPushInChat(bot.id, { openChat: false });
    }
    for (const pu of phoneUseRefs) {
      await executePhoneUseGoal(pu.goal, { bot, botCfg, signal: activeSignal });
    }
    for (const cu of computerUseRefs) {
      await command.run(`Computer Use ${cu.goal}`);
    }
    for (const tr of taskRefs.slice(0, 1)) {
      startDeviceTaskForBot(bot, tr.goal);
    }
    if (cloudSteps.length && !parsed.cards.length) {
      const topSrc = cloudSources[0] || null;
      const allText = `${parsed.text}\n${cloudSteps.map(s => `${s.arg} ${s.preview}`).join('\n')}`;
      const fallbackUrl = allText.match(/https?:\/\/[^\s<>"')]+/)?.[0] || '';
      const bestUrl = topSrc?.url || fallbackUrl;
      const srcNote = cloudSources.length > 1
        ? `已核验 ${cloudSources.length} 个公开来源：${cloudSources.slice(0, 3).map(s => s.title).join(' · ')}`
        : cloudSteps.map(s => `${s.tool}: ${s.arg}`).join('；');
      thread.messages.push({
        role: 'card',
        card: {
          id: `card-${uid()}`,
          kind: 'result',
          icon: 'cloud',
          provider: '云端 Agent',
          status: 'Done',
          statusTone: 'ok',
          title: topSrc?.title || q.slice(0, 36),
          meta: bestUrl || cloudSteps.map(s => s.tool).join(' · '),
          badge: `${cloudSteps.length} 步工具`,
          detail: srcNote.slice(0, 160),
          url: bestUrl,
          secondaryLabel: bestUrl ? '复制链接' : '',
          primaryLabel: bestUrl ? '打开链接' : ''
        },
        at: Date.now()
      });
    }
    if (selfCtx && selfDrive.getGeneration() === turnGen) {
      selfDrive.recordRoundResult(bot.id, parsed.text || ans);
    }
    const nextSelfDispatch = (pendingSelfCheck && !pendingSelfCheck.session.aborted && selfDrive.getGeneration() === turnGen)
      ? pendingSelfCheck
      : null;
    if (!nextSelfDispatch && selfCtx && !selfCtx.session.aborted && selfDrive.getGeneration() === turnGen) {
      selfDrive.finish('done');
      haptic('success');
      thread.messages.push({
        role: 'self_status',
        content: `已完成并自动停止（共执行 ${selfCtx.round} 轮自主指令）`,
        at: Date.now()
      });
    }
    thread.updatedAt = Date.now();
    saveTaskThreads();
    renderChatBox(thread);
    setChatAvatarState(bot.id, 'brief_success', 1500);
    if (nextSelfDispatch) {
      setTimeout(() => {
        if (nextSelfDispatch.session.aborted || selfDrive.getGeneration() !== turnGen) return;
        animateAndDispatchSelfMessage({
          bot,
          dispatch: nextSelfDispatch.dispatch,
          session: nextSelfDispatch.session
        });
      }, 60);
    }
  } catch (err) {
    const draftIdx = thread.messages.indexOf(liveDraft);
    if (draftIdx >= 0) thread.messages.splice(draftIdx, 1);
    if (err?.name === 'AbortError' || selfCtx?.session?.aborted) {
      setChatAvatarState(bot.id, 'idle');
      saveTaskThreads();
      renderChatBox(thread);
      return;
    }
    if (selfCtx && !selfCtx.session.aborted) {
      selfDrive.finish('error');
    }
    setChatAvatarState(bot.id, 'subtle_concern', 2600);
    const errMsg = String(err?.message || '');
    const isAuthIssue = !!err?.isAuthError || /NO_KEY|AUTH_EXPIRED|ACCOUNT_REMOVED|401|403|未连接|已过期|授权失败/i.test(errMsg);
    thread.messages.push({
      role: 'assistant',
      content: isAuthIssue
        ? t('bot.ai.callFailed', { model: botCfg?.model || '', err: errMsg })
        : `当前网络波动，暂时未能连上 ${botCfg?.model || '模型服务'}（已自动重试）。点下方即可立即重发。`,
      ...(isAuthIssue ? { needKey: true } : { retryText: q }),
      at: Date.now()
    });
    saveTaskThreads();
    renderChatBox(thread);
  } finally {
    clearInterval(elapsedTimer);
    liveDraft.streaming = false;
    $('#zone-chat-modal')?.classList.remove('thinking');
    renderBotRoster();
  }
}

function renderTaskThreadUI() {}

function showAgentLiveCard({ title, body, onOpen = null, pinSpec = null, threadId = null }) {
  const card = $('#zone-live-card');
  if (!card) return;
  card.replaceChildren();
  const head = document.createElement('div');
  head.className = 'agent-live-head';
  const t = document.createElement('span');
  t.className = 'agent-live-title';
  t.textContent = title || getActiveBot()?.name || 'Zbot';
  head.appendChild(t);
  card.appendChild(head);

  const p = document.createElement('p');
  p.className = 'agent-live-body';
  p.textContent = body || '';
  card.appendChild(p);

  const acts = document.createElement('div');
  acts.className = 'agent-live-acts';
  if (typeof onOpen === 'function') {
    const bOpen = document.createElement('button');
    bOpen.type = 'button';
    bOpen.className = 'agent-live-pill accent';
    bOpen.textContent = '全屏打开';
    bOpen.onclick = () => onOpen();
    acts.appendChild(bOpen);
  }
  if (pinSpec) {
    const bPin = document.createElement('button');
    bPin.type = 'button';
    bPin.className = 'agent-live-pill';
    bPin.textContent = '放到桌面';
    bPin.onclick = async () => { const r = await pinToDesktop(pinSpec); toast(r.message, 2800); };
    acts.appendChild(bPin);
  }
  if (threadId) {
    const bNew = document.createElement('button');
    bNew.type = 'button';
    bNew.className = 'agent-live-pill';
    bNew.textContent = '开新任务';
    bNew.onclick = () => { activeThreadId = null; card.classList.add('hidden'); renderTaskThreadUI(); $('#zone-hero-input')?.focus(); };
    acts.appendChild(bNew);

    const bArch = document.createElement('button');
    bArch.type = 'button';
    bArch.className = 'agent-live-pill';
    bArch.textContent = '归档';
    bArch.onclick = () => {
      taskThreads = taskThreads.filter(x => x.id !== threadId);
      if (activeThreadId === threadId) activeThreadId = null;
      saveTaskThreads();
      card.classList.add('hidden');
      renderTaskThreadUI();
    };
    acts.appendChild(bArch);
  }
  const bClose = document.createElement('button');
  bClose.type = 'button';
  bClose.className = 'agent-live-pill';
  bClose.textContent = '收起';
  bClose.onclick = () => card.classList.add('hidden');
  acts.appendChild(bClose);
  card.appendChild(acts);
  card.classList.remove('hidden');
}

function syncPluginStates() {
  const readerOn = isPluginEnabled('reading-cosmos');
  document.documentElement.classList.toggle('plugin-reader-off', !readerOn);
  if (!$('#zone-chat-modal')?.classList.contains('hidden')) {
    if (activeGroupId) {
      const grp = listGroups().find(g => g.id === activeGroupId);
      if (grp) renderGroupMentionBar(grp);
    } else {
      const activeBot = getActiveBot();
      const th = taskThreads.find(t => t.id === activeThreadId) || (activeBot ? taskThreads.find(t => t.botId === activeBot.id && !t.groupId) : null);
      if (th) renderChatBox(th);
      else if (activeBot) renderBotMountedBar(activeBot);
    }
  }
  if (!readerOn) {
    $('#zone-agent-hub')?.classList.remove('compact');
    if ($('#reader')?.classList.contains('active')) closeBook();
    if (document.documentElement.classList.contains('in-bot-reader')) {
      exitBotReaderWorkspace({ returnToBot: false });
    } else if (currentPane() !== 'shelf') {
      showPane('shelf', { instant: true });
    }
  } else {
    renderLibrary();
  }
}

function openBotConversation(bot, { fresh = false, created = false } = {}) {
  if (!bot) return;
  activeGroupId = null;
  setActiveBot(bot.id);
  if (created) newlyBornBotId = bot.id;
  let thread = !fresh ? taskThreads.find(t => t.botId === bot.id && !t.groupId) : null;
  if (!thread) {
    thread = {
      id: `th-${Date.now().toString(36)}`,
      title: bot.name,
      botId: bot.id,
      messages: [],
      updatedAt: Date.now()
    };
    taskThreads.unshift(thread);
    saveTaskThreads();
  }
  activeThreadId = thread.id;
  renderAgentHub();
  renderChatBox(thread);
}

function openGroupConversation(group) {
  if (!group) return;
  activeGroupId = group.id;
  let thread = taskThreads.find(t => t.groupId === group.id);
  if (!thread) {
    thread = {
      id: `th-${group.id}`,
      title: group.name,
      groupId: group.id,
      messages: [],
      updatedAt: Date.now()
    };
    taskThreads.unshift(thread);
    saveTaskThreads();
  }
  activeThreadId = thread.id;
  renderAgentHub();
  renderChatBox(thread);
}

function formatShortTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  const diffDays = Math.floor((now - d) / 86400000);
  if (diffDays <= 1) return '昨天';
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function renderBotRoster() {
  const roster = $('#zone-bot-roster');
  if (!roster) return;
  const bots = listBots();
  const groups = listGroups();
  const primary = getPrimaryBot();
  const q = ($('#zone-bot-search')?.value || '').trim().toLowerCase();

  const entries = [];
  for (const g of groups) {
    const th = taskThreads.find(t => t.groupId === g.id);
    const membersText = (g.memberIds || []).map(id => bots.find(b => b.id === id)?.name || '').join(' ');
    const msgsText = (th?.messages || []).filter(m => !m.internal).map(m => m.content || '').join(' ').toLowerCase();
    if (!q || (g.name || '').toLowerCase().includes(q) || membersText.toLowerCase().includes(q) || msgsText.includes(q)) {
      entries.push({ kind: 'group', group: g, th, updatedAt: th?.updatedAt || g.createdAt || 0 });
    }
  }
  const botCandidates = (q || isDesktopAppMode()) ? bots : bots.filter(b => b.id !== primary?.id);
  for (const b of botCandidates) {
    const th = taskThreads.find(t => t.botId === b.id && !t.groupId);
    const msgsText = (th?.messages || []).filter(m => !m.internal).map(m => m.content || '').join(' ').toLowerCase();
    if (!q || (b.name || '').toLowerCase().includes(q) || (b.rules || '').toLowerCase().includes(q) || msgsText.includes(q)) {
      entries.push({ kind: 'bot', bot: b, th, updatedAt: th?.updatedAt || 0 });
    }
  }
  entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  roster.replaceChildren();
  if (!entries.length) { roster.classList.add('hidden'); return; }
  roster.classList.remove('hidden');

  for (const entry of entries) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'roster-item';
    const av = document.createElement('div');
    av.className = 'roster-av';
    const txt = document.createElement('div');
    txt.className = 'roster-txt';
    const top = document.createElement('div');
    top.className = 'roster-top';
    const nameEl = document.createElement('strong');
    const timeEl = document.createElement('span');
    timeEl.className = 'roster-time';
    timeEl.textContent = formatShortTime(entry.th?.updatedAt || entry.updatedAt);
    top.append(nameEl, timeEl);

    const subEl = document.createElement('span');
    const visibleMsgs = (entry.th?.messages || []).filter(m => m.role !== 'divider' && !m.internal);
    const lastEntry = visibleMsgs[visibleMsgs.length - 1];

    if (entry.kind === 'group') {
      const g = entry.group;
      if (activeGroupId === g.id && !$('#zone-chat-modal')?.classList.contains('hidden')) item.classList.add('is-selected');
      av.innerHTML = renderGroupAvatarHtml(g.memberIds);
      nameEl.textContent = g.name;
      const lastTxt = lastEntry?.role === 'card'
        ? `[${lastEntry.card?.status || '卡片'}] ${lastEntry.card?.title || ''}`
        : lastEntry?.content
          ? `${lastEntry.botName ? `${lastEntry.botName}: ` : ''}${String(lastEntry.content).replace(/<think>[\s\S]*?<\/think>\s*/, '')}`
          : `群聊 · ${(g.memberIds || []).length} 个 Bot`;
      subEl.textContent = lastTxt.slice(0, 42);
      item.onclick = () => openGroupConversation(g);
    } else {
      const b = entry.bot;
      if (!activeGroupId && getActiveBot()?.id === b.id && !$('#zone-chat-modal')?.classList.contains('hidden')) item.classList.add('is-selected');
      av.innerHTML = renderBotSvg(b.shape, b.accent, b.id);
      if (newlyBornBotId && newlyBornBotId === b.id) item.classList.add('bot-born');
      nameEl.textContent = b.name;
      let preview = '';
      if (entry.th?.lastHandoff && (!lastEntry?.at || entry.th.lastHandoff.at >= lastEntry.at)) {
        preview = `➤ 已发消息给 ${entry.th.lastHandoff.to}: ${entry.th.lastHandoff.text}`;
      } else if (lastEntry?.role === 'handoff') {
        preview = `➤ 已发消息给 ${lastEntry.targetName}: ${lastEntry.summary || ''}`;
      } else if (lastEntry?.role === 'card') {
        preview = `[${lastEntry.card?.status || '卡片'}] ${lastEntry.card?.title || ''}`;
      } else if (lastEntry?.content) {
        preview = String(lastEntry.content).replace(/<think>[\s\S]*?<\/think>\s*/, '');
      }
      subEl.textContent = preview ? preview.slice(0, 42) : (b.rules ? b.rules.slice(0, 32) : '轻触进入对话');
      item.onclick = () => openBotConversation(b);
    }
    txt.append(top, subEl);
    item.append(av, txt);
    roster.appendChild(item);
  }
}

let _profileCloseTimer = null;
function closeProfileSheet(immediate = false) {
  const mask = document.getElementById('zone-profile-mask');
  if (!mask || mask.classList.contains('hidden')) return false;
  clearTimeout(_profileCloseTimer);
  if (immediate) {
    mask.classList.remove('closing');
    mask.classList.add('hidden');
    return true;
  }
  mask.classList.add('closing');
  _profileCloseTimer = setTimeout(() => {
    mask.classList.remove('closing');
    mask.classList.add('hidden');
  }, 190);
  return true;
}

function formatTokens(n) {
  const v = Number(n || 0);
  if (v >= 1000000) return (v / 1000000).toFixed(2) + 'M';
  if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
  return String(v);
}

function openProfileSheet() {
  let mask = document.getElementById('zone-profile-mask');
  if (!mask) {
    mask = document.createElement('div');
    mask.id = 'zone-profile-mask';
    mask.className = 'profile-drawer-mask hidden';
    document.body.appendChild(mask);
  } else {
    mask.className = 'profile-drawer-mask hidden';
  }
  clearTimeout(_profileCloseTimer);
  let subView = 'main';
  let phoneUseSt = null;
  const escHtml = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  mask.innerHTML = `<div class="profile-drawer" role="dialog" aria-label="我的 Zbot"></div>`;
  const drawer = mask.querySelector('.profile-drawer');
  mask.onclick = e => { if (e.target === mask) closeProfileSheet(); };

  {
    let sx = 0, sy = 0, tracking = false;
    drawer.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });
    drawer.addEventListener('touchmove', e => {
      if (!tracking || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - sx;
      const dy = Math.abs(e.touches[0].clientY - sy);
      if (dy > 36 && Math.abs(dx) < dy) { tracking = false; return; }
      if (dx < -10) {
        drawer.style.transition = 'none';
        drawer.style.transform = `translate3d(${dx}px,0,0)`;
      }
    }, { passive: true });
    drawer.addEventListener('touchend', e => {
      if (!tracking) return;
      tracking = false;
      const dx = (e.changedTouches[0]?.clientX || sx) - sx;
      drawer.style.transition = '';
      drawer.style.transform = '';
      if (dx < -72) closeProfileSheet();
    }, { passive: true });
  }

  const draw = (animateSub = false) => {
    const subCls = animateSub ? 'profile-drawer-sub' : '';
    if (subView === 'appearance') {
      const curApp = appearancePref();
      const curAcc = accentPref();
      drawer.setAttribute('aria-label', '外观');
      drawer.innerHTML = `
        <div class="${subCls}">
          <div class="bots-head">
            <div style="display:flex;align-items:center;gap:8px">
              <button type="button" class="cb-close-btn" data-p-act="back-main" aria-label="返回">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
              </button>
              <h3>外观</h3>
            </div>
          </div>
          <div class="app-grid-cards-3" role="radiogroup" aria-label="深浅模式">
            <button type="button" class="app-theme-tile ${curApp === 'system' ? 'on' : ''}" data-set-app="system" role="radio" aria-checked="${curApp === 'system'}">
              <div class="app-theme-box"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/></svg></div>
              <span class="app-theme-lbl">跟随系统</span>
            </button>
            <button type="button" class="app-theme-tile ${curApp === 'light' ? 'on' : ''}" data-set-app="light" role="radio" aria-checked="${curApp === 'light'}">
              <div class="app-theme-box"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2.8v2.2M12 19v2.2M4.8 4.8l1.6 1.6M17.6 17.6l1.6 1.6M2.8 12H5M19 12h2.2M4.8 19.2l1.6-1.6M17.6 6.4l1.6-1.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></div>
              <span class="app-theme-lbl">浅色</span>
            </button>
            <button type="button" class="app-theme-tile ${curApp === 'dark' ? 'on' : ''}" data-set-app="dark" role="radio" aria-checked="${curApp === 'dark'}">
              <div class="app-theme-box"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.4 6.4 0 0 0 10.5 10.5z" fill="currentColor"/></svg></div>
              <span class="app-theme-lbl">深色</span>
            </button>
          </div>
          <div class="app-grid-cards-2" role="radiogroup" aria-label="界面强调色">
            <button type="button" class="app-theme-tile ${curAcc === 'black' ? 'on' : ''}" data-set-acc="black" role="radio" aria-checked="${curAcc === 'black'}">
              <div class="app-theme-box"><i class="app-swatch-black"></i></div>
              <span class="app-theme-lbl">黑色</span>
            </button>
            <button type="button" class="app-theme-tile ${curAcc === 'bot' ? 'on' : ''}" data-set-acc="bot" role="radio" aria-checked="${curAcc === 'bot'}">
              <div class="app-theme-box"><i class="app-swatch-wheel"></i></div>
              <span class="app-theme-lbl">Bot颜色</span>
            </button>
          </div>
        </div>`;
      drawer.querySelector('[data-p-act="back-main"]').onclick = () => { subView = 'main'; draw(false); };
      drawer.querySelectorAll('[data-set-app]').forEach(b => {
        b.onclick = () => { setAppearancePref(b.dataset.setApp); draw(false); };
      });
      drawer.querySelectorAll('[data-set-acc]').forEach(b => {
        b.onclick = () => { setAccentPref(b.dataset.setAcc, getActiveBot()?.accent || ''); draw(false); };
      });
      return;
    }
    if (subView === 'language') {
      const curLang = getLang();
      drawer.setAttribute('aria-label', t('profile.language'));
      drawer.innerHTML = `
        <div class="${subCls}">
          <div class="bots-head">
            <div style="display:flex;align-items:center;gap:8px">
              <button type="button" class="cb-close-btn" data-p-act="back-main" aria-label="返回">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
              </button>
              <h3>${escHtml(t('profile.language'))}</h3>
            </div>
          </div>
          <div class="prof-group">
            ${SUPPORTED_LANGS.map(l => `
              <button type="button" class="prof-row" data-set-lang="${l.id}">
                <div class="prof-row-main">
                  <strong>${escHtml(l.label)}</strong>
                  <span>${escHtml(l.nativeSub)}</span>
                </div>
                <span class="prof-row-val">${curLang === l.id ? '✓' : ''}</span>
              </button>
            `).join('')}
          </div>
        </div>`;
      drawer.querySelector('[data-p-act="back-main"]').onclick = () => { subView = 'main'; draw(false); };
      drawer.querySelectorAll('[data-set-lang]').forEach(b => {
        b.onclick = () => {
          setLang(b.dataset.setLang);
          haptic('success');
          renderAgentHub();
          toast(t('profile.langSaved'), 2000);
          draw(false);
        };
      });
      return;
    }

    const readyAccts = listAccounts().filter(a => a.status === 'ready');
    const defBind = getDefaultBinding();
    const firstAcct = readyAccts[0] || null;
    const acctName = firstAcct ? (firstAcct.email || firstAcct.label || 'AI 服务') : t('profile.ai');
    const cleanDefModel = String(defBind?.model || '').replace(/^[a-z0-9_-]+:/i, '');
    const acctSub = readyAccts.length
      ? `${readyAccts.length} 个订阅 · ${cleanDefModel || '已就绪'}`
      : t('profile.aiUnset');
    const monogram = firstAcct ? Array.from(String(acctName))[0].toUpperCase() : 'Z';
    const appMap = { system: t('profile.themeSystem'), light: t('profile.themeLight'), dark: t('profile.themeDark') };
    const curLangLabel = SUPPORTED_LANGS.find(l => l.id === getLang())?.label || '简体中文';
    const memCount = listMemories().length;

    drawer.setAttribute('aria-label', '我的 Z-Bot');
    drawer.innerHTML = `
      <div class="bots-head">
        <div>
          <h3>我的 Z-Bot</h3>
          <p class="prof-ver">Z-Bot 5.4.2</p>
        </div>
        <button type="button" class="bots-close" data-p-act="close">完成</button>
      </div>
      <div class="prof-group" id="prof-account-card">
        <button type="button" class="prof-acct-row" data-p-act="ai-cfg">
          <div class="prof-acct-av ${readyAccts.length ? 'signed' : ''}">${escHtml(monogram)}</div>
          <div class="prof-row-main">
            <strong>${escHtml(acctName)}</strong>
            <span>${escHtml(acctSub)}</span>
          </div>
          <span class="prof-row-val">${escHtml(t('profile.aiSwitch'))}</span>
        </button>
      </div>
      <div class="prof-group">
        <button type="button" class="prof-row" data-p-act="import-mem">
          <div class="prof-row-main">
            <strong>${escHtml(t('profile.kb'))}</strong>
            <span>${escHtml(t('profile.kbSub'))}</span>
          </div>
          <span class="prof-row-val">${memCount ? `${memCount} ›` : escHtml(t('profile.enter'))}</span>
        </button>
        <button type="button" class="prof-row" data-p-act="automations">
          <div class="prof-row-main">
            <strong>${escHtml(t('profile.auto'))}</strong>
            <span>${escHtml(t('profile.autoSub'))}</span>
          </div>
          <span class="prof-row-val">›</span>
        </button>
      </div>
      <div class="prof-group">
        <button type="button" class="prof-row" data-p-act="appearance">
          <div class="prof-row-main">
            <strong>${escHtml(t('profile.appearance'))}</strong>
            <span>${escHtml(t('profile.appearanceSub'))}</span>
          </div>
          <span class="prof-row-val">${escHtml(appMap[appearancePref()] || t('profile.themeSystem'))} ›</span>
        </button>
        <button type="button" class="prof-row" data-p-act="language">
          <div class="prof-row-main">
            <strong>${escHtml(t('profile.language'))}</strong>
            <span>${escHtml(t('profile.languageSub'))}</span>
          </div>
          <span class="prof-row-val">${escHtml(curLangLabel)} ›</span>
        </button>
        ${phoneUseSt?.available ? `
        <button type="button" class="prof-row" data-p-act="phone-use-perm">
          <div class="prof-row-main">
            <strong>手机跨应用无障碍</strong>
            <span>${phoneUseSt.enabled ? '跨应用操控已开启' : (phoneUseSt.systemEnabled ? '服务休眠 · 点此唤醒' : '开启后可跨应用操控手机')}</span>
          </div>
          <span class="prof-row-val">${phoneUseSt.enabled ? '已就绪' : '去开启 ›'}</span>
        </button>` : ''}
      </div>`;
    drawer.querySelector('[data-p-act="close"]').onclick = () => closeProfileSheet();
    drawer.querySelector('[data-p-act="ai-cfg"]').onclick = () => {
      closeProfileSheet(true);
      openAccountsSheet({
        onClose: () => renderAgentHub(),
        onCreateWithModel: ai => openBotsFromHub({ startNew: true, initialAi: ai })
      });
    };
    drawer.querySelector('[data-p-act="automations"]').onclick = () => { closeProfileSheet(true); openBotsFromHub({ initialTab: 'automations' }); };
    drawer.querySelector('[data-p-act="import-mem"]').onclick = () => { closeProfileSheet(true); openZoneMemorySheet('global'); };
    drawer.querySelector('[data-p-act="appearance"]').onclick = () => { subView = 'appearance'; draw(true); };
    drawer.querySelector('[data-p-act="language"]').onclick = () => { subView = 'language'; draw(true); };
    const puPermBtn = drawer.querySelector('[data-p-act="phone-use-perm"]');
    if (puPermBtn) {
      puPermBtn.onclick = () => { openPhoneUseSettings(); };
    }
  };
  draw(false);
  mask.classList.remove('closing', 'hidden');
  getPhoneUseStatus().then(st => {
    if (st?.available && !mask.classList.contains('hidden') && subView === 'main') {
      phoneUseSt = st;
      draw(false);
    }
  }).catch(() => {});
}

function renderAgentHub() {
  syncPluginStates();
  const primary = getPrimaryBot();
  if (accentPref() === 'bot' && getActiveBot()?.accent) {
    setAccentPref('bot', getActiveBot().accent);
  }
  const heroCard = $('#zone-hero-card');
  const emptyEl = $('#zone-empty-bots');
  const glyphEl = $('#zone-hero-glyph');
  const nameEl = $('#zone-hero-name');
  if (primary) {
    heroCard?.classList.remove('hidden');
    emptyEl?.classList.add('hidden');
    if (glyphEl) glyphEl.innerHTML = renderBotSvg(primary.shape, primary.accent, primary.id);
  } else {
    heroCard?.classList.add('hidden');
    emptyEl?.classList.remove('hidden');
    if (glyphEl) glyphEl.replaceChildren();
    const clusterEl = $('#zone-empty-cluster');
    if (clusterEl && !clusterEl.childElementCount) {
      const presets = [
        { shape: 'cobalt-pebble', accent: '#007AFF', seed: 'emp-1' },
        { shape: 'terra-cloud',   accent: '#FF8A00', seed: 'emp-2' },
        { shape: 'moss',          accent: '#28C866', seed: 'emp-3' },
        { shape: 'fox',           accent: '#EC4899', seed: 'emp-4' },
        { shape: 'sprite',        accent: '#7C5CFF', seed: 'emp-5' }
      ];
      clusterEl.innerHTML = presets.map((p, idx) =>
        `<span class="empty-plush-item ep-${idx}">${renderBotSvg(p.shape, p.accent, p.seed, { styleMode: 'plush' })}</span>`
      ).join('');
    }
  }
  if (nameEl) {
    nameEl.textContent = '';
    nameEl.classList.add('hidden');
  }
  renderBotRoster();

  const strip = $('#zone-microapp-strip');
  if (strip) {
    const apps = listMicroApps();
    strip.replaceChildren();
    strip.classList.toggle('hidden', !apps.length);
    for (const app of apps.slice(0, 6)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'agent-app-chip';
      const dot = document.createElement('span');
      dot.className = 'agent-app-dot';
      chip.append(dot, document.createTextNode(app.title));
      chip.onclick = () => openMicroApp(app.id);
      strip.appendChild(chip);
    }
  }
}

async function launchPluginById(id, bot = getActiveBot()) {
  if (id === 'phone-use') { command.run('Phone Use'); return; }
  const pl = listPlugins().find(p => p.id === id);
  if (id !== 'computer-use' && id !== 'reading-cosmos' && id !== 'news-brief') {
    const opened = await openPluginBundle(id, pl?.name || '');
    if (opened) return;
  }
  const targetBot = bot || getActiveBot();
  if (!targetBot) { toast(t('hub.needBot'), 2400, null, '', { isError: true }); return; }
  if (id === 'computer-use') {
    const curUrl = (() => { try { return localStorage.getItem('zone-cu-bridge') || ''; } catch { return ''; } })();
    openBotConversation(targetBot);
    const inp = $('#zone-chat-input');
    if (inp) {
      inp.value = curUrl ? `Computer Use ` : `Connect computer `;
      inp.focus();
      updateSendBtnState();
    }
    return;
  }
  if (id === 'reading-cosmos') {
    openBotConversation(targetBot);
    openBotReaderSheet(targetBot);
    return;
  }
  if (id === 'news-brief') {
    deliverNewsPushInChat(targetBot.id);
    return;
  }
}
async function deliverNewsPushInChat(botId = '', { openChat = true, skipNetwork = false } = {}) {
  $('#zone-live-card')?.classList.add('hidden');
  const targetBot = listBots().find(b => b.id === botId) || getActiveBot() || getPrimaryBot();
  if (!targetBot) { toast(t('hub.needBot'), 2400, null, '', { isError: true }); return null; }
  if (openChat) openBotConversation(targetBot);
  if (aiConfigured() && !skipNetwork) {
    await chatWithActiveBot('请帮我检索并简明整理今天全球 AI 与科技领域的 5 条重点动态。');
    return null;
  }
  const card = postChatCard(targetBot.id, {
    kind: 'news',
    icon: 'cloud',
    provider: '新闻推送',
    status: aiConfigured() ? '就绪' : '待连接订阅',
    statusTone: aiConfigured() ? 'ok' : '',
    title: '对话内新闻推送已就绪',
    detail: '连接你的 ChatGPT 订阅或电脑端服务后，Bot 将按设定周期直接在当前对话内实时推送并深入解读。',
    primaryLabel: aiConfigured() ? '立即深入解读' : '连接订阅服务'
  });
  const { thread } = getOrCreateBotThread(targetBot.id);
  thread.updatedAt = Date.now();
  saveTaskThreads();
  renderChatBox(thread);
  renderBotRoster();
  return card;
}
async function runAutomationItem(auto, opts = {}) {
  $('#zone-live-card')?.classList.add('hidden');
  if (opts?.disabled) return;
  if (auto?.builtinAction === 'news') {
    await deliverNewsPushInChat(getActiveBot()?.id || getPrimaryBot()?.id, { openChat: true, skipNetwork: !!opts?.skipNetwork });
    return;
  }
  if (auto?.prompt) {
    const targetBot = getActiveBot() || getPrimaryBot();
    openBotConversation(targetBot);
    await chatWithActiveBot(auto.prompt);
  }
}
const openImportPackFromHub = (opts = {}) => openBotImportSheet({
  ...opts,
  onConnectAi: done => openAccountsSheet({ onClose: done }),
  onDone: res => {
    renderAgentHub();
    triggerCloudSyncSoon();
    if (res?.bots?.length === 1) {
      openBotConversation(res.bots[0], { created: true });
    }
  }
});
const openBotsFromHub = (opts = {}) => {
  $('#toast')?.classList.add('hidden');
  return openBotStudio({
    onConnectAi: done => openAccountsSheet({ onClose: done }),
    onSelect: (bot, meta) => { $('#toast')?.classList.add('hidden'); openBotConversation(bot, { created: !!meta?.created }); triggerCloudSyncSoon(); },
    onSelectGroup: grp => { $('#toast')?.classList.add('hidden'); openGroupConversation(grp); triggerCloudSyncSoon(); },
    onStatus: msg => { renderAgentHub(); if (!$('#zone-chat-modal')?.classList.contains('hidden')) renderChatBox(taskThreads.find(t => t.id === activeThreadId)); if (msg) toast(msg, 2400); triggerCloudSyncSoon(); },
    onLaunchPlugin: launchPluginById,
    onRunAutomation: runAutomationItem,
    onInspectPlugin: inspectExternalPluginRemote,
    onImportPack: packOpts => openImportPackFromHub(packOpts),
    ...opts
  });
};
window.__zbEditBot = id => openBotsFromHub({ editBotId: id });
const openConnectAppsFromHub = () => openConnectAppsView({
  cloudApi: getCloudApi(),
  onInspectPlugin: inspectExternalPluginRemote,
  onOpenPlugin: (pid, targetBot) => { closeConnectAppsView(); launchPluginById(pid, targetBot || getPrimaryBot()); },
  onChanged: () => { renderAgentHub(); if (!$('#zone-chat-modal')?.classList.contains('hidden')) renderChatBox(taskThreads.find(t => t.id === activeThreadId)); triggerCloudSyncSoon(); },
  onToast: (msg, ms) => toast(msg, ms)
});
$('#zone-hero-card')?.addEventListener('click', () => { const b = getPrimaryBot(); if (b) openBotConversation(b); });
$('#btn-hub-profile')?.addEventListener('click', () => openProfileSheet());
$('#btn-hub-newbot')?.addEventListener('click', () => openBotsFromHub({ startNew: true }));
$('#btn-hub-plugins')?.addEventListener('click', () => openConnectAppsFromHub());
$('#zone-bot-search')?.addEventListener('input', () => renderBotRoster());
$('#btn-chat-back')?.addEventListener('click', () => closeBotChat());
$('#btn-chat-botmeta')?.addEventListener('click', () => {
  if (activeGroupId) openBotsFromHub({ editGroupId: activeGroupId });
  else openBotProfilePage(getActiveBot());
});
$('#btn-chat-more')?.addEventListener('click', e => {
  e.stopPropagation();
  $('#zone-chat-more-menu')?.classList.toggle('hidden');
});
document.addEventListener('click', e => {
  const menu = $('#zone-chat-more-menu');
  if (menu && !menu.classList.contains('hidden') && !e.target.closest('#zone-chat-more-menu, #btn-chat-more')) {
    menu.classList.add('hidden');
  }
});
$('#zone-chat-more-menu')?.addEventListener('click', async e => {
  const btn = e.target.closest('[data-cm-act]');
  if (!btn) return;
  const act = btn.dataset.cmAct;
  closeChatMoreMenu();
  if (act === 'profile') {
    if (activeGroupId) openBotsFromHub({ editGroupId: activeGroupId });
    else openBotProfilePage(getActiveBot());
  } else if (act === 'find') {
    $('#zone-chat-find')?.classList.remove('hidden');
    $('#zone-chat-find-inp')?.focus();
  } else if (act === 'share') {
    const bot = getActiveBot();
    if (!bot) return;
    const tpl = JSON.stringify({ name: bot.name, shape: bot.shape, accent: bot.accent, rules: bot.rules || '', plugins: getBotPlugins(bot.id) }, null, 2);
    await copyText(tpl);
    toast(`已复制「${bot.name}」模板配置`);
  } else if (act === 'clear') {
    const activeId = getActiveBot()?.id || '';
    const th = activeGroupId
      ? taskThreads.find(t => t.groupId === activeGroupId)
      : (activeId ? taskThreads.find(t => t.botId === activeId && !t.groupId) : null);
    if (th) {
      th.messages = [];
      th.lastHandoff = null;
      th.updatedAt = Date.now();
      saveTaskThreads();
      renderChatBox(th);
      renderBotRoster();
      toast('已清空当前对话');
    }
  }
});
$('#zone-chat-find-inp')?.addEventListener('input', e => {
  chatFindQuery = e.target.value || '';
  const th = taskThreads.find(t => t.id === activeThreadId);
  if (th) renderChatBox(th);
});
$('#zone-chat-find-close')?.addEventListener('click', () => closeChatFindBar());
$('#btn-chat-plugins')?.addEventListener('click', () => openChatAttachSheet());
const handlePickedImages = async fileList => {
  const files = [...(fileList || [])].slice(0, 4);
  for (const f of files) {
    try {
      const att = await compressImageFile(f);
      pendingAttachments.push(att);
    } catch { toast(`无法读取图片 ${f.name || ''}`); }
  }
  renderPendingAttachments();
};
$('#chat-pick-photo')?.addEventListener('change', e => handlePickedImages(e.target.files));
$('#chat-pick-camera')?.addEventListener('change', e => handlePickedImages(e.target.files));
$('#chat-pick-video')?.addEventListener('change', async e => {
  const f = e.target.files?.[0];
  if (!f) return;
  toast('正在提取视频关键帧…', 2000);
  const att = await extractVideoKeyframes(f);
  pendingAttachments.push(att);
  renderPendingAttachments();
});
$('#chat-pick-file')?.addEventListener('change', async e => {
  const files = [...(e.target.files || [])].slice(0, 3);
  for (const f of files) {
    try {
      const text = await extractDocFileText(f);
      pendingAttachments.push({ kind: 'file', name: f.name || '文档', text: text.slice(0, 14000), chars: text.length });
    } catch { toast(`无法读取文件 ${f.name || ''}`); }
  }
  renderPendingAttachments();
});
document.getElementById('zone-chat-mic')?.addEventListener?.('click', () => {});
$('#zone-chat-input')?.addEventListener('compositionstart', () => { isImeComposing = true; imeComposingText = '1'; updateSendBtnState(); });
$('#zone-chat-input')?.addEventListener('compositionupdate', e => { isImeComposing = true; imeComposingText = e.data || imeComposingText || '1'; updateSendBtnState(); });
$('#zone-chat-input')?.addEventListener('compositionend', () => { isImeComposing = false; imeComposingText = ''; requestAnimationFrame(updateSendBtnState); });
$('#zone-chat-input')?.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isImeComposing) {
    e.preventDefault();
    $('#zone-chat-form')?.requestSubmit?.();
  }
});
for (const ev of ['input', 'beforeinput', 'textInput', 'change', 'paste']) {
  $('#zone-chat-input')?.addEventListener(ev, e => {
    if (ev === 'beforeinput' && e?.data && isImeComposing) imeComposingText = String(e.data);
    else if (ev === 'input' && !isImeComposing) imeComposingText = '';
    updateSendBtnState();
    requestAnimationFrame(updateSendBtnState);
  });
}
let chatSendWatchTimer = null;
$('#zone-chat-input')?.addEventListener('focus', () => {
  $('#zone-chat-modal')?.classList.add('typing');
  applyAvatarStateToDom('look_at_user');
  clearInterval(chatSendWatchTimer);
  chatSendWatchTimer = setInterval(updateSendBtnState, 120);
  updateSendBtnState();
});
$('#zone-chat-input')?.addEventListener('blur', () => {
  isImeComposing = false;
  imeComposingText = '';
  $('#zone-chat-modal')?.classList.remove('typing');
  applyAvatarStateToDom('idle');
  clearInterval(chatSendWatchTimer);
  chatSendWatchTimer = null;
  updateSendBtnState();
});
$('#btn-self-drive-stop')?.addEventListener('click', () => {
  haptic('medium');
  abortActiveSelfDrive('已手动停止自主执行');
});
$('#zone-chat-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  if (selfDrive.getSession()) {
    selfDrive.stop('已发送新指令，上一轮自主执行已停止');
    stopPhoneUse().catch(() => {});
  }
  const inp = $('#zone-chat-input');
  const text = (inp?.value || '').trim();
  const atts = pendingAttachments.splice(0);
  isImeComposing = false;
  imeComposingText = '';
  renderPendingAttachments();
  if (!text && !atts.length) return;
  haptic('medium');
  if (inp) {
    inp.value = '';
    resizeChatInput(inp);
  }
  updateSendBtnState();
  if (activeGroupId) {
    await chatWithActiveGroup(text, atts);
    renderAgentHub();
    return;
  }
  const DIRECT_CHAT_CMD_OPS = new Set([
    'batchImport', 'importBooks', 'importUrl', 'phoneUse', 'phoneUseSetup',
    'computerUse', 'setComputerBridge', 'hostTask', 'deviceTask', 'deviceTaskRetry', 'openBotStudio',
    'pinShortcut', 'craftApp', 'setOpds', 'styleUi', 'resetUi'
  ]);
  const ops = !atts.length ? parseNaturalCommands(text, { reading: false, pane: currentPane() }) : [];
  const shouldRunLocalCmd = ops.length && ops[0].op !== 'askAi' && (!aiConfigured() || DIRECT_CHAT_CMD_OPS.has(ops[0].op));
  if (!aiConfigured() && !atts.length && (isBotReadingRequest(text) || /^(?:(?:帮我|给我)?(?:看|拉取|发|打开|来一条?|开启?)?(?:今日|最新)?(?:新闻推送|科技新闻|前沿动态|每日情报))$/.test(text))) {
    await chatWithActiveBot(text, atts);
  } else if (shouldRunLocalCmd) {
    await command.run(text);
  } else {
    await chatWithActiveBot(ops[0]?.question || text, atts);
  }
  renderAgentHub();
});

applyThemePlugin(getActiveThemePlugin());
renderAgentHub();
startBotLifeEngine();
try { resumeInterruptedDeviceTasks(t => deviceTaskCardUpdater(t.botId, t.cardId)); } catch {}

function stripLeakedBotMarkup(raw = '') {
  return String(raw || '')
    .replace(/<(?:think|thinking|thought)>[\s\S]*?<\/(?:think|thinking|thought)>/gi, '')
    .replace(/<\/?\s*[｜|]\s*DSML\s*[｜|][\s\S]*$/i, '')
    .replace(/<\|tool_calls_section_begin\|>[\s\S]*$/i, '')
    .replace(/<(?:function_calls|tool_call)>[\s\S]*?<\/(?:function_calls|tool_call)>/gi, '')
    .trim();
}

function compactThreadMessages(thread, maxKeep = 24) {
  if (!thread || !Array.isArray(thread.messages) || thread.messages.length <= maxKeep + 8) return false;
  const old = thread.messages.slice(0, thread.messages.length - maxKeep);
  const summaryLines = old
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && (m.content || m.text))
    .slice(-8)
    .map(m => `${m.role === 'user' ? '用户' : 'Bot'}: ${stripLeakedBotMarkup(m.content || m.text).slice(0, 80)}`);
  thread.summary = summaryLines.join('\n');
  thread.messages = thread.messages.slice(-maxKeep);
  saveTaskThreads();
  return true;
}

initDesktopWorkspace({
  getActiveGroupId: () => activeGroupId,
  getActiveThread: () => taskThreads.find(t => t.id === activeThreadId) || null,
  onBotUpdated: () => {
    renderBotRoster();
    const th = taskThreads.find(t => t.id === activeThreadId);
    if (th) renderChatBox(th);
  },
  compactActiveThread: () => {
    const th = taskThreads.find(t => t.id === activeThreadId);
    if (!th) return false;
    const ok = compactThreadMessages(th, Math.max(6, Math.floor((th.messages?.length || 0) / 2)));
    if (ok) renderChatBox(th);
    return ok;
  },
  sendQueuedMessage: async item => {
    if (!item?.text) return;
    if (item.targetType === 'group') {
      const grp = listGroups().find(g => g.id === item.targetId);
      if (grp) {
        openGroupConversation(grp);
        await chatWithActiveGroup(item.text, []);
      }
    } else {
      const target = listBots().find(b => b.id === item.targetId) || getActiveBot();
      if (target) {
        openBotConversation(target);
        await chatWithActiveBot(item.text, []);
      }
    }
    renderAgentHub();
  },
  readPluginBundleHtml: async pid => {
    const rec = await getPluginBundle(pid);
    return rec?.html || '';
  },
  openAutomations: () => openBotsFromHub({ initialTab: 'automations' }),
  openPluginsManager: () => openConnectAppsFromHub(),
  openMemory: () => openZoneMemorySheet('global'),
  openSettings: () => openProfileSheet(),
  openNewBot: opts => openBotsFromHub({ startNew: true, ...(opts || {}) }),
  openImportPack: opts => openImportPackFromHub(opts),
  openNewGroup: () => {
    if (listBots().length < 2) openBotsFromHub({ startNew: true });
    else openBotsFromHub({ startNewGroup: true });
  }
});

$('#zone-chat-input')?.addEventListener('input', e => {
  if (e.isTrusted && selfDrive.getSession()) {
    abortActiveSelfDrive('已由你接管输入，自主执行已停止');
  }
  resizeChatInput(e.target);
  const g = document.querySelector('#zone-chat-modal .bot-chat-av .bot-glyph');
  if (!g) return;
  const len = String(e.target?.value || '').length;
  const driftX = Math.min(3.6, Math.max(-3.6, ((len % 14) - 7) * 0.45));
  triggerBotGaze(g, driftX, 2.8, 1600, driftX * 0.55, 1.8, driftX * 0.85);
});
consumeLaunchDeepLink(openDeepLink);
syncToAndroidWidget();
syncEdgeDockFromNative();
if (isCloudSignedIn()) {
  syncNow({ apiBase: getCloudApi(), onApplied: reloadFromCloudSync }).catch(() => {});
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    syncEdgeDockFromNative();
    if (isCloudSignedIn()) pollSyncDelta({ apiBase: getCloudApi(), onApplied: reloadFromCloudSync }).catch(() => {});
  }
});
setInterval(() => {
  if (!document.hidden && isCloudSignedIn()) {
    pollSyncDelta({ apiBase: getCloudApi(), onApplied: reloadFromCloudSync }).catch(() => {});
  }
}, 18000);

const botOs = {
  createDurableTask,
  runDurableTaskSync,
  getDurableTask,
  listDurableTasks,
  transitionDurableTask,
  registerLocalApproval,
  decideLocalApproval,
  evaluateLocalToolPolicy,
  mapTaskStatusToAvatarState,
  probeHostGateway,
  getHostConnectionState,
  stripLeakedBotMarkup,
  compactThreadMessages,
  VERIFIED_CAPABILITIES
};

window.__app = { db, openBook, closeBook, importFiles, importBlob, importArticleUrl, handleBack, openDeepLink, openMicroApp, closeMicroApp, isMicroAppOpen, pinToDesktop, postChatCard, requestChatConfirm, openBotConversation, openGroupConversation, openBotReaderSheet, relayBotToBotMessage, buildSecondBrainContext, dockToRightEdge, undockFromRightEdge, shareReadingItem, startInlineStackRename, mergeShelfTargets, toggleStack, markNewlyImported, runAutomationItem, deliverNewsPushInChat, openProfileSheet, getCloudSession, syncNow: () => syncNow({ apiBase: getCloudApi(), onApplied: reloadFromCloudSync }), get engine() { return engine; }, renderLibrary, stacks: { list: listStacks }, runCommand: text => command.run(text), openCommand: opts => command.openBar(opts), openPeek: openBookPeek, closePeek: closeBookPeek, openAuthGate, getAuthUser, getOpdsUrl, setOpdsUrl, botOs, selfDrive, EYE_STYLES, triggerBotBlink, triggerBotGaze, isHapticsEnabled, setHapticsEnabled };

initReaderBridge({
  openBook,
  importBlob,
  importArticleUrl,
  exportOutline,
  renderLibrary,
  refreshWorkspace,
  runCommand: text => command.run(text),
  setEink: enabled => {
    settings.eink = !!enabled;
    saveSettings();
    applyBodyTheme();
    engine?.applySettings?.();
    return settings.eink;
  },
  getReadingContext: () => cur
    ? { id: cur.id, title: cur.title || '', author: cur.author || '', type: cur.type || '', progress: Number(cur.progress || 0), pane: currentPane() }
    : { pane: currentPane() }
});
