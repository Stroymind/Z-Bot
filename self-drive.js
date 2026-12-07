/**
 * Self-Driving Autonomy Engine for Zbot (Zbot 5.4.2).
 * Enables safe, visible in-window self-messaging with deduplication, round caps,
 * abort signaling, and automatic completion stopping.
 */

export const DEFAULT_MAX_SELF_ROUNDS = 4;
export const HARD_MAX_SELF_ROUNDS = 6;
export const MAX_DELAY_SEC = 120;

const PUNCT_RE = /[\s，。！？、,.!?:;；："'“”‘’()（）\[\]【】\-—·]+/g;

/**
 * Normalize a self-driven message for duplicate comparison.
 * @param {string} text
 * @returns {string}
 */
export function normalizeSelfMsg(text = '') {
  return String(text || '').toLowerCase().replace(PUNCT_RE, '').trim();
}

/**
 * Compute Dice similarity coefficient over character bigrams.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function bigramSimilarity(a = '', b = '') {
  const s1 = normalizeSelfMsg(a);
  const s2 = normalizeSelfMsg(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;
  const counts = new Map();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    counts.set(bg, (counts.get(bg) || 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const n = counts.get(bg) || 0;
    if (n > 0) {
      overlap++;
      counts.set(bg, n - 1);
    }
  }
  return (2 * overlap) / ((s1.length - 1) + (s2.length - 1));
}

/**
 * Return true if candidate is empty, an exact match, or >= 0.85 bigram similar to history.
 * @param {string} candidate
 * @param {string[]} history
 * @returns {boolean}
 */
export function isDuplicateSelfMessage(candidate = '', history = []) {
  const norm = normalizeSelfMsg(candidate);
  if (!norm) return true;
  for (const prev of (history || [])) {
    const prevNorm = normalizeSelfMsg(prev);
    if (!prevNorm) continue;
    if (prevNorm === norm) return true;
    if (bigramSimilarity(norm, prevNorm) >= 0.85) return true;
  }
  return false;
}

/**
 * Build system prompt guard block for the active autonomous self-drive round.
 * @param {object} session
 * @returns {string}
 */
export function buildSelfDrivePromptBlock(session) {
  if (!session) return '';
  const prior = Array.isArray(session.completedLog) ? session.completedLog.slice(-6) : [];
  const lines = [
    `[Autonomous Self-Drive Session — Round ${session.round}/${session.maxRounds}]`,
    `Original User Goal: ${session.rootGoal || '(see recent user turn)'}`,
    `Done Criteria (STOP immediately once satisfied): ${session.doneCriteria || 'Stop as soon as the original user goal is visibly achieved.'}`
  ];
  if (prior.length) {
    lines.push('Completed in Prior Rounds:');
    prior.forEach((entry, idx) => lines.push(`${idx + 1}. ${entry}`));
  }
  lines.push(
    'CRITICAL STOP RULES:',
    '1. First verify whether Original User Goal or Done Criteria is ALREADY satisfied by Completed in Prior Rounds or the latest tool output.',
    '2. If ALREADY satisfied (or if round >= maxRounds), DO NOT call self_message and DO NOT repeat any already-completed action — give a concise Chinese completion summary and STOP immediately.',
    '3. Only call self_message if a genuinely unfinished, non-duplicate concrete step remains.'
  );
  return lines.join('\n');
}

function clampMaxRounds(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_MAX_SELF_ROUNDS;
  return Math.max(1, Math.min(HARD_MAX_SELF_ROUNDS, Math.floor(n)));
}

function clampDelaySec(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0, Math.min(MAX_DELAY_SEC, Math.floor(n)));
}

/**
 * Create a self-driving autonomy session controller.
 * @param {{ onStateChange?: Function | null }} [opts]
 */
