# Zbot & Zone 阅读器插件（原「书房 / My-reader」）

[![Android CI](https://github.com/Stroymind/My-reader/actions/workflows/android.yml/badge.svg)](https://github.com/Stroymind/My-reader/actions/workflows/android.yml)
[![Pages](https://github.com/Stroymind/My-reader/actions/workflows/pages.yml/badge.svg)](https://github.com/Stroymind/My-reader/actions/workflows/pages.yml)

> **Build in Public**：本项目从最初的极简离线电子书阅读器 **「书房 (`My-reader`)」** 起步，经 **「Zone」** 无边框三层空间与印象派星海知识图谱演进，现已重构为 **个人 AI 智能体工作台 `Zbot 5.4.2`** 与可独立提取挂载的 **全格式阅读器插件（`Zbot-Reader-Plugin`）**。  
> 完整版本演进与取舍记录请见 [CHANGELOG.md](CHANGELOG.md)。

---

## 核心特性

### 1. 独立通用阅读器插件（`Zone-Reader-Universal` / `Zbot-Reader-Plugin`）
- **17 模块纯净阅读内核（零平台耦合）**：阅读核心（`workspace.js` / `knowledge.js` / `cosmos.js` / `stacks.js` / `engines.js` / `formats.js` / `command.js` 等 17 个模块，清单见 [reader-core-manifest.json](reader-plugin/reader-core-manifest.json)）完全剥离 Zbot 平台依赖，可直接开源、独立运行或嵌入第三方 AI 宿主。
- **全格式本地解析与离线存储**：原生支持 `EPUB`（含 `EPUB2/3` 修复与国标编码）、`PDF`、`TXT`、`Markdown`、`DOCX`、`MOBI/AZW3`、`SRT/VTT` 字幕及图片画册；浏览器端书库、进度、划线与笔记均保存在本地 IndexedDB。
- **通用多 AI / Agent Harness 接入层**：
  - **Zero-Dep Stdio MCP 服务（[mcp/zone-reader-mcp.mjs](mcp/zone-reader-mcp.mjs)）**：零第三方依赖（`Node >= 18`），直接接入 Claude Code、Codex、DeepSeek Harness、OpenClaw 等 CLI/Agent 框架，提供 7 个工具与安全沙箱 Vault。
  - **浏览器 `ZoneReaderBridge` SDK（[reader-bridge.js](reader-bridge.js)）**：支持同源 JS 调用与白名单 `origin` + `event.source` 双重校验的 iframe JSON-RPC 2.0，并通过反向 `host/ai_complete` 复用宿主当前 AI 额度（支持会话级授权与撤销）。
  - **内置国内外直连模型预设（`ai.js`）**：DeepSeek（`deepseek-chat`）、DeepSeek R1（`deepseek-reasoner`）、Kimi / Moonshot、通义千问 Qwen、SiliconFlow、Ollama 本地模型、Grok、OpenAI、Claude、Gemini、OpenRouter。
- **无边框三层空间与全域墨水屏（`E-Ink`）**：流 / 知识 / 星海三层空间、物理拖拽叠堆、语义缩放、`[[双向链接]]`、Obsidian 导出与黑白墨水屏全域适配。

### 2. Zbot 智能体平台（`v5.4.2`）
- **多机器人对等协同与 3D/2D 分离设计**：支持 12 款 3D 毛绒角色与 2D 几何角色独立绑定模型、挂载隔离技能插件与多 Bot 群聊。
- **自主发消息（`self_message`）与三层自动停止**：内置顶部实时停止条、`e.isTrusted` 人类输入抢占、`Dice bigram` 重复自检与提交后界面停滞检测，防止手机控屏或自驱流程死循环。
- **一键导入外部 Bot 包（`bot-importer.js`）**：支持 `.zip` / `.json` / `.md`（含 `SKILL.md`、隔离记忆与定时任务，带压缩包资源上限保护），幂等更新不重复建档。
- **端云一体（Android APK + PC 桌面伴侣服务）**：支持本地 `ai-bridge` 桌面订阅桥接、手机端 6 位配对码单次交换鉴权、`sichao-server`（FastAPI Bot OS + 站点作用域加密凭据保险库）。

---

## 演进路线（Build in Public 里程碑）

| 版本 / Tag | 日期 | 核心突破 |
|---|---|---|
| `1.0 – 1.2` (`My-reader`) | 2026-11-04 ~ 11-07 | 「书房」起点：多格式离线阅读器、端侧划线与双语对照、PWA 与首版 Android APK |
| `1.3 – 4.0` (`zone-v4.0-stable`) | 2026-11-11 ~ 11-21 | 更名为 **Zone**：流 / 知识 / 星海三层无边框空间、Card Stacks、Z 轴语义缩放 |
| `zone-v5.0` | 2026-11-22 | Agent Home 首屏、手机—电脑同步、Liquid-Glass AI 与 Bot 阅读卡片 |
| `zbot-v5.1` | 2026-11-22 | **Zbot** 陶瓷极简视觉与 `scripts/ai-bridge.mjs` 本地 CLI 桥接 |
| `zbot-v5.2` | 2026-11-22 | 12 款 Blender 512px 3D 毛绒形象、原生 Function Calling + SSE 流式、Bot OS |
| `5.3.x – 5.4.0` | 2026-11-29 ~ 12-03 | 多订阅 OAuth、桌面端 WebView2 舞台、外部 Bot 包（`.zip/.json/.md`）一键导入 |
| **`zbot-v5.4.2`** | **2026-12-06** | `self_message` 三层自动停止、多行光标修复、线性马达震动、安全加固与墨水屏全域黑白 |
| **`reader-universal-v1.0.0`** | **2026-12-07** | 阅读内核零耦合拆分、`ZoneReaderBridge` 通用桥接 + 零依赖 Stdio MCP 服务、多轮 Codex 安全与自治专项加固 |

详细变更日志见 [CHANGELOG.md](CHANGELOG.md)。

---

## 在线体验与本地运行

- **GitHub Pages 在线入口**：https://stroymind.github.io/My-reader/
- **Android CI 构件**：见仓库 Actions 中的 [构建 Android 安装包](https://github.com/Stroymind/My-reader/actions/workflows/android.yml)

### 本地开发与桌面端阅读器启动

```bash
npm install
npm run sync:www
# 启动桌面端阅读器与本地订阅桥接（默认 http://127.0.0.1:8787/?desktop=1&reader=1）
npm run ai:bridge -- --desktop
```

### 自动化验证

```bash
# 前端全流程与手势 / 墨水屏 / 自驱 / 通用多 AI 桥接 E2E 测试
node scripts/reader-universal-test.mjs
npm run test:zone
node scripts/reader-desktop-e2e.mjs
node scripts/self-drive-test.mjs
node scripts/phone-use-reflex-test.mjs
node scripts/oauth-subscriptions-test.mjs

# 后端 Bot OS 与凭据保险库 Python 测试（需 Python 3.11+ 与 pytest）
cd sichao-server
PYTHONPATH=. pytest -q
```

---

## 开源安全与隐私说明

- 书库、阅读记录、划线与模型密钥仅保存于用户本地浏览器 / 设备存储，不经由第三方中转服务器；启用外部 AI 对话时仅在用户主动触发后向所配置接口发送对应上下文。
- 桌面端本地 Bridge（`scripts/ai-bridge.mjs`）默认执行精确 Origin/Host 校验、静态资产白名单放行、一次性限时 6 位配对码兑换及出站 SSRF 防护。
- Android 正式发布签名支持通过环境变量 `ZBOT_KEYSTORE_FILE`、`ZBOT_KEYSTORE_PASSWORD`、`ZBOT_KEY_ALIAS`、`ZBOT_KEY_PASSWORD` 覆盖；仓库内置的 `shufang-release.keystore` 仅用于公开 sideload CI 构建与个人测试，切勿用于敏感商店正式发行签名。
- `sichao-server` 与文档说明详见 [CHANGELOG.md](CHANGELOG.md)、[reader-plugin/SKILL.md](reader-plugin/SKILL.md) 与 `docs/decisions/`。
