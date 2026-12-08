import {
  DIRECT_PROVIDER_SPECS, accountLabel, addCustomModelToAccount, allModelOptions, canConnect, connectChatGPT,
  connectCompanionServer, connectCustomRelay, connectDesktop, connectDirectProvider, connectHuggingFace,
  connectLocalProvider, connectNanoGPT, connectOpenRouter, connectPoe, connectProviderViaInAppAuth,
  detectProviderFromKey, getDefaultBinding, importBulkConfig, isInAppAuthAvailable, listAccounts,
  matchesProviderToken, parseBulkImportInput, providerById, refreshModels, removeAccount,
  scanLocalModelServers, setDefaultBinding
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
      group: 'zero',
      name: 'ChatGPT / Codex',
      shortSub: isEn ? 'Zero-key web sign-in · Plus / Pro' : '免 Key 官方登录 · Plus / Pro 额度',
      desc: isEn ? 'Official OAuth sign-in · Plus / Pro quota' : '官方网页免 Key 授权 · Plus / Pro 额度'
    });
  }
  list.push({
    id: 'openrouter',
    group: 'zero',
    name: isEn ? 'OpenRouter (All Flagships · Zero-Key)' : 'OpenRouter（全模型 · 免 Key 一键授权）',
    shortSub: isEn ? 'One-tap OAuth · GPT-6 / Claude 5 / Gemini 4 / Grok' : '官方免 Key 授权 · 直连 GPT-6 / Claude 5 / Gemini 4 / Grok',
    desc: isEn ? 'One-tap OAuth · Live global frontier models without typing keys' : '官方一键授权免填 Key · 自动同步全球最新及未来全系旗舰'
  });
  if (includeDesktop) {
    list.push({
      id: 'desktop',
      group: 'zero',
      name: isEn ? 'Z-Bot Desktop Server' : '电脑端 Z-Bot 订阅',
      shortSub: isEn ? 'Share PC ChatGPT / Claude / Gemini / Copilot / Qwen' : '共享电脑 ChatGPT / Claude / Gemini / Copilot / Qwen（免 Key）',
      desc: isEn ? 'Share PC ChatGPT / Claude / Gemini / Copilot / Qwen' : '共享电脑 ChatGPT / Claude / Gemini / Copilot / Qwen（免 Key）'
    });
  }
  if (canConnect('nanogpt')) {
    list.push({
      id: 'nanogpt',
      group: 'zero',
      name: isEn ? 'NanoGPT Subscription' : 'NanoGPT 订阅',
      shortSub: isEn ? 'OAuth · Monthly sub + all models' : '官方免 Key 授权 · 月费订阅池 + 全模型',
      desc: isEn ? 'OAuth sign-in · Monthly sub & models' : '官方网页免 Key 授权 · 月费订阅池 + 全系模型'
    });
  }
  if (canConnect('huggingface')) {
    list.push({
      id: 'huggingface',
      group: 'zero',
      name: 'Hugging Face PRO',
      shortSub: isEn ? 'OAuth · PRO monthly inference credits' : '官方免 Key 授权 · PRO 月度推理额度',
      desc: isEn ? 'OAuth sign-in · PRO & free credits' : '官方网页免 Key 授权 · PRO 与免费推理额度'
    });
  }
  if (canConnect('poe')) {
    list.push({
      id: 'poe',
      group: 'zero',
      name: isEn ? 'Poe Subscription' : 'Poe 订阅',
      shortSub: isEn ? 'OAuth · Poe subscription points' : '官方免 Key 授权 · Poe 订阅积分',
      desc: isEn ? 'OAuth sign-in · Subscription points' : '官方网页授权 · 直连 Poe 订阅积分'
    });
  }
  list.push({
    id: 'local-scan',
    group: 'zero',
    name: isEn ? 'Local Models (Ollama / LM Studio)' : '本地模型免 Key 一键扫描',
    shortSub: isEn ? 'Auto-detect Ollama (:11434) & LM Studio (:1234)' : '自动识别本机 Ollama / LM Studio · 零成本离线',
    desc: isEn ? 'Zero-key auto scan for local Ollama & LM Studio servers' : '一键扫描本机 Ollama / LM Studio，免 Key 离线直连'
  });

  list.push({
    id: 'smart-import',
    group: 'smart',
    name: isEn ? 'Smart Paste / Bulk Migrate (.env · Cherry · Chatbox)' : '⚡ 万能粘贴导入（自动识别 · 批量迁移）',
    shortSub: isEn ? 'Auto-detect any Key, .env, or Cherry Studio / Chatbox JSON' : '粘贴任意 Key / .env / Cherry Studio·Chatbox 配置，一键全导入',
    desc: isEn ? 'Paste any key, .env, URL|Key, or Cherry Studio / Chatbox export' : '粘贴任意 Key、.env、URL|Key 或 Cherry Studio / Chatbox 导出配置'
  });
  list.push({
    id: 'custom',
    group: 'smart',
    name: isEn ? 'Custom Relay / Enterprise Gateway' : '自定义中转 / 私有网关',
    shortSub: isEn ? 'New-API / One-API / LiteLLM / OpenAI & Anthropic protocols' : '兼容 New-API / One-API / LiteLLM · 双协议中转',
    desc: isEn ? 'Connect any custom OpenAI or Anthropic compatible endpoint' : '支持 OpenAI / Anthropic 双协议中转站与私有部署接口'
  });

  for (const spec of Object.values(DIRECT_PROVIDER_SPECS)) {
    list.push({
      id: spec.id,
      group: spec.group,
      name: spec.name,
      shortSub: isEn ? spec.shortSubEn : spec.shortSubZh,
      desc: isEn ? spec.subEn : spec.subZh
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
  let selectedProvider = canConnect('chatgpt') ? 'chatgpt' : 'openrouter';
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
    const groupTitles = isEn
      ? {
          zero: 'Zero-Key · One-Tap Login (Recommended)',
          smart: 'Smart Migrate & Custom Gateway',
          global: 'Global Direct API (Auto-Latest)',
          china: 'China Frontier Direct API (Auto-Latest)'
        }
      : {
          zero: '免填 API Key · 一键授权（推荐）',
          smart: '万能迁移 & 自定义中转',
          global: '海外前沿直连（实时拉取最新及未来版本）',
          china: '国产主力直连（实时拉取最新及未来版本）'
        };
    let lastGroup = '';
    const menuItemsHtml = choices.map(opt => {
      const head = opt.group && opt.group !== lastGroup
        ? `<div class="zg-sub-group">${esc(groupTitles[opt.group] || opt.group)}</div>`
        : '';
      lastGroup = opt.group || lastGroup;
      return `${head}<button type="button" class="zg-sub-opt${opt.id === cur.id ? ' on' : ''}" role="option" aria-selected="${opt.id === cur.id ? 'true' : 'false'}" data-pick-sub="${esc(opt.id)}">
        <span class="zg-txt">
          <strong>${esc(opt.name)}</strong>
          <span>${esc(opt.shortSub)}</span>
        </span>
        ${opt.id === cur.id ? CHECK : ''}
      </button>`;
    }).join('');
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
          ${menuItemsHtml}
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
      const subBadgeBg = id => id === 'chatgpt' ? '#10A37F' : id === 'claude' ? '#D97757' : id === 'copilot' ? '#24292F' : id === 'qwen' ? '#6366F1' : '#3B82F6';
      const subBadgeGlyph = id => id === 'chatgpt' ? 'G' : id === 'claude' ? 'C' : id === 'copilot' ? 'GH' : id === 'qwen' ? 'Q' : '✦';
      const subDisplayName = id => id === 'chatgpt' ? 'ChatGPT' : id === 'claude' ? 'Claude' : id === 'copilot' ? 'GitHub Copilot' : id === 'qwen' ? '通义千问 Qwen' : 'Gemini';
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
            ${ok ? `<div class="zg-def-row">
              <label class="zg-def">${esc(t('acct.defaultModel'))}
                <select data-def-acct="${esc(acc.id)}">${(acc.models || []).slice(0, 300).map(m => `<option value="${esc(m.id)}" ${def?.accountId === acc.id && def.model === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
              </label>
              <button type="button" class="zg-mini ghost" data-add-model="${esc(acc.id)}" title="${esc(isEn ? 'Add custom or preview model ID' : '手动添加新版本 / 自定义模型 ID')}">+ 模型</button>
            </div>` : ''}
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
    bindDirectConnect('[data-connect="nanogpt"]', () => connectNanoGPT());
    bindDirectConnect('[data-connect="huggingface"]', () => connectHuggingFace());
    bindDirectConnect('[data-connect="poe"]', () => connectPoe());
    bindDirectConnect('[data-connect="openrouter"]', () => connectOpenRouter());
    bindDirectConnect('[data-connect="local-scan"]', () => openLocalScanSheet());
    bindDirectConnect('[data-connect="smart-import"]', () => openSmartImportSheet());
    bindDirectConnect('[data-connect="custom"]', () => openCustomRelaySheet());
    for (const pid of Object.keys(DIRECT_PROVIDER_SPECS)) {
      bindDirectConnect(`[data-connect="${pid}"]`, () => openDirectKeySheet(pid));
    }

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
          } else if (DIRECT_PROVIDER_SPECS[acc.provider]) {
            await openDirectKeySheet(acc.provider, { accountId: acc.id });
          } else if (acc.provider === 'custom') {
            await openCustomRelaySheet(acc);
          } else if (acc.provider === 'ollama' || acc.provider === 'lmstudio') {
            await connectLocalProvider(acc.provider, { baseUrl: acc.baseUrl, label: acc.label });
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
    container.querySelectorAll('[data-add-model]').forEach(btn => {
      btn.onclick = async () => {
        const acc = listAccounts().find(a => a.id === btn.dataset.addModel);
        if (!acc) return;
        try {
          await openAddModelSheet(acc);
          draw();
          onChange?.();
        } catch (err) {
          if (err?.code !== 'CANCELLED' && err?.code !== 'DISMISSED') onError?.(String(err?.message || err));
        }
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
  const spec = DIRECT_PROVIDER_SPECS[providerId] || DIRECT_PROVIDER_SPECS.gemini;
  const label = spec.name;
  const inApp = isInAppAuthAvailable();
  const hasConsole = !!spec.consoleUrl;
  let manualOpen = !hasConsole;
  let awaitingAuth = false;
  let busy = false;
  let errMsg = '';
  let returnHandler = null;

  const stopListeners = () => {
    if (returnHandler) {
      window.removeEventListener('focus', returnHandler);
      document.removeEventListener('visibilitychange', returnHandler);
      returnHandler = null;
    }
  };

  return new Promise((resolve, reject) => {
    const mask = document.createElement('div');
    mask.className = 'zg-sheet-mask zg-top';
    document.body.appendChild(mask);

    const dismiss = () => {
      stopListeners();
      mask.remove();
      reject(Object.assign(new Error('dismissed'), { code: 'DISMISSED' }));
    };
    mask.addEventListener('click', e => { if (e.target === mask) dismiss(); });

    const verifyTokenAndClose = async rawToken => {
      busy = true;
      errMsg = '';
      drawSheet();
      try {
        const acc = await connectDirectProvider(providerId, rawToken, { accountId });
        stopListeners();
        mask.remove();
        resolve(acc);
      } catch (e) {
        busy = false;
        manualOpen = true;
        errMsg = String(e?.message || e);
        drawSheet();
      }
    };

    const tryClipboardAutoConnect = async (quiet = true) => {
      try {
        const clip = (await navigator.clipboard?.readText?.())?.trim() || '';
        const matched = clip && (matchesProviderToken(providerId, clip) || detectProviderFromKey(clip)?.provider === providerId);
        if (matched) {
          await verifyTokenAndClose(clip);
          return true;
        }
        if (!quiet) {
          errMsg = isEn
            ? `No ${label} credential found in clipboard yet. Copy it on the official page or paste manually below.`
            : `剪贴板里暂未识别到 ${label} 授权凭证；请在官方页点复制，或展开下方手动粘贴。`;
          drawSheet();
        }
      } catch {
        if (!quiet) {
          manualOpen = true;
          errMsg = isEn
            ? 'Browser blocked automatic clipboard read. Paste the copied credential below.'
            : '浏览器未授予剪贴板读取权限，请直接粘贴到下方输入框。';
          drawSheet();
        }
      }
      return false;
    };

    const subText = inApp
      ? (isEn
          ? `Sign in inside ${label}'s official page — Z-Bot automatically captures the credential so you never type keys manually.`
          : `点击下方将在应用内打开 ${label} 官方页，登录后自动识别并连接，全程无需手动填 Key。`)
      : (isEn
          ? `Open ${label}'s official page, sign in and copy the credential, then switch back to auto-connect.`
          : `点下方前往 ${label} 官方页，登录复制凭证后切回 Z-Bot 自动识别连接，不用手动输入。`);

    const zeroKeyHint = isEn
      ? 'Prefer zero setup? Use OpenRouter 1-Tap OAuth ›'
      : '不想开厂商控制台？改用 OpenRouter 一键免 Key 授权 ›';

    const drawSheet = () => {
      mask.innerHTML = `
        <div class="zg-sheet zg-pair" role="dialog" aria-modal="true" aria-label="${esc(label)}">
          <div class="zg-sheet-head">
            <h3>${esc(isEn ? `Connect ${label}` : `授权连接 ${label}`)}</h3>
            <button type="button" class="zg-close" data-x aria-label="${esc(t('settings.close'))}"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
          </div>
          <div class="zg-auth-hero">
            <span class="zg-ico" style="background:${esc(spec.bg || '#14171F')};color:${esc(spec.fg || '#fff')}">${spec.svg || ''}</span>
            <p class="zg-sub" style="margin:0;text-align:left">${esc(subText)}</p>
          </div>
          ${awaitingAuth ? `
            <div class="zg-auth-status">
              ${esc(isEn
                ? `Opened ${label} official page. After copying your credential, switch back or tap below to connect.`
                : `已打开 ${label} 官方页；复制凭证后切回 Z-Bot 将自动识别，也可点下方立即读取。`)}
            </div>
            <button type="button" class="zg-primary" data-clip-connect ${busy ? 'disabled' : ''}>
              ${esc(busy ? (isEn ? 'Verifying…' : '正在识别并验证…') : (isEn ? 'Auto-Capture & Connect Now' : '从剪贴板自动识别并连接'))}
            </button>
          ` : ''}
          ${hasConsole ? `
            <button type="button" class="${awaitingAuth ? 'zg-ghost' : 'zg-primary'}" data-auth-go ${busy ? 'disabled' : ''}>
              ${esc(busy && !awaitingAuth
                ? (isEn ? 'Authorizing…' : '正在拉起官方授权…')
                : (awaitingAuth
                    ? (isEn ? `Reopen ${label} Page ↗` : `重新打开 ${label} 官方页 ↗`)
                    : (isEn ? `One-Tap Authorize ${label}` : `前往 ${label} 一键授权`)))}
            </button>
          ` : ''}
          ${manualOpen ? `
            <div class="zg-form-stack" style="margin-top:12px">
              <input class="zg-key-inp" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(spec.placeholder || 'sk-...')}">
              <button type="button" class="zg-ghost" style="background:var(--app-fill);color:var(--app-fg);font-weight:600" data-ok ${busy ? 'disabled' : ''}>${esc(busy ? (isEn ? 'Verifying…' : '正在验证…') : (isEn ? 'Verify pasted credential' : '验证并连接'))}</button>
            </div>
          ` : `
            <button type="button" class="zg-manual-toggle" data-toggle-manual>${esc(isEn ? 'Already copied a credential? Paste it manually ▾' : '已有授权凭证？手动粘贴连接 ▾')}</button>
          `}
          <p class="zg-err${errMsg ? '' : ' hidden'}">${esc(errMsg)}</p>
          <button type="button" class="zg-link-quiet" data-to-openrouter>${esc(zeroKeyHint)}</button>
        </div>`;

      mask.querySelector('[data-x]').onclick = dismiss;
      mask.querySelector('[data-to-openrouter]').onclick = async () => {
        stopListeners();
        mask.remove();
        try { resolve(await connectOpenRouter()); } catch (e) { reject(e); }
      };

      mask.querySelector('[data-auth-go]')?.addEventListener('click', async () => {
        if (busy) return;
        errMsg = '';
        if (inApp) {
          busy = true;
          drawSheet();
          try {
            const acc = await connectProviderViaInAppAuth(providerId, { accountId });
            stopListeners();
            mask.remove();
            resolve(acc);
          } catch (e) {
            busy = false;
            if (e?.code !== 'CANCELLED') {
              errMsg = String(e?.message || e);
            }
            drawSheet();
          }
          return;
        }
        awaitingAuth = true;
        try { window.open(spec.consoleUrl, '_blank', 'noopener'); } catch {}
        stopListeners();
        returnHandler = () => {
          if (!document.hidden && awaitingAuth && !busy) {
            tryClipboardAutoConnect(true);
          }
        };
        window.addEventListener('focus', returnHandler);
        document.addEventListener('visibilitychange', returnHandler);
        drawSheet();
      });

      mask.querySelector('[data-clip-connect]')?.addEventListener('click', () => {
        if (!busy) tryClipboardAutoConnect(false);
      });

      mask.querySelector('[data-toggle-manual]')?.addEventListener('click', () => {
        manualOpen = true;
        drawSheet();
        setTimeout(() => mask.querySelector('.zg-key-inp')?.focus(), 40);
      });

      const okBtn = mask.querySelector('[data-ok]');
      const inp = mask.querySelector('.zg-key-inp');
      if (okBtn && inp) {
        okBtn.onclick = () => verifyTokenAndClose(inp.value);
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            verifyTokenAndClose(inp.value);
          }
        });
      }
    };

    drawSheet();
  });
}

