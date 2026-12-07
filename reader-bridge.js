import { aiConfigured, getHostAiAdapter, registerHostAiAdapter } from './ai.js';
import { db } from './db.js';
import { createNote, listNotes } from './knowledge.js';
import { listStacks } from './stacks.js';

export const READER_BRIDGE_PROTOCOL = 'zone-reader-bridge/1.0';

export const READER_TOOL_SCHEMAS = [
  {
    name: 'list_books',
    description: 'List locally stored books and reading progress in the Zone Reader library.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } }
  },
  {
    name: 'get_reading_context',
    description: 'Get the currently open book metadata, progress, and recent notes.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'open_book',
    description: 'Open a local book by its ID in the reader view.',
    inputSchema: { type: 'object', properties: { bookId: { type: 'string' } }, required: ['bookId'] }
  },
  {
    name: 'import_text',
    description: 'Import plain text or Markdown content directly as a readable book in the local library.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
        ext: { type: 'string', enum: ['txt', 'md'] }
      },
      required: ['title', 'content']
    }
  },
  {
    name: 'import_url',
    description: 'Fetch and import a web article URL into the local library.',
    inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
  },
  {
    name: 'list_notes',
    description: 'List knowledge notes, highlights, and annotations stored locally.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } }
  },
  {
    name: 'search_notes',
    description: 'Search local highlights and notes by keyword or tag.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, tag: { type: 'string' }, limit: { type: 'number' } }
    }
  },
  {
    name: 'create_note',
    description: 'Create a local Markdown note (supports [[wikilinks]] to connect ideas in the Cosmos graph).',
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
    name: 'export_markdown',
    description: 'Export current knowledge notes and wikilinks as a single Markdown outline.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'set_eink',
    description: 'Enable or disable full-monochrome E-Ink reading mode.',
    inputSchema: { type: 'object', properties: { enabled: { type: 'boolean' } }, required: ['enabled'] }
  },
  {
    name: 'run_command',
    description: 'Execute a natural-language reader command via the command controller.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
  }
];

function normalizeHttpOrigin(raw) {
  if (!raw || typeof raw !== 'string') return '';
  try {
    const u = new URL(raw);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.origin : '';
  } catch {
    return '';
  }
}

function parseQueryHostOrigin() {
  if (typeof location === 'undefined') return { present: false, origin: '', valid: true };
  try {
    const raw = new URLSearchParams(location.search).get('hostOrigin');
    if (raw == null || raw === '') return { present: false, origin: '', valid: true };
    const norm = normalizeHttpOrigin(raw);
    return { present: true, origin: norm, valid: !!norm };
  } catch {
    return { present: false, origin: '', valid: false };
  }
}

function resolveAuthorizedOrigins(hooks = {}) {
  const allowed = new Set();
  const explicitCrossOrigins = new Set();
  if (typeof location !== 'undefined') {
    const selfNorm = normalizeHttpOrigin(location.origin);
    if (selfNorm) allowed.add(selfNorm);
  }
  const addExplicit = candidate => {
    const norm = normalizeHttpOrigin(candidate);
    if (norm) {
      allowed.add(norm);
      explicitCrossOrigins.add(norm);
    }
  };
  if (Array.isArray(hooks.allowedHostOrigins)) {
    for (const o of hooks.allowedHostOrigins) addExplicit(o);
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = JSON.parse(localStorage.getItem('zone-reader-allowed-hosts') || '[]');
      if (Array.isArray(saved)) {
        for (const o of saved) addExplicit(o);
      }
    } catch {}
  }
  return { allowed, explicitCrossOrigins };
}

