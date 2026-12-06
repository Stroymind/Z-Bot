import { allModelOptions, connectDesktop, getDefaultBinding, hasUsableAccount, listAccounts, refreshModels } from './accounts.js';
import { fetchLocalSubscriptions, openAccountsSheet } from './ai-accounts-ui.js';
import { ALL_SHAPES, EYE_STYLES, getActiveBot, listBots, listGroups, listPlugins, renderBotSvg, triggerBotGaze, triggerBotMood, updateBotAi } from './bots.js';
import { getLang } from './i18n.js';
import { appearancePref, setAppearancePref } from './settings.js';

const FIFO_KEY = 'zbot-fifo-queue-v1';
const DIM_KEY = 'zbot-desktop-dim-v1';
const PHI = 1.61803398875;
const RATIO = Math.pow(PHI, -0.85);
const HERO_D = 200;
const VISIBLE_SPAN = 4;

// Exact Golden-Ratio perspective amphitheater coordinates for k in [0..4]:
// D_k = D_0 * PHI^(-0.85 * k), gap_k = 28 * PHI^(-0.85 * (k - 1)), y(x) = 24 - 84 * (x / x_4)^2
const ARC_HALF_TABLE = (() => {
  const rows = [{ k: 0, x: 0, scale: 1, radius: HERO_D / 2 }];
  for (let k = 1; k <= VISIBLE_SPAN + 1; k++) {
    const prev = rows[k - 1];
    const scale = Math.pow(RATIO, k);
    const radius = (HERO_D * scale) / 2;
    const gap = 28 * Math.pow(RATIO, k - 1);
    rows.push({ k, x: prev.x + prev.radius + gap + radius, scale, radius });
  }
  const xMax = rows[VISIBLE_SPAN].x;
  return rows.map(r => ({
    ...r,
    x: Math.round(r.x),
    y: Math.round(24 - 84 * Math.pow(r.x / xMax, 2))
  }));
})();

function arcPoseForOffset(offset) {
  const sign = offset < 0 ? -1 : 1;
  const absK = Math.min(VISIBLE_SPAN + 1, Math.abs(offset));
  const row = ARC_HALF_TABLE[absK] || ARC_HALF_TABLE[ARC_HALF_TABLE.length - 1];
  const off = absK > VISIBLE_SPAN;
  return {
    x: sign * row.x,
    y: row.y,
    scale: Number(row.scale.toFixed(4)),
    opacity: off ? 0 : Number((1 - absK * 0.13).toFixed(2)),
    zIndex: 24 - absK * 4,
    off
  };
}

const FLAT_PALETTE = [
  '#3B82F6', '#FF5A5F', '#0EA5E9', '#10B981', '#8B5CF6',
  '#EC4899', '#06B6D4', '#F97316', '#6366F1', '#14B8A6', '#E11D48'
];

export function isDesktopAppMode() {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(location.search);
  return q.get('desktop') === '1' || !!window.ZbotNativeDesktop;
}