export function createSelfDriveController({ onStateChange = null } = {}) {
  let activeSession = null;
  let generation = 0;

  function getGeneration() {
    return generation;
  }

  function notify(meta = {}) {
    try {
      onStateChange?.(activeSession, meta);
    } catch {}
  }

  function getSession() {
    return activeSession;
  }

  function isActiveForBot(botId) {
    return !!(activeSession && !activeSession.aborted && activeSession.botId === botId);
  }

  function ensureSession({ botId = '', rootGoal = '', doneCriteria = '', maxRounds } = {}) {
    const cleanBotId = String(botId || '').trim();
    const hasExplicitMax = maxRounds != null && Number.isFinite(Number(maxRounds)) && Number(maxRounds) > 0;
    const clampedMax = clampMaxRounds(maxRounds);
    if (activeSession && !activeSession.aborted && activeSession.botId === cleanBotId) {
      if (hasExplicitMax) {
        activeSession.maxRounds = Math.min(activeSession.maxRounds, clampedMax);
      }
      if (!activeSession.rootGoal && rootGoal) activeSession.rootGoal = String(rootGoal).trim();
      if (!activeSession.doneCriteria && doneCriteria) activeSession.doneCriteria = String(doneCriteria).trim();
      return activeSession;
    }
    if (activeSession?.timerId) clearTimeout(activeSession.timerId);
    activeSession = {
      id: `sd-${Date.now().toString(36)}`,
      generation,
      botId: cleanBotId,
      rootGoal: String(rootGoal || '').trim(),
      doneCriteria: String(doneCriteria || '').trim(),
      round: 0,
      maxRounds: clampedMax,
      sentMessages: [],
      completedLog: [],
      aborted: false,
      abortController: new AbortController(),
      timerId: null,
      statusText: ''
    };
    return activeSession;
  }

  function recordRoundResult(botId, summary = '') {
    if (!activeSession || activeSession.aborted) return;
    if (botId && activeSession.botId && activeSession.botId !== botId) return;
    const clean = String(summary || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    if (clean) activeSession.completedLog.push(clean);
  }

  function validateNextDispatch({ botId = '', message = '', doneCriteria = '', maxRounds, delaySec = 0, rootGoal = '', expectedGeneration = null } = {}) {
    if (expectedGeneration != null && expectedGeneration !== generation) {
      return { ok: false, stopReason: 'aborted', reason: 'STOP: User already stopped the autonomous session.' };
    }
    if (activeSession?.aborted && activeSession.botId === String(botId || '').trim()) {
      return { ok: false, stopReason: 'aborted', reason: 'STOP: User already stopped the autonomous session.' };
    }
    const session = ensureSession({ botId, rootGoal, doneCriteria, maxRounds });
    if (session.aborted) {
      return { ok: false, stopReason: 'aborted', reason: 'STOP: User already stopped the autonomous session.' };
    }
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) {
      return { ok: false, stopReason: 'empty', reason: 'STOP: Empty self_message ignored.' };
    }
    if (session.round >= session.maxRounds) {
      return {
        ok: false,
        stopReason: 'max_rounds',
        reason: `STOP: Reached maxRounds (${session.round}/${session.maxRounds}). Summarize what is verified done and STOP now.`
      };
    }
    if (isDuplicateSelfMessage(cleanMsg, session.sentMessages)) {
      return {
        ok: false,
        stopReason: 'duplicate',
        reason: 'STOP: Duplicate self_message blocked (already sent/executed). The goal is likely already done — summarize verified results and STOP now.'
      };
    }
    const nextRound = session.round + 1;
    const clampedDelay = clampDelaySec(delaySec);
    session.round = nextRound;
    session.sentMessages.push(cleanMsg);
    if (!session.doneCriteria && doneCriteria) {
      session.doneCriteria = String(doneCriteria).trim();
    }
    if (!session.statusText) {
      session.statusText = `准备自主接力 · 第 ${nextRound}/${session.maxRounds} 轮`;
    }
    notify({ scheduled: true });
    return {
      ok: true,
      session,
      dispatch: {
        message: cleanMsg,
        round: nextRound,
        maxRounds: session.maxRounds,
        delaySec: clampedDelay,
        doneCriteria: session.doneCriteria
      }
    };
  }

  function setStatus(text = '') {
    if (!activeSession || activeSession.aborted) return;
    activeSession.statusText = String(text || '').trim();
    notify({ statusChanged: true });
  }

  function finish(reason = '') {
    generation++;
    if (!activeSession) return;
    if (activeSession.timerId) {
      clearTimeout(activeSession.timerId);
      activeSession.timerId = null;
    }
    activeSession = null;
    notify({ finished: true, reason });
  }

  function stop(reason = '已手动停止自主执行') {
    generation++;
    if (!activeSession) return false;
    const target = activeSession;
    target.aborted = true;
    if (target.timerId) {
      clearTimeout(target.timerId);
      target.timerId = null;
    }
    try { target.abortController.abort(reason); } catch {}
    activeSession = null;
    notify({ stopped: true, reason });
    return true;
  }

  return {
    getGeneration,
    getSession,
    isActiveForBot,
    ensureSession,
    recordRoundResult,
    validateNextDispatch,
    setStatus,
    finish,
    stop
  };
}
