# Zbot Changelog & Build-in-Public Iteration Archive

本文档记录从 **My-reader** 到 **Zone** 再到 **Zbot** 的完整迭代历史，便于开源社区查阅每一阶段的架构演进、产品取舍与真机验证记录。

## 版本规范与发布规则（Versioning & Release Policy）

1. **严格语义化递增**：采用 `MAJOR.MINOR.PATCH`（例如 `5.4.1 -> 5.4.2`），且每次打包必同步递增 Android `versionCode`（`AndroidManifest` / `android/app/build.gradle`）。
2. **禁止重名覆盖产物**：每次发包必须同步更新 `package.json`、`android/app/build.gradle`、`sw.js` 缓存版本号及桌面端压缩包名（`Zbot-<version>.apk` / `Zbot-Desktop-<version>-win-x64.zip`），避免覆盖上一版测试包。
3. **里程碑式提交与 Tag**：每个可独立运行的阶段整理为清晰 Commit，并对应语义化 Git Tag（如 `zbot-v5.2`、`zbot-v5.4.2`）与 GitHub Release。

---

## 迭代里程碑

### `reader-universal-v1.0.0`（基于 `v5.4.2` · 2026-12-07）— 阅读内核零耦合拆分、通用多 AI 适配协议、MCP 服务与双轮 Codex 安全/自治加固
- **纯净 17 模块阅读内核零耦合拆分（`workspace.js` / `reader-plugin/reader-core-manifest.json`）**：
  - 将阅读器 17 个核心模块从 Zbot 平台模块（`ai-accounts-ui.js`、`bots.js`、`memory.js` 等）中彻底解耦，支持本地笔记回退与按需注入宿主能力；在 `workspace.js` 中对宿主头像实行严格的 SVG / 本地静态资产白名单清洗，并将 `#ai-copy` 与 `#ai-to-kb` 改为真实异步 `await` 成功后才提示完成。
- **通用多 AI / Agent Harness 接入协议（`reader-bridge.js` / `ai.js` / `mcp/zone-reader-mcp.mjs`）**：
  - **浏览器 `ZoneReaderBridge`**：提供 `window.ZoneReaderBridge` SDK 及基于严格 `allowedHostOrigins` + `event.source === window.parent` 校验的 iframe JSON-RPC 2.0 协议，支持基于 `Map` 的工具路由、严格参数校验、幂等 `dispose()` 生命周期及双向会话绑定的 `host/ai_complete` 反向 AI 委托（含 `aiComplete: false` 会话级撤销）；
  - **零依赖 Stdio MCP Server（`mcp/zone-reader-mcp.mjs`）**：基于原生 Node.js 实现 7 个书库/笔记/星海图谱/Obsidian 导出工具及 EPUB 解析，内建逐段 `lstat` 无符号链接防逃逸边界、独占临时文件原子替换、跨进程文件锁、严格损坏拒写索引（Fail-Closed）、导入根目录白名单、EPUB 解压后 spine 展开预算硬上限、以及 stdio 分帧长度限制与单条请求错误隔离；
  - **多模型直连与安全隔离（`ai.js`）**：新增 DeepSeek（`deepseek-chat`）、DeepSeek R1（`deepseek-reasoner`）、Kimi (Moonshot)、通义千问 Qwen、SiliconFlow、Ollama 本地模型预设，绑定宿主适配器 `this` 上下文，严格校验用量与温度范围，并在跨 Origin 切换 `baseUrl` 时清除继承凭据。
