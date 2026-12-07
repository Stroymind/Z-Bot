import { streamDirectChat } from './agent-runtime.js';

export function buildSelfAwarenessPrompt({
  bot = null,
  mountedPlugins = [],
  extPlugins = [],
  connectedApps = [],
  books = [],
  stacks = [],
  notesCount = 0,
  phoneUseStatus = null,
  installedApps = [],
  desktopBridge = null
} = {}) {
  const lines = ['[Runtime Self-Awareness — Real Live State of This Device & App]'];
  lines.push('App: Zbot (local-first Mobile AI Agent + Built-in Reader + 星海 Knowledge Cosmos + Cross-App Android Automation).');

  if (mountedPlugins.length) {
    lines.push('Mounted built-in plugins on this Bot:');
    for (const p of mountedPlugins) {
      const hint = p.id === 'reading-cosmos'
        ? 'Built-in full-format offline Reader (EPUB/PDF/DOCX/MD/TXT/media), Stream library, Card Stacks, and 星海 Knowledge Graph. Controlled directly via reader_* tools — NEVER use phone_use for built-in Reader actions!'
        : (p.desc || p.name);
      lines.push(`- ${p.name} (id=${p.id}, status=ENABLED): ${hint}`);
    }
  } else {
    lines.push('Mounted built-in plugins: none explicitly pinned (built-in Reader is still directly controllable via reader_* tools).');
  }

  if (extPlugins.length) {
    lines.push('Mounted external .zip / MCP / Skill plugins:');
    for (const ep of extPlugins) {
      const toolNames = Array.isArray(ep.tools) && ep.tools.length ? ` tools=[${ep.tools.map(t => t.name || t).slice(0, 6).join(', ')}]` : '';
      lines.push(`- ${ep.name} (protocol=${ep.protocol || 'plugin'}, enabled)${toolNames}`);
    }
  }

  if (connectedApps.length) {
    lines.push(`Connected external cloud apps: ${connectedApps.map(a => a.name || a.id).join(', ')}.`);
  }

  const recentBooks = (books || []).slice(0, 10).map(b => {
    const pct = Math.round((Number(b.progress) || 0) * 100);
    return `《${b.title || '未命名'}》(${String(b.type || 'book').toUpperCase()}, ${pct}%)`;
  });
  lines.push(`Local Reader Library: ${(books || []).length} book(s), ${(stacks || []).length} card stack(s), ${notesCount} knowledge note(s).`);
  if (recentBooks.length) lines.push(`Recent books in library: ${recentBooks.join('、')}`);
  if ((stacks || []).length) lines.push(`Card stacks: ${stacks.slice(0, 8).map(s => s.name).join('、')}`);

  if (phoneUseStatus) {
    if (!phoneUseStatus.available) {
      lines.push('Phone Use (Android Accessibility): unavailable (not running inside Android app).');
    } else if (phoneUseStatus.enabled) {
      lines.push('Phone Use (Android Accessibility): READY and enabled for cross-app Android UI workflows.');
    } else if (phoneUseStatus.systemEnabled) {
      lines.push('Phone Use (Android Accessibility): system toggle is ON but Android put the service to sleep; invoke phone_use only when user needs third-party Android apps.');
    } else {
      lines.push('Phone Use (Android Accessibility): NOT enabled yet. Do NOT invoke phone_use for internal Zbot tasks (Reader, books, notes, web search).');
    }
  }

  if (Array.isArray(installedApps) && installedApps.length) {
    const appSample = installedApps.slice(0, 32).map(a => `${a.label}=${a.pkg}`).join(', ');
    lines.push(`Verified Installed Android Apps on THIS phone: ${appSample}`);
  }

  if (desktopBridge?.zlibInstalled) {
    lines.push('Desktop Book Bridge: local Z-Library CLI (zlib) is connected and ready for reader_search_and_download.');
  }

  lines.push(
    'Self-Driving Autonomy (In-Window Self-Messaging): ENABLED via native tool `self_message`. You CAN visibly type and send follow-up task messages to yourself right inside this Zbot chat window to chain multi-step work or phone_use actions automatically, and you MUST stop automatically once the goal is verified done (never claim you lack permission to send messages in Zbot\'s own window).'
  );

  return lines.join('\n');
}