function openSmartImportSheet() {
  const isEn = getLang() === 'en';
  return new Promise((resolve, reject) => {
    const mask = document.createElement('div');
    mask.className = 'zg-sheet-mask zg-top';
    mask.innerHTML = `
      <div class="zg-sheet zg-pair" role="dialog" aria-modal="true" aria-label="${esc(isEn ? 'Smart Bulk Import' : '万能粘贴导入')}">
        <div class="zg-sheet-head">
          <h3>${esc(isEn ? 'Smart Paste & Migrate' : '⚡ 万能粘贴导入')}</h3>
          <button type="button" class="zg-close" data-x aria-label="${esc(t('settings.close'))}"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
        </div>
        <p class="zg-sub">${esc(isEn
          ? 'Paste ANY API key, a full .env file, URL|Key lines, or Cherry Studio / Chatbox JSON export. Z-Bot auto-detects and imports everything in 1 tap.'
          : '粘贴任意 Key、整段 .env、接口|Key，或 Cherry Studio / Chatbox 导出的 JSON 配置，自动识别平台并批量导入、拉取最新模型。')}</p>
        <textarea class="zg-textarea" rows="5" spellcheck="false" placeholder="${esc(isEn
          ? 'Examples:\nsk-ant-... or AIza...\nDEEPSEEK_API_KEY=sk-...\nhttps://relay.example.com/v1|sk-...\nOr paste Cherry Studio / Chatbox JSON...'
          : '支持格式举例：\n• 直接贴任意 Key（sk-ant-... / AIza... / xai-...）\n• 整段 .env（DEEPSEEK_API_KEY=sk-...）\n• 中转站|Key（https://你的域名/v1|sk-...）\n• Cherry Studio / Chatbox 导出的 JSON 配置')}"></textarea>
        <div class="zg-detect-pills hidden"></div>
        <p class="zg-err hidden"></p>
        <div class="zg-row">
          <button type="button" class="zg-primary" data-ok>${esc(isEn ? 'Detect & Import All' : '自动识别并全部导入')}</button>
        </div>
        <button type="button" class="zg-link-quiet" data-zero-or>${esc(isEn ? 'No API keys? Sign in with OpenRouter (zero-key) ›' : '没有 Key？用 OpenRouter 一键免 Key 授权 ›')}</button>
      </div>`;
    document.body.appendChild(mask);
    const ta = mask.querySelector('.zg-textarea');
    const pillsEl = mask.querySelector('.zg-detect-pills');
    const err = mask.querySelector('.zg-err');
    const okBtn = mask.querySelector('[data-ok]');
    const dismiss = () => { mask.remove(); reject(Object.assign(new Error('dismissed'), { code: 'DISMISSED' })); };
    mask.querySelector('[data-x]').onclick = dismiss;
    mask.addEventListener('click', e => { if (e.target === mask) dismiss(); });
    mask.querySelector('[data-zero-or]').onclick = async () => {
      mask.remove();
      try { resolve(await connectOpenRouter()); } catch (e) { reject(e); }
    };
    const updatePreview = () => {
      const items = parseBulkImportInput(ta.value);
      if (!items.length) {
        pillsEl.classList.add('hidden');
        pillsEl.innerHTML = '';
        return;
      }
      pillsEl.classList.remove('hidden');
      pillsEl.innerHTML = items.map(it => `<span class="zg-detect-pill">${esc(it.name || it.provider)}</span>`).join('');
    };
    ta.addEventListener('input', updatePreview);
    okBtn.onclick = async () => {
      okBtn.disabled = true;
      okBtn.textContent = isEn ? 'Importing…' : '正在验证并导入…';
      err.classList.add('hidden');
      try {
        const res = await importBulkConfig(ta.value);
        mask.remove();
        resolve(res.imported[0]);
      } catch (e) {
        okBtn.disabled = false;
        okBtn.textContent = isEn ? 'Detect & Import All' : '自动识别并全部导入';
        err.textContent = String(e?.message || e);
        err.classList.remove('hidden');
      }
    };
    setTimeout(() => ta.focus(), 50);
  });
}