function isPlainObject(v) {
  if (v == null) return true;
  if (typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

export function initReaderBridge(hooks = {}) {
  if (typeof window !== 'undefined' && typeof window.__zoneReaderBridgeDispose === 'function') {
    try { window.__zoneReaderBridgeDispose(); } catch {}
  }

  const listeners = new Map();
  const queryInfo = parseQueryHostOrigin();
  const { allowed: authorizedOrigins, explicitCrossOrigins } = resolveAuthorizedOrigins(hooks);
  const selfOrigin = typeof location !== 'undefined' ? normalizeHttpOrigin(location.origin) : '';

  let activeSessionId = '';
  let trustedHostOrigin = '';
  let hostWindow = null;
  let bridgeOwnedAdapter = null;
  let nextRpcId = 1;
  let nextSessionSeq = 1;
  let disposed = false;
  const pendingReverse = new Map();

  const rejectPendingReverse = reason => {
    for (const [id, entry] of pendingReverse.entries()) {
      pendingReverse.delete(id);
      clearTimeout(entry.timer);
      try { entry.reject(new Error(reason)); } catch {}
    }
  };

  const revokeBridgeHostAi = (reason = 'Host AI adapter disconnected') => {
    rejectPendingReverse(reason);
    if (bridgeOwnedAdapter && getHostAiAdapter() === bridgeOwnedAdapter) {
      registerHostAiAdapter(null);
    }
    bridgeOwnedAdapter = null;
  };

  const emit = (eventName, payload) => {
    if (disposed) return;
    const fnBucket = listeners.get(eventName);
    if (fnBucket) {
      for (const fn of fnBucket) {
        try { fn(payload); } catch {}
      }
    }
    if (hostWindow && trustedHostOrigin && activeSessionId) {
      try {
        hostWindow.postMessage({ jsonrpc: '2.0', method: `zone_reader/event.${eventName}`, params: payload ?? null }, trustedHostOrigin);
      } catch {}
    }
  };

  const on = (eventName, fn) => {
    if (typeof fn !== 'function') return () => {};
    if (!listeners.has(eventName)) listeners.set(eventName, new Set());
    listeners.get(eventName).add(fn);
    return () => listeners.get(eventName)?.delete(fn);
  };

  const handlers = new Map([
    ['list_books', async (params = {}) => {
      let limit = 100;
      if (params.limit !== undefined) {
        if (typeof params.limit !== 'number' || !Number.isFinite(params.limit) || params.limit < 1) {
          throw new Error('limit must be a positive number');
        }
        limit = Math.min(200, Math.floor(params.limit));
      }
      const books = (await db.all('books')) || [];
      const stacks = listStacks();
      const sorted = books.slice().sort((a, b) => (b.lastOpened || b.addedAt || 0) - (a.lastOpened || a.addedAt || 0));
      return {
        total: sorted.length,
        stacksCount: stacks.length,
        books: sorted.slice(0, limit).map(b => ({
          id: b.id,
          title: b.title || '',
          author: b.author || '',
          type: b.type || '',
          progress: Number(b.progress || 0),
          highlightsCount: Array.isArray(b.highlights) ? b.highlights.length : 0,
          bookmarksCount: Array.isArray(b.bookmarks) ? b.bookmarks.length : 0,
          lastOpened: b.lastOpened || 0
        }))
      };
    }],
    ['get_reading_context', async () => {
      const ctx = hooks.getReadingContext ? await hooks.getReadingContext() : null;
      const notes = await listNotes();
      return {
        reading: ctx || null,
        notesCount: notes.length,
        recentNotes: notes.slice(0, 6).map(n => ({ id: n.id, title: n.title, tags: n.tags || [], bookTitle: n.bookTitle || '' }))
      };
    }],
    ['open_book', async (params = {}) => {
      if (typeof params.bookId !== 'string' || !params.bookId.trim() || params.bookId.length > 160) {
        throw new Error('bookId must be a non-empty string');
      }
      const id = params.bookId.trim();
      if (typeof hooks.openBook !== 'function') throw new Error('openBook hook unavailable');
      await hooks.openBook(id);
      return { ok: true, bookId: id };
    }],
    ['import_text', async (params = {}) => {
      if (params.title !== undefined && typeof params.title !== 'string') {
        throw new Error('title must be a string');
      }
      if (typeof params.content !== 'string' || !params.content.trim()) {
        throw new Error('content must be a non-empty string');
      }
      if (params.content.length > 10000000) throw new Error('content exceeds 10M char limit');
      if (params.ext !== undefined && params.ext !== 'md' && params.ext !== 'txt') {
        throw new Error('ext must be "md" or "txt"');
      }
      if (typeof hooks.importBlob !== 'function') throw new Error('importBlob hook unavailable');
      const cleanTitle = String(params.title || '').trim().slice(0, 120) || 'Untitled';
      const safeExt = params.ext === 'txt' ? 'txt' : 'md';
      const safeFile = `${cleanTitle.replace(/[\\/:*?"<>|]/g, '_').slice(0, 64)}.${safeExt}`;
      const mime = safeExt === 'txt' ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8';
      const blob = new Blob([params.content], { type: mime });
      const book = await hooks.importBlob(blob, safeFile, { quiet: true });
      await hooks.renderLibrary?.();
      return { ok: !!book, book: book ? { id: book.id, title: book.title, type: book.type } : null };
    }],
    ['import_url', async (params = {}) => {
      if (typeof params.url !== 'string' || !/^https?:\/\//i.test(params.url.trim()) || params.url.length > 2048) {
        throw new Error('Valid http/https url is required');
      }
      if (typeof hooks.importArticleUrl !== 'function') throw new Error('importArticleUrl hook unavailable');
      const book = await hooks.importArticleUrl(params.url.trim());
      await hooks.renderLibrary?.();
      return { ok: !!book, book: book ? { id: book.id, title: book.title, type: book.type } : null };
    }],
    ['list_notes', async (params = {}) => {
      let limit = 100;
      if (params.limit !== undefined) {
        if (typeof params.limit !== 'number' || !Number.isFinite(params.limit) || params.limit < 1) {
          throw new Error('limit must be a positive number');
        }
        limit = Math.min(300, Math.floor(params.limit));
      }
      const notes = await listNotes();
      return {
        total: notes.length,
        notes: notes.slice(0, limit).map(n => ({
          id: n.id,
          title: n.title || '',
          body: n.body || '',
          quote: n.quote || '',
          tags: n.tags || [],
          bookId: n.bookId || null,
          bookTitle: n.bookTitle || '',
          updatedAt: n.updatedAt || 0
        }))
      };
    }],
    ['search_notes', async (params = {}) => {
      if (params.query !== undefined && typeof params.query !== 'string') throw new Error('query must be a string');
      if (params.tag !== undefined && typeof params.tag !== 'string') throw new Error('tag must be a string');
      let limit = 50;
      if (params.limit !== undefined) {
        if (typeof params.limit !== 'number' || !Number.isFinite(params.limit) || params.limit < 1) {
          throw new Error('limit must be a positive number');
        }
        limit = Math.min(200, Math.floor(params.limit));
      }
      const q = String(params.query || '').trim().toLowerCase();
      const t = String(params.tag || '').trim().toLowerCase();
      const notes = await listNotes();
      const hits = notes.filter(n => {
        if (t && !(n.tags || []).some(x => String(x).toLowerCase() === t)) return false;
        if (!q) return true;
        return `${n.title || ''}\n${n.body || ''}\n${n.quote || ''}\n${(n.tags || []).join(' ')}`.toLowerCase().includes(q);
      });
      return { total: hits.length, notes: hits.slice(0, limit) };
    }],
    ['create_note', async (params = {}) => {
      if (params.title !== undefined && typeof params.title !== 'string') throw new Error('title must be a string');
      if (typeof params.body !== 'string' || !params.body.trim()) throw new Error('body must be a non-empty string');
      if (params.body.length > 200000) throw new Error('body exceeds max length');
      if (params.quote !== undefined && typeof params.quote !== 'string') throw new Error('quote must be a string');
      if (params.tags !== undefined && (!Array.isArray(params.tags) || params.tags.some(x => typeof x !== 'string'))) {
        throw new Error('tags must be an array of strings');
      }
      if (params.bookId !== undefined && params.bookId !== null && typeof params.bookId !== 'string') {
        throw new Error('bookId must be a string');
      }
      if (params.bookTitle !== undefined && typeof params.bookTitle !== 'string') {
        throw new Error('bookTitle must be a string');
      }
      const note = await createNote({
        title: String(params.title || '').trim().slice(0, 200) || 'AI 笔记',
        body: params.body,
        quote: String(params.quote || '').slice(0, 10000),
        tags: Array.isArray(params.tags) ? params.tags.map(x => x.trim()).filter(Boolean).slice(0, 16) : undefined,
        bookId: params.bookId || null,
        bookTitle: String(params.bookTitle || '').slice(0, 200)
      });
      await hooks.refreshWorkspace?.();
      return { ok: true, note };
    }],
    ['export_markdown', async () => {
      if (typeof hooks.exportOutline === 'function') {
        const md = await hooks.exportOutline();
        return { ok: true, markdown: String(md || '') };
      }
      const notes = await listNotes();
      const md = notes.map(n => `## ${n.title || '未命名'}\n${n.quote ? `> ${n.quote}\n\n` : ''}${n.body || ''}\n`).join('\n');
      return { ok: true, markdown: md };
    }],
    ['set_eink', async (params = {}) => {
      if (typeof params.enabled !== 'boolean') {
        throw new Error('enabled must be a boolean');
      }
      if (typeof hooks.setEink !== 'function') throw new Error('setEink hook unavailable');
      const nextState = await hooks.setEink(params.enabled);
      return { ok: true, eink: !!nextState };
    }],
    ['run_command', async (params = {}) => {
      if (typeof params.text !== 'string' || !params.text.trim() || params.text.length > 4000) {
        throw new Error('text must be a non-empty string (<= 4000 chars)');
      }
      if (typeof hooks.runCommand !== 'function') throw new Error('runCommand hook unavailable');
      const result = await hooks.runCommand(params.text.trim());
      return { ok: true, result: result ?? null };
    }]
  ]);

  async function call(method, params = {}) {
    if (disposed) throw new Error('ZoneReaderBridge has been disposed');
    if (typeof method !== 'string' || !handlers.has(method)) {
      throw new Error(`Unknown ZoneReaderBridge method: ${String(method)}`);
    }
    if (!isPlainObject(params)) {
      throw new Error('Method params must be a plain object');
    }
    return await handlers.get(method)(params || {});
  }

  function registerReverseHostAi(targetWin, targetOrigin, sessionId, name = 'Host AI') {
    revokeBridgeHostAi('Superseded by new host session');
    const adapter = {
      name,
      complete({ messages, model, temperature, meta } = {}) {
        return new Promise((resolve, reject) => {
          if (disposed || sessionId !== activeSessionId || targetWin !== hostWindow || targetOrigin !== trustedHostOrigin) {
            reject(new Error('Host AI session is no longer active'));
            return;
          }
          const id = `zrh-${nextRpcId++}`;
          const timer = setTimeout(() => {
            pendingReverse.delete(id);
            reject(new Error('Host AI completion timed out (45s)'));
          }, 45000);
          pendingReverse.set(id, { resolve, reject, timer, targetWin, targetOrigin, sessionId });
          try {
            targetWin.postMessage({
              jsonrpc: '2.0',
              id,
              method: 'host/ai_complete',
              params: { messages, model: model || '', temperature: temperature ?? 0.3, meta: meta || {} }
            }, targetOrigin);
          } catch (err) {
            clearTimeout(timer);
            pendingReverse.delete(id);
            reject(err);
          }
        });
      }
    };
    bridgeOwnedAdapter = registerHostAiAdapter(adapter);
    return bridgeOwnedAdapter;
  }

  if (typeof window !== 'undefined') {
    const isEmbedded = !!(window.parent && window.parent !== window);
    const onMessage = async event => {
      if (disposed) return;
      const msg = event?.data;
      if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return;

      if (msg.id && !msg.method && pendingReverse.has(msg.id)) {
        const entry = pendingReverse.get(msg.id);
        if (
          event.origin !== entry.targetOrigin
          || event.source !== entry.targetWin
          || entry.sessionId !== activeSessionId
          || event.source !== hostWindow
          || event.origin !== trustedHostOrigin
        ) {
          return;
        }
        pendingReverse.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(String(msg.error.message || msg.error || 'Host AI error')));
        else entry.resolve(msg.result);
        return;
      }

      if (typeof msg.method !== 'string' || !msg.method.startsWith('zone_reader/')) return;
      const replyTo = event.source;
      const replyOrigin = normalizeHttpOrigin(event.origin);
      if (!replyOrigin || !replyTo || typeof replyTo.postMessage !== 'function') return;

      const reply = (payload) => {
        if (msg.id === undefined) return;
        try { replyTo.postMessage({ jsonrpc: '2.0', id: msg.id, ...payload }, replyOrigin); } catch {}
      };

      const isAuthorizedSender = isEmbedded
        ? (replyTo === window.parent && authorizedOrigins.has(replyOrigin))
        : explicitCrossOrigins.has(replyOrigin);

      if (msg.method === 'zone_reader/handshake') {
        if (!queryInfo.valid || (queryInfo.present && replyOrigin !== queryInfo.origin) || !isAuthorizedSender) {
          reply({ error: { code: -32003, message: 'Untrusted or unauthorized host origin' } });
          return;
        }
        if (activeSessionId && (replyOrigin !== trustedHostOrigin || replyTo !== hostWindow)) {
          reply({ error: { code: -32003, message: 'Host origin already bound to another parent window' } });
          return;
        }
        if (msg.params !== undefined && !isPlainObject(msg.params)) {
          reply({ error: { code: -32602, message: 'Handshake params must be a plain object' } });
          return;
        }
        if (msg.params && 'aiComplete' in msg.params && typeof msg.params.aiComplete !== 'boolean') {
          reply({ error: { code: -32602, message: 'aiComplete must be a boolean when provided' } });
          return;
        }
        if (!activeSessionId) {
          activeSessionId = `zrs-${nextSessionSeq++}`;
        }
        trustedHostOrigin = replyOrigin;
        hostWindow = replyTo;

        if (msg.params?.aiComplete === true) {
          registerReverseHostAi(replyTo, trustedHostOrigin, activeSessionId, String(msg.params?.hostName || 'Host AI'));
        } else if (msg.params?.aiComplete === false) {
          revokeBridgeHostAi('Host disabled aiComplete during handshake');
        }
        reply({
          result: {
            ok: true,
            protocol: READER_BRIDGE_PROTOCOL,
            tools: READER_TOOL_SCHEMAS,
            hostAiBound: !!(bridgeOwnedAdapter && getHostAiAdapter() === bridgeOwnedAdapter)
          }
        });
        return;
      }

      if (!activeSessionId || !trustedHostOrigin || !hostWindow || replyOrigin !== trustedHostOrigin || replyTo !== hostWindow) {
        reply({ error: { code: -32003, message: 'Untrusted host origin; complete zone_reader/handshake first' } });
        return;
      }
      if (!isPlainObject(msg.params)) {
        reply({ error: { code: -32602, message: 'Invalid params: expected plain object' } });
        return;
      }

      const toolName = msg.method.slice('zone_reader/'.length);
      try {
        const result = await call(toolName, msg.params || {});
        reply({ result });
      } catch (err) {
        const code = /unknown .* method/i.test(String(err?.message)) ? -32601 : -32602;
        reply({ error: { code, message: String(err?.message || err) } });
      }
    };

    window.addEventListener('message', onMessage);

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      window.removeEventListener('message', onMessage);
      revokeBridgeHostAi('ZoneReaderBridge disposed');
      activeSessionId = '';
      trustedHostOrigin = '';
      hostWindow = null;
      listeners.clear();
      if (window.__zoneReaderBridgeDispose === dispose) {
        delete window.__zoneReaderBridgeDispose;
      }
    };
    window.__zoneReaderBridgeDispose = dispose;

    const bridgeApi = {
      protocol: READER_BRIDGE_PROTOCOL,
      version: '1.0.0',
      tools: READER_TOOL_SCHEMAS,
      call,
      registerHostAi: registerHostAiAdapter,
      getHostAi: getHostAiAdapter,
      aiConfigured,
      on,
      emit,
      getTrustedHostOrigin: () => trustedHostOrigin,
      dispose
    };
    window.ZoneReaderBridge = bridgeApi;

    if (isEmbedded && queryInfo.valid) {
      const announceOrigin = queryInfo.present
        ? (authorizedOrigins.has(queryInfo.origin) ? queryInfo.origin : '')
        : selfOrigin;
      if (announceOrigin) {
        try {
          window.parent.postMessage({
            jsonrpc: '2.0',
            method: 'zone_reader/ready',
            params: { protocol: READER_BRIDGE_PROTOCOL, tools: READER_TOOL_SCHEMAS }
          }, announceOrigin);
        } catch {}
      }
    }
    return bridgeApi;
  }

  return {
    protocol: READER_BRIDGE_PROTOCOL,
    version: '1.0.0',
    tools: READER_TOOL_SCHEMAS,
    call,
    registerHostAi: registerHostAiAdapter,
    getHostAi: getHostAiAdapter,
    aiConfigured,
    on,
    emit,
    getTrustedHostOrigin: () => trustedHostOrigin,
    dispose: () => {
      disposed = true;
      revokeBridgeHostAi('ZoneReaderBridge disposed');
      listeners.clear();
    }
  };
}
