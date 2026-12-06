# Meta Muse Source Notes (`official documentation only`)

- **研究地址**：
  - `https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse`
  - `https://muse.ai/`
- **核验日期**：2026-11-22
- **代码开源状态与许可证**：`official documentation only`（商业产品公开安全架构技术文章，无官方开源代码仓库）。

## 1. 已核验的公开安全架构事实（Observed from Official Architecture Post）

1. **执行智能体与权限裁决系统跨信任域物理隔离（Hatch vs Sentinel）**：
   - **Hatch（Agent Harness）**：运行在用户容器内，负责与底层大模型通信、管理本地文件与编程执行环境。
   - **Sentinel（Host-side Authorization Authority）**：运行在完全独立的宿主安全域，是网络出口（Egress）与外部连接器动作的唯一授权守门人。**Hatch 中的 AI 模型无法关闭、修改或绕过 Sentinel，只能向 Sentinel 提交动作提案（Action Proposal）。**
2. **凭据代填（Credential Surrogation / `hatch-authd`）**：
   - 真实的 OAuth Token、API 密钥和账号密码存放在独立凭据保管服务 `hatch-authd` 中，**永不进入 LLM 上下文、环境变量或普通日志**；仅当 Sentinel 审批通过后，在网络边界由代理层注入真实凭据。
3. **污点追踪（Tainted Egress Control）**：
   - 一旦执行进程读取了不可信外部输入（第三方网页、邮件、外部仓库 README），即被标记污点，禁止未经人工显式审批向外发起写请求或外传数据，防御间接提示词注入（Indirect Prompt Injection）。

## 2. 尚待核实的内部实现推断（Unverified Inferences）

- `systemd-nspawn` 容器镜像构建细节、eBPF LSM 钩子源码与内部 RPC 协议未开源，标记为 `未核验`。

## 3. 对本项目（Zbot / Bot OS V1.0）的适配建议

- **采纳核心安全铁律**：
  1. **执行器（Executor）与验收器（Verifier）/参考基准（Immutable Fixtures）物理隔离**：Verifier 从只读基准路径读取 SHA-256 与验收规则，Executor 的 `write_workspace` 工具在 `PolicyEvaluator` 层硬编码拦截对 `tests/fixtures/immutable`、参考图和验收器脚本的任何写入企图。
  2. **凭据脱敏与审计日志**：所有 API Key 与连接器 Token 在 `task_events` 和日志中一律脱敏，绝不回显明文。
- **不照搬**：MVP 不在 Windows 单机上引入复杂的 Linux `systemd-nspawn` + eBPF 内核模块，而是通过服务端 `PolicyEvaluator` 真实路径解析（`Path.resolve()` + `os.path.realpath`）与命令白名单实现轻量可靠的确定性隔离。