function openCustomRelaySheet(existingAcc = null) {
  const isEn = getLang() === 'en';
  let proto = existingAcc?.proto === 'anthropic' ? 'anthropic' : 'openai';
  return new Promise((resolve, reject) => {
    const mask = document.createElement('div');
    mask.className = 'zg-sheet-mask zg-top';
    mask.innerHTML = `
      <div class="zg-sheet zg-pair" role="dialog" aria-modal="true" aria-label="${esc(isEn ? 'Custom Relay' : '自定义中转 / 网关')}">
        <div class="zg-sheet-head">
          <h3>${esc(isEn ? 'Custom Relay / Enterprise API' : '自定义中转 / 私有网关')}</h3>
          <button type="button" class="zg-close" data-x aria-label="${esc(t('settings.close'))}"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
        </div>
        <p class="zg-sub">${esc(isEn
          ? 'Supports New-API, One-API, LiteLLM, Azure, or self-hosted gateways (OpenAI & Anthropic protocols).'
          : '兼容 New-API / One-API / LiteLLM / 企业网关，支持 OpenAI 与 Anthropic 双协议。')}</p>
        <div class="zg-form-stack">
          <input class="zg-key-inp" data-f-name type="text" placeholder="${esc(isEn ? 'Display name (e.g. Company Relay)' : '名称（选填，如：公司网关 / New-API）')}" value="${esc(existingAcc?.label || '')}">
          <input class="zg-key-inp" data-f-url type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://api.example.com/v1" value="${esc(existingAcc?.baseUrl || '')}">
          <input class="zg-key-inp" data-f-key type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(isEn ? 'API Key (sk-...)' : 'API Key（sk-...）')}">
          <div class="zg-proto-seg" role="group" aria-label="Protocol">
            <button type="button" data-proto="openai" class="${proto === 'openai' ? 'on' : ''}">${esc(isEn ? 'OpenAI Compatible' : 'OpenAI 兼容')}</button>
            <button type="button" data-proto="anthropic" class="${proto === 'anthropic' ? 'on' : ''}">${esc(isEn ? 'Anthropic Compatible' : 'Anthropic 兼容')}</button>
          </div>
          <input class="zg-key-inp" data-f-model type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(isEn ? 'Optional fallback model ID (e.g. gpt-6.2-astra)' : '可选：补充模型 ID（若未开放 /models 可手填）')}" value="${esc((existingAcc?.customModels || []).join(', '))}">
        </div>
        <p class="zg-err hidden"></p>
        <div class="zg-row" style="margin-top:12px">
          <button type="button" class="zg-primary" data-ok>${esc(isEn ? 'Verify & Connect' : '验证并连接')}</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const err = mask.querySelector('.zg-err');
    const okBtn = mask.querySelector('[data-ok]');
    const dismiss = () => { mask.remove(); reject(Object.assign(new Error('dismissed'), { code: 'DISMISSED' })); };
    mask.querySelector('[data-x]').onclick = dismiss;
    mask.addEventListener('click', e => { if (e.target === mask) dismiss(); });
    mask.querySelectorAll('[data-proto]').forEach(b => {
      b.onclick = () => {
        proto = b.dataset.proto === 'anthropic' ? 'anthropic' : 'openai';
        mask.querySelectorAll('[data-proto]').forEach(x => x.classList.toggle('on', x === b));
      };
    });
    okBtn.onclick = async () => {
      okBtn.disabled = true;
      okBtn.textContent = isEn ? 'Connecting…' : '正在验证…';
      err.classList.add('hidden');
      try {
        const acc = await connectCustomRelay({
          name: mask.querySelector('[data-f-name]').value,
          baseUrl: mask.querySelector('[data-f-url]').value,
          apiKey: mask.querySelector('[data-f-key]').value,
          proto,
          defaultModel: mask.querySelector('[data-f-model]').value,
          accountId: existingAcc?.id || ''
        });
        mask.remove();
        resolve(acc);
      } catch (e) {
        okBtn.disabled = false;
        okBtn.textContent = isEn ? 'Verify & Connect' : '验证并连接';
        err.textContent = String(e?.message || e);
        err.classList.remove('hidden');
      }
    };
    setTimeout(() => mask.querySelector('[data-f-url]').focus(), 50);
  });
}

function openLocalScanSheet() {
  const isEn = getLang() === 'en';
  return new Promise((resolve, reject) => {
    const mask = document.createElement('div');
    mask.className = 'zg-sheet-mask zg-top';
    mask.innerHTML = `
      <div class="zg-sheet zg-pair" role="dialog" aria-modal="true" aria-label="${esc(isEn ? 'Local Models' : '本地模型扫描')}">
        <div class="zg-sheet-head">
          <h3>${esc(isEn ? 'Zero-Key Local Models' : '本地模型免 Key 一键导入')}</h3>
          <button type="button" class="zg-close" data-x aria-label="${esc(t('settings.close'))}"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
        </div>
        <p class="zg-sub">${esc(isEn
          ? 'Scanning Ollama (127.0.0.1:11434) and LM Studio (127.0.0.1:1234) on this device…'
          : '正在自动扫描本机 Ollama（11434）与 LM Studio（1234），全程无需任何 API Key。')}</p>
        <div class="zg-local-results"></div>
        <p class="zg-err hidden"></p>
        <div class="zg-form-stack" style="margin-top:12px">
          <input class="zg-key-inp" data-local-url type="url" placeholder="http://127.0.0.1:11434/v1" value="http://127.0.0.1:11434/v1">
        </div>
        <div class="zg-row" style="margin-top:10px;gap:8px;display:flex">
          <button type="button" class="zg-ghost" data-rescan>${esc(isEn ? 'Rescan ↻' : '重新扫描 ↻')}</button>
          <button type="button" class="zg-primary" data-connect-custom-local>${esc(isEn ? 'Connect Custom Port' : '连接上方地址')}</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const listEl = mask.querySelector('.zg-local-results');
    const err = mask.querySelector('.zg-err');
    const dismiss = () => { mask.remove(); reject(Object.assign(new Error('dismissed'), { code: 'DISMISSED' })); };
    mask.querySelector('[data-x]').onclick = dismiss;
    mask.addEventListener('click', e => { if (e.target === mask) dismiss(); });

    const runScan = async () => {
      err.classList.add('hidden');
      listEl.innerHTML = `<div class="zg-sub" style="margin:8px 0">${esc(isEn ? 'Probing local ports…' : '正在探测本机模型服务…')}</div>`;
      const found = await scanLocalModelServers();
      if (!found.length) {
        listEl.innerHTML = `<div class="zg-sub" style="margin:8px 0">${esc(isEn
          ? 'No running Ollama or LM Studio detected yet. Start Ollama or LM Studio Local Server and tap Rescan, or connect a custom URL below.'
          : '暂未检测到运行中的 Ollama 或 LM Studio。启动它们后点「重新扫描」，或在下方填写局域网地址连接。')}</div>`;
        return;
      }
      listEl.innerHTML = found.map((srv, idx) => `
        <button type="button" class="zg-local-row" data-pick-local="${idx}">
          <span class="zg-txt">
            <strong>${esc(srv.name)}</strong>
            <span>${esc(isEn ? `${srv.models.length} models · ${srv.models.slice(0, 3).join(', ')}` : `发现 ${srv.models.length} 个模型 · ${srv.models.slice(0, 3).join(', ')}`)}</span>
          </span>
          ${CHEVRON}
        </button>`).join('');
      listEl.querySelectorAll('[data-pick-local]').forEach(btn => {
        btn.onclick = async () => {
          const srv = found[Number(btn.dataset.pickLocal)];
          if (!srv) return;
          btn.disabled = true;
          try {
            const acc = await connectLocalProvider(srv.provider, { baseUrl: srv.baseUrl, label: srv.name });
            mask.remove();
            resolve(acc);
          } catch (e) {
            btn.disabled = false;
            err.textContent = String(e?.message || e);
            err.classList.remove('hidden');
          }
        };
      });
    };

    mask.querySelector('[data-rescan]').onclick = runScan;
    mask.querySelector('[data-connect-custom-local]').onclick = async () => {
      const url = mask.querySelector('[data-local-url]').value.trim();
      const pid = url.includes('1234') ? 'lmstudio' : 'ollama';
      err.classList.add('hidden');
      try {
        const acc = await connectLocalProvider(pid, { baseUrl: url });
        mask.remove();
        resolve(acc);
      } catch (e) {
        err.textContent = String(e?.message || e);
        err.classList.remove('hidden');
      }
    };
    runScan();
  });
}

