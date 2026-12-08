import {
  accountLabel, allModelOptions, canConnect, connectChatGPT, connectClaude, connectCompanionServer, connectDesktop,
  connectGemini, connectHuggingFace, connectNanoGPT, connectOpenAI, connectOpenRouter, connectPoe,
  getDefaultBinding, listAccounts, providerById, refreshModels, removeAccount, setDefaultBinding
} from './accounts.js';
import { getLang, t } from './i18n.js';
import { getCloudApi, listCompanionServers } from './sync.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const CHEVRON = '<svg class="zg-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const CARET = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const CHECK = '<svg class="zg-ok" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>';

function buildProviderChoices(isEn, includeDesktop = true) {
  const list = [];
  if (canConnect('chatgpt')) {
    list.push({
      id: 'chatgpt',
      name: 'ChatGPT / Codex',
      shortSub: isEn ? 'Plus / Pro subscription' : '官方网页登录 · Plus / Pro',
      desc: isEn ? 'Web sign-in · Plus / Pro quota' : '官方网页登录 · Plus / Pro 额度'
    });
  } else {
    list.push({
      id: 'openai',
      name: 'ChatGPT / OpenAI',
      shortSub: isEn ? 'OpenAI API Key · GPT-5 / GPT-4.1' : 'OpenAI 官方直连 · GPT-5 / GPT-4.1',
      desc: isEn ? 'Paste OpenAI Key (Plus OAuth in Android/PC app)' : '粘贴 OpenAI Key（Plus 订阅可连电脑/安卓端免 Key）'
    });
  }
  list.push({
    id: 'claude',
    name: 'Claude',
    shortSub: isEn ? 'Anthropic direct · Sonnet / Opus' : 'Anthropic 官方直连 · Sonnet / Opus',
    desc: isEn ? 'Anthropic direct · Works on web & mobile' : 'Anthropic 官方直连 · 网页与手机通用'
  });
  list.push({
    id: 'gemini',
    name: 'Gemini',
    shortSub: isEn ? 'Google AI Studio · Free & paid quota' : 'Google 官方直连 · 免费 / 付费额度',
    desc: isEn ? 'Google AI Studio · Paste AI Studio Key' : 'Google 官方直连 · 粘贴 AI Studio Key（支持免费额度）'
  });
  if (canConnect('nanogpt')) {
    list.push({
      id: 'nanogpt',
      name: isEn ? 'NanoGPT Subscription' : 'NanoGPT 订阅',
      shortSub: isEn ? '$8/mo sub + flagship models' : '官方授权 · 月费订阅池 + 全模型',
      desc: isEn ? 'OAuth sign-in · Monthly sub & models' : '官方网页授权 · 月费订阅池 + 全系模型'
    });
  }
  if (canConnect('huggingface')) {
    list.push({
      id: 'huggingface',
      name: 'Hugging Face PRO',
      shortSub: isEn ? 'PRO monthly inference credits' : '官方授权 · PRO 月度推理额度',
      desc: isEn ? 'OAuth sign-in · PRO & free credits' : '官方网页授权 · PRO 与免费推理额度'
    });
  }
  if (canConnect('poe')) {
    list.push({
      id: 'poe',
      name: isEn ? 'Poe Subscription' : 'Poe 订阅',
      shortSub: isEn ? 'Poe subscription points' : '官方授权 · Poe 订阅积分',
      desc: isEn ? 'OAuth sign-in · Subscription points' : '官方网页授权 · 直连 Poe 订阅积分'
    });
  }
  list.push({
    id: 'openrouter',
    name: 'OpenRouter',
    shortSub: isEn ? 'Claude / Gemini / Grok (no key)' : '一键授权 · Claude / Gemini / Grok',
    desc: isEn ? 'One-tap OAuth · No API key needed' : '官方一键授权 · 多款模型免填 Key'
  });
  if (includeDesktop) {
    list.push({
      id: 'desktop',
      name: isEn ? 'Z-Bot Desktop Server' : '电脑端 Z-Bot 订阅',
      shortSub: isEn ? 'Share PC Claude / Gemini / Copilot' : '共享电脑 Claude / Gemini / Copilot 免 Key',
      desc: isEn ? 'Share PC ChatGPT / Claude / Gemini / Copilot' : '共享电脑 Claude / Gemini / Copilot 订阅（免 Key）'
    });
  }
  return list;
}

