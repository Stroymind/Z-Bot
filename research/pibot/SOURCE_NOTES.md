# Pi Bot Source Notes（开源仓库源码实测核验）

- **主仓库 URL**：`https://github.com/w01fb0ss/PiBot`
- **检出 Commit Hash**：`dff7db4a7938515f045ce5a7833be59bbba3a51a`（核验日期：2026-11-22）
- **许可证**：`Apache-2.0`（见根目录 `LICENSE`、`NOTICE`、`THIRD_PARTY_NOTICES`）
- **已实际检出并阅读的源码路径**：
  - `AGENTS.md`
  - `README.md`
  - `docs/privacy/en/outbound-connections.md`
  - `packages/policy/README.md`
  - `packages/policy/src/core/evaluate.ts`
  - `packages/policy/src/core/types.ts`
  - `packages/policy/src/paths/protected-paths.ts`
  - `packages/protocol/src/index.ts`、`packages/protocol/src/aggregate/api.ts`、`packages/protocol/src/aggregate/tools.ts`
  - `packages/execution/src/target/execution-target.ts`
  - `apps/mobile/app/(tabs)/approvals.tsx`、`apps/mobile/app/(tabs)/tasks.tsx`、`apps/mobile/app/pair.tsx`、`apps/mobile/app/offline.tsx`
  - `apps/mobile/src/features/approvals/ApprovalCard.tsx`、`RiskTag.tsx`、`card-facts.ts`

## 1. 关键模块与真实入口函数核验（Observed Facts）

1. **独立权限与策略裁决包（`@pibot/policy`，`packages/policy/src/core/evaluate.ts`）**：
   - 入口函数：`createPolicy(options)`、`createEvaluator(options, analyze)`、`judge(options, analyze)`、`canonicalPath(value, context)`。
   - **核心设计**：`@pibot/policy` 完全不依赖 Electron 或数据库，纯函数式输入 `{ botId, request, settings, botOverrides, grants, workplace, signal }`，输出 `{ decision: "allow" | "ask" | "deny", reason, risk, facts, canRemember, grantScope? }`。
   - **安全不变量**：
     - 先做硬拒绝（提权、工作区外写/删、私网/未授权目标），再查危险清单（`dangerous.ts`）、语法分析完整性（`analysis-budget.ts` 100ms 预算，`web-tree-sitter@0.27.1` + `tree-sitter-bash@0.25.1`）与已授权 Grants。
     - `canonicalPath` 按路径组件逐级 `realpath` 后再处理 `..`，并用 `lstat` 拒绝悬空符号链接，彻底封堵 `link/../x` 目录穿越。
     - 凡含未知参数、动态变量或 Windows PowerShell 无沙箱隔离命令，即使设为 `always` 也强制降级为 `ask` 且 `canRemember: false`。
2. **协议契约与执行分离（`packages/protocol` & `packages/execution`）**：
   - 移动端（`apps/mobile`，Expo Router）只通过类型化协议访问 Host、审批队列（`ApprovalCard.tsx`）和变更 Diff（`RunChangesScreen.tsx`）；当 Host 离线时明确路由至 `apps/mobile/app/offline.tsx`，绝不伪造后台执行状态。
3. **外联与隐私边界（`docs/privacy/en/outbound-connections.md`）**：
   - 局域网优先（mDNS / Direct LAN），跨网可选端到端加密 Relay（Cloudflare Worker `apps/relay`）与 STUN；移动端推送仅发固定提示语（`"Approval requested"`, `"Task completed"`, `"Task failed"`）+ 加密引用 ID，绝不经第三方推送通道传输聊天正文或密钥。

## 2. 对本项目（Zbot / Bot OS V1.0）的适配建议

- **直接借鉴架构思想**：
  1. 在 `sichao-server/sichao/bot_os.py` 与前端 `task-engine.js` 中建立唯一工具权限网关 `PolicyEvaluator.authorize(ToolRequest)`，执行 `realpath` 工作区边界检查、命令白名单校验与风险分级（`read` / `local_write` / `external_write` / `high_impact`）。
  2. 审批单（`approvals` 表）绑定 `tool_call_hash`，参数一旦发生任何改动必须重新审批。
  3. 手机端在 Host 不可达时显式展示 `等待主机上线 (Host Offline)`。