- **双轮 Codex 独立审计与自治 / 原生安全加固（`self-drive.js` / `agent-harness.js` / `phone-use.js` / Android 原生）**：
  - **`self-drive.js` & `app.js`**：引入单调会话代际（`generation`）与 `expectedGeneration` 校验，彻底阻断手动停止后异步回调意外重启自驱会话，并保留首轮显式 `maxRounds`；
  - **`agent-harness.js`**：按递归键序规范化工具参数去重签名，在模型返回与工具调用前均检查 `AbortSignal` 并将中断信号透传给工具，同时校验 `pending` 与 `in_progress` 任务状态；
  - **`phone-use.js`**：系统权限与使用限额弹窗改为暂停交由用户亲自处理（不再自动放行）；批处理遇到任一步返回 `ok: false` 立即中止后续动作；停止后 `activeRunToken` 阻断首步 `bi === 0`；高风险识别覆盖明文「删除」与「提交订单」等不可逆节点并改为一次性确认后切回目标包重检屏幕；所有未完成/被拦截/取消退出均如实返回 `ok: false` 与明确 `reason`；
  - **Android 原生**：`MainActivity.java` 修复 `zone_edge_dock_v1` 每次启动误清空为一次性 `_schema_v` 迁移，授权回调绑定本地 Origin 核验与销毁清理；`ZonePhoneUsePlugin.java` 改用 `ComponentName.unflattenFromString` 精确比对无障碍服务；`android/app/build.gradle` 增加 `ZBOT_KEYSTORE_*` 环境变量覆盖签名配置。

### `v5.4.2` (`zbot-v5.4.2`, `versionCode 13` · 2026-12-06) — 自主发消息与自动停止、多行光标编辑、线性马达手感与移动端打磨
- **窗口内自主发消息 + 三层「做完自动停止」（`self-drive.js` / `phone-use.js` / `agent-harness.js`）**：
  - 新增原生工具 `self_message`：智能体无需依赖容易死锁的无障碍自点击，直接在当前聊天输入框逐字输入下一步指令并发送（气泡标记 `自主指令 · 1/N`），串联 `phone_use` 或多轮规划任务；
  - 新增顶部实时停止条（`#zone-self-drive-bar` +「停止」按钮）与 `e.isTrusted` 人类输入瞬间接管；
  - 三层防死循环停止保障：① `self-drive.js` Dice bigram（`>= 0.85`）去重与轮次上限（默认 4、硬上限 6）；② `phone-use.js` 成功信号检测（`detectCompletionEvidence`）、重复提交按钮硬拦截（同一屏幕未重新输入前禁止连点 `发送`/`发布`/`确定`）及提交后界面停滞自动收手；③ `agent-harness.js` 单轮副作用工具防重与优先核验完成度提示。
- **输入框光标定位与多行自动撑高**：将 `#zone-chat-input` 升级为自适应高度多行 `<textarea>`（36px~136px，回车发送 / `Shift+Enter` 换行），显式开启 `user-select: text; touch-action: auto`，缓存 `updateSendBtnState` 状态，消除 120ms 属性刷新对安卓原生光标手柄的干扰。
- **下拉顶部圆角伪影与「默认模型」排版修复**：在 `MainActivity.java` 禁用原生 WebView 拉伸边缘（`OVER_SCROLL_NEVER`），移动端全屏弹层 `.zg-sheet` 改为零圆角满屏铺满（桌面端保留圆角卡片），`AI 订阅与服务` 中 `.zg-def` 下拉选择器移至独立整行防止竖排挤压。
- **Bot 首页手势严格隔离**：抽离 `isReaderSpaceActive()` 与 `isBotModalBlockingReader()` 守卫，`流 / 知识 / 星海` 横滑、双指缩放及快捷键仅在阅读器空间激活，彻底禁止在 Bot 首页/对话内误触发。
- **旗舰线性马达震动手感重写**：移除双重触发与全局拉扯回弹双震；在 Android 11+ 改用硬件原语组合（`PRIMITIVE_LOW_TICK` / `PRIMITIVE_TICK` / `PRIMITIVE_CLICK`），低版本退化为系统预置短震与 `6–14ms` 超短脉冲。
- **精简执行过程展现**：运行中默认保持 1 行动态锚点（支持点击展开细节），完成后自动折叠为 `<details>` 摘要。

