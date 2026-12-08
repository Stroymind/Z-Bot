# Zone Reader — 独立多 AI 离线阅读器插件

从 **Z-Bot** 中拆分出来的纯阅读器组件，开源后无需重写代码就能直接用或挂进其他 AI 工具：

- **命令行 / Agent Harness 直连**：用原生 Node 运行 `node mcp/zone-reader-mcp.mjs`（见 [SKILL.md](SKILL.md)），直接让 DeepSeek Harness、Claude Code、Codex、OpenClaw 读本地书库、建双链笔记和导出 Obsidian；工具定义见 [mcp-tools.json](mcp-tools.json)。
- **网页 / 桌面端内嵌**：引入 `ZoneReaderBridge`（`reader-bridge.js`），通过严格来源校验的 iframe 通信直接调阅读器，也能顺带复用宿主里已经连好的 AI 模型。
- **直连国内外模型**：`ai.js` 已自带 DeepSeek / R1、Kimi、通义千问、SiliconFlow、Ollama、OpenAI、Claude、Gemini、Grok、OpenRouter 预设。

核心文件列表见 [reader-core-manifest.json](reader-core-manifest.json)。
