# ADR 0001：在现有 FastAPI + SQLite Host 与 Capacitor 移动端基础上演进 Bot OS V1.0

- **日期**：2026-11-22
- **状态**：已采纳（Accepted）
- **关联规格**：`Bot_Architecture_Execution_Blueprint_2026-11-22.md`（第 3、4、5、6、14 节）

## 1. 背景与问题

工程手册推荐了「Mobile App ↔ Host Gateway ↔ Durable SQLite Task Service ↔ Orchestrator ↔ Policy/Capabilities/Executor ↔ Independent Verification ↔ Delivery」的分层架构，并在第 3.3 节明确规定：
> **现有 Windows Host**：继续使用现有运行环境；若缺才增 Node.js + TypeScript（避免破坏旧项目；现有 Python 后端可用则加客户端即可）。
> **手机客户端**：沿用现有；若无则 React Native + Expo。

当前仓库已经拥有：
1. **成熟且通过 E2E + 真机 APK 验证的移动端与 Web 前端**（`outputs/Zone/`，原生 ES Modules + Capacitor Android `io.github.stroymind.myreader`，含 37 项 Playwright 自动化验收）。
2. **成熟的本地/云端一体 Python FastAPI + Pydantic + SQLite WAL 后端**（`outputs/Zone/sichao-server/sichao/`，已含 `pytest` 测试套件）。

我们需要决定：是推倒现有仓库改用 Electron + React Native 从头搭建，还是在现有 `sichao-server`（Python FastAPI + SQLite WAL）与 `outputs/Zone`（ES Modules + Capacitor Android）中按 Blueprint V1.0 契约完整落地七大核心层？

## 2. 方案对比

| 维度 | 方案 A：推倒重写为 Node.js + React Native + Expo | 方案 B（选定）：沿用并扩展现有 FastAPI + SQLite WAL Host 与 Capacitor 移动端 |
|---|---|---|
| **对现有已验证功能的保护** | 极差（会破坏已有的 12 款毛绒 Bot、阅读器、星海知识库、云同步与 APK 签名管线） | **100% 零回归保留**（完全符合手册第 0 节“尽量沿用现有仓库，不擅自重写成熟功能”） |
| **契约与类型安全** | Zod（TypeScript） | 后端使用 **Pydantic v2 严格 Schema** + 前端 `outputs/Zone/task-engine.js` 运行时契约校验（与 Blueprint 第 6 节 `TaskContract`、`ToolRequest`、`VerificationResult`、`CapabilitySpec` 字段 1:1 严格对齐） |
| **持久化与崩溃恢复** | 需新建 SQLite 迁移 | 直接在 `sichao-server/sichao/db.py`（SQLite WAL + 外键约束 + 事务）中扩展 `bots`, `tasks`, `task_steps`, `task_events`, `approvals`, `artifacts`, `verifications`, `capabilities` 八张核心表 |
| **独立验收（Executor vs Verifier 隔离）** | 需新建 | 独立模块 `sichao/bot_os.py` 中的 `IndependentVerifier` 以只读方式校验构建退出码、产物 SHA-256、确定性公式复算及 `tests/fixtures/immutable/` 不可变基准哈希 |

## 3. 决策内容

采纳 **方案 B**，建立如下清晰的目录与模块映射（不机械破坏现有目录，同时完全满足 Blueprint 第 4 节的分层依赖方向）：

1. **文档与研究层**：
   - `outputs/Zone/docs/current-state.md`、`outputs/Zone/docs/progress.md`、`outputs/Zone/docs/decisions/0001-architecture.md`
   - `outputs/Zone/research/{grok-bot,pibot,openbot,meta-muse}/SOURCE_NOTES.md`
2. **Host Gateway + Durable Task Engine + Policy + Capabilities + Verifier（后端核心）**：
   - `outputs/Zone/sichao-server/sichao/bot_os.py`：
     - **Contracts（Pydantic v2）**：`TaskStatus`（11 态）、`RiskLevel`（4 级）、`TaskContract`、`ToolRequest`、`VerificationResult`、`CapabilitySpec`。
     - **Storage（SQLite WAL 事务）**：`bots`, `tasks`, `task_steps`, `task_events`（严格单调递增 `sequence`，仅追加不可改）、`approvals`（绑定 `tool_call_hash`）、`artifacts`（含真实文件 SHA-256）、`verifications`、`capabilities`。
     - **PolicyEvaluator**：唯一授权入口 `authorize(request, contract)`，使用 `Path.resolve()` 与 `os.path.realpath` 阻断 `../` 及符号链接逃逸，拦截对 `immutable` 验收目录的任何写入，对 `external_write` / `high_impact` 及危险命令强制生成 `waiting_approval` 或 `deny`。
     - **CapabilityRegistry & Skills**：注册 6 项基础能力（`read_workspace`, `write_workspace`, `browser_read`, `browser_act`, `code_check`, `create_report`）及 2 项首批高价值可验收 Skill：
       - Skill A：`code-project-check`（项目检查与构建/测试诊断报告，位于 `outputs/Zone/skills/code-project-check/`）
       - Skill B：`product-research`（商品研究与确定性利润/成本复算报告，位于 `outputs/Zone/skills/product-research/`）
     - **ModelAdapter**：内置 `MockModelAdapter`（无 API Key 即可跑通完整规划与执行闭环）与 `ByokModelAdapter`（对接现有合法 BYOK 模型接口）。
     - **IndependentVerifier**：只读验收器，独立核验产物是否存在、SHA-256 是否匹配、命令退出码是否为 0、商品研究公式是否与确定性复算一致、不可变 Fixture 哈希是否未被篡改。
   - `outputs/Zone/sichao-server/sichao/app.py`：挂载 Blueprint 第 10 节全部 `/v1/*` 路由（`/v1/devices/pair`, `/v1/capabilities`, `/v1/tasks`, `/v1/tasks/{task_id}`, `/v1/tasks/{task_id}/events`, `/v1/tasks/{task_id}/cancel`, `/v1/tasks/{task_id}/approvals`, `/v1/approvals/{approval_id}/decision`, `/v1/tasks/{task_id}/artifacts`, `/v1/artifacts/{artifact_id}/download`），统一返回 `{ ok, data?, error?: { code, message }, requestId }`。
3. **Mobile Client + Avatar 2D/3D Engine + Tactile Buttons（前端与 Android 客户端）**：
   - `outputs/Zone/task-engine.js`：前端 `TaskContract` 校验、Host 配对与 `/v1/*` 通信客户端、离线状态诚实检测（`Host Online` vs `Host Offline / 等待主机上线`）、`TaskStatus -> AvatarState` 单向状态映射器。
   - `outputs/Zone/bots.js` & `outputs/Zone/app.css`：
     - 保留 3 款 Blender 3D 毛绒角色并剥离静态烘焙眼，叠加实时 SVG 眼睛层；
     - 恢复历史 2D 汽车车灯风格机器人，提供 **`风格：毛绒 3D | 扁平 2D`** 切换 + **8 款眼睛表情** + **自然异步眨眼/视线跟随**；
     - 统一实体按压感按钮物理动效 + Android 原生 `ZoneNativeHaptic` 触感桥接（配设置开关）。
