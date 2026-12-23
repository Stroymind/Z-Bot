import { complete as aiComplete, extractResponsesText, getAiConfig, nativePostJson, recordAiUsage, resolveCallConfig, resolveChatEndpoint, toResponsesBody } from './ai.js';

const NO_TEMP_RE = /(?:^|\/)(?:o1|o3|o4|gpt-5|gpt-6|codex)/i;

const TOOL_LABEL_MAP = {
  web_search: '联网检索',
  github_search: '检索 GitHub',
  arxiv_search: '检索论文',
  wikipedia_search: '查阅百科',
  fetch_url: '读取网页',
  get_current_time: '核对时间'
};

export function formatToolStepLabel(toolName = '', arg = '') {
  const name = String(toolName || '').trim();
  const base = TOOL_LABEL_MAP[name]
    || (name.startsWith('mcp:') ? `调用 MCP · ${name.split(':').pop()}` : (name.includes('_') ? `调用 ${name.split('_')[0]}` : (name || '执行工具')));
  const cleanArg = String(arg || '').replace(/\s+/g, ' ').trim();
  return cleanArg ? `${base}：${cleanArg.slice(0, 26)}` : base;
}

export function createSseParser(onData) {
  let buf = '';
  return {
    push(chunk) {
      if (!chunk) return;
      buf += String(chunk).replace(/\r\n/g, '\n');
      let sep = buf.indexOf('\n\n');
      while (sep !== -1) {
        const frame = buf.slice(0, sep);
        buf = buf.slice(sep + 2);
        const lines = frame.split('\n');
        const dataLines = [];
        for (const line of lines) {
          if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
        }
        if (dataLines.length) {
          const payload = dataLines.join('\n').trim();
          if (payload && payload !== '[DONE]') onData(payload);
        }
        sep = buf.indexOf('\n\n');
      }
    },
    flush() {
      const rem = buf.trim();
      buf = '';
      if (!rem) return;
      for (const line of rem.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload && payload !== '[DONE]') onData(payload);
      }
    }
  };
}