function isLocalDesktopHost() {
  return typeof location !== 'undefined' && (
    location.search.includes('desktop=1') ||
    location.port === '8787' ||
    !!window.ZbotNativeDesktop
  );
}

export async function fetchLocalSubscriptions(forceRefresh = false) {
  if (!isLocalDesktopHost()) return null;
  try {
    const r = await fetch(`/v1/subscriptions${forceRefresh ? '?refresh=1' : ''}`);
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function triggerLocalSubscriptionLogin(provider) {
  const r = await fetch('/v1/subscriptions/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider })
  });
  return r.json();
}

function statusText(acc) {
  if (acc.status === 'ready') return t('acct.status.ready', { n: acc.models?.length || 0 });
  if (acc.status === 'checking') return t('acct.status.checking');
  if (acc.status === 'expired') return t('acct.status.expired');
  if (acc.status === 'no-plan-access') return t('acct.status.noPlan');
  return t('acct.status.error');
}

export function renderAccountPanel(container, { onChange, onError, onEnterConnected, compact = false, discoveredServers = [] } = {}) {
  if (!container) return;
  let busy = false;
  let localSubs = null;
  let loadingSubs = false;
  let selectedProvider = canConnect('chatgpt') ? 'chatgpt' : 'openai';
  let pickerOpen = false;

  const loadSubs = async (force = false) => {
    if (!isLocalDesktopHost() || loadingSubs) return;
    loadingSubs = true;
    localSubs = await fetchLocalSubscriptions(force);
    if (compact && !container.closest('.hidden') && (localSubs?.providers || []).some(p => p.loggedIn) && !listAccounts().some(a => a.status === 'ready')) {
      try {
        await connectDesktop('');
        onChange?.();
      } catch {}
    }
    loadingSubs = false;
    draw();
  };

  const renderProviderSelector = (choices, isEn, welcomeClass = false) => {
    const cur = choices.find(c => c.id === selectedProvider) || choices[0];
    selectedProvider = cur.id;
    const switchLbl = isEn ? 'Switch' : '切换';
    const ctaText = busy
      ? (isEn ? 'Connecting…' : '正在连接…')
      : (isEn ? `Connect ${cur.name}` : `连接 ${cur.name}`);
    return `
      <div class="zg-group${welcomeClass ? ' zg-welcome-card' : ''}">
        <button type="button" class="zg-sub-trigger" data-sub-trigger aria-haspopup="listbox" aria-expanded="${pickerOpen ? 'true' : 'false'}" ${busy ? 'disabled' : ''}>
          <span class="zg-txt">
            <strong>${esc(cur.name)}</strong>
            <span>${esc(cur.desc)}</span>
          </span>
          <span class="zg-sub-switch">${esc(switchLbl)}${CARET}</span>
        </button>
        <div class="zg-sub-menu${pickerOpen ? '' : ' hidden'}" role="listbox" aria-label="${esc(isEn ? 'Choose subscription provider' : '选择订阅平台')}">
          ${choices.map(opt => `
            <button type="button" class="zg-sub-opt${opt.id === cur.id ? ' on' : ''}" role="option" aria-selected="${opt.id === cur.id ? 'true' : 'false'}" data-pick-sub="${esc(opt.id)}">
              <span class="zg-txt">
                <strong>${esc(opt.name)}</strong>
                <span>${esc(opt.shortSub)}</span>
              </span>
              ${opt.id === cur.id ? CHECK : ''}
            </button>
          `).join('')}
        </div>
      </div>
      <div class="zg-sub-cta">
        <button type="button" class="zg-primary" data-connect="${esc(cur.id)}" data-connect-selected ${busy ? 'disabled' : ''}>${esc(ctaText)}</button>
      </div>`;
  };

  const draw = () => {
    const isEn = getLang() === 'en';
    const accounts = listAccounts();
    const def = getDefaultBinding();
    const readyAcc = accounts.find(a => a.status === 'ready');
    const warmBadge = '<span class="zg-plush-badge" aria-hidden="true"></span>';

    if (compact) {
      if (readyAcc) {
        container.innerHTML = `
          <div class="zg-group zg-welcome-card">
            <div class="zg-acct ready" style="flex-wrap:wrap;gap:10px">
              ${warmBadge}
              <span class="zg-txt">
                <strong>${esc(accountLabel(readyAcc))}</strong>
                <span>${esc(statusText(readyAcc))}</span>
              </span>
              ${CHECK}
              <label class="zg-def">${esc(t('acct.defaultModel'))}
                <select data-def-acct="${esc(readyAcc.id)}">${(readyAcc.models || []).slice(0, 300).map(m => `<option value="${esc(m.id)}" ${def?.accountId === readyAcc.id && def.model === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
              </label>
            </div>
          </div>
          <div style="margin-top:12px">
            <button type="button" class="zg-primary" data-enter-connected>${esc(t('gate.ai.continue'))}</button>
          </div>`;
        container.querySelector('[data-enter-connected]')?.addEventListener('click', () => onEnterConnected?.());
        container.querySelectorAll('[data-def-acct]').forEach(sel => {
          sel.onchange = () => { setDefaultBinding({ accountId: sel.dataset.defAcct, model: sel.value }); onChange?.(); };
        });
        return;
      }

      const activeLocal = (localSubs?.providers || []).filter(p => p.loggedIn);
      if (activeLocal.length > 0) {
        const subShortName = id => id === 'chatgpt' ? 'ChatGPT' : id === 'claude' ? 'Claude' : id === 'copilot' ? 'Copilot' : 'Gemini';
        const names = activeLocal.map(p => `${p.name.replace(/\s*订阅$/, '')}${p.plan ? ` ${p.plan}` : ''}`).join(' · ');
        const titleTxt = isEn
          ? `Use Detected Subscriptions (${activeLocal.map(p => subShortName(p.id)).join(' + ')})`
          : `一键启用已识别订阅（${names}）`;
        const subTxt = isEn
          ? `${localSubs.totalModels} subscription models ready · Tap once to enter`
          : `已自动识别本机 ${localSubs.totalModels} 个订阅模型 · 点一下直接进入`;
        container.innerHTML = `
          <div class="zg-group zg-welcome-card">
            <button type="button" class="zg-prov" data-connect="desktop" ${busy ? 'disabled' : ''}>
              ${warmBadge}
              <span class="zg-txt">
                <strong>${esc(titleTxt)}</strong>
                <span>${esc(subTxt)}</span>
              </span>
              ${busy ? '<span class="zg-spin" aria-hidden="true"></span>' : CHEVRON}
            </button>
          </div>`;
      } else {
        const s = (Array.isArray(discoveredServers) ? discoveredServers : [])[0];
        if (s) {
          container.innerHTML = `
            <div class="zg-group zg-welcome-card">
              <button type="button" class="zg-prov zg-srv-card" data-srv-id="${esc(s.server_id)}">
                ${warmBadge}
                <span class="zg-txt">
                  <strong>${esc(t('gate.welcome.openServer', { name: s.name || 'Zbot' }))}</strong>
                  <span>${esc(s.online ? t('gate.welcome.serverOnline', { n: (s.models || []).length || 1 }) : t('gate.welcome.serverOffline'))}</span>
                </span>
                ${CHEVRON}
              </button>
            </div>`;
        } else {
          const choices = buildProviderChoices(isEn, true);
          container.innerHTML = renderProviderSelector(choices, isEn, true);
        }
      }
    } else {
      const subBadgeBg = id => id === 'chatgpt' ? '#10A37F' : id === 'claude' ? '#D97757' : id === 'copilot' ? '#24292F' : '#3B82F6';
      const subBadgeGlyph = id => id === 'chatgpt' ? 'G' : id === 'claude' ? 'C' : id === 'copilot' ? 'GH' : '✦';
      const subDisplayName = id => id === 'chatgpt' ? 'ChatGPT' : id === 'claude' ? 'Claude' : id === 'copilot' ? 'GitHub Copilot' : 'Gemini';
      const subRows = localSubs?.providers ? `
        <div class="zg-label" style="display:flex;justify-content:space-between;align-items:center">
          <span>${isEn ? 'Auto-Detected Local Subscriptions' : '本机自动识别的订阅额度'}</span>
          <button type="button" class="zg-mini ghost" data-rescan-subs>${isEn ? 'Rescan ↻' : '重新识别 ↻'}</button>
        </div>
        <div class="zg-group">
          ${localSubs.providers.map(sp => `
            <div class="zg-acct ${sp.loggedIn ? 'ready' : ''}">
              <span class="zg-ico" style="background:${subBadgeBg(sp.id)};color:#fff;font-weight:700;font-size:${sp.id === 'copilot' ? '12px' : '14px'}">${subBadgeGlyph(sp.id)}</span>
              <span class="zg-txt">
                <strong>${esc(subDisplayName(sp.id))}${sp.plan ? ` · ${esc(sp.plan)}` : ''}</strong>
                <span>${sp.loggedIn
                  ? esc(isEn ? `Detected · ${sp.modelCount} models ready` : `已自动识别 · ${sp.modelCount} 个订阅模型可用`)
                  : esc(isEn ? 'Not signed in on this computer yet' : '尚未在本机登录该订阅')}</span>
              </span>
              <span class="zg-acts">
                ${sp.loggedIn
                  ? CHECK
                  : `<button type="button" class="zg-mini" data-login-sub="${esc(sp.id)}">${isEn ? 'Sign in' : '一键登录'}</button>`}
              </span>
            </div>
          `).join('')}
        </div>
        ${localSubs.totalModels > 0 && !readyAcc ? `
          <div style="margin-top:12px">
            <button type="button" class="zg-primary" data-connect="desktop">${isEn ? 'Enable All Detected Subscriptions' : '一键启用全部已识别订阅'}</button>
          </div>` : ''}
      ` : '';

      const acctRows = accounts.map(acc => {
        const p = providerById(acc.provider);
        const ok = acc.status === 'ready';
        return `
          <div class="zg-acct ${ok ? 'ready' : 'warn'}" data-acct="${esc(acc.id)}">
            <span class="zg-ico" style="background:${p?.bg || '#14171F'};color:${p?.fg || '#fff'}">${p?.svg || ''}</span>
            <span class="zg-txt">
              <strong>${esc(accountLabel(acc))}</strong>
              <span>${esc(statusText(acc))}${!ok && acc.lastError ? ` · ${esc(acc.lastError.slice(0, 140))}` : ''}</span>
            </span>
            <span class="zg-acts">
              ${ok ? CHECK : `<button type="button" class="zg-mini" data-reconnect="${esc(acc.id)}">${esc(t('acct.reconnect'))}</button>`}
              <button type="button" class="zg-mini ghost" data-refresh="${esc(acc.id)}" aria-label="${esc(t('acct.refresh'))}">↻</button>
              <button type="button" class="zg-mini ghost" data-remove="${esc(acc.id)}">${esc(t('acct.remove'))}</button>
            </span>
            ${ok ? `<label class="zg-def">${esc(t('acct.defaultModel'))}
              <select data-def-acct="${esc(acc.id)}">${(acc.models || []).slice(0, 300).map(m => `<option value="${esc(m.id)}" ${def?.accountId === acc.id && def.model === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
            </label>` : ''}
          </div>`;
      }).join('');

      const choices = buildProviderChoices(isEn, !localSubs);
      const directWebProviders = `
        <div class="zg-label">${isEn ? 'Add Subscription Source' : '选择并添加订阅服务'}</div>
        ${renderProviderSelector(choices, isEn, false)}`;

      container.innerHTML = `
        ${subRows}
        ${accounts.length ? `<div class="zg-label">${isEn ? 'Connected Workspace Engine' : '当前已启用引擎'}</div><div class="zg-group">${acctRows}</div>` : ''}
        ${directWebProviders}`;
    }

    container.querySelector('[data-sub-trigger]')?.addEventListener('click', () => {
      if (busy) return;
      pickerOpen = !pickerOpen;
      draw();
    });

    container.querySelectorAll('[data-pick-sub]').forEach(opt => {
      opt.onclick = () => {
        selectedProvider = opt.dataset.pickSub || selectedProvider;
        pickerOpen = false;
        draw();
      };
    });

    container.querySelectorAll('[data-srv-id]').forEach(btn => {
      btn.onclick = async () => {
        const srv = (discoveredServers || []).find(x => x.server_id === btn.dataset.srvId);
        if (!srv) return;
        btn.disabled = true;
        try {
          await connectCompanionServer(srv, getCloudApi());
          draw();
          onChange?.();
          if (compact) onEnterConnected?.();
        } catch (err) {
          onError?.(String(err?.message || err));
          draw();
        }
      };
    });

    const bindDirectConnect = (selector, fn) => {
      container.querySelectorAll(selector).forEach(btn => {
        btn.onclick = async () => {
          busy = true;
          draw();
          try {
            const acc = await fn();
            busy = false;
            draw();
            if (acc) {
              onChange?.();
              if (compact) onEnterConnected?.();
            }
          } catch (err) {
            busy = false;
            draw();
            if (err?.code !== 'CANCELLED' && err?.code !== 'DISMISSED') onError?.(String(err?.message || err));
          }
        };
      });
    };
    bindDirectConnect('[data-connect="chatgpt"]', () => connectChatGPT());
    bindDirectConnect('[data-connect="openai"]', () => openDirectKeySheet('openai'));
    bindDirectConnect('[data-connect="gemini"]', () => openDirectKeySheet('gemini'));
    bindDirectConnect('[data-connect="claude"]', () => openDirectKeySheet('claude'));
    bindDirectConnect('[data-connect="nanogpt"]', () => connectNanoGPT());
    bindDirectConnect('[data-connect="huggingface"]', () => connectHuggingFace());
    bindDirectConnect('[data-connect="poe"]', () => connectPoe());
    bindDirectConnect('[data-connect="openrouter"]', () => connectOpenRouter());

    container.querySelectorAll('[data-connect="desktop"]').forEach(btn => {
      btn.onclick = async () => {
        busy = true;
        draw();
        try {
          const acc = await openDesktopPairing();
          busy = false;
          draw();
          if (acc) {
            onChange?.();
            if (compact && isLocalDesktopHost()) onEnterConnected?.();
          }
        } catch (err) {
          busy = false;
          draw();
          if (err?.code !== 'CANCELLED' && err?.code !== 'DISMISSED') onError?.(String(err?.message || err));
        }
      };
    });

    container.querySelector('[data-rescan-subs]')?.addEventListener('click', async () => {
      await loadSubs(true);
      const existing = listAccounts().find(a => a.provider === 'desktop');
      if (existing) {
        try { await refreshModels(existing.id); onChange?.(); } catch {}
        draw();
      }
    });

    container.querySelectorAll('[data-login-sub]').forEach(btn => {
      btn.onclick = async () => {
        const pid = btn.dataset.loginSub;
        btn.disabled = true;
        try {
          const res = await triggerLocalSubscriptionLogin(pid);
          if (!res?.ok && res?.error) onError?.(res.error);
          setTimeout(() => loadSubs(true), 2500);
        } catch (err) {
          onError?.(String(err?.message || err));
        } finally {
          btn.disabled = false;
        }
      };
    });

    container.querySelectorAll('[data-reconnect]').forEach(btn => {
      btn.onclick = async () => {
        const acc = listAccounts().find(a => a.id === btn.dataset.reconnect);
        if (!acc) return;
        try {
          if (acc.provider === 'chatgpt' && (acc.status === 'expired' || acc.status === 'no-plan-access')) {
            await connectChatGPT({ reconsent: acc.status === 'no-plan-access', accountId: acc.id });
          } else if (acc.provider === 'openai' || acc.provider === 'claude' || acc.provider === 'gemini') {
            await openDirectKeySheet(acc.provider, { accountId: acc.id });
          } else if (acc.provider === 'nanogpt' && (acc.status === 'expired' || acc.status === 'error')) {
            await connectNanoGPT({ accountId: acc.id });
          } else if (acc.provider === 'huggingface' && (acc.status === 'expired' || acc.status === 'error')) {
            await connectHuggingFace({ accountId: acc.id });
          } else if (acc.provider === 'poe' && (acc.status === 'expired' || acc.status === 'error')) {
            await connectPoe({ accountId: acc.id });
          } else if (acc.provider === 'openrouter' && acc.status === 'expired') {
            await connectOpenRouter();
          } else {
            await refreshModels(acc.id);
          }
        } catch (err) {
          if (err?.code !== 'CANCELLED') onError?.(String(err?.message || err));
        }
        draw(); onChange?.();
      };
    });
    container.querySelectorAll('[data-refresh]').forEach(btn => {
      btn.onclick = async () => {
        btn.disabled = true;
        try { await refreshModels(btn.dataset.refresh); } catch (err) { onError?.(String(err?.message || err)); }
        draw(); onChange?.();
      };
    });
    container.querySelectorAll('[data-remove]').forEach(btn => {
      btn.onclick = () => { removeAccount(btn.dataset.remove); draw(); onChange?.(); };
    });
    container.querySelectorAll('[data-def-acct]').forEach(sel => {
      sel.onchange = () => { setDefaultBinding({ accountId: sel.dataset.defAcct, model: sel.value }); onChange?.(); };
    });
  };

  draw();
  loadSubs(false);
  return { redraw: () => { draw(); loadSubs(true); } };
}

export function openAccountsSheet({ onClose, onCreateWithModel } = {}) {
  document.getElementById('zg-accounts-sheet')?.remove();
  const mask = document.createElement('div');
  mask.id = 'zg-accounts-sheet';
  mask.className = 'zg-sheet-mask';
  mask.innerHTML = `
    <div class="zg-sheet" role="dialog" aria-modal="true" aria-label="${esc(t('acct.sheetTitle'))}">
      <div class="zg-sheet-head">
        <h3>${esc(t('acct.sheetTitle'))}</h3>
        <button type="button" class="zg-close" aria-label="${esc(t('settings.close'))}"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
      </div>
      <p class="zg-sub">${esc(t('acct.sheetSub'))}</p>
      <div class="zg-panel"></div>
      <div class="zg-acct-bridge hidden"></div>
      <p class="zg-err hidden"></p>
    </div>`;
  document.body.appendChild(mask);
  const errEl = mask.querySelector('.zg-err');
  const bridgeEl = mask.querySelector('.zg-acct-bridge');
  const close = () => { mask.remove(); onClose?.(); };
  mask.querySelector('.zg-close').onclick = close;
  mask.addEventListener('click', e => { if (e.target === mask) close(); });
  const syncBridge = () => {
    if (!bridgeEl || !onCreateWithModel) return;
    const opts = allModelOptions();
    if (!opts.length) {
      bridgeEl.classList.add('hidden');
      bridgeEl.innerHTML = '';
      return;
    }
    const def = getDefaultBinding();
    const chosen = (def && opts.find(o => o.accountId === def.accountId && o.model === def.model)) || opts[0];
    const isEn = getLang() === 'en';
    bridgeEl.classList.remove('hidden');
    bridgeEl.innerHTML = `<button type="button" class="zg-primary zg-create-with-model" data-act="create-with-model">${esc(isEn ? `Create Bot with ${chosen.name} →` : `用「${chosen.name}」新建机器人 →`)}</button>`;
    bridgeEl.querySelector('[data-act="create-with-model"]').onclick = () => {
      mask.remove();
      onClose?.();
      onCreateWithModel({ accountId: chosen.accountId, model: chosen.model });
    };
  };
  renderAccountPanel(mask.querySelector('.zg-panel'), {
    onError: msg => { errEl.textContent = msg; errEl.classList.remove('hidden'); },
    onChange: () => { errEl.classList.add('hidden'); syncBridge(); }
  });
  syncBridge();
  return { close };
}

async function openDesktopPairing() {
  const onLoopback = /^(127\.0\.0\.1|localhost)$/.test(location.hostname) && !window.Capacitor?.isNativePlatform?.();
  if (onLoopback) return connectDesktop('');
  const servers = await listCompanionServers({ apiBase: getCloudApi() }).catch(() => []);
  const onlineSrv = servers.find(s => s && s.online);
  if (onlineSrv) {
    try { return await connectCompanionServer(onlineSrv, getCloudApi()); } catch {}
  }
  return new Promise((resolve, reject) => {
    const mask = document.createElement('div');
    mask.className = 'zg-sheet-mask zg-top';
    mask.innerHTML = `
      <div class="zg-sheet zg-pair" role="dialog" aria-modal="true">
        <div class="zg-sheet-head">
          <h3>${esc(t('acct.pair.title'))}</h3>
          <button type="button" class="zg-close" data-x aria-label="${esc(t('settings.close'))}"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
        </div>
        <p class="zg-sub">${esc(t('acct.pair.step3'))}</p>
        <input class="zg-pair-code-inp" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(getLang() === 'en' ? '6-digit code or zbot1... LAN token' : '输入 6 位配对码或粘贴电脑端连接码')}">
        <p class="zg-err hidden"></p>
        <div class="zg-row">
          <button type="button" class="zg-primary" data-ok>${esc(t('acct.pair.connect'))}</button>
        </div>
        ${canConnect('chatgpt') ? `<button type="button" class="zg-link-quiet" data-direct-chatgpt>${esc(t('gate.welcome.directChatgpt'))}</button>` : ''}
        <button type="button" class="zg-link-quiet" data-direct-openrouter>${esc(getLang() === 'en' ? 'Web Sign-In: Claude · Gemini · DeepSeek · Grok' : '网页直连：Claude · Gemini · DeepSeek · Grok')}</button>
      </div>`;
    document.body.appendChild(mask);
    const inp = mask.querySelector('input');
    const err = mask.querySelector('.zg-err');
    mask.querySelector('[data-x]').onclick = () => { mask.remove(); reject(Object.assign(new Error('dismissed'), { code: 'DISMISSED' })); };
    const directBtn = mask.querySelector('[data-direct-chatgpt]');
    if (directBtn) {
      directBtn.onclick = async () => {
        directBtn.disabled = true;
        try {
          const acc = await connectChatGPT();
          mask.remove();
          resolve(acc);
        } catch (e) {
          directBtn.disabled = false;
          if (e?.code !== 'CANCELLED') {
            err.textContent = String(e?.message || e);
            err.classList.remove('hidden');
          }
        }
      };
    }
    const orBtn = mask.querySelector('[data-direct-openrouter]');
    if (orBtn) {
      orBtn.onclick = async () => {
        orBtn.disabled = true;
        try {
          const acc = await connectOpenRouter();
          mask.remove();
          resolve(acc);
        } catch (e) {
          orBtn.disabled = false;
          if (e?.code !== 'CANCELLED') {
            err.textContent = String(e?.message || e);
            err.classList.remove('hidden');
          }
        }
      };
    }
    mask.querySelector('[data-ok]').onclick = async () => {
      try {
        const acc = await connectDesktop(inp.value);
        mask.remove();
        resolve(acc);
      } catch (e) {
        err.textContent = String(e?.message || e);
        err.classList.remove('hidden');
      }
    };
    setTimeout(() => inp.focus(), 50);
  });
}

function openDirectKeySheet(providerId, { accountId = '' } = {}) {
  const isEn = getLang() === 'en';
  const specs = {
    openai: {
      label: 'ChatGPT / OpenAI',
      consoleUrl: 'https://platform.openai.com/api-keys',
      placeholder: 'sk-proj-...',
      subTxt: isEn
        ? 'Paste your OpenAI API Key (Plus/Pro zero-key login is available in Z-Bot Android App or PC Desktop).'
        : '粘贴 OpenAI API Key 即可直接使用（若用 ChatGPT Plus/Pro 订阅额度，可点下方连电脑或用安卓客户端免 Key）。',
      consoleLbl: isEn ? 'Get OpenAI API Key ↗' : '去 OpenAI 控制台获取 Key ↗',
      connectFn: connectOpenAI
    },
    claude: {
      label: 'Claude',
      consoleUrl: 'https://console.anthropic.com/settings/keys',
      placeholder: 'sk-ant-api03-...',
      subTxt: isEn
        ? 'Paste your Anthropic Console API Key (stored only on this device).'
        : '粘贴 Anthropic API Key 即可直接调用 Sonnet / Opus（密钥只存在本地设备）。',
      consoleLbl: isEn ? 'Get Anthropic Key ↗' : '去 Anthropic 控制台获取 Key ↗',
      connectFn: connectClaude
    },
    gemini: {
      label: 'Gemini',
      consoleUrl: 'https://aistudio.google.com/apikey',
      placeholder: 'AIzaSy...',
      subTxt: isEn
        ? 'Paste your Google AI Studio Key (free quota supported, stored locally).'
        : '粘贴 Google AI Studio API Key 即可直接调用 Gemini（支持官方免费额度，只存本地）。',
      consoleLbl: isEn ? 'Get Free Google AI Studio Key ↗' : '去 Google AI Studio 免费领 Key ↗',
      connectFn: connectGemini
    }
  };
  const cfg = specs[providerId] || specs.gemini;
  const { label, consoleUrl, placeholder, subTxt, consoleLbl, connectFn } = cfg;
  const orDesktopLbl = isEn
    ? 'Already signed into ChatGPT / Claude / Gemini on PC? Pair via Z-Bot Desktop ›'
    : '电脑上已登录 ChatGPT / Claude / Gemini 订阅？改用免 Key 配对 ›';

  return new Promise((resolve, reject) => {
    const mask = document.createElement('div');
    mask.className = 'zg-sheet-mask zg-top';
    mask.innerHTML = `
      <div class="zg-sheet zg-pair" role="dialog" aria-modal="true" aria-label="${esc(label)}">
        <div class="zg-sheet-head">
          <h3>${esc(isEn ? `Import ${label}` : `导入 ${label}`)}</h3>
          <button type="button" class="zg-close" data-x aria-label="${esc(t('settings.close'))}"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
        </div>
        <p class="zg-sub">${esc(subTxt)}</p>
        <input class="zg-key-inp" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(placeholder)}">
        <a class="zg-console-link" href="${esc(consoleUrl)}" target="_blank" rel="noopener noreferrer">${esc(consoleLbl)}</a>
        <p class="zg-err hidden"></p>
        <div class="zg-row">
          <button type="button" class="zg-primary" data-ok>${esc(isEn ? 'Verify & Import' : '验证并导入')}</button>
        </div>
        <button type="button" class="zg-link-quiet" data-to-desktop>${esc(orDesktopLbl)}</button>
      </div>`;
    document.body.appendChild(mask);
    const inp = mask.querySelector('.zg-key-inp');
    const err = mask.querySelector('.zg-err');
    const okBtn = mask.querySelector('[data-ok]');
    const dismiss = () => { mask.remove(); reject(Object.assign(new Error('dismissed'), { code: 'DISMISSED' })); };
    mask.querySelector('[data-x]').onclick = dismiss;
    mask.addEventListener('click', e => { if (e.target === mask) dismiss(); });
    mask.querySelector('[data-to-desktop]').onclick = async () => {
      mask.remove();
      try {
        resolve(await openDesktopPairing());
      } catch (e) {
        reject(e);
      }
    };
    const submit = async () => {
      okBtn.disabled = true;
      okBtn.textContent = isEn ? 'Verifying…' : '正在验证…';
      err.classList.add('hidden');
      try {
        const acc = await connectFn(inp.value, { accountId });
        mask.remove();
        resolve(acc);
      } catch (e) {
        okBtn.disabled = false;
        okBtn.textContent = isEn ? 'Verify & Import' : '验证并导入';
        err.textContent = String(e?.message || e);
        err.classList.remove('hidden');
      }
    };
    okBtn.onclick = submit;
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    setTimeout(() => inp.focus(), 50);
  });
}
