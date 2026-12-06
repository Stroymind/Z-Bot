# 当前项目只读审计报告与现状对照矩阵（Phase 0 Baseline）

- **审计日期**：2026-11-22
- **主仓库路径**：`<workspace-root>/outputs/Zone`
- **当前分支与基线 Commit**：`codex/zone-handoff` @ `7d022c0`（Tag: `zbot-v5.2`）
- **Craft Anything 独立拆解证据库**：`<local-audit-dir>/zbot-audit.cany`
  - `ev_37cbb0aae2ae4bd0090aba7b6a2107f9f321ba09187632ebffa743d5510092b6`（`core_target_triage`：`outputs/Zbot-5.2.apk`，SHA-256 `2569fa60ce54e17d4fd6c3863a449ce3471caf925d65231cb52930d278b871b7`）
  - `ev_8be768ce23b31ea862bb267a9b59a96e67dfa484655c556c15d760782cc0ffe6`（`android_package_show`：包名 `io.github.stroymind.myreader`，versionName `5.2.0`，SDK 24–36，679 entries，241 Web/图标资产，`classes.dex` SHA-256 `96ea8176b1129497c2cf56655564d5af88e76c3d36e585e09a1bf0eb482e1f3d`）
  - `ev_b0dad3ce792f63488bc17bb60f52e7dd93a0a86f797646e6bfdd0cd52fb67695`（`android_classes_find`：5306 个 DEX 类中包含 36 个 `io.github.stroymind.myreader.*` 原生桥接类）

---

## 一、现有角色资产审计（Section 3 & Phase 5 专项核查）

### 1.1 当前版本已有的三个三维毛绒机器人（Blender 5.1 Cycles 512×512 WebP 资产）

通过核查 `outputs/Zone/bots.js`（第 53–89 行）与 `outputs/Zone/icons/bots/*.webp`（共 12 个 512×512 透明通道 WebP 文件），当前版本包含 **3 个核心三维毛绒角色家族（每个家族 4 款原生渲染配色 + 24 色盘 + 全彩取色器）**：

| 角色家族 | 现有资产文件 (`icons/bots/`) | 核心辨识特征 | 造型优点 | 当前存在的问题 | 优化方案 |
|---|---|---|---|---|---|
| **1. 小绒灵 (`buddy` family)** | `sprite.webp` (薰衣草)、`moss.webp` (苔绿)、`buddy.webp` (焦糖)、`sage-spirit.webp` (燕麦奶) | 圆润钟形身体、两侧小短手、底部双短足、一对哑光深色毛毡竖椭圆眼 | 轮廓亲切、剪影辨识度高、毛发柔和无脏斑 | 眼睛直接烘焙在静态 WebP 像素中，**无法独立眨眼、无法随视线移动、无法切换眼睛表情** | 生成无眼纯净毛绒身体基底 `*-fur.webp`，将双瞳抽离为顶层实时 SVG 动画层，保留 100% 3D 毛绒体积同时实现真实眨眼与注视 |
| **2. 绒毛煤球 (`soot` family)** | `soot.webp` (曜墨黑)、`acorn.webp` (樱莓粉)、`cobalt-pebble.webp` (釉蓝)、`pebble.webp` (抹茶绿) | 放射状蓬松毛球轮廓、标志性大圆白眼仁（Sclera）+ 深黑瞳孔 | 对比强烈、小尺寸与深浅背景辨识度极佳 | 静态眼珠无法在白眼圈内转动注视，也无法自然闭眼眨眼 | 剥离静态烘焙眼，改由实时 SVG 绘制白眼圈 + 可独立位移的黑眼珠 + 毛绒色眼睑闭合动画 |
| **3. 绒毛小云 (`cloud` family)** | `butter-cloud.webp` (奶油黄)、`owl.webp` (晴空蓝)、`terra-cloud.webp` (珊瑚橙)、`fox.webp` (芋泥紫) | 三瓣饱满云朵软垫形态、低重心宽比例、偏下方紧凑双眼 | 治愈温和、横向舒展感强 | 同样由于眼睛静态烘焙在图片内，缺乏眨眼与状态表情变化 | 剥离静态烘焙眼，叠加实时 SVG 眼睛与表情层，支持自然眨眼、思考扫视与睡眠闭眼 |