export async function streamCloudAgent({
  cloudApi = '',
  cfg = getAiConfig(),
  messages = [],
  rules = '',
  memory = '',
  extPlugins = [],
  connectors = [],
  maxSteps = 4,
  onStatus = null,
  onStepStart = null,
  onStep = null,
  onDelta = null,
  signal = null
} = {}) {
  const api = String(cloudApi || '').replace(/\/+$/, '');
  if (!api || !cfg?.apiKey) return null;
  cfg = await resolveCallConfig(cfg);
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'X-User-Api-Key': cfg.apiKey || '',
    'X-User-Base-Url': cfg.baseUrl || '',
    'X-User-Model': cfg.model || ''
  };
  const bodyObj = {
    messages,
    rules: rules || '',
    memory: memory || '',
    ext_plugins: extPlugins || [],
    connectors: connectors || [],
    max_steps: maxSteps
  };

  if (typeof fetch === 'function' && typeof TextDecoder === 'function') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 78000);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener?.('abort', onAbort, { once: true });
    try {
      const res = await fetch(`${api}/api/agent/stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
        signal: ctrl.signal
      });
      if (res.ok && res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let doneData = null;
        let accReply = '';
        const steps = [];
        const sources = [];
        const parser = createSseParser(raw => {
          let ev = null;
          try { ev = JSON.parse(raw); } catch { return; }
          if (!ev || typeof ev !== 'object') return;
          if (ev.type === 'status') {
            const st = String(ev.text || '').trim();
            if (st) onStatus?.(st);
          } else if (ev.type === 'step_start') {
            onStepStart?.(ev);
          } else if (ev.type === 'step') {
            steps.push({ tool: ev.tool, label: ev.label, arg: ev.arg, preview: ev.preview });
            if (Array.isArray(ev.sources)) sources.push(...ev.sources);
            onStep?.(ev);
          } else if (ev.type === 'delta') {
            const chunk = String(ev.text || '');
            if (chunk) {
              accReply += chunk;
              onDelta?.(chunk, accReply);
            }
          } else if (ev.type === 'done') {
            doneData = ev;
          }
        });
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          parser.push(decoder.decode(value, { stream: true }));
        }
        parser.push(decoder.decode());
        parser.flush();
        if (doneData?.ok && (doneData.reply || accReply)) {
          const finalReply = String(doneData.reply || accReply);
          const usage = doneData.usage || {};
          if (usage.total_tokens > 0) {
            recordAiUsage(usage, cfg.model || '');
          } else {
            recordAiUsage(Math.ceil((JSON.stringify(messages).length + finalReply.length + steps.length * 400) * 0.65), cfg.model || '');
          }
          return {
            ok: true,
            reply: finalReply,
            steps: Array.isArray(doneData.steps) ? doneData.steps : steps,
            sources: Array.isArray(doneData.sources) ? doneData.sources : sources,
            usage,
            mode: doneData.mode || 'native_tools'
          };
        }
        if (doneData && doneData.ok === false) return null;
      }
    } catch {
      if (signal?.aborted) return { ok: false, aborted: true, reply: '', steps: [], sources: [] };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    }
  }

  try {
    const r = await nativePostJson(`${api}/api/agent/run`, {
      'X-User-Api-Key': cfg.apiKey || '',
      'X-User-Base-Url': cfg.baseUrl || '',
      'X-User-Model': cfg.model || ''
    }, bodyObj, 72000);
    const data = r.data;
    if (!r.ok || !data?.ok || !data.reply) return null;
    if (data.usage?.total_tokens > 0) {
      recordAiUsage(data.usage, cfg.model || '');
    } else {
      const stepsLen = Array.isArray(data.steps) ? data.steps.length : 0;
      recordAiUsage(Math.ceil((JSON.stringify(messages).length + data.reply.length + stepsLen * 400) * 0.65), cfg.model || '');
    }
    return data;
  } catch {
    return null;
  }
}

export async function streamDirectChat({
  cfg = getAiConfig(),
  messages = [],
  temperature = 0.25,
  onStatus = null,
  onThought = null,
  onDelta = null,
  signal = null
} = {}) {
  cfg = await resolveCallConfig(cfg);
  const key = String(cfg?.apiKey || '').trim();
  if (!key) throw Object.assign(new Error('No AI account is connected for this bot.'), { code: 'NO_KEY' });
  onStatus?.('Thinking…');
  const { url, proto } = cfg.proto === 'openai-responses'
    ? { url: `${String(cfg.baseUrl || '').replace(/\/+$/, '')}/responses`, proto: 'openai-responses' }
    : resolveChatEndpoint(cfg.baseUrl, cfg.model);
  const isNativeAndroid = typeof window !== 'undefined' && !!window?.Capacitor?.isNativePlatform?.() && !!window?.Capacitor?.Plugins?.CapacitorHttp;
  const skipWebCorsFetch = isNativeAndroid && /^https:\/\/chatgpt\.com\//i.test(url);
  const canStreamDirect = !skipWebCorsFetch
    && typeof fetch === 'function'
    && typeof TextDecoder === 'function'
    && /^https?:\/\//i.test(url);

  if (canStreamDirect) {
    const ctrl = new AbortController();
    const timeoutMs = cfg.provider === 'desktop' ? 330000 : 90000;
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener?.('abort', onAbort, { once: true });
    try {
      let headers;
      let payload;
      if (proto === 'anthropic') {
        const sysParts = [];
        const antMsgs = [];
        for (const m of messages) {
          if (m.role === 'system') sysParts.push(String(m.content || ''));
          else antMsgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
        }
        headers = {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        };
        payload = {
          model: cfg.model,
          max_tokens: 2048,
          temperature,
          stream: true,
          messages: antMsgs.length ? antMsgs : [{ role: 'user', content: '你好' }],
          ...(sysParts.length ? { system: sysParts.join('\n\n') } : {})
        };
      } else if (proto === 'openai-responses') {
        headers = {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${key}`
        };
        payload = toResponsesBody(messages, cfg.model, {
          stream: true,
          store: false,
          fastMode: !!cfg.fastMode,
          allowMaxTokens: !/^https:\/\/chatgpt\.com\//i.test(url)
        });
      } else {
        headers = {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${key}`
        };
        const botUserField = cfg.provider === 'desktop' && cfg.botId
          ? { user: `zbot:${cfg.botId}${cfg.botName ? ':' + cfg.botName : ''}` }
          : {};
        payload = {
          model: cfg.model,
          messages,
          stream: true,
          ...botUserField,
          ...(NO_TEMP_RE.test(cfg.model || '') ? (cfg.fastMode ? { reasoning_effort: 'low' } : {}) : { temperature })
        };
      }

      const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal: ctrl.signal });
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok) {
        const raw = await res.text().catch(() => '');
        let msg = raw;
        try { const j = JSON.parse(raw); msg = j?.error?.message || j?.error || j?.message || raw; } catch {}
        throw Object.assign(new Error(`HTTP ${res.status}: ${String(msg).slice(0, 300)}`), { isHttpApiError: true, status: res.status, phase: 'model-request' });
      }
      if (!ctype.includes('event-stream')) {
        const data = await res.json().catch(() => null);
        const text = proto === 'anthropic'
          ? (Array.isArray(data?.content) ? data.content.filter(b => b?.type === 'text').map(b => b.text).join('\n') : '')
          : (proto === 'openai-responses'
            ? extractResponsesText(data)
            : String(data?.choices?.[0]?.message?.content || ''));
        if (!text.trim()) throw Object.assign(new Error('The model returned an empty reply.'), { isHttpApiError: true, phase: 'model-response' });
        onDelta?.(text, text);
        recordAiUsage(data?.usage?.total_tokens > 0 ? data.usage : Math.ceil((JSON.stringify(messages).length + text.length) * 0.5), cfg.model || '');
        return text.trim();
      }
      if (res.ok && res.body && typeof res.body.getReader === 'function' && ctype.includes('event-stream')) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let acc = '';
        let accThought = '';
        let usage = null;
        let streamErr = '';
        const parser = createSseParser(raw => {
          let ev = null;
          try { ev = JSON.parse(raw); } catch { return; }
          if (!ev || typeof ev !== 'object') return;
          if (proto === 'anthropic') {
            if (ev.type === 'content_block_delta' && ev.delta?.thinking) {
              accThought += ev.delta.thinking;
              onStatus?.('Planning…');
              onThought?.(ev.delta.thinking, accThought);
            } else if (ev.type === 'content_block_delta' && ev.delta?.text) {
              acc += ev.delta.text;
              onDelta?.(ev.delta.text, acc);
            } else if (ev.type === 'message_delta' && ev.usage) {
              usage = { completion_tokens: Number(ev.usage.output_tokens || 0) };
            }
          } else if (proto === 'openai-responses') {
            if (ev.type === 'response.created' || ev.type === 'response.in_progress') {
              onStatus?.('Thinking…');
            } else if (ev.type === 'response.output_item.added' && ev.item?.type === 'reasoning') {
              onStatus?.('Planning…');
            } else if ((ev.type === 'response.reasoning_summary_text.delta' || ev.type === 'response.reasoning_text.delta') && typeof ev.delta === 'string' && ev.delta) {
              accThought += ev.delta;
              onStatus?.('Planning…');
              onThought?.(ev.delta, accThought);
            } else if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string' && ev.delta) {
              acc += ev.delta;
              onDelta?.(ev.delta, acc);
            } else if (ev.type === 'response.output_text.done' && !acc && typeof ev.text === 'string' && ev.text) {
              acc = ev.text;
              onDelta?.(ev.text, acc);
            } else if (ev.type === 'response.completed' && ev.response) {
              if (ev.response.usage) {
                const u = ev.response.usage;
                usage = {
                  prompt_tokens: Number(u.input_tokens || 0),
                  completion_tokens: Number(u.output_tokens || 0),
                  total_tokens: Number(u.total_tokens || ((u.input_tokens || 0) + (u.output_tokens || 0)))
                };
              }
              if (!acc) {
                const fallbackTxt = extractResponsesText(ev.response);
                if (fallbackTxt) { acc = fallbackTxt; onDelta?.(fallbackTxt, acc); }
              }
            } else if (ev.type === 'response.failed') {
              streamErr = String(ev.response?.error?.message || ev.error?.message || '响应失败');
            } else if (ev.type === 'error') {
              streamErr = String(ev.error?.message || ev.message || '响应失败');
            }
          } else {
            const rDelta = ev.choices?.[0]?.delta?.reasoning_content || ev.choices?.[0]?.delta?.reasoning || '';
            if (rDelta) {
              accThought += rDelta;
              onStatus?.('Planning…');
              onThought?.(rDelta, accThought);
            }
            const delta = ev.choices?.[0]?.delta?.content || '';
            if (delta) {
              acc += delta;
              onDelta?.(delta, acc);
            }
            if (ev.usage?.total_tokens) usage = ev.usage;
          }
        });
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          parser.push(decoder.decode(value, { stream: true }));
        }
        parser.push(decoder.decode());
        parser.flush();
        if (streamErr) throw Object.assign(new Error(streamErr), { isHttpApiError: true, phase: 'model-response' });
        if (acc.trim()) {
          if (usage?.total_tokens > 0) recordAiUsage(usage, cfg.model || '');
          else recordAiUsage(Math.ceil((JSON.stringify(messages).length + acc.length) * 0.5), cfg.model || '');
          return acc.trim();
        }
      }
    } catch (err) {
      if (signal?.aborted) return '';
      if (err?.isHttpApiError) throw err;
      if (err?.name === 'AbortError') throw Object.assign(new Error(`No reply from ${cfg.model} within ${Math.round(timeoutMs / 1000)}s.`), { phase: 'transport' });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    }
  }

  onStatus?.('Thinking…');
  const out = String(await aiComplete(messages, cfg) || '').trim();
  if (out) onDelta?.(out, out);
  return out;
}
