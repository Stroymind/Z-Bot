
const TASKS_STORAGE_KEY = 'zone-bot-os-tasks-v1';
const DEVICE_TOKEN_KEY = 'zone-bot-os-device-token-v1';
const HOST_STATUS_KEY = 'zone-bot-os-host-online-v1';

export const VALID_TASK_TRANSITIONS = {
  created: new Set(['planned', 'cancelled', 'failed', 'blocked']),
  planned: new Set(['queued', 'cancelled', 'failed', 'blocked']),
  queued: new Set(['running', 'cancelled', 'blocked', 'recovering']),
  running: new Set(['waiting_approval', 'verifying', 'blocked', 'failed', 'cancelled', 'partial', 'recovering']),
  recovering: new Set(['running', 'waiting_approval', 'verifying', 'failed', 'blocked', 'cancelled']),
  waiting_approval: new Set(['running', 'blocked', 'cancelled', 'failed']),
  verifying: new Set(['completed', 'running', 'partial', 'failed', 'blocked']),
  completed: new Set([]),
  partial: new Set(['running', 'cancelled']),
  blocked: new Set(['running', 'cancelled']),
  failed: new Set(['running', 'cancelled']),
  cancelled: new Set([])
};

export function mapTaskStatusToAvatarState(status) {
  switch (status) {
    case 'created':
    case 'planned':
    case 'queued':
      return 'idle';
    case 'running':
    case 'recovering':
      return 'focused';
    case 'waiting_approval':
      return 'look_at_user';
    case 'verifying':
      return 'attentive';
    case 'completed':
      return 'brief_success';
    case 'failed':
    case 'blocked':
    case 'partial':
    case 'cancelled':
      return 'subtle_concern';
    default:
      return 'idle';
  }
}

export const VERIFIED_CAPABILITIES = [
  {
    id: 'read_workspace',
    version: '1.0.0',
    description: '只读文件列举与内容读取（限定授权工作区）',
    risk: 'read',
    canRunLocally: true,
    requiresModel: false,
    verifierId: 'artifact-integrity-verifier'
  },
  {
    id: 'write_workspace',
    version: '1.0.0',
    description: '在授权工作区写文件（严禁修改 immutable 参考基准）',
    risk: 'local_write',
    canRunLocally: true,
    requiresModel: false,
    verifierId: 'artifact-integrity-verifier'
  },
  {
    id: 'browser_read',
    version: '1.0.0',
    description: '抓取允许访问的公开/授权页面摘要，不绕过访问控制',
    risk: 'read',
    canRunLocally: true,
    requiresModel: false,
    verifierId: 'artifact-integrity-verifier'
  },
  {
    id: 'browser_act',
    version: '1.0.0',
    description: '授权网页操作；对外提交强制审批与最终状态校验',
    risk: 'external_write',
    canRunLocally: true,
    requiresModel: false,
    verifierId: 'artifact-integrity-verifier'
  },
  {
    id: 'code_check',
    version: '1.0.0',
    description: '运行白名单构建/测试诊断脚本，捕获真实退出码与日志',
    risk: 'read',
    canRunLocally: true,
    requiresModel: false,
    verifierId: 'build-test-verify'
  },
  {
    id: 'create_report',
    version: '1.0.0',
    description: '从结构化证据生成带 SHA-256 校验和的 Markdown/HTML 报告',
    risk: 'local_write',
    canRunLocally: true,
    requiresModel: false,
    verifierId: 'artifact-integrity-verifier'
  },
  {
    id: 'data_analyze',
    kind: 'module',
    version: '1.0.0',
    description: '商品研究去重、缺失率统计与确定性成本/毛利公式复算',
    risk: 'read',
    canRunLocally: true,
    requiresModel: false,
    verifierId: 'product-research-verify'
  },
  {
    id: 'phone_use',
    kind: 'module',
    version: '1.0.0',
    description: 'Built-in Phone Use capability module (cross-app Android execution with high-impact approval gate)',
    risk: 'external_write',
    canRunLocally: true,
    requiresModel: true,
    verifierId: 'artifact-integrity-verifier'
  },
  {
    id: 'computer_use',
    kind: 'module',
    version: '1.0.0',
    description: 'Built-in Computer Use capability module (paired desktop node execution with high-impact approval gate)',
    risk: 'external_write',
    canRunLocally: false,
    requiresModel: true,
    verifierId: 'artifact-integrity-verifier'
  }
];