function openAddModelSheet(acc) {
  const isEn = getLang() === 'en';
  return new Promise((resolve, reject) => {
    const mask = document.createElement('div');
    mask.className = 'zg-sheet-mask zg-top';
    mask.innerHTML = `
      <div class="zg-sheet zg-pair" role="dialog" aria-modal="true">
        <div class="zg-sheet-head">
          <h3>${esc(isEn ? `Add Model ID · ${accountLabel(acc)}` : `补充新模型 · ${accountLabel(acc)}`)}</h3>
          <button type="button" class="zg-close" data-x aria-label="${esc(t('settings.close'))}"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
        </div>
        <p class="zg-sub">${esc(isEn
          ? 'Pin any newly released preview model or Volcengine Ark ep-... endpoint ID directly to this account.'
          : '填入刚发布的新模型代号（如 gpt-6.2-astra / claude-fable-5-2 / ep-...），随时超前启用无需等更新。')}</p>
        <input class="zg-key-inp" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="gpt-6.2-astra">
        <p class="zg-err hidden"></p>
        <div class="zg-row" style="margin-top:12px">
          <button type="button" class="zg-primary" data-ok>${esc(isEn ? 'Add & Set Active' : '添加并设为默认')}</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const inp = mask.querySelector('.zg-key-inp');
    const err = mask.querySelector('.zg-err');
    const dismiss = () => { mask.remove(); reject(Object.assign(new Error('dismissed'), { code: 'DISMISSED' })); };
    mask.querySelector('[data-x]').onclick = dismiss;
    mask.addEventListener('click', e => { if (e.target === mask) dismiss(); });
    const submit = () => {
      try {
        const updated = addCustomModelToAccount(acc.id, inp.value, { makeDefault: true });
        mask.remove();
        resolve(updated);
      } catch (e) {
        err.textContent = String(e?.message || e);
        err.classList.remove('hidden');
      }
    };
    mask.querySelector('[data-ok]').onclick = submit;
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    setTimeout(() => inp.focus(), 50);
  });
}
