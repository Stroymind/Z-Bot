# Z-Bot

[![Android CI](https://github.com/Stroymind/Z-Bot/actions/workflows/android.yml/badge.svg)](https://github.com/Stroymind/Z-Bot/actions/workflows/android.yml)
[![Pages](https://github.com/Stroymind/Z-Bot/actions/workflows/pages.yml/badge.svg)](https://github.com/Stroymind/Z-Bot/actions/workflows/pages.yml)

运行在手机和电脑上的个人 AI Agent。项目最早是个纯离线电子书阅读器「我的书房」，一路迭代成现在的 **Z-Bot**，并把阅读器拆成了可直接复用的独立插件（[Zone Reader](reader-plugin/README.md)）。

详细每版改动看 [CHANGELOG.md](CHANGELOG.md)。

---

## Z-Bot 自己能干什么

- **升级 3D Bot 形象，随时换装**：内置 12 款 3D 毛绒造型和极简 2D 几何头像，长按或新建都能挑选，不同 Bot 可单独绑定不同模型与技能、建群聊协同。
- **跨应用控屏帮办，敏感操作先刹车**：通过安卓无障碍能力读取界面并代点代填（微信、小红书、12306、日历等）；遇到**付款、提交订单、删除内容、系统权限或使用限额弹窗**会自动停下来等你亲自确认。
- **自己给自己接力，做完自动收手**：聊天窗支持自主连续推进多步任务，屏幕出现成功提示或完成目标后自动停止，不再陷入死循环；点顶部停止条或你亲自打字时会立刻交还控制权。
- **外部 Bot 一键导入**：支持直接导入 `.zip` / `.json` / `.md` Bot 包（带各自记忆和技能），电脑桌面端也支持扫码 / 6 位配对码桥接本地订阅。
- **免 Key 优先 · 全平台 AI 万能接入（面向未来版本）**：
  - **免填 API Key**：内置 OpenRouter 一键授权、ChatGPT Plus/Pro（移动端/电脑）、NanoGPT、Hugging Face PRO、本机 Ollama / LM Studio 自动扫描，以及电脑端免 Key 共享（ChatGPT / Claude / Gemini / Copilot / Qwen 订阅）；
  - **全自动拉取最新与未来版本**：彻底取消写死的旧版本上限，实时拉取并把最新一代模型排在最前（GPT-6.2 Astra/Sol、Claude 5.5/Fable 5.2、Gemini 4、Grok 4.7、DeepSeek V4、Qwen 4、Kimi K3.1、GLM-5.3、豆包 Seed 2.1、MiniMax M4 及未来所有新版本），并支持手动补充任意新模型 ID；
  - **超越传统客户端的万能迁移**：覆盖全球与国内 25+ 主流平台，支持直接粘贴任意 Key、整段 `.env`、`URL|Key`，或 Cherry Studio / Chatbox 导出 JSON 一键批量导入，并兼容 New-API / One-API 双协议自定义中转。

---

## 官方一号插件：Zone Reader 离线阅读器

原本内置在 Z-Bot 里的阅读与知识模块，已经整理成独立插件包，**不依赖 Z-Bot 也能单独用或接入别的 AI 工具**：

- **全格式本地阅读 + 墨水屏**：支持 `EPUB`、`PDF`、`TXT`、`Markdown`、`DOCX`、`MOBI/AZW3`、`SRT/VTT` 字幕与图片画册；带流式书架、拖拽叠堆（Card Stacks）、纯黑白墨水屏模式、`[[双链]]` 笔记和 Canvas 星海知识图谱，数据全留在本地。
- **给任何 Agent / 客户端直接用**：
  - **MCP 服务（[mcp/zone-reader-mcp.mjs](mcp/zone-reader-mcp.mjs)）**：零第三方依赖（`Node >= 18`），直接接入 Claude Code、Codex、DeepSeek Harness、OpenClaw 等，详见 [使用说明](reader-plugin/SKILL.md)；
  - **网页内嵌桥接（[reader-bridge.js](reader-bridge.js)）**：提供 `ZoneReaderBridge` 与严格 Origin 校验的 iframe 通信，允许阅读器直接复用宿主 AI 的现有额度。

---

## 这项目是怎么一路长出来的

| 阶段 / Tag | 时间 | 做了什么 |
|---|---|---|
| `1.0 – 1.2`（书房） | 2026-11-04 ~ 11-07 | 最早的极简离线电子书阅读器、端侧划线与首版 Android APK |
| `1.3 – 4.0` (`zone-v4.0-stable`) | 2026-11-11 ~ 11-21 | 改名 **Zone**：做成「流 / 知识 / 星海」三层空间和卡片堆手势 |
| `zone-v5.0` | 2026-11-22 | 加入 Agent 首屏、手机连电脑同步、Bot 推阅读卡片 |
| `zbot-v5.1 – v5.2` | 2026-11-22 | 正式更名 **Z-Bot**：全新极简视觉、**升级 12 款 3D 毛绒 Bot 形象**、支持多模型工具调用 |
| `5.3 – 5.4.0` | 2026-11-29 ~ 12-03 | 多账号 OAuth 接入、桌面端独立舞台、一键导入外部 Bot |
| `zbot-v5.4.2` | 2026-12-06 | 窗口自主接力、三层做完自动停、多行光标修复、线性马达手感与全域黑白墨水屏 |
| `reader-universal-v1.0.0` | 2026-12-07 | 把阅读器彻底抽成通用插件（独立 MCP + Bridge），过完两轮 Codex 安全审计 |

---

## 本地运行与测试

```bash
npm install
npm run sync:www
# 启动桌面端与本地订阅桥接（默认 http://127.0.0.1:8787/?desktop=1&reader=1）
npm run ai:bridge -- --desktop
```

跑全套自动化测试：

```bash
node scripts/reader-universal-test.mjs
npm run test:zone
node scripts/reader-desktop-e2e.mjs
node scripts/self-drive-test.mjs
node scripts/phone-use-reflex-test.mjs
node scripts/oauth-subscriptions-test.mjs

cd sichao-server
PYTHONPATH=. pytest -q
```

---

## 隐私与发布说明

- 书库、笔记、划线和 API 密钥只存在你自己的浏览器或手机本地，不上传第三方中转；
- Android 正式版签名可通过环境变量 `ZBOT_KEYSTORE_FILE`、`ZBOT_KEYSTORE_PASSWORD`、`ZBOT_KEY_ALIAS`、`ZBOT_KEY_PASSWORD` 覆盖，仓库里的 `shufang-release.keystore` 仅用于公开 CI 编译和测试自签。
- 在线体验：**Z-Bot 主页** https://stroymind.github.io/Z-Bot/ ｜ **Zone Reader 无边框阅读器直达**：https://stroymind.github.io/Z-Bot/?desktop=1&reader=1
- Android 构建：https://github.com/Stroymind/Z-Bot/actions/workflows/android.yml
