# Zone Reader 通用多 AI 插件包（Pure Reader Core + Bridge + MCP）

阅读器现已拆分为 **「纯净 17 模块前端内核 + 多宿主通用适配层」**，开源后无需为每个 AI 客户端单独重写阅读器即可接入：

1. **Agent Harness / 命令行智能体直连（Zero-Dep Stdio MCP）**：运行 `node mcp/zone-reader-mcp.mjs`（详情与配置片段见 [SKILL.md](SKILL.md)），维护独立文件库 Vault（默认 `ZbotWorkspace/ReaderVault`，不与浏览器 IndexedDB 自动同步），支持 EPUB/TXT/MD/HTML 导入与星海知识库导出；工具 Schema 见 [mcp-tools.json](mcp-tools.json)。
2. **网页 / 桌面端内嵌接入（`ZoneReaderBridge`）**：操作当前浏览器 IndexedDB/DOM 书库与星海视图，通过 `window.ZoneReaderBridge` 或严格 `allowedHostOrigins` + `event.source === window.parent` 校验的 iframe `postMessage` JSON-RPC 2.0 双向通信（支持反向 `host/ai_complete` 复用宿主 AI 额度，免重复配置 Key）。
3. **直连主流国内外大模型**：`ai.js` 内置 DeepSeek / DeepSeek R1 / Kimi (Moonshot) / 通义千问 Qwen / SiliconFlow / Ollama 本地模型 / OpenAI / Claude / Gemini / Grok / OpenRouter 预设。

纯净内核清单见 [reader-core-manifest.json](reader-core-manifest.json)。