### `v5.4.1` (`versionCode 12` · 2026-12-05) — 极速 `Planning / Observing` 回归与细节净化
- 修复 `chatgpt.com` Responses API 因附带 `max_output_tokens` 触发 HTTP 400 并丢失 `reasoning: { effort: 'low' }` 导致长考的根因；单目标跨应用指令直达 `phone_use`，统一简洁英文实时状态（`Planning…` / `Observing…` / `Acting`）。
- 修复左滑「我的 Zbot」设置抽屉（`.profile-drawer`）字体字重与长邮箱右侧溢出问题。
- 彻底剔除 2D Bot 与色板中的纸张米黄（`#E8DEC9`）与泥黄色（`#F2CE74` / `#E6B800` / `#F59E0B`），移除眼睛选中灰底框。
- 移除阅读器与指令栏中不可用的语音/「唤醒」占位按钮，替换为文字指令入口 `#btn-reader-cmd`。

### `v5.4.0` (2026-12-03) — 外部 Bot 一键导入包 & 创建工作台重构
- 新增通用 Bot 包导入器 `bot-importer.js`，支持一键导入外部 `.zip` / `.json` / `.md` 机器人包（兼容多 Bot、隔离记忆、Skills 与定时任务，支持幂等重导）。
- 重构创建机器人界面（桌面双栏工作台 / 移动端单手人体工学布局），打通「选择/连接模型 → 携带所选模型直接创建机器人」链路及工作室顶部快捷切模型胶囊。

### `v5.3.0 – v5.3.1` (2026-11-29 ~ 2026-12-02) — 多端订阅授权、持久运行时与桌面独立工作台
- **可选择的多订阅 OAuth 接入**：移除虚假邮箱验证码形式主义，支持 ChatGPT/Codex、NanoGPT、Hugging Face PRO、OpenRouter 与桌面端订阅桥接（原生 Android `ZoneAuthBrowserActivity` / `ZoneLoopbackAuth`）。
- **每 Bot 独立模型绑定与持久任务核心**：新增 `accounts.js`、`ai-accounts-ui.js`、`device-runtime.js`、`task-engine.js`、`runtime-client.js` 与服务端 Bot OS（`sichao-server/sichao/bot_os.py`、`IndependentVerifier`、`PolicyEvaluator`）。
- **原创 Zbot 桌面端（Windows WebView2）**：基于黄金比例（`PHI^-0.85`）的 9 角色对称透视圆弧舞台、3D 毛绒与 2D 几何严格分离、按需弹出的手机配对码、独立桌面阅读器打包与 3D 分层眼部注视追踪资产（`icons/bots/*-body.webp` / `*-eyes.webp`）。

### `v5.2` (`zbot-v5.2` · 2026-11-22) — Blender 3D 毛绒形象与原生流式工具调用
- 上线 12 款 Blender Cycles 512px 3D 毛绒角色（24+ 全光谱色彩引擎）、原生 Function Calling + SSE 流式运行、双模眼睛眨眼与阅读器底栏瘦身。

### `v5.1` (`zbot-v5.1` · 2026-11-22) — 极致留白陶瓷风与全球 MCP/CLI 桥接
- 移除 Trends 独立入口，统一 13 种空心光圈角色与单色陶瓷质感、全局 AI/MCP 与本地 CLI 桥接、双指展开卡片堆与交替导入。

### `v5.0` (`zone-v5.0` · 2026-11-22) — 智能体主页与多端协同空间
- 引入智能体首屏与多 Bot 对话、卡片堆叠、Liquid-Glass AI 解读与手机—电脑同步。

### `v1.3.0 – v4.0` (`zone-v4.0-stable` · 2026-11-11 ~ 2026-11-21) — 无边框空间阅读与星海知识图谱
- 实现流（`Stream`）/ 知识（`Knowledge`）/ 星海（`Cosmos`）三层空间、印象派星海油画图谱、Z 轴语义捏合缩放、物理堆叠卡组与全格式离线导入。

### `v1.0.0 – v1.2.0` (2026-11-04 ~ 2026-11-07 · My-reader) — 离线阅读起点
- 离线多格式电子书阅读器（EPUB / PDF / TXT / HTML）、端侧划线笔记与英文对照阅读，完成 GitHub Pages PWA 与首版 Android APK 构建。
