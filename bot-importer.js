import { allModelOptions, getDefaultBinding } from './accounts.js';
import { ALL_SHAPES, EYE_STYLES, listPlugins, renderBotSvg, savePlugins, upsertImportedAutomations, upsertImportedBots } from './bots.js';
import { getLang } from './i18n.js';
import { importMemoryText } from './memory.js';

const FLAT_IMPORT_PALETTE = [
  '#3B82F6', '#FF5A5F', '#0EA5E9', '#10B981', '#8B5CF6',
  '#EC4899', '#06B6D4', '#F97316', '#6366F1', '#14B8A6', '#E11D48', '#2563EB'
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function slugify(raw, fallback = 'item') {
  const s = String(raw || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 42);
  return s || fallback;
}

function parseFrontmatter(mdText) {
  const raw = String(mdText || '').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw.trim() };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (kv) meta[kv[1].trim().toLowerCase()] = kv[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return { meta, body: m[2].trim() };
}

function formatRoutineSchedule(sched) {
  if (!sched) return '每天 08:00';
  if (typeof sched === 'string') return sched.trim() || '每天 08:00';
  const kind = String(sched.kind || sched.type || '').toLowerCase();
  const time = String(sched.time || '08:00').trim();
  if (kind === 'daily') return `每天 ${time}`;
  if (kind === 'weekdays') return `工作日 ${time}`;
  if (kind === 'weekly') {
    const day = Array.isArray(sched.days) ? sched.days.join('、') : String(sched.day || '周一');
    return `每周${day} ${time}`;
  }
  if (kind === 'hourly') return '每小时';
  if (sched.cron) return String(sched.cron);
  return [kind, time].filter(Boolean).join(' ') || '每天 08:00';
}

function detectSourceLabel(data, fileName = '') {
  const app = String(data?.source?.app || data?.source || '').toLowerCase();
  if (app.includes('grok') || /grok/i.test(fileName)) return 'Grok-Bot';
  if (app.includes('openbot') || data?.format === 'openbot-agent-import' || /openbot/i.test(fileName)) return 'OpenBot';
  if (app.includes('coze') || /coze/i.test(fileName)) return 'Coze';
  if (app.includes('dify') || /dify/i.test(fileName)) return 'Dify';
  if (app.includes('claude') || /claude/i.test(fileName)) return 'Claude';
  return String(data?.source?.app || '外部导入包');
}

function normalizeAgentEntry(raw, idx, sourceApp, skillsIndex) {
  const name = String(raw?.name || raw?.title || raw?.key || raw?.id || `助手 ${idx + 1}`).trim().slice(0, 32);
  const key = slugify(raw?.key || raw?.id || name, `agent-${idx + 1}`);
  const title = String(raw?.title || '').trim();
  const description = String(raw?.description || raw?.role || '').trim();
  const memories = Array.isArray(raw?.memories)
    ? raw.memories.map(m => (typeof m === 'string' ? m.trim() : String(m?.text || m?.content || '').trim())).filter(Boolean)
    : [];
  const rawSkills = Array.isArray(raw?.skills) ? raw.skills : [];
  const skillRefs = [];
  for (const sk of rawSkills) {
    const pathKey = typeof sk === 'string' ? sk.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : String(sk?.path || sk?.id || sk?.name || '').trim();
    if (!pathKey) continue;
    const hit = skillsIndex.get(pathKey) || skillsIndex.get(pathKey.split('/').pop() || '');
    if (hit) {
      skillRefs.push(hit.id);
    } else if (typeof sk === 'object' && sk?.name) {
      const sid = `skill-${slugify(sk.id || sk.name, 'custom')}`;
      if (!skillsIndex.has(sid)) {
        skillsIndex.set(sid, {
          id: sid,
          name: String(sk.name).trim(),
          desc: String(sk.description || '导入技能').trim(),
          instructions: String(sk.instructions || sk.content || sk.prompt || '').trim()
        });
      }
      skillRefs.push(sid);
    }
  }
  const routines = Array.isArray(raw?.routines || raw?.automations || raw?.schedules)
    ? (raw.routines || raw.automations || raw.schedules)
      .filter(r => r && (r.name || r.instruction || r.prompt))
      .map((r, rIdx) => ({
        importKey: `${slugify(sourceApp, 'ext')}:${key}:routine:${slugify(r.name || rIdx, String(rIdx))}`,
        name: String(r.name || `${name} 定时任务`).trim(),
        prompt: String(r.instruction || r.prompt || '').trim(),
        schedule: formatRoutineSchedule(r.schedule || r.cron),
        timezone: String(r.timezone || '').trim(),
        enabled: r.active !== false && r.enabled !== false
      }))
    : [];

  const explicitRules = String(raw?.rules || raw?.instructions || raw?.system_prompt || raw?.systemPrompt || raw?.prompt || '').trim();
  const ruleParts = [];
  if (title && title !== name) ruleParts.push(`角色定位：${title}`);
  if (description) ruleParts.push(description);
  if (explicitRules) ruleParts.push(explicitRules);
  else if (memories.length) ruleParts.push(memories.map(m => `- ${m}`).join('\n'));
  const rules = ruleParts.join('\n\n').trim();
  const role = (title || description || memories[0] || explicitRules || '').replace(/^[-•]\s*/, '').slice(0, 34);

  return {
    key,
    importKey: `${slugify(sourceApp, 'ext')}:${key}`,
    name,
    role,
    rules,
    memories,
    skillIds: Array.from(new Set(skillRefs)),
    routines
  };
}

const MAX_ZIP_BYTES = 25 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 200;
const MAX_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_UNZIP_BYTES = 16 * 1024 * 1024;

export async function parseBotImportData(rawBufferOrText, fileName = 'import.zip', JSZipCtor = null) {
  const lower = String(fileName || '').toLowerCase();
  const ZipLib = JSZipCtor || (typeof window !== 'undefined' ? window.JSZip : null);
  const skillsByPath = new Map();
  const uniqueSkills = new Map();
  let jsonPayload = null;

  if (lower.endsWith('.zip')) {
    if (!ZipLib) throw new Error('当前环境缺少 ZIP 解析组件');
    const rawByteLen = typeof rawBufferOrText === 'string'
      ? rawBufferOrText.length
      : Number(rawBufferOrText?.byteLength || rawBufferOrText?.length || 0);
    if (rawByteLen > MAX_ZIP_BYTES) throw new Error('导入压缩包超过 25 MB 上限');
    const zip = await ZipLib.loadAsync(rawBufferOrText);
    const entries = Object.values(zip.files)
      .filter(f => !f.dir && !/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(String(f.name || '')));
    if (entries.length > MAX_ZIP_ENTRIES) throw new Error(`导入压缩包条目过多（超过 ${MAX_ZIP_ENTRIES} 个）`);
    let totalUnzipped = 0;
    const readEntryTextSafe = async entry => {
      const decl = Number(entry?._data?.uncompressedSize || 0);
      if (decl > MAX_ENTRY_BYTES) throw new Error(`压缩包内单文件过大：${entry.name}`);
      const txt = await entry.async('string');
      if (txt.length > MAX_ENTRY_BYTES) throw new Error(`压缩包内单文件过大：${entry.name}`);
      totalUnzipped += txt.length;
      if (totalUnzipped > MAX_TOTAL_UNZIP_BYTES) throw new Error('导入包解压总大小超过安全上限');
      return txt;
    };

    // 1. Extract all SKILL.md folders inside the archive
    for (const entry of entries) {
      const norm = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
      if (/(?:^|\/)SKILL\.md$/i.test(norm)) {
        const dirPath = norm.replace(/\/?SKILL\.md$/i, '');
        const mdText = await readEntryTextSafe(entry);
        const { meta, body } = parseFrontmatter(mdText);
        const folderName = dirPath.split('/').pop() || 'skill';
        const skillName = meta.name || folderName;
        const skillId = `skill-${slugify(skillName, folderName)}`;
        const featureFiles = entries
          .filter(e => e.name.replace(/\\/g, '/').startsWith(`${dirPath}/features/`) && /\.md$/i.test(e.name))
          .map(e => e.name.split('/').pop());
        const extraHint = featureFiles.length ? `\n\n[附带文档] ${featureFiles.join('、')}` : '';
        const skillObj = {
          id: skillId,
          name: skillName,
          desc: (meta.description || `导入自 ${fileName} 的技能`).slice(0, 140),
          instructions: `${body.slice(0, 6000)}${extraHint}`.trim()
        };
        skillsByPath.set(dirPath, skillObj);
        skillsByPath.set(folderName, skillObj);
        if (!uniqueSkills.has(skillId)) uniqueSkills.set(skillId, skillObj);
      }
    }

    // 2. Locate openbot-import.json or compatible JSON manifest
    const manifestEntry =
      entries.find(e => /(?:^|\/)openbot-import\.json$/i.test(e.name)) ||
      entries.find(e => /(?:^|\/)(?:zbot-import|bots|agents|export)\.json$/i.test(e.name)) ||
      entries.find(e => /\.json$/i.test(e.name) && !e.name.includes('package.json'));

    if (manifestEntry) {
      jsonPayload = JSON.parse(await readEntryTextSafe(manifestEntry));
    } else {
      // Fallback: synthesize bots from top-level markdown files if a zip of prompts was uploaded
      const mdEntries = entries.filter(e => /\.md$/i.test(e.name) && !/README\.md$/i.test(e.name) && !/SKILL\.md$/i.test(e.name));
      if (mdEntries.length) {
        const agents = [];
        for (const me of mdEntries.slice(0, 40)) {
          const { meta, body } = parseFrontmatter(await readEntryTextSafe(me));
          const base = me.name.split('/').pop().replace(/\.md$/i, '');
          agents.push({
            key: slugify(meta.name || base),
            name: meta.name || base,
            description: meta.description || '',
            rules: body
          });
        }
        jsonPayload = { source: { app: fileName.replace(/\.zip$/i, '') }, agents };
      }
    }
  } else if (lower.endsWith('.md') || lower.endsWith('.txt')) {
    const text = typeof rawBufferOrText === 'string'
      ? rawBufferOrText
      : new TextDecoder().decode(rawBufferOrText);
    const { meta, body } = parseFrontmatter(text);
    const base = fileName.replace(/\.(md|txt)$/i, '');
    jsonPayload = {
      source: { app: 'Markdown' },
      agents: [{ key: slugify(meta.name || base), name: meta.name || base, description: meta.description || '', rules: body }]
    };
  } else {
    const text = typeof rawBufferOrText === 'string'
      ? rawBufferOrText
      : new TextDecoder().decode(rawBufferOrText);
    jsonPayload = JSON.parse(text);
  }

  if (!jsonPayload) throw new Error('未在文件中找到可识别的 Bot 导入清单（如 openbot-import.json）');

  const sourceLabel = detectSourceLabel(jsonPayload, fileName);
  const rawList = Array.isArray(jsonPayload)
    ? jsonPayload
    : (Array.isArray(jsonPayload.agents) ? jsonPayload.agents
      : Array.isArray(jsonPayload.bots) ? jsonPayload.bots
        : Array.isArray(jsonPayload.assistants) ? jsonPayload.assistants
          : Array.isArray(jsonPayload.characters) ? jsonPayload.characters
            : (jsonPayload.name ? [jsonPayload] : []));

  if (!rawList.length) throw new Error('该文件中没有可创建的助手条目');

  const agents = rawList.map((a, idx) => normalizeAgentEntry(a, idx, sourceLabel, skillsByPath));
  const skills = [...uniqueSkills.values()];
  for (const sk of skillsByPath.values()) {
    if (sk?.id && !uniqueSkills.has(sk.id)) {
      uniqueSkills.set(sk.id, sk);
      skills.push(sk);
    }
  }

  return {
    sourceLabel,
    fileName,
    exportedAt: String(jsonPayload?.source?.exportedAt || ''),
    agents,
    skills,
    totalMemories: agents.reduce((n, a) => n + a.memories.length, 0),
    totalRoutines: agents.reduce((n, a) => n + a.routines.length, 0)
  };
}

export async function parseBotImportFile(file) {
  if (!file) throw new Error('未选择文件');
  const name = String(file.name || 'import.zip');
  const isZip = /\.zip$/i.test(name);
  if (Number(file.size || 0) > (isZip ? MAX_ZIP_BYTES : MAX_TOTAL_UNZIP_BYTES)) {
    throw new Error(`导入文件过大（超过 ${isZip ? 25 : 16} MB 上限）`);
  }
  const data = isZip ? await file.arrayBuffer() : await file.text();
  return parseBotImportData(data, name);
}

export function commitBotImport(parsed, { aiBinding = null, styleMode = 'plush', selectedKeys = null } = {}) {
  if (!parsed || !Array.isArray(parsed.agents)) throw new Error('无效的导入数据');
  const chosenSet = Array.isArray(selectedKeys) ? new Set(selectedKeys) : null;
  const targets = chosenSet ? parsed.agents.filter(a => chosenSet.has(a.key)) : parsed.agents;
  if (!targets.length) throw new Error('请至少选择一个要创建的助手');

  const options = allModelOptions();
  const binding = aiBinding || getDefaultBinding() || (options[0] ? { accountId: options[0].accountId, model: options[0].model } : null);
  const mode = styleMode === 'flat' ? 'flat' : 'plush';

  // 1. Register referenced skills into Zbot plugin store
  const usedSkillIds = new Set(targets.flatMap(a => a.skillIds || []));
  const registeredSkills = [];
  if (usedSkillIds.size) {
    const existingPlugs = listPlugins();
    const nextPlugs = [...existingPlugs];
    for (const sk of (parsed.skills || [])) {
      if (!usedSkillIds.has(sk.id)) continue;
      const idx = nextPlugs.findIndex(p => p.id === sk.id);
      const plugRec = {
        id: sk.id,
        name: sk.name,
        short: sk.name.slice(0, 12),
        desc: sk.desc || `来自 ${parsed.sourceLabel} 的技能`,
        enabled: true,
        launchable: false,
        importedPkg: true,
        instructions: sk.instructions || ''
      };
      if (idx >= 0) nextPlugs[idx] = { ...nextPlugs[idx], ...plugRec };
      else nextPlugs.push(plugRec);
      registeredSkills.push(plugRec);
    }
    savePlugins(nextPlugs);
  }

  // 2. Create / update bots with strictly pure 3D or 2D appearance and bound subscription model
  const botPayloads = targets.map((a, idx) => {
    const sh = ALL_SHAPES[idx % ALL_SHAPES.length];
    return {
      importKey: a.importKey,
      importSource: parsed.sourceLabel,
      name: a.name,
      role: a.role,
      rules: a.rules,
      shape: sh.id,
      accent: mode === 'flat' ? FLAT_IMPORT_PALETTE[idx % FLAT_IMPORT_PALETTE.length] : sh.nativeAccent,
      styleMode: mode,
      flatDesign: EYE_STYLES[idx % EYE_STYLES.length].id,
      ai: binding,
      plugins: ['mcp-bridge', ...(a.skillIds || [])]
    };
  });
  const botRes = upsertImportedBots(botPayloads);
  const allSaved = [...botRes.created, ...botRes.updated];

  // 3. Import scoped memories & scheduled routines bound to each exact bot
  let memoriesAdded = 0;
  const routinePayloads = [];
  for (const a of targets) {
    const bot = allSaved.find(b => b.importKey === a.importKey) || allSaved.find(b => !b.importKey && b.name === a.name);
    if (!bot) continue;
    if (a.memories.length) {
      const mRes = importMemoryText(a.memories.map(m => `- ${String(m).replace(/\s+/g, ' ').trim()}`).join('\n'), {
        source: `${parsed.sourceLabel} 导入`,
        scope: bot.id,
        kind: 'memory',
        title: `${bot.name} 记忆`
      });
      memoriesAdded += mRes.added;
    }
    for (const r of (a.routines || [])) {
      routinePayloads.push({
        ...r,
        botId: bot.id,
        botName: bot.name
      });
    }
  }
  const autoRes = upsertImportedAutomations(routinePayloads);

  return {
    sourceLabel: parsed.sourceLabel,
    createdCount: botRes.created.length,
    updatedCount: botRes.updated.length,
    bots: allSaved,
    skillsCount: registeredSkills.length,
    memoriesAdded,
    routinesCount: autoRes.added + autoRes.updated
  };
}

export function openBotImportSheet({ preloadedFile = null, defaultStyleMode = 'plush', onDone, onConnectAi } = {}) {
  document.getElementById('zbot-import-pack-mask')?.remove();
  const mask = document.createElement('div');
  mask.id = 'zbot-import-pack-mask';
  mask.className = 'zg-sheet-mask zg-top';
  document.body.appendChild(mask);

  let parsed = null;
  let errorMsg = '';
  let styleMode = defaultStyleMode === 'flat' ? 'flat' : 'plush';
  let selectedKeys = new Set();
  const options = allModelOptions();
  const def = getDefaultBinding();
  let chosenModel = def
    ? options.find(o => o.accountId === def.accountId && o.model === def.model)
    : options[0] || null;

  const close = () => mask.remove();

  const handleFile = async file => {
    if (!file) return;
    errorMsg = '';
    try {
      parsed = await parseBotImportFile(file);
      selectedKeys = new Set(parsed.agents.map(a => a.key));
    } catch (err) {
      parsed = null;
      errorMsg = String(err?.message || err || '无法解析导入文件');
    }
    draw();
  };

  const draw = () => {
    const isEn = getLang() === 'en';
    const curOpts = allModelOptions();
    if (!chosenModel && curOpts.length) {
      const d = getDefaultBinding();
      chosenModel = (d && curOpts.find(o => o.accountId === d.accountId && o.model === d.model)) || curOpts[0];
    }

    if (!parsed) {
      mask.innerHTML = `
        <div class="zg-sheet zb-imp-sheet" role="dialog" aria-modal="true" aria-label="导入外部助手包">
          <div class="zg-sheet-head">
            <h3>${isEn ? 'Import Bots' : '一键导入其他 Bot'}</h3>
            <button type="button" class="zg-close" data-imp-close aria-label="关闭"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
          </div>
          <p class="zg-sub">${isEn ? 'Supports Grok-Bot / OpenBot .zip packs, JSON agent exports, and Markdown prompts. Bots, memories, skills and routines are created in one tap.' : '支持 Grok-Bot / OpenBot 导出的 .zip 压缩包、JSON 清单或 Markdown 提示词，一键批量创建助手并自动导入记忆、技能与定时任务。'}</p>
          <input id="zb-imp-file" type="file" accept=".zip,.json,.md,.txt" hidden>
          <button type="button" class="zb-imp-drop" data-imp-pick>
            <strong>${isEn ? 'Choose .zip / .json file' : '选择 Bot 导入包（.zip / .json）'}</strong>
            <span>${isEn ? 'e.g. Grok-Bot-to-OpenBot-*.zip or openbot-import.json' : '例如 Grok-Bot-to-OpenBot-*.zip、openbot-import.json'}</span>
          </button>
          ${errorMsg ? `<p class="zg-err">${esc(errorMsg)}</p>` : ''}
        </div>`;
      mask.querySelector('[data-imp-close]').onclick = close;
      mask.onclick = e => { if (e.target === mask) close(); };
      const inp = mask.querySelector('#zb-imp-file');
      mask.querySelector('[data-imp-pick]').onclick = () => inp?.click();
      if (inp) inp.onchange = () => { const f = inp.files?.[0]; inp.value = ''; if (f) handleFile(f); };
      return;
    }

    const pickedCount = parsed.agents.filter(a => selectedKeys.has(a.key)).length;
    const stats = [
      `${parsed.agents.length} 个助手`,
      parsed.totalMemories ? `${parsed.totalMemories} 条记忆` : '',
      parsed.skills.length ? `${parsed.skills.length} 项技能` : '',
      parsed.totalRoutines ? `${parsed.totalRoutines} 条定时` : ''
    ].filter(Boolean).join(' · ');

    mask.innerHTML = `
      <div class="zg-sheet zb-imp-sheet" role="dialog" aria-modal="true" aria-label="确认导入助手">
        <div class="zg-sheet-head">
          <h3>来自 ${esc(parsed.sourceLabel)}</h3>
          <button type="button" class="zg-close" data-imp-close aria-label="关闭"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
        </div>
        <p class="zg-sub">${esc(stats)}</p>

        <div class="zb-imp-controls">
          <label class="zb-imp-field">
            <span>统一绑定模型</span>
            ${curOpts.length ? `
              <select id="zb-imp-model">
                ${curOpts.slice(0, 200).map(o => {
                  const val = `${o.accountId}::${o.model}`;
                  const sel = chosenModel && o.accountId === chosenModel.accountId && o.model === chosenModel.model;
                  return `<option value="${esc(val)}" ${sel ? 'selected' : ''}>${esc(o.name)}</option>`;
                }).join('')}
              </select>
            ` : `<button type="button" class="zg-mini" data-imp-connect>先连接订阅模型</button>`}
          </label>
          <div class="zb-imp-style">
            <span>形象材质</span>
            <div class="cb-style-seg" role="tablist">
              <button type="button" role="tab" class="${styleMode === 'plush' ? 'on' : ''}" data-imp-style="plush">3D 毛绒</button>
              <button type="button" role="tab" class="${styleMode === 'flat' ? 'on' : ''}" data-imp-style="flat">2D 几何</button>
            </div>
          </div>
        </div>

        <div class="zb-imp-list">
          ${parsed.agents.map((a, idx) => {
            const on = selectedKeys.has(a.key);
            const sh = ALL_SHAPES[idx % ALL_SHAPES.length];
            const accent = styleMode === 'flat' ? FLAT_IMPORT_PALETTE[idx % FLAT_IMPORT_PALETTE.length] : sh.nativeAccent;
            const tags = [
              a.skillIds.length ? `${a.skillIds.length} 技能` : '',
              a.routines.length ? `${a.routines.length} 定时` : '',
              a.memories.length ? `${a.memories.length} 记忆` : ''
            ].filter(Boolean);
            return `
              <button type="button" class="zb-imp-row ${on ? 'on' : ''}" data-imp-toggle="${esc(a.key)}">
                <span class="zb-imp-av">${renderBotSvg(sh.id, accent, '', { static: true, styleMode, flatDesign: EYE_STYLES[idx % EYE_STYLES.length].id })}</span>
                <span class="zb-imp-meta">
                  <strong>${esc(a.name)}</strong>
                  <span>${esc(a.role || '导入助手')}</span>
                </span>
                ${tags.length ? `<span class="zb-imp-tags">${esc(tags.join(' · '))}</span>` : ''}
                <span class="grp-check ${on ? 'on' : ''}">${on ? '✓' : ''}</span>
              </button>`;
          }).join('')}
        </div>

        ${errorMsg ? `<p class="zg-err">${esc(errorMsg)}</p>` : ''}
        <div class="zg-row zb-imp-foot">
          <button type="button" class="zg-ghost zb-imp-rechoose" data-imp-rechoose>重选文件</button>
          <button type="button" class="zg-primary zb-imp-go" id="zb-imp-commit" ${pickedCount === 0 ? 'disabled' : ''}>一键创建 ${pickedCount} 个助手</button>
        </div>
      </div>`;

    mask.querySelector('[data-imp-close]').onclick = close;
    mask.onclick = e => { if (e.target === mask) close(); };
    mask.querySelector('[data-imp-rechoose]').onclick = () => { parsed = null; errorMsg = ''; draw(); };
    mask.querySelector('[data-imp-connect]')?.addEventListener('click', () => {
      onConnectAi?.(() => draw());
    });
    mask.querySelector('#zb-imp-model')?.addEventListener('change', e => {
      const [accId, modId] = String(e.target.value || '').split('::');
      chosenModel = curOpts.find(o => o.accountId === accId && o.model === modId) || chosenModel;
    });
    mask.querySelectorAll('[data-imp-style]').forEach(btn => {
      btn.onclick = () => { styleMode = btn.dataset.impStyle === 'flat' ? 'flat' : 'plush'; draw(); };
    });
    mask.querySelectorAll('[data-imp-toggle]').forEach(btn => {
      btn.onclick = () => {
        const k = btn.dataset.impToggle;
        if (selectedKeys.has(k)) selectedKeys.delete(k);
        else selectedKeys.add(k);
        draw();
      };
    });
    mask.querySelector('#zb-imp-commit')?.addEventListener('click', () => {
      try {
        const result = commitBotImport(parsed, {
          aiBinding: chosenModel ? { accountId: chosenModel.accountId, model: chosenModel.model } : null,
          styleMode,
          selectedKeys: [...selectedKeys]
        });
        close();
        onDone?.(result);
      } catch (err) {
        errorMsg = String(err?.message || err);
        draw();
      }
    });
  };

  if (preloadedFile) handleFile(preloadedFile);
  else draw();
}