### 1.2 历史版本「二维汽车车灯风格机器人」找回与评估（Section 3.2）

通过检索 Git 历史提交与设计文档，**已成功找回此前被替换的二维汽车车灯风格机器人原始设计**，证据位置如下：
1. **Git 历史源码**：`git show 5e81948:bots.js`（第 50–65 行 `SHAPES` 与第 295–350 行 `renderBotSvg`）：
   - 核心代码特征：纯色圆角方壳/有机几何机身 `<path class="bot-main-shape" fill="currentColor"/>`，搭配**空心圆角矩形汽车日行灯（DRL）光学眼圈**：
     `<rect class="bot-eye bot-eye-ring" width="${ew}" height="${eh}" rx="${er}" fill="none" stroke="${rimColor}" stroke-width="${sw}"/>`
   - 微笑/开心态化作两道上扬发光弧线：`<path d="M${lx1} ${ly} Q${lcx} ${lcy} ${lx2} ${ly}" fill="none" stroke="${rimColor}" stroke-width="${sw}" stroke-linecap="round"/>`
2. **现存 HTML 门户徽标**：`outputs/Zone/index.html` 第 347–351 行（`#auth-portal .auth-mark`）至今仍保留该原初车灯方壳 SVG：
   ```xml
   <rect x="0" y="0" width="100" height="100" rx="23" fill="#0A0A0C"/>
   <rect x="27.2" y="36.2" width="18.2" height="27.6" rx="6.6" fill="none" stroke="#F6F6F9" stroke-width="3.4"/>
   <rect x="54.6" y="36.2" width="18.2" height="27.6" rx="6.6" fill="none" stroke="#F6F6F9" stroke-width="3.4"/>
   ```
3. **历史设计档案**：`zbot-design-concepts.md`、`zbot-design-concepts.png`、`zbot-lively-concepts.png`（记录了方案 A 纯黑黑洞白环、方案 B 冰蓝光环+微光瞳星、方案 C 赛道琥珀 DRL、方案 D 纯白瓷壳黑视窗，以及待机、微笑、困惑、迷茫、思考扫光、眨眼 6 态车灯情绪语言）。
4. **独立评估结论**：
   - **为什么极具辨识度**：区别于市面上千篇一律的实心圆点豆豆眼，空心圆角矩形车灯框线（DRL Ring）具有极强的现代工业美学与科技辨识度，也是 Zbot 桌面图标的视觉母体。
   - **此前被淘汰的原因**：在切换到 Blender 3D 毛绒角色时，`renderBotSvg` 被整体替换成了 `<img>` 静态贴图渲染，导致 2D 矢量模式连同车灯眼一并丢失；且早期纯黑无瞳孔方案在浅色机身上若缺少深色光学视窗会降低对比度。
   - **恢复与升级决策**：**非常值得恢复并升级！** 我们将它作为 **`扁平 2D` 模式的核心原创形象（含「车灯方壳」「瓷白黑视窗」及有机 2D 轮廓）**，同时把「车灯白环」和「车灯星瞳」纳入跨 2D/3D 通用的 **8 款可选眼睛体系**，不强行破坏现有 3 款毛绒角色的原始造型，而是让用户在 `毛绒 3D` 与 `扁平 2D` 之间自由切换。

---

## 二、现状对照矩阵（`已有 | 缺失 | 需要修补 | 不需要重做`）