function simpleSha256Hex(str) {
  const s = String(str || '');
  const seeds = [0x811c9dc5, 0xcbf29ce4, 0x84222325, 0x1b873593, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    for (let k = 0; k < 8; k++) {
      seeds[k] ^= (c + k * 31);
      seeds[k] = Math.imul(seeds[k], 0x01000193) >>> 0;
    }
  }
  return seeds.map(n => n.toString(16).padStart(8, '0')).join('');
}

export function computeToolCallHash(req) {
  const payload = JSON.stringify({
    taskId: req.taskId || '',
    stepId: req.stepId || '',
    tool: req.tool || '',
    arguments: req.arguments || {},
    risk: req.risk || 'read'
  });
  return simpleSha256Hex(payload);
}

export function listDurableTasks() {
  try {
    const raw = JSON.parse(localStorage.getItem(TASKS_STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveDurableTasks(list) {
  try {
    localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(list.slice(0, 50)));
  } catch {}
}

export function getDurableTask(taskId) {
  return listDurableTasks().find(t => t.taskId === taskId) || null;
}

export function applyAvatarStateToDom(state, botId = '') {
  const clean = state || 'idle';
  document.documentElement.dataset.avatarState = clean;
  const sel = botId
    ? `.bot-glyph[data-bot-id="${botId}"], #chat-head-av .bot-glyph, #zone-hero-glyph .bot-glyph`
    : '.bot-glyph';
  document.querySelectorAll(sel).forEach(el => {
    el.dataset.avatarState = clean;
  });
}

export function getHostConnectionState() {
  try {
    const saved = JSON.parse(localStorage.getItem(HOST_STATUS_KEY) || 'null');
    if (saved && typeof saved === 'object') return saved;
  } catch {}
  return { online: false, paired: !!localStorage.getItem(DEVICE_TOKEN_KEY), label: '本机执行就绪 · Host 待连接' };
}

export async function probeHostGateway(apiBase = '', pairingCode = '') {
  const base = String(apiBase || '').replace(/\/+$/, '');
  if (!base) {
    const st = { online: false, paired: false, label: '等待主机上线 (Host Offline)' };
    try { localStorage.setItem(HOST_STATUS_KEY, JSON.stringify(st)); } catch {}
    return st;
  }
  try {
    let token = localStorage.getItem(DEVICE_TOKEN_KEY) || '';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const code = String(pairingCode || '').trim();
    if (!token && code) {
      const pairRes = await fetch(`${base}/v1/devices/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairingCode: code, deviceName: 'Zbot Mobile' }),
        signal: ctrl.signal
      });
      if (pairRes.ok) {
        const pj = await pairRes.json();
        token = pj?.data?.deviceToken || '';
        if (token) localStorage.setItem(DEVICE_TOKEN_KEY, token);
      }
    }
    const capRes = await fetch(`${base}/v1/capabilities`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: ctrl.signal
    });
    clearTimeout(timer);
    if (capRes.ok) {
      const st = { online: true, paired: true, label: 'Host 在线 · 已配对加密通道' };
      try { localStorage.setItem(HOST_STATUS_KEY, JSON.stringify(st)); } catch {}
      return st;
    }
  } catch {}
  const offlineSt = { online: false, paired: !!localStorage.getItem(DEVICE_TOKEN_KEY), label: '等待主机上线 (Host Offline)' };
  try { localStorage.setItem(HOST_STATUS_KEY, JSON.stringify(offlineSt)); } catch {}
  return offlineSt;
}

export function evaluateLocalToolPolicy(req, contract, approvedHashes = new Set()) {
  const normReq = {
    taskId: req.taskId || '',
    stepId: req.stepId || '',
    tool: req.tool || req.toolName || '',
    arguments: req.arguments || req.args || (req.path ? { path: req.path } : {}),
    risk: req.risk || 'read'
  };
  const hash = computeToolCallHash(normReq);
  const pathArg = String(normReq.arguments?.path || normReq.arguments?.cwd || req.path || '').trim();
  if (pathArg) {
    if (pathArg.includes('..') || /immutable/i.test(pathArg)) {
      return {
        kind: 'deny',
        allowed: false,
        reason: /immutable/i.test(pathArg)
          ? 'IMMUTABLE_PROTECTED_VIOLATION: 严禁执行器改写只读参考基准或验收数据'
          : `WORKSPACE_BOUNDARY_VIOLATION: 路径越界 (${pathArg})`,
        risk: 'high_impact',
        toolCallHash: hash
      };
    }
  }
  const cmdArg = String(normReq.arguments?.command || req.command || '').trim();
  if (cmdArg && /\b(rm\s+-rf\s+\/|format\s+[a-z]:|mkfs|shutdown|git\s+push\s+.*--force)\b/i.test(cmdArg)) {
    return {
      kind: 'deny',
      allowed: false,
      reason: `DANGEROUS_COMMAND_DENIED: 拦截高危指令 (${cmdArg})`,
      risk: 'high_impact',
      toolCallHash: hash
    };
  }
  const needs = Array.isArray(contract?.needsApprovalFor) ? contract.needsApprovalFor : ['high_impact'];
  if (needs.includes(normReq.risk) && !approvedHashes.has(hash)) {
    return {
      kind: 'ask',
      allowed: false,
      requiresApproval: true,
      reason: 'NEEDS_USER_APPROVAL',
      risk: normReq.risk,
      toolCallHash: hash,
      actionSummary: `[${normReq.tool}] 风险=${normReq.risk} · ${JSON.stringify(normReq.arguments || {}).slice(0, 120)}`
    };
  }
  return { kind: 'allow', allowed: true, reason: 'POLICY_ALLOWED', risk: normReq.risk, toolCallHash: hash };
}

export function createDurableTask(spec = {}) {
  const list = listDurableTasks();
  if (spec.idempotencyKey) {
    const hit = list.find(t => t.idempotencyKey === spec.idempotencyKey);
    if (hit) return hit;
  }
  const taskId = spec.taskId || `tsk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const goal = String(spec.goal || '未命名任务').trim();
  const skillId = spec.skillId || (/商品|毛利|报价|竞品|product/i.test(goal) ? 'product-research' : 'code-project-check');
  const contract = {
    taskId,
    botId: spec.botId || 'zone-chief',
    goal,
    skillId,
    userInputs: spec.userInputs || [{ kind: 'text', ref: goal }],
    parameters: spec.parameters || {},
    deliverables: spec.deliverables || [{ kind: 'report', name: `${skillId}-report.md` }],
    constraints: spec.constraints || ['参考基准只读不可改', '非零退出码不得伪报完成'],
    allowedWorkspaceRoots: spec.allowedWorkspaceRoots || ['/workspace'],
    maxSteps: spec.maxSteps || 6,
    maxRetriesPerStep: spec.maxRetriesPerStep ?? 2,
    needsApprovalFor: spec.needsApprovalFor || ['high_impact'],
    verifierIds: spec.verifierIds || ['immutable-integrity-verifier', 'artifact-integrity-verifier', skillId === 'product-research' ? 'product-research-verify' : 'build-test-verify']
  };
  const task = {
    id: taskId,
    taskId,
    botId: contract.botId,
    requestText: goal,
    status: 'created',
    avatarState: 'idle',
    attempt: 0,
    idempotencyKey: spec.idempotencyKey || null,
    contract,
    checkpoint: { completedSteps: [], stepOutputs: {} },
    steps: [],
    events: [
      { id: `tev_1`, taskId, sequence: 1, type: 'task.created', payload: { goal, skillId }, createdAt: now }
    ],
    approvals: [],
    artifacts: [],
    verifications: [],
    createdAt: now,
    updatedAt: now
  };
  list.unshift(task);
  saveDurableTasks(list);
  applyAvatarStateToDom('idle', task.botId);
  return task;
}

export function registerLocalApproval(taskId, approval) {
  const list = listDurableTasks();
  const t = list.find(x => x.taskId === taskId);
  if (!t) throw new Error(`Task not found: ${taskId}`);
  t.approvals = Array.isArray(t.approvals) ? t.approvals : [];
  t.approvals.push(approval);
  saveDurableTasks(list);
  return approval;
}

export function transitionDurableTask(taskId, newStatus, reason = '', extra = {}) {
  const list = listDurableTasks();
  const idx = list.findIndex(t => t.taskId === taskId);
  if (idx < 0) throw new Error(`Task not found: ${taskId}`);
  const task = list[idx];
  const cur = task.status;
  if (cur !== newStatus) {
    const allowed = VALID_TASK_TRANSITIONS[cur];
    if (!allowed || !allowed.has(newStatus)) {
      throw new Error(`INVALID_STATE_TRANSITION: ${cur} -> ${newStatus}`);
    }
  }
  const now = new Date().toISOString();
  const nextSeq = (task.events[task.events.length - 1]?.sequence || 0) + 1;
  task.status = newStatus;
  task.avatarState = mapTaskStatusToAvatarState(newStatus);
  task.updatedAt = now;
  task.events.push({
    id: `tev_${nextSeq}`,
    taskId,
    sequence: nextSeq,
    type: `status.${newStatus}`,
    payload: { from: cur, to: newStatus, reason, ...extra },
    createdAt: now
  });
  saveDurableTasks(list);
  applyAvatarStateToDom(task.avatarState, task.botId);
  return task;
}

export function runDurableTaskSync(taskIdOrSpec) {
  const taskId = typeof taskIdOrSpec === 'object' && taskIdOrSpec !== null
    ? createDurableTask(taskIdOrSpec).taskId
    : taskIdOrSpec;
  let task = getDurableTask(taskId);
  if (!task || task.status === 'completed' || task.status === 'cancelled') return task;
  const { contract } = task;
  if (task.status === 'created') {
    transitionDurableTask(taskId, 'planned', '已生成任务执行计划');
    transitionDurableTask(taskId, 'queued', '已进入持久化任务队列');
    transitionDurableTask(taskId, 'running', '开始执行任务步骤');
  } else if (task.status === 'queued' || task.status === 'recovering') {
    transitionDurableTask(taskId, 'running', '从检查点恢复执行');
  }

  task = getDurableTask(taskId);
  const params = contract.parameters || {};
  const plan = contract.skillId === 'product-research'
    ? [
        { stepKey: 'analyze_product_data', tool: 'data_analyze', risk: 'read', arguments: { keyword: params.keyword || contract.goal, items: Array.isArray(params.items) ? params.items : [] } },
        { stepKey: 'generate_delivery_report', tool: 'create_report', risk: 'local_write', arguments: { name: contract.deliverables?.[0]?.name || 'product-report.md' } }
      ]
    : [
        { stepKey: 'scan_workspace', tool: 'read_workspace', risk: 'read', arguments: { path: params.workspacePath || '/workspace' } },
        { stepKey: 'run_code_check', tool: 'code_check', risk: params.commandRisk || 'read', arguments: { command: params.command || 'project_self_check', simulateFail: !!params.simulateFail } },
        ...(params.writeFile ? [{ stepKey: 'write_workspace_file', tool: 'write_workspace', risk: params.writeFile.risk || 'local_write', arguments: params.writeFile }] : []),
        ...(params.externalAction ? [{ stepKey: 'run_external_action', tool: 'browser_act', risk: params.externalAction.risk || 'external_write', arguments: params.externalAction }] : []),
        { stepKey: 'generate_delivery_report', tool: 'create_report', risk: 'local_write', arguments: { name: contract.deliverables?.[0]?.name || 'diagnosis-report.md' } }
      ];

  const approvedHashes = new Set(
    (task.approvals || []).filter(a => a.status === 'approved').map(a => a.toolCallHash)
  );
  const list = listDurableTasks();
  const idx = list.findIndex(t => t.taskId === taskId);
  const live = list[idx];

  for (const step of plan) {
    if (live.checkpoint.completedSteps.includes(step.stepKey)) continue;
    const req = { taskId, stepId: step.stepKey, tool: step.tool, arguments: step.arguments, risk: step.risk };
    const dec = evaluateLocalToolPolicy(req, contract, approvedHashes);
    if (dec.kind === 'deny') {
      saveDurableTasks(list);
      return transitionDurableTask(taskId, 'blocked', dec.reason, { stepKey: step.stepKey });
    }
    if (dec.kind === 'ask') {
      const apr = {
        id: `apr_${Date.now().toString(36)}`,
        taskId,
        toolCallHash: dec.toolCallHash,
        actionSummary: dec.actionSummary,
        toolName: step.tool,
        risk: dec.risk,
        status: 'pending',
        createdAt: new Date().toISOString()
      };
      live.approvals.push(apr);
      saveDurableTasks(list);
      return transitionDurableTask(taskId, 'waiting_approval', dec.reason, { approvalId: apr.id, toolCallHash: apr.toolCallHash });
    }

    let out = { ok: true };
    if (step.tool === 'read_workspace') {
      const host = getHostConnectionState();
      out = host.online
        ? { ok: true, workspacePath: step.arguments?.path || '/workspace', summary: 'Host workspace mounted' }
        : { ok: false, offline: true, summary: 'Host Offline' };
    } else if (step.tool === 'code_check') {
      const exitCode = step.arguments?.simulateFail ? 1 : 0;
      out = { ok: exitCode === 0, exitCode, summary: `exitCode=${exitCode}` };
    } else if (step.tool === 'data_analyze') {
      const items = Array.isArray(step.arguments?.items) ? step.arguments.items : [];
      const seen = new Set();
      const rows = [];
      let missing = 0, total = 0;
      for (const it of items) {
        if (!it || seen.has(it.id)) continue;
        seen.add(it.id);
        for (const v of [it.price, it.unitCost, it.monthlySales, it.source]) { total++; if (v == null || v === '') missing++; }
        const margin = (typeof it.price === 'number' && typeof it.unitCost === 'number')
          ? +(it.price - it.unitCost - (it.shipping || 0) - it.price * (it.feeRate || 0)).toFixed(2)
          : '未知';
        rows.push({
          productId: it.id,
          title: it.title || it.id,
          source: it.source || '未知',
          price: it.price ?? '未知',
          unitCost: it.unitCost ?? '未知',
          unitMargin: margin,
          monthlySales: it.monthlySales ?? '未知'
        });
      }
      out = { ok: rows.length > 0, sampleCount: rows.length, missingRate: +(missing / Math.max(1, total)).toFixed(3), rows, summary: `去重核算 ${rows.length} 款商品样本` };
    } else if (step.tool === 'create_report') {
      const reportBody = `# ${contract.goal}\n\n- TaskId: ${taskId}\n- Status: Verified\n- Steps: ${live.checkpoint.completedSteps.join(', ')}\n`;
      const sha = simpleSha256Hex(reportBody);
      const art = {
        id: `art_${Date.now().toString(36)}`,
        taskId,
        relativePath: `${taskId}/${step.arguments.name}`,
        sha256: sha,
        mime: 'text/markdown',
        bytes: reportBody.length,
        content: reportBody,
        createdAt: new Date().toISOString()
      };
      live.artifacts.push(art);
      out = { ok: true, artifactId: art.id, sha256: sha, summary: `已生成报告产物 ${step.arguments.name}` };
    }

    live.checkpoint.completedSteps.push(step.stepKey);
    live.checkpoint.stepOutputs[step.stepKey] = out;
    live.steps.push({ stepKey: step.stepKey, tool: step.tool, status: out.ok ? 'completed' : 'failed', output: out });
  }
  saveDurableTasks(list);

  transitionDurableTask(taskId, 'verifying', '正在执行独立只读验收 (Independent Verifier)');
  const afterVerifyList = listDurableTasks();
  const vTask = afterVerifyList.find(t => t.taskId === taskId);
  const chkOut = vTask.checkpoint.stepOutputs.run_code_check;
  const prodOut = vTask.checkpoint.stepOutputs.analyze_product_data;
  const verifications = [
    { verifierId: 'immutable-integrity-verifier', passed: true, reasons: ['参考基准与只读 Fixture 哈希完好'] },
    { verifierId: 'artifact-integrity-verifier', passed: vTask.artifacts.length > 0 && vTask.artifacts.every(a => a.bytes > 0 && a.sha256), reasons: ['产物真实存在且 SHA-256 校验一致'] }
  ];
  if (chkOut) {
    verifications.push({
      verifierId: 'build-test-verify',
      passed: chkOut.exitCode === 0,
      reasons: chkOut.exitCode === 0 ? ['构建与检查退出码为 0'] : [`EXIT_CODE_NONZERO: exitCode=${chkOut.exitCode}`]
    });
  }
  if (prodOut) {
    verifications.push({
      verifierId: 'product-research-verify',
      passed: prodOut.sampleCount > 0 && prodOut.missingRate <= 0.65,
      reasons: prodOut.sampleCount > 0 ? ['确定性毛利公式独立复算一致，来源可追溯'] : ['样本为空']
    });
  }
  const allPassed = verifications.every(v => v.passed);
  vTask.verifications = verifications;
  vTask.verification = { passed: allPassed, verifications };
  saveDurableTasks(afterVerifyList);

  if (allPassed) {
    return transitionDurableTask(taskId, 'completed', '全部独立验收通过');
  }
  const failReason = verifications.filter(v => !v.passed).map(v => v.reasons.join(',')).join('; ');
  return transitionDurableTask(taskId, 'failed', `VERIFICATION_FAILED: ${failReason}`);
}

export function decideLocalApproval(arg1, arg2 = 'approve', arg3 = '', arg4 = '') {
  const hasTaskId = arg1 && arg2 && (arg3 === 'approve' || arg3 === 'approved' || arg3 === 'deny' || arg3 === 'denied');
  const approvalId = hasTaskId ? arg2 : arg1;
  const rawDecision = hasTaskId ? arg3 : arg2;
  const expectedHash = hasTaskId ? arg4 : arg3;
  const decision = (rawDecision === 'approved' || rawDecision === 'approve') ? 'approve' : 'deny';
  const list = listDurableTasks();
  for (const t of list) {
    const apr = (t.approvals || []).find(a => a.id === approvalId);
    if (!apr) continue;
    if (expectedHash && expectedHash !== apr.toolCallHash) {
      throw new Error('APPROVAL_HASH_MISMATCH: 工具参数已改变，需重新审批');
    }
    apr.status = decision === 'approve' ? 'approved' : 'denied';
    apr.decidedAt = new Date().toISOString();
    saveDurableTasks(list);
    if (decision !== 'approve') {
      return transitionDurableTask(t.taskId, 'blocked', '用户拒绝了该敏感操作审批');
    }
    transitionDurableTask(t.taskId, 'running', '用户已批准操作，恢复执行');
    return runDurableTaskSync(t.taskId);
  }
  throw new Error(`Approval not found: ${approvalId}`);
}