export function buildToolsInstruction(tools = []) {
  if (!tools.length) return '';
  const list = tools.map(t => `- ${t.name}: ${t.description}`).join('\n');
  return [
    '[Agent Tool Protocol]',
    'Available tools:',
    list,
    '',
    'Rules:',
    '1. Pure chat / general Q&A -> reply directly in concise Chinese.',
    '2. Action needed -> emit ONE compact JSON object ONLY (fast, minimal keys):',
    '   {"plan":["short step"],"thought":"<=12 words","tool":"<tool_name>","arg":"<string or JSON>"}',
    '3. Strictly obey exact app names (微信=com.tencent.mm, QQ=com.tencent.mobileqq) and user content. Never use phone_use for built-in Reader/notes/plugins.',
    '4. Be fast, autonomous & self-stopping: once the user\'s goal is verified complete, STOP immediately and reply concisely in Chinese (no extra tool calls). Only pause for genuine payment/transfer/password/delete confirmation.'
  ].join('\n');
}

export function looksLikeToolJsonPrefix(partial = '') {
  const s = String(partial || '').trimStart();
  if (!s) return false;
  if (s.startsWith('{') || s.startsWith('```json') || s.startsWith('```\n{') || s.startsWith('```\r\n{')) {
    if (s.length < 16) return true;
    return /"(?:tool|plan|tasks|thought|action|memo)"\s*:/.test(s) || /^```(?:json)?\s*\{/.test(s);
  }
  return false;
}

export function normalizeWorkflowTasks(rawTasks = [], fallbackPlan = []) {
  const out = [];
  if (Array.isArray(rawTasks) && rawTasks.length) {
    rawTasks.slice(0, 8).forEach((t, i) => {
      if (typeof t === 'string') {
        const title = t.trim();
        if (title) out.push({ id: `t${i + 1}`, title, status: i === 0 ? 'in_progress' : 'pending', evidence: '' });
      } else if (t && typeof t === 'object') {
        const title = String(t.title || t.label || t.step || '').trim();
        if (!title) return;
        const st = ['pending', 'in_progress', 'done', 'deferred', 'blocked'].includes(t.status) ? t.status : 'pending';
        out.push({
          id: String(t.id || `t${i + 1}`),
          title,
          status: st,
          evidence: String(t.evidence || '').trim().slice(0, 120)
        });
      }
    });
  } else if (Array.isArray(fallbackPlan) && fallbackPlan.length) {
    fallbackPlan.slice(0, 8).forEach((p, i) => {
      const title = String(p || '').trim();
      if (title) out.push({ id: `t${i + 1}`, title, status: i === 0 ? 'in_progress' : 'pending', evidence: '' });
    });
  }
  return out;
}

export function formatTasksForDisplay(tasks = []) {
  return (tasks || []).map(t => {
    const icon = t.status === 'done' ? '✓' : (t.status === 'deferred' ? '⏸' : (t.status === 'blocked' ? '!' : (t.status === 'in_progress' ? '▸' : '○')));
    return `${icon} ${t.title}${t.evidence ? `（${t.evidence.slice(0, 28)}）` : ''}`;
  });
}

export function parseAgentToolCall(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return null;
  let body = s;
  const fence = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) body = fence[1].trim();
  if (!body.startsWith('{') || !body.endsWith('}')) {
    const inlineFence = s.match(/```(?:json)?\s*(\{[\s\S]*?"tool"\s*:[\s\S]*?\})\s*```/i);
    if (inlineFence) body = inlineFence[1].trim();
    else return null;
  }
  try {
    const obj = JSON.parse(body);
    const tool = String(obj?.tool || '').trim();
    if (!tool) return null;
    const plan = Array.isArray(obj.plan)
      ? obj.plan.map(x => String(x || '').trim()).filter(Boolean).slice(0, 8)
      : [];
    const tasks = normalizeWorkflowTasks(obj.tasks, plan);
    const thought = String(obj.thought || '').trim().slice(0, 300);
    const memo = String(obj.memo || '').trim().slice(0, 800);
    const argVal = obj.arg != null
      ? (typeof obj.arg === 'string' ? obj.arg : JSON.stringify(obj.arg))
      : (obj.args != null ? JSON.stringify(obj.args) : '');
    const argsObj = obj.args && typeof obj.args === 'object'
      ? obj.args
      : (obj.arg && typeof obj.arg === 'object' ? obj.arg : null);
    return { tool, arg: argVal, args: argsObj, plan, tasks, thought, memo };
  } catch {
    return null;
  }
}

function canonicalizeArg(val) {
  if (val == null) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try { return canonicalizeArg(JSON.parse(trimmed)); } catch {}
    }
    return trimmed;
  }
  if (typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return '[' + val.map(canonicalizeArg).join(',') + ']';
  const keys = Object.keys(val).sort();
  return '{' + keys.map(k => `${JSON.stringify(k)}:${canonicalizeArg(val[k])}`).join(',') + '}';
}

function makeAbortError(signal) {
  const err = new Error(String(signal?.reason || 'Aborted'));
  err.name = 'AbortError';
  return err;
}

export async function runAutonomousTurn({
  cfg,
  systemPrompt = '',
  historyMessages = [],
  tools = [],
  maxSteps = 10,
  stripMarkup = s => String(s || '').trim(),
  onStatus = null,
  onThought = null,
  onPlan = null,
  onTasks = null,
  onStepStart = null,
  onStepDone = null,
  onDelta = null,
  signal = null
} = {}) {
  const toolMap = new Map(tools.map(t => [t.name, t]));
  const workingMsgs = [
    { role: 'system', content: systemPrompt },
    ...historyMessages
  ];
  const executedSteps = [];
  const thoughts = [];
  let plan = [];
  let tasks = [];
  let workingMemo = '';
  let consecutiveFailures = 0;
  const seenCalls = new Map();
  const SINGLE_SHOT_TOOLS = new Set(['phone_use', 'self_message', 'knowledge_save', 'reader_import_url', 'todoist_add_task', 'discord_send_message']);

  const pushTasksUpdate = nextTasks => {
    if (!Array.isArray(nextTasks) || !nextTasks.length) return;
    tasks = nextTasks;
    plan = formatTasksForDisplay(tasks);
    onTasks?.(tasks);
    onPlan?.(plan);
  };

  for (let turn = 0; turn < maxSteps; turn++) {
    if (signal?.aborted) throw makeAbortError(signal);
    const stepLabel = turn === 0 ? 'Thinking…' : 'Observing…';
    onStatus?.(stepLabel);

    let suppressedJson = false;
    const rawAns = await streamDirectChat({
      cfg: toolMap.size && turn < 3 ? { ...cfg, fastMode: true } : cfg,
      messages: workingMsgs,
      signal,
      onStatus: st => onStatus?.(st),
      onThought: (chunk, acc) => {
        onThought?.(chunk, acc);
      },
      onDelta: (chunk, acc) => {
        if (toolMap.size && looksLikeToolJsonPrefix(acc)) {
          if (!suppressedJson) {
            suppressedJson = true;
            onStatus?.('Planning…');
          }
          return;
        }
        onDelta?.(chunk, stripMarkup(acc));
      }
    });

    if (signal?.aborted) throw makeAbortError(signal);
    const parsed = toolMap.size ? parseAgentToolCall(rawAns) : null;
    if (!parsed || !toolMap.has(parsed.tool)) {
      const cleanReply = stripMarkup(rawAns);
      if (suppressedJson && cleanReply) onDelta?.(cleanReply, cleanReply);
      return { reply: cleanReply, steps: executedSteps, plan, tasks, thoughts };
    }

    if (parsed.tasks.length) {
      pushTasksUpdate(parsed.tasks);
    } else if (parsed.plan.length && !plan.length) {
      plan = parsed.plan.slice();
      onPlan?.(plan);
    }
    if (parsed.memo) {
      workingMemo = parsed.memo;
    }
    if (parsed.thought) {
      thoughts.push(parsed.thought);
      onThought?.(parsed.thought, thoughts.join('\n'));
    }

    const toolDef = toolMap.get(parsed.tool);
    const sig = `${parsed.tool}::${canonicalizeArg(parsed.args ?? parsed.arg)}`;
    const prevCount = seenCalls.get(sig) || 0;
    seenCalls.set(sig, prevCount + 1);

    if (signal?.aborted) throw makeAbortError(signal);

    const displayLabel = typeof toolDef.formatLabel === 'function'
      ? toolDef.formatLabel(parsed.arg, parsed.args)
      : `${toolDef.label || parsed.tool}${parsed.arg ? `：${parsed.arg.slice(0, 26)}` : ''}`;

    onStatus?.(`Acting · ${displayLabel}`);
    const stepObj = {
      id: `step-${turn + 1}`,
      tool: parsed.tool,
      label: displayLabel,
      arg: parsed.arg,
      done: false,
      ok: true,
      preview: '',
      ms: 0
    };
    onStepStart?.(stepObj);

    const t0 = Date.now();
    let obs = '';
    let directReply = '';
    let ok = true;
    const dupLimit = SINGLE_SHOT_TOOLS.has(parsed.tool) ? 1 : 2;
    try {
      if (prevCount >= dupLimit) {
        ok = false;
        obs = `Duplicate call blocked: you already ran ${parsed.tool}(${parsed.arg}). Stop repeating this action, verify whether the goal is already complete, and summarize in Chinese (NO JSON).`;
      } else {
        if (signal?.aborted) throw makeAbortError(signal);
        const res = await toolDef.run(parsed.arg, parsed.args || {}, { tasks, memo: workingMemo, signal });
        if (res && typeof res === 'object' && typeof res.__directReply === 'string' && res.__directReply.trim()) {
          directReply = res.__directReply.trim();
          obs = res.observation || directReply;
          if (Array.isArray(res.tasks) && res.tasks.length) pushTasksUpdate(res.tasks);
        } else {
          obs = typeof res === 'string' ? res : JSON.stringify(res);
        }
      }
    } catch (err) {
      ok = false;
      obs = `Tool error: ${err?.message || String(err)}`;
    }
    stepObj.done = true;
    stepObj.ok = ok;
    stepObj.ms = Date.now() - t0;
    stepObj.preview = String(obs || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    executedSteps.push({ ...stepObj });
    onStepDone?.(stepObj);

    if (!ok) consecutiveFailures++;
    else consecutiveFailures = 0;

    // Only short-circuit with directReply when the macro workflow has NO remaining pending/in_progress tasks!
    const hasPendingMacroTasks = tasks.some(t => t.status === 'pending' || t.status === 'in_progress');
    if (directReply && !hasPendingMacroTasks) {
      const cleanDirect = stripMarkup(directReply);
      if (cleanDirect) onDelta?.(cleanDirect, cleanDirect);
      return { reply: cleanDirect, steps: executedSteps, plan, tasks, thoughts };
    }

    const stateDigest = [
      tasks.length ? `Current Checklist: ${JSON.stringify(tasks)}` : '',
      workingMemo ? `Working Memo: ${workingMemo}` : '',
      consecutiveFailures >= 2
        ? 'INTROSPECTION REQUIRED: 2 consecutive step issues occurred. Do NOT repeat the same action. Re-read the user\'s exact request, diagnose the root assumption that failed, and pivot to a different tool or strategy.'
        : ''
    ].filter(Boolean).join('\n');

    workingMsgs.push(
      { role: 'assistant', content: String(rawAns) },
      {
        role: 'user',
        content: `[Tool Observation — ${parsed.tool} (${ok ? 'OK' : 'ERROR'}, ${stepObj.ms}ms)]\n${String(obs || '(empty)').slice(0, 4200)}\n${stateDigest ? `\n[Workflow State]\n${stateDigest}` : ''}\n\nFIRST check whether the user's goal is ALREADY satisfied by this observation. If YES, STOP immediately and give a concise, evidence-backed Chinese answer in plain language (NO JSON, NO further tool calls). Otherwise emit the next tool JSON only for remaining unfinished work.`
      }
    );
  }

  onStatus?.('Summarizing…');
  workingMsgs.push({
    role: 'user',
    content: 'Step limit reached. Summarize strictly what was verified complete, what was deferred, and any remaining blocker in plain Chinese (do NOT emit JSON).'
  });
  const finalAns = await streamDirectChat({
    cfg,
    messages: workingMsgs,
    signal,
    onDelta: (chunk, acc) => onDelta?.(chunk, stripMarkup(acc))
  });
  return { reply: stripMarkup(finalAns), steps: executedSteps, plan, tasks, thoughts };
}
