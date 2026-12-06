# Zbot 5.2 / Bot OS V1.0 — 工程进度与验收档案 (`docs/progress.md`)

更新时间：2026-11-22

---

## Phase 0：现状审计、竞品源码拆解与架构决策（Completed & Verified）

- **`craft-anything` 自动化拆解取证**：
  - 工程档案：`zbot-audit.cany`
  - 核心证据 ID：
    - `ev_37cbb0aae2ae4bd0090aba7b6a2107f9f321ba09187632ebffa743d5510092b6` (`core_target_triage`)
    - `ev_8be768ce23b31ea862bb267a9b59a96e67dfa484655c556c15d760782cc0ffe6` (`android_package_show`)
    - `ev_b0dad3ce792f63488bc17bb60f52e7dd93a0a86f797646e6bfdd0cd52fb67695` (`android_classes_find`)
- **四大参考项目研究笔记**：
  - `research/grok-bot/SOURCE_NOTES.md`（仅依据公开技术文档：持久化 Bot、Skills、Routines、委派协作）
  - `research/pibot/SOURCE_NOTES.md`（Apache-2.0 真实源码 commit `dff7db4a7938515f045ce5a7833be59bbba3a51a`：SQLite 持久化、移动端审批、工具风险分级）
  - `research/openbot/SOURCE_NOTES.md`（PolyForm Noncommercial 1.0.0 真实源码 commit `95503a90ad6ff2053a12fbb9456c75ea94c21544`：仅研究架构与 2D/3D 眼睛状态叠加设计，零代码复制）
  - `research/meta-muse/SOURCE_NOTES.md`（仅依据官方安全架构文章：确定性 Policy Evaluator、凭据与执行隔离、独立验收）
- **现状审计与 ADR**：
  - `docs/current-state.md`
  - `docs/decisions/0001-architecture.md`

---

## Phase 1：持久化任务核心与崩溃恢复（Completed & Verified）

- **SQLite 数据表 (`sichao-server/sichao/bot_os.py`)**：
  - `bots`, `tasks`, `task_steps`, `task_events`, `approvals`, `artifacts`, `verifications`, `capabilities`
- **11 态状态机 (`TaskStatus`)**：
  - `created -> planning -> ready -> running -> waiting_approval -> verifying -> completed | failed | cancelled | paused | recovering`
- **幂等创建与崩溃恢复**：
  - 支持 `idempotency_key` 幂等返回；
  - 服务重启自动执行 `recover_interrupted_tasks()`，将中断的 `running / planning / verifying` 任务从最近检查点恢复（`running -> recovering -> running`），事件序号 `(task_id, seq)` 严格单调递增无空洞。

---

## Phase 2：确定性安全策略引擎、内置 Agent 能力与精选 Skills（Completed & Verified）

- **唯一工具授权网关 `PolicyEvaluator.authorize(ToolRequest, TaskContract)`**：
  - 4 级权限分类：`read` / `local_write` / `external_write` / `high_impact`
  - `os.path.realpath` 真实路径解析 + 悬空符号链接拦截 + `tests/fixtures/immutable` 不可变基准保护 + 危险命令黑名单 + `tool_call_hash` (SHA-256) 审批绑定防篡改。
- **内置 Agent 核心能力（Built-in Foundational Capabilities）**：
  - **Phone Use** 与 **Computer Use** 以及实时联网检索、MCP 工具调用、代码审查、信源核验均已作为所有 Agent 的默认底层能力内置，不再作为繁琐的外部插件开关打扰用户。
- **精选可验证 Skills**：
  - `skills/code-project-check/` (`manifest.json` + `workflow.md`)
  - `skills/product-research/` (`manifest.json` + `workflow.md`)

---

## Phase 3：移动端 ↔ 主机网关通信与诚实离线状态（Completed & Verified）

- **REST + 增量事件接口 (`/v1/*`)**：
  - `POST /v1/devices/pair`
  - `GET /v1/capabilities`
  - `POST /v1/tasks` / `GET /v1/tasks/{id}` / `GET /v1/tasks/{id}/events?afterSeq=` / `POST /v1/tasks/{id}/cancel`
  - `GET /v1/tasks/{id}/approvals` / `POST /v1/approvals/{id}/decision`
  - `GET /v1/tasks/{id}/artifacts` / `GET /v1/artifacts/{id}/download`
- **前端 `task-engine.js`**：
  - 未连接桌面网关时诚实返回 `offline` 状态，绝不伪造后台云端执行。

---

## Phase 4：独立验证系统 `IndependentVerifier`（Completed & Verified）

- **执行者与验收者物理隔离**：
  - `IndependentVerifier` 以只读上下文独立校验 `file_exists`, `file_non_empty`, `json_schema_valid`, `test_command_exit_zero`, `source_citation_count`, `immutable_input_unchanged`。
  - 篡改 `tests/fixtures/immutable/reference_baseline.json` 或缺失产物时一律判定 `verifying -> failed`，虚假完成率 **0%**。

---

## Phase 5：角色 2D/3D 双模、8 款眼睛搭配、自然眨眼与 5 大真机交互修复（Completed & Verified）

1. **形象资产与眼睛搭配 (`bots.js` + `app.css`)**：
   - 完整保留 12 款 Blender 5.1 Cycles 超清 3D 毛绒形象（`icons/bots/*.webp` 零篡改），并复活历史二维汽车车灯光学机器人（`光学车灯方壳` / `车灯黑曜原初`）；
   - 新增 **`毛绒 | 扁平`** 风格切换 + **`🔀` 随机搭配** + **8 款跨 2D/3D 眼睛搭配**（`原配灵瞳`、`煤球白环`、`黑绒圆瞳`、`光学车灯`、`车灯星瞳`、`斜倾白瞳`、`弯弯笑眼`、`安静微眯`）；
   - 新增安静自然的异步眨眼（`.bot-eyelids`）、眼珠微注视偏移（`.bot-pupils`）与任务状态驱动（`TaskStatus -> AvatarState`）；
   - 彻底移除对话气泡中冗余的 `<think>` 思考过程展示。
2. **五大真机问题彻底修复**：
   - **修复 1**：根除左上角残留 `.drag-ghost`（`卡片堆 5` 与重叠封面残影），全局 `cleanupDragGhosts()` 在双指手势、重绘、开关书籍与折叠时立即清理。
   - **修复 2**：彻底移除鸡肋的“右侧吸附”（`#zone-edge-dock` / `#edge-dock-zone` / `吸附右缘` 菜单与卡片按钮）。
   - **修复 3**：修复书架双指拉开卡片堆与 Z 轴穿层/书签重叠冲突，以及阅读器双指调字号与翻页/下拉目录冲突。
   - **修复 4**：阅读器极简瘦身——移除顶栏 `☆` 书签按钮（`#btn-bm`）与底栏 `排版` 按钮（`#btn-aa`）及 6 行排版抽屉，底栏仅保留 **`目录`** 与 **`说一句`** 两个核心按钮。
   - **修复 5**：全局物理按键下沉回弹（`.is-pressing`）+ Android 原生 `ZoneNativeHaptic` 硬件震动桥接 + 设置页 `触感反馈` 开关 + 支持中文输入法拼写态（IME `compositionupdate`）的高对比深墨色发送键（`#zone-chat-send.ready`）。
