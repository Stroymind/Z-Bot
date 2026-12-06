# Grok Bot Source Notes (`official documentation only`)

- **研究地址**：
  - `https://docs.x.ai/grok-bot/overview`
  - `https://docs.x.ai/grok-bot/how-grok-bot-works`
  - `https://docs.x.ai/grok-bot/bots`
  - `https://docs.x.ai/grok-bot/skills-routines-and-automations`
  - `https://docs.x.ai/grok-bot/mobile`
  - `https://x.ai/news/designing-grok-bot`
  - `https://docs.x.ai/grok-bot/security`
- **核验日期**：2026-11-22
- **代码开源状态与许可证**：`official documentation only`（商业闭源产品，未核验到官方完整开源实现仓库；严格区分于 GitHub 上名称相似的第三方非官方仓库）。

## 1. 已核验的公开产品与架构事实（Observed from Official Docs）

1. **常驻身份（Persistent Bots）与工作空间分离**：
   - 每个 Bot 拥有独立的名称、视觉形象、专属工作空间（Workspace）、挂载插件（Plugins/MCP）及后台运行上下文，不随单次聊天窗口关闭而销毁。
2. **Skills（怎么做）与 Routines（何时做）解耦**：
   - **Skill**：从一次成功执行并验证可靠的手动任务中沉淀出的标准化步骤、工具调用约束、输出格式与审批检查点；可通过 `/` 或挂载到指定 Bot 复用。
   - **Routine**：定时（Cron）或事件触发（Webhook / Slack / GitHub PR / 邮件）的后台自动化调度层，仅对已验证稳定的 Skill 开启周期运行，并设每小时执行配额上限以防失控。
3. **移动端定位与人机协同边界**：
   - 移动端聚焦于「下发目标、查看后台任务实时步骤、审批高风险动作、查阅与下载交付产物」，重计算与浏览器/代码执行位于持久化主机或云端工作区。

## 2. 尚待核实的内部实现推断（Unverified Inferences）

- 其云端持久计算机（Cloud Computer）底层容器编排细节、内部快照恢复机制及多 Bot 消息总线协议未公开源码，标注为 `未核验`。

## 3. 对本项目（Zbot / Bot OS V1.0）的适配建议

- **采纳**：将对话消息流与持久化 `TaskContract` / `Skill` / `Artifact` 解耦；遵循「先手动执行并通过独立 Verifier 验收 → 再固化为带 Schema 与 Verifier 的 Skill → 再挂载 Routine」的生命周期。
- **不照搬**：第一阶段不强制为用户分配付费云端虚拟机，优先由用户授权的本地 Windows Host（`sichao-server`）持久执行任务。