function loadQueue() {
  try {
    const arr = JSON.parse(localStorage.getItem(FIFO_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveQueue(arr) {
  try { localStorage.setItem(FIFO_KEY, JSON.stringify(arr.slice(0, 30))); } catch {}
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function isDesktopReaderMode() {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(location.search).get('reader') === '1';
}

export function initDesktopWorkspace(hooks = {}) {
  if (!isDesktopAppMode()) return null;
  if (isDesktopReaderMode()) {
    document.documentElement.classList.add('zbot-desktop-reader', 'legacy-reader-home');
    document.documentElement.classList.remove('gate-locked');
    document.getElementById('auth-gate')?.classList.add('hidden');
    if (!localStorage.getItem('rr-appearance')) setAppearancePref('light');
    fetchLocalSubscriptions(false).then(subs => {
      if ((subs?.providers || []).some(p => p.loggedIn) && !hasUsableAccount()) {
        connectDesktop('').catch(() => {});
      }
    }).catch(() => {});
    let dragDepth = 0;
    window.addEventListener('dragenter', e => {
      if (e.dataTransfer?.types?.includes('Files')) { dragDepth++; document.documentElement.classList.add('zbot-drop-active'); }
    });
    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) document.documentElement.classList.remove('zbot-drop-active');
    });
    window.addEventListener('dragover', e => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    });
    window.addEventListener('drop', e => {
      dragDepth = 0;
      document.documentElement.classList.remove('zbot-drop-active');
      const files = e.dataTransfer?.files;
      if (files && files.length) {
        e.preventDefault();
        const inp = document.getElementById('file-input');
        if (inp) {
          const dt = new DataTransfer();
          for (const f of files) dt.items.add(f);
          inp.files = dt.files;
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    });
    return { refresh: () => {}, syncSubscriptions: () => {} };
  }
  document.documentElement.classList.add('zbot-desktop');

  if (!localStorage.getItem('rr-appearance')) {
    setAppearancePref('dark');
  }

  const lib = document.getElementById('library');
  if (!lib) return null;

  let dimMode = localStorage.getItem(DIM_KEY) === 'flat' ? 'flat' : 'plush';
  let stageOrder = ALL_SHAPES.slice(0, 11).map((sh, idx) => ({
    shapeId: sh.id,
    label: sh.label,
    flatLabel: sh.flatLabel,
    plushAccent: sh.nativeAccent,
    flatAccent: FLAT_PALETTE[idx % FLAT_PALETTE.length],
    eye: EYE_STYLES[idx % EYE_STYLES.length].id
  }));
  const mossIdx = stageOrder.findIndex(x => x.shapeId === 'moss');
  if (mossIdx > 0) {
    const [m] = stageOrder.splice(mossIdx, 1);
    stageOrder.unshift(m);
  }

  const shell = document.createElement('div');
  shell.id = 'zd-shell';
  shell.className = 'zd-shell';
  shell.innerHTML = `
    <header class="zd-topbar" aria-label="Zbot Console">
      <div class="zd-top-left">
        <button type="button" class="zd-brand-btn" id="zd-brand-home" title="回到主页">
          <span id="zd-brand-ico">${renderBotSvg('moss', '#5D7556', 'zd-logo', { styleMode: dimMode })}</span>
          <span>Zbot</span>
        </button>
        <div class="zd-dim-switch" id="zd-dim-switch" role="tablist" aria-label="切换 3D 与 2D 视图">
          <button type="button" class="zd-dim-opt ${dimMode === 'plush' ? 'on' : ''}" data-dim="plush" role="tab" aria-selected="${dimMode === 'plush'}">3D 毛绒</button>
          <button type="button" class="zd-dim-opt ${dimMode === 'flat' ? 'on' : ''}" data-dim="flat" role="tab" aria-selected="${dimMode === 'flat'}">2D 几何</button>
        </div>
      </div>

      <div class="zd-top-center">
        <button type="button" class="zd-tele-pill" id="zd-btn-subs" title="管理订阅额度">
          <i class="zd-sub-dot" id="zd-sub-dot"></i>
          <span id="zd-showcase-stat">正在识别本机订阅…</span>
        </button>
      </div>

      <div class="zd-top-right">
        <button type="button" class="zd-top-tool" data-zd-nav="automations" title="定时任务">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.8 2M9 3h6"/></svg>
          <span>定时</span>
        </button>
        <button type="button" class="zd-top-tool" data-zd-nav="plugins" title="插件管理">
          <svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><path d="M16.8 13.8v6M13.8 16.8h6"/></svg>
          <span>插件</span>
        </button>
        <button type="button" class="zd-top-tool" data-zd-nav="memory" title="记忆库">
          <svg viewBox="0 0 24 24"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>
          <span>记忆</span>
        </button>
        <button type="button" class="zd-top-tool zd-top-ico" id="zd-btn-pair" title="连接手机端">
          <svg viewBox="0 0 24 24"><rect x="7" y="2.8" width="10" height="18.4" rx="2.4"/><path d="M10.5 18h3"/></svg>
        </button>
        <button type="button" class="zd-top-tool zd-top-ico" id="zd-btn-theme" title="切换深浅外观">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>
        </button>
        <button type="button" class="zd-top-tool zd-top-ico" id="zd-btn-settings" title="设置">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>
        </button>
      </div>
    </header>

    <main class="zd-stage" id="zd-stage">
      <div class="zd-showcase" id="zd-showcase" data-dim="${dimMode}">
        <div class="zd-constellation" id="zd-constellation"></div>
        <div class="zd-hero-meta">
          <button type="button" class="zd-step-btn" id="zd-arc-prev" aria-label="上一个角色">‹</button>
          <div class="zd-hero-tag" id="zd-hero-tag"></div>
          <button type="button" class="zd-step-btn" id="zd-arc-next" aria-label="下一个角色">›</button>
        </div>
        <form class="zd-cmd-bar" id="zd-stage-form">
          <input id="zd-stage-input" type="text" placeholder="输入助手名字或定位，回车即建…" autocomplete="off">
          <button type="button" class="zd-showcase-btn ghost" id="zd-btn-import" title="一键导入 Grok-Bot / OpenBot 压缩包或 JSON">导入</button>
          <button type="button" class="zd-showcase-btn ghost" id="zd-btn-newgroup">群聊</button>
          <button type="submit" class="zd-showcase-btn" id="zd-cta-newbot">+ 新建助手</button>
        </form>
      </div>
      <div class="zd-chat-host hidden" id="zd-chat-host"></div>
      <aside class="zd-plugin-dock hidden" id="zd-plugin-dock">
        <div class="zd-dock-head">
          <strong id="zd-dock-title">插件</strong>
          <button type="button" class="zd-pill" id="zd-dock-close">关闭</button>
        </div>
        <iframe class="zd-dock-frame" id="zd-dock-frame" sandbox="allow-scripts"></iframe>
      </aside>
    </main>

    <div class="zd-pair-pop hidden" id="zd-pair-pop" role="dialog" aria-label="手机配对码">
      <div class="zd-pair-pop-title">连接手机端 Zbot</div>
      <p class="zd-pair-pop-sub">在手机端选择「电脑端 Zbot 订阅」并输入下方配对码即可共享本机订阅。</p>
      <div class="zd-pair-code-box">
        <code id="zd-pair-code">------</code>
        <button type="button" class="zd-pair-copy-btn" id="zd-copy-pair">复制</button>
      </div>
    </div>

    <nav class="zd-dock hidden" id="zd-dock" aria-label="已创建的助手">
      <div class="zd-dock-roster" id="zd-roster-wrap"></div>
      <span class="zd-dock-sep" aria-hidden="true"></span>
      <button type="button" class="zd-dock-act" id="zd-btn-newbot" title="新建助手">
        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
      </button>
      <button type="button" class="zd-dock-act" id="zd-dock-newgroup" title="创建群聊">
        <svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="3.2"/><circle cx="16.5" cy="10" r="2.6"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M14 19a4.5 4.5 0 0 1 7.5-2.5"/></svg>
      </button>
    </nav>
  `;
  lib.prepend(shell);

  const rosterEl = document.getElementById('zone-bot-roster');
  const rosterWrap = shell.querySelector('#zd-roster-wrap');
  if (rosterEl && rosterWrap) {
    rosterWrap.appendChild(rosterEl);
  }

  const chatModal = document.getElementById('zone-chat-modal');
  const chatHost = shell.querySelector('#zd-chat-host');
  if (chatModal && chatHost) {
    chatHost.appendChild(chatModal);
  }

  let activeIdx = 0;
  const constellationEl = shell.querySelector('#zd-constellation');
  const heroTagEl = shell.querySelector('#zd-hero-tag');

  const wrapOffset = (idx, center, total) => {
    let d = idx - center;
    const half = Math.floor(total / 2);
    if (d > half) d -= total;
    if (d < -half) d += total;
    return d;
  };

  const applyArcPositions = () => {
    if (!constellationEl) return;
    const isFlat = dimMode === 'flat';
    const total = stageOrder.length;
    const hero = stageOrder[activeIdx];
    if (heroTagEl && hero) {
      heroTagEl.innerHTML = `<strong>${esc(isFlat ? hero.flatLabel : hero.label)}</strong><span>${isFlat ? '2D 几何' : '3D 毛绒'}</span>`;
    }
    const brandIco = shell.querySelector('#zd-brand-ico');
    if (brandIco && hero) {
      brandIco.innerHTML = renderBotSvg(hero.shapeId, isFlat ? hero.flatAccent : hero.plushAccent, 'zd-logo', {
        styleMode: dimMode,
        flatDesign: hero.eye
      });
    }
    constellationEl.querySelectorAll('.zd-arc-item').forEach(btn => {
      const i = Number(btn.dataset.arcIdx);
      const off = wrapOffset(i, activeIdx, total);
      const pose = arcPoseForOffset(off);
      btn.style.setProperty('--ax', `${pose.x}px`);
      btn.style.setProperty('--ay', `${pose.y}px`);
      btn.style.setProperty('--as', String(pose.scale));
      btn.style.opacity = String(pose.opacity);
      btn.style.zIndex = String(pose.zIndex);
      btn.dataset.arcOffset = String(off);
      btn.classList.toggle('is-hero', off === 0);
      btn.classList.toggle('is-off', pose.off);
      if (off === 0) btn.id = 'zd-hero-bot';
      else if (btn.id === 'zd-hero-bot') btn.removeAttribute('id');
    });
  };

  const renderConstellation = () => {
    if (!constellationEl) return;
    const isFlat = dimMode === 'flat';
    const showcase = shell.querySelector('#zd-showcase');
    if (showcase) showcase.dataset.dim = dimMode;

    // Exact parabola baseline path through (-470, 215 - 58 + 20) .. (0, 215 + 24 + 98) .. (+470, ...)
    const xEnd = ARC_HALF_TABLE[VISIBLE_SPAN].x;
    const cx = 540;
    const cy = 215;
    const yEdge = cy + ARC_HALF_TABLE[VISIBLE_SPAN].y + ARC_HALF_TABLE[VISIBLE_SPAN].radius + 14;
    const yMidCtrl = cy + 24 + HERO_D / 2 + 120;
    constellationEl.innerHTML = `
      <svg class="zd-arc-track" viewBox="0 0 1080 430" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <path d="M ${cx - xEnd} ${yEdge} Q ${cx} ${yMidCtrl} ${cx + xEnd} ${yEdge}"/>
      </svg>
      <span class="zd-hero-glow" aria-hidden="true"></span>
      ${stageOrder.map((item, idx) => `
        <button type="button" class="zd-arc-item" data-arc-idx="${idx}" title="${esc(isFlat ? item.flatLabel : item.label)}">
          ${renderBotSvg(item.shapeId, isFlat ? item.flatAccent : item.plushAccent, `zd-arc-${idx}`, {
            styleMode: dimMode,
            flatDesign: item.eye
          })}
        </button>
      `).join('')}
    `;
    applyArcPositions();

    constellationEl.querySelectorAll('.zd-arc-item').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.arcIdx);
        if (idx === activeIdx) {
          const g = btn.querySelector('.bot-glyph');
          if (g) triggerBotMood(g, Math.random() < 0.5 ? 'hop' : 'laugh');
          return;
        }
        activeIdx = idx;
        applyArcPositions();
        const heroBtn = constellationEl.querySelector('#zd-hero-bot .bot-glyph');
        if (heroBtn) setTimeout(() => triggerBotMood(heroBtn, 'hop'), 180);
      };
    });
  };
  renderConstellation();

  const stepArc = delta => {
    activeIdx = (activeIdx + delta + stageOrder.length) % stageOrder.length;
    applyArcPositions();
  };
  shell.querySelector('#zd-arc-prev')?.addEventListener('click', () => stepArc(-1));
  shell.querySelector('#zd-arc-next')?.addEventListener('click', () => stepArc(1));
  let wheelLockAt = 0;
  shell.querySelector('#zd-showcase')?.addEventListener('wheel', e => {
    const now = Date.now();
    if (now - wheelLockAt < 220) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(d) > 12) {
      wheelLockAt = now;
      stepArc(d > 0 ? 1 : -1);
    }
  }, { passive: true });
  document.addEventListener('keydown', e => {
    const showcase = shell.querySelector('#zd-showcase');
    if (!showcase || showcase.classList.contains('hidden')) return;
    if (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
    if (e.key === 'ArrowLeft') stepArc(-1);
    else if (e.key === 'ArrowRight') stepArc(1);
  });

  shell.querySelector('#zd-showcase')?.addEventListener('pointermove', e => {
    const heroG = constellationEl?.querySelector('#zd-hero-bot .bot-glyph');
    if (!heroG) return;
    const rect = heroG.getBoundingClientRect();
    const dx = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width / 2)) / 240));
    const dy = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height / 2)) / 200));
    triggerBotGaze(heroG, dx * 3.8, dy * 2.8, 1200, dx * 2.1, dy * 1.6, dx * 2.4);
  });

  shell.querySelectorAll('[data-dim]').forEach(btn => {
    btn.onclick = () => {
      const next = btn.dataset.dim === 'flat' ? 'flat' : 'plush';
      if (next === dimMode) return;
      dimMode = next;
      try { localStorage.setItem(DIM_KEY, dimMode); } catch {}
      shell.querySelectorAll('[data-dim]').forEach(b => {
        const active = b.dataset.dim === dimMode;
        b.classList.toggle('on', active);
        b.setAttribute('aria-selected', String(active));
      });
      renderConstellation();
    };
  });

  const openNewBotWithPrefill = (prefillName = '', initialAi = null) => {
    const hero = stageOrder[activeIdx] || stageOrder[0];
    const isFlat = dimMode === 'flat';
    hooks.openNewBot?.({
      prefillName: String(prefillName || '').trim().slice(0, 32),
      initialShape: hero?.shapeId || 'buddy',
      initialAccent: hero ? (isFlat ? hero.flatAccent : hero.plushAccent) : '#CE8E5E',
      initialStyleMode: dimMode,
      initialFlatDesign: hero?.eye || 'default',
      initialAi
    });
  };

  shell.querySelector('#zd-stage-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const inp = shell.querySelector('#zd-stage-input');
    const val = String(inp?.value || '').trim();
    if (inp) inp.value = '';
    openNewBotWithPrefill(val);
  });

  shell.querySelector('#zd-brand-home')?.addEventListener('click', () => {
    if (chatModal && !chatModal.classList.contains('hidden')) {
      chatModal.classList.add('hidden');
      refreshHeaderBar();
    }
  });

  const chatRight = chatModal?.querySelector('.bot-chat-right');
  let headTools = null;
  let modelPop = document.getElementById('zd-model-pop');
  if (!modelPop) {
    modelPop = document.createElement('div');
    modelPop.id = 'zd-model-pop';
    modelPop.className = 'zd-model-pop hidden';
    document.body.appendChild(modelPop);
  }
  if (chatRight) {
    headTools = document.createElement('div');
    headTools.className = 'zd-head-tools';
    headTools.innerHTML = `
      <button type="button" class="zd-pill" id="zd-model-pill" title="切换当前助手的订阅模型">
        <i class="zd-pill-dot" id="zd-model-dot"></i>
        <span id="zd-model-lbl">选择模型</span>
        <span>▾</span>
      </button>
      <button type="button" class="zd-pill zd-pill-muted" id="zd-ctx-pill" title="点击精简长对话上下文">上下文 0%</button>
      <button type="button" class="zd-pill zd-pill-muted" id="zd-split-btn" title="在右侧分屏打开插件">分屏插件</button>
    `;
    chatRight.prepend(headTools);
  }

  let latestSubs = null;

  const syncSubscriptionsAuto = async () => {
    latestSubs = await fetchLocalSubscriptions(false);
    const dot = shell.querySelector('#zd-sub-dot');
    const statEl = shell.querySelector('#zd-showcase-stat');
    const codeEl = shell.querySelector('#zd-pair-code');
    if (latestSubs?.pairCode && codeEl) {
      codeEl.textContent = `${latestSubs.pairCode.slice(0, 3)} ${latestSubs.pairCode.slice(3)}`;
    }
    const activeProviders = (latestSubs?.providers || []).filter(p => p.loggedIn);
    if (dot) dot.classList.toggle('ok', activeProviders.length > 0 || hasUsableAccount());
    if (statEl) {
      if (activeProviders.length > 0) {
        const names = activeProviders.map(p => (
          p.id === 'chatgpt' ? 'ChatGPT'
            : p.id === 'claude' ? 'Claude'
              : p.id === 'copilot' ? 'Copilot'
                : 'Gemini'
        )).join(' · ');
        statEl.textContent = `${names} · ${latestSubs.totalModels} 模型`;
      } else {
        statEl.textContent = '连接订阅额度';
      }
    }
    if (activeProviders.length > 0 && !hasUsableAccount() && document.getElementById('auth-gate')?.classList.contains('hidden')) {
      try {
        await connectDesktop('');
        refreshHeaderBar();
      } catch {}
    } else if (hasUsableAccount() && activeProviders.length > 0) {
      const deskAcc = listAccounts().find(a => a.provider === 'desktop');
      if (deskAcc && (deskAcc.models?.length || 0) !== latestSubs.totalModels) {
        try { await refreshModels(deskAcc.id); refreshHeaderBar(); } catch {}
      }
    }
  };

  const refreshHeaderBar = () => {
    const isChatVisible = chatModal && !chatModal.classList.contains('hidden');
    shell.querySelector('#zd-showcase')?.classList.toggle('hidden', !!isChatVisible);
    shell.querySelector('#zd-chat-host')?.classList.toggle('hidden', !isChatVisible);

    const hasRosterItems = listBots().length > 0 || listGroups().length > 0;
    shell.querySelector('#zd-dock')?.classList.toggle('hidden', !hasRosterItems);

    if (!isChatVisible || !headTools) return;
    const activeGroup = hooks.getActiveGroupId?.();
    const modelPill = headTools.querySelector('#zd-model-pill');
    const modelLbl = headTools.querySelector('#zd-model-lbl');
    const modelDot = headTools.querySelector('#zd-model-dot');
    const ctxPill = headTools.querySelector('#zd-ctx-pill');

    if (activeGroup) {
      modelPill.classList.add('hidden');
    } else {
      modelPill.classList.remove('hidden');
      const bot = getActiveBot();
      const opts = allModelOptions();
      const def = getDefaultBinding();
      const curModelId = bot?.ai?.model || def?.model || opts[0]?.model || '';
      const matched = opts.find(o => o.model === curModelId);
      if (matched) {
        modelLbl.textContent = matched.name;
        modelDot.className = 'zd-pill-dot' + (
          curModelId.startsWith('claude:') ? ' claude'
            : curModelId.startsWith('gemini:') ? ' gemini'
              : curModelId.startsWith('copilot:') ? ' copilot'
                : ''
        );
      } else {
        modelLbl.textContent = getLang() === 'en' ? 'Connect subscription' : '连接订阅额度';
        modelDot.className = 'zd-pill-dot';
      }
    }

    const thread = hooks.getActiveThread?.();
    if (thread && ctxPill) {
      const chars = (thread.messages || []).reduce((n, m) => n + String(m?.content || '').length, 0);
      const pct = Math.min(99, Math.max(1, Math.round((chars / 32000) * 100)));
      ctxPill.textContent = (thread.messages || []).length
        ? `上下文 ${pct}%`
        : '新会话';
    }
  };

  const renderQueueBar = () => {
    const qBar = document.getElementById('zone-chat-queue');
    if (!qBar) return;
    const q = loadQueue();
    const curTarget = hooks.getActiveGroupId?.() || getActiveBot()?.id || '';
    const mine = q.filter(item => item.targetId === curTarget);
    if (!mine.length) {
      if (!chatModal?.classList.contains('thinking')) qBar.classList.add('hidden');
      return;
    }
    qBar.classList.remove('hidden');
    qBar.innerHTML = `
      <span>等待中 - 当前任务结束后自动发送（队列 ${mine.length} 条：「${esc(mine[0].text.slice(0, 24))}」）</span>
      <button type="button" class="zd-q-cancel" id="zd-clear-queue">清空队列</button>
    `;
    qBar.querySelector('#zd-clear-queue')?.addEventListener('click', () => {
      saveQueue(loadQueue().filter(item => item.targetId !== curTarget));
      renderQueueBar();
    });
  };

  let drainingQueue = false;
  const drainNextInQueue = async () => {
    if (drainingQueue || chatModal?.classList.contains('thinking')) return;
    const q = loadQueue();
    if (!q.length) { renderQueueBar(); return; }
    const next = q.shift();
    saveQueue(q);
    renderQueueBar();
    drainingQueue = true;
    try {
      await hooks.sendQueuedMessage?.(next);
    } finally {
      drainingQueue = false;
      renderQueueBar();
      if (loadQueue().length && !chatModal?.classList.contains('thinking')) {
        setTimeout(drainNextInQueue, 180);
      }
    }
  };

  const chatForm = document.getElementById('zone-chat-form');
  chatForm?.addEventListener('submit', e => {
    if (!chatModal?.classList.contains('thinking')) return;
    const inp = document.getElementById('zone-chat-input');
    const txt = String(inp?.value || '').trim();
    if (!txt) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const groupId = hooks.getActiveGroupId?.() || '';
    const botId = getActiveBot()?.id || '';
    const q = loadQueue();
    q.push({
      id: `q-${Date.now()}`,
      targetType: groupId ? 'group' : 'bot',
      targetId: groupId || botId,
      text: txt,
      at: Date.now()
    });
    saveQueue(q);
    if (inp) {
      inp.value = '';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    renderQueueBar();
  }, true);

  headTools?.querySelector('#zd-model-pill')?.addEventListener('click', e => {
    e.stopPropagation();
    const opts = allModelOptions();
    if (!opts.length) {
      openAccountsSheet({ onClose: () => { syncSubscriptionsAuto(); refreshHeaderBar(); } });
      return;
    }
    if (!modelPop.classList.contains('hidden')) {
      modelPop.classList.add('hidden');
      return;
    }
    const bot = getActiveBot();
    if (!bot) return;
    const curModel = bot.ai?.model || getDefaultBinding()?.model || '';
    const groups = new Map();
    for (const o of opts) {
      const grp = o.model.startsWith('claude:') ? 'Claude 订阅'
        : o.model.startsWith('gemini:') ? 'Gemini 订阅'
          : o.model.startsWith('copilot:') ? 'GitHub Copilot 订阅'
            : o.provider === 'nanogpt' ? 'NanoGPT 订阅'
              : o.provider === 'huggingface' ? 'Hugging Face PRO'
                : o.provider === 'poe' ? 'Poe 订阅'
                  : o.provider === 'openrouter' ? 'OpenRouter'
                    : 'ChatGPT 订阅';
      if (!groups.has(grp)) groups.set(grp, []);
      groups.get(grp).push(o);
    }
    modelPop.innerHTML = [...groups.entries()].map(([gName, items]) => `
      <div class="zd-mp-group">${esc(gName)}</div>
      ${items.map(it => `
        <button type="button" class="zd-mp-opt ${it.model === curModel ? 'on' : ''}" data-pick-acc="${esc(it.accountId)}" data-pick-mod="${esc(it.model)}">
          <span>${esc(it.name)}</span>
          ${it.model === curModel ? '<span>✓</span>' : ''}
        </button>
      `).join('')}
    `).join('');
    const rect = e.currentTarget.getBoundingClientRect();
    modelPop.style.top = `${Math.round(rect.bottom + 6)}px`;
    modelPop.style.left = `${Math.max(12, Math.round(rect.right - 260))}px`;
    modelPop.classList.remove('hidden');
    modelPop.querySelectorAll('[data-pick-mod]').forEach(btn => {
      btn.onclick = () => {
        updateBotAi(bot.id, { accountId: btn.dataset.pickAcc, model: btn.dataset.pickMod });
        modelPop.classList.add('hidden');
        hooks.onBotUpdated?.();
        refreshHeaderBar();
      };
    });
  });

  document.addEventListener('click', e => {
    if (modelPop && !modelPop.classList.contains('hidden') && !e.target.closest('#zd-model-pop, #zd-model-pill')) {
      modelPop.classList.add('hidden');
    }
  });

  headTools?.querySelector('#zd-ctx-pill')?.addEventListener('click', () => {
    const compacted = hooks.compactActiveThread?.();
    const pill = headTools.querySelector('#zd-ctx-pill');
    if (pill) {
      pill.textContent = compacted ? '已精简 ✓' : '上下文精炼';
      setTimeout(refreshHeaderBar, 1400);
    }
  });

  headTools?.querySelector('#zd-split-btn')?.addEventListener('click', async () => {
    const dock = shell.querySelector('#zd-plugin-dock');
    if (!dock) return;
    if (!dock.classList.contains('hidden')) {
      dock.classList.add('hidden');
      return;
    }
    const bundles = listPlugins().filter(p => (p.hasBundle || p.builtinAction === 'bundle' || p.protocol === 'zbot_bundle') && p.enabled !== false);
    if (!bundles.length) {
      hooks.openPluginsManager?.();
      return;
    }
    const html = await hooks.readPluginBundleHtml?.(bundles[0].id);
    if (html) {
      shell.querySelector('#zd-dock-title').textContent = bundles[0].name || '插件';
      shell.querySelector('#zd-dock-frame').srcdoc = html;
      dock.classList.remove('hidden');
    } else {
      hooks.openPluginsManager?.();
    }
  });

  shell.querySelector('#zd-dock-close')?.addEventListener('click', () => {
    shell.querySelector('#zd-plugin-dock')?.classList.add('hidden');
    const f = shell.querySelector('#zd-dock-frame');
    if (f) f.srcdoc = '';
  });

  shell.querySelectorAll('[data-zd-nav]').forEach(btn => {
    btn.onclick = () => {
      const act = btn.dataset.zdNav;
      if (act === 'automations') hooks.openAutomations?.();
      else if (act === 'plugins') hooks.openPluginsManager?.();
      else if (act === 'memory') hooks.openMemory?.();
    };
  });

  shell.querySelector('#zd-btn-subs')?.addEventListener('click', () => {
    openAccountsSheet({
      onClose: () => { syncSubscriptionsAuto(); refreshHeaderBar(); },
      onCreateWithModel: ai => openNewBotWithPrefill('', ai)
    });
  });
  shell.querySelector('#zd-btn-theme')?.addEventListener('click', () => {
    const cur = appearancePref();
    const isDarkNow = document.documentElement.classList.contains('appearance-dark');
    setAppearancePref(cur === 'dark' || isDarkNow ? 'light' : 'dark');
  });
  shell.querySelector('#zd-btn-settings')?.addEventListener('click', () => hooks.openSettings?.());
  shell.querySelector('#zd-btn-import')?.addEventListener('click', () => hooks.openImportPack?.({ defaultStyleMode: dimMode }));
  shell.querySelector('#zd-btn-newbot')?.addEventListener('click', () => openNewBotWithPrefill(''));
  shell.querySelector('#zd-btn-newgroup')?.addEventListener('click', () => hooks.openNewGroup?.());
  shell.querySelector('#zd-dock-newgroup')?.addEventListener('click', () => hooks.openNewGroup?.());

  let packDragDepth = 0;
  window.addEventListener('dragenter', e => {
    if (document.documentElement.classList.contains('in-bot-reader')) return;
    if (e.dataTransfer?.types?.includes('Files')) {
      packDragDepth++;
      document.documentElement.classList.add('zbot-pack-drop-active');
    }
  });
  window.addEventListener('dragleave', () => {
    packDragDepth = Math.max(0, packDragDepth - 1);
    if (packDragDepth === 0) document.documentElement.classList.remove('zbot-pack-drop-active');
  });
  window.addEventListener('dragover', e => {
    if (document.documentElement.classList.contains('in-bot-reader')) return;
    if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
  });
  window.addEventListener('drop', e => {
    packDragDepth = 0;
    document.documentElement.classList.remove('zbot-pack-drop-active');
    if (document.documentElement.classList.contains('in-bot-reader')) return;
    const files = [...(e.dataTransfer?.files || [])];
    const packFile = files.find(f => /\.(zip|json|md|txt)$/i.test(f?.name || ''));
    if (packFile) {
      e.preventDefault();
      hooks.openImportPack?.({ preloadedFile: packFile, defaultStyleMode: dimMode });
    }
  });

  const pairPop = shell.querySelector('#zd-pair-pop');
  shell.querySelector('#zd-btn-pair')?.addEventListener('click', e => {
    e.stopPropagation();
    pairPop?.classList.toggle('hidden');
  });
  document.addEventListener('click', e => {
    if (pairPop && !pairPop.classList.contains('hidden') && !e.target.closest('#zd-pair-pop, #zd-btn-pair')) {
      pairPop.classList.add('hidden');
    }
  });

  shell.querySelector('#zd-copy-pair')?.addEventListener('click', async () => {
    const raw = latestSubs?.lan?.[0]?.code || latestSubs?.pairCode || '';
    if (!raw) return;
    try { await navigator.clipboard.writeText(raw); } catch {}
    const btn = shell.querySelector('#zd-copy-pair');
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = '已复制 ✓';
      setTimeout(() => { btn.textContent = prev; }, 1600);
    }
  });

  if (chatModal) {
    const obs = new MutationObserver(() => {
      refreshHeaderBar();
      if (!chatModal.classList.contains('thinking')) {
        drainNextInQueue();
      }
    });
    obs.observe(chatModal, { attributes: true, attributeFilter: ['class'] });
  }
  if (rosterEl) {
    const rObs = new MutationObserver(() => refreshHeaderBar());
    rObs.observe(rosterEl, { childList: true });
  }

  syncSubscriptionsAuto();
  refreshHeaderBar();
  renderQueueBar();

  return { refresh: refreshHeaderBar, syncSubscriptions: syncSubscriptionsAuto };
}