| 模块领域 | 已有（Verified Existing） | 缺失（Missing vs Blueprint V1.0） | 需要修补（Needs Fix/Upgrade） | 不需要重做（Keep As-Is） |
|---|---|---|---|---|
| **Host 后端与存储** | `outputs/Zone/sichao-server`（FastAPI + Pydantic + SQLite WAL `db.py` + `pytest` 10/10 通过） | Blueprint 第 5/6/10 节要求的持久化任务表（`bots`, `tasks`, `task_steps`, `task_events`, `approvals`, `artifacts`, `verifications`, `capabilities`）与 `/v1/*` 标准任务网关接口 | 在 `sichao-server` 中增量扩展 `bot_os.py` 与 `/v1/*` 路由，保持旧 `/api/*` 100% 兼容 | FastAPI 框架、SQLite WAL 连接管理、云同步与分享卡片服务 |
| **任务状态机与恢复** | `research_tasks` 简易表与前端 `localStorage` 聊天线程 `zone-task-threads-v1` | 严格 11 态 `TaskStatus` 状态机、幂等键 `idempotency_key`、追加式 `task_events` 序号流、Host 重启 `running -> recovering` 检查点恢复 | 新增 `TaskService` 与事务化状态+事件写入，支持 `MockModelAdapter` / `MockExecutor` 无 Key 跑通全流程 | 现有多 Bot 聊天线程存储与云端增量同步 |
| **工具权限与安全隔离** | 前端 `requestChatConfirm` 确认卡片 | 服务端唯一网关 `PolicyEvaluator.authorize(ToolRequest)`、四级风险（`read`/`local_write`/`external_write`/`high_impact`）、`realpath` 路径越界拦截、`tool_call_hash` 审批绑定 | 实现服务端 `PolicyEvaluator` 与 `/v1/approvals/:id/decision` 审批闭环，拦截一切越界写与危险命令 | 现有 BYOK 密钥本机存储与代理调用机制 |
| **Capability & 真实 Skill & 独立 Verifier** | `agent.py` 基础联网/连接器工具 (`TOOL_REGISTRY`) | 独立只读 `VerificationEngine`（与 Executor 权限分离）、6 项标准 Capability 注册表、2 个高价值可验收 Skill（`code-project-check` 项目诊断 + `product-research` 结构化商品研究） | 实现 `CapabilityRegistry`、两个真实 Skill 及只读 `IndependentVerifier`（校验退出码、文件 SHA-256、公式复算与不可变 Fixture 防篡改） | 现有 14 款第三方 App 连接器与远程 MCP 探测 |
| **手机端任务闭环与离线诚实度** | Capacitor Android App + Web 前台聊天与确认卡片 | 手机端直连 Host `/v1/*` 任务生命周期面板（状态流、审批操作、产物下载与验证证据展示）、Host 离线显式标记 `等待主机上线` | 新增 `outputs/Zone/task-engine.js` 并接入 Bot 对话与任务流，断连绝不伪造后台执行 | 现有阅读器（EPUB/PDF/TXT）、知识库与星海图谱核心 |
| **角色表现（2D/3D/毛绒/车灯/眨眼）** | 3 款 Blender 3D 毛绒角色（12 张 WebP）+ 24 色盘 + 自定义取色器 | 1) 3D 毛绒角色无法真眨眼/转眼珠；2) 缺少 `毛绒 3D | 扁平 2D` 模式切换与 `眼睛` 表情选择器；3) 历史 2D 车灯机器人未恢复到可选列表；4) `TaskStatus -> AvatarState` 统一映射 | 剥离 3D 毛绒基底静态眼、叠加实时 SVG 动态眼睛层；恢复 2D 车灯机器人；实装 `风格(毛绒/扁平)` + `眼睛(8款)` + 自然异步眨眼与任务状态映射 | 现有 12 张 Blender 5.1 Cycles 毛绒渲染图原始备份与 24+全彩配色能力 |
| **实机交互与 5 项紧急 UX 缺陷** | 基础 CSS `:active` 缩放与 `navigator.vibrate(10)`（仅 `lift` 触发） | 1) 左上角残留 `.drag-ghost` 重叠卡片堆 Bug；2) 右侧吸附功能鸡肋需彻底移除；3) 双指拉开卡片堆与书签/星海穿层冲突；4) 阅读器底部又出现 `排版` 20+ 按钮面板与顶部 `☆` 书签键；5) 全局按键无物理按压回弹与 Android 原生震动，发消息键打字后颜色不够深 | 1) `cleanupDragGhosts()` 彻底根治左上角残影；2) 移除右侧吸附；3) 双指手势互斥锁；4) 阅读器仅保留 `目录`+`说一句`；5) 实体按压感 CSS + Android 原生 `ZoneNativeHaptic` 桥接（含设置开关）+ IME 感知深曜黑发送键 | 语音自然指令控制器 `command.js` |
