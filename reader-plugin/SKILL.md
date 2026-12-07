---
name: zone-reader
description: Universal offline EPUB/PDF/TXT/Markdown reader, highlight note vault, and Cosmos wikilink knowledge graph via zero-dep Stdio MCP or browser ZoneReaderBridge. Use when any AI agent or harness (DeepSeek Harness, Claude Code, Codex, Grok-Bot, OpenClaw, Dify/Coze) needs to read books, search highlights, synthesize [[wikilink]] notes, or export Markdown to Obsidian.
---

# Zone Reader Universal Skill

Zone Reader separates a pure 17-module frontend core from host adapters so any AI client or agent harness can attach to it without rewriting the reader.

## Integration Modes

### 1. Local Agent / Harness via Stdio MCP (Claude Code, Codex, DeepSeek Harness, OpenClaw)

Zero external npm dependencies (`Node.js >= 18`):

```json
{
  "mcpServers": {
    "zone-reader": {
      "command": "node",
      "args": ["/absolute/path/to/Zone/mcp/zone-reader-mcp.mjs"]
    }
  }
}
```

- **Storage boundary**: `zone-reader-mcp.mjs` manages a standalone local Vault directory (`~/ZbotWorkspace/ReaderVault` by default, or `ZONE_READER_DIR`); Browser `ZoneReaderBridge` operates on browser IndexedDB/DOM. The two storage backends do not automatically sync with each other.
- **Import sandbox**: By default, `reader_import_document` (`path`) only imports regular non-symlink `.epub` / `.txt` / `.md` / `.html` files inside `VAULT_DIR` or directories explicitly listed in `ZONE_READER_ALLOW_IMPORT_ROOTS` (inline `content` is stored as Markdown). PDF rendering is supported in the Browser / Capacitor runtime rather than the zero-dependency Node MCP parser.

Available MCP tools:
- `reader_list_library` — list stored books (`chapterCount`, `charCount`, `addedAt`)
- `reader_import_document` — ingest `.epub` / `.txt` / `.md` / `.html` (within allowed roots) or inline Markdown text
- `reader_read_excerpt` — inspect chapters and paginated text excerpts
- `reader_search_notes` — filter notes by keyword, tag, or `bookId`
- `reader_create_note` — write Markdown notes with YAML frontmatter and `[[wikilinks]]`
- `reader_get_graph` — read Cosmos knowledge nodes & wikilink/tag edges
- `reader_export_obsidian` — write collision-free `.md` files to `exports/`

### 2. Web / Desktop Shell via `ZoneReaderBridge` (`window` SDK + iframe `postMessage`)

Embed `index.html?desktop=1&reader=1&hostOrigin=https://your-host.example` in an iframe (with `https://your-host.example` pre-authorized via `hooks.allowedHostOrigins` or `localStorage['zone-reader-allowed-hosts']`) or same-origin WebView:

1. Host check (symmetric): verify `event.source === iframe.contentWindow` AND `event.origin` matches your expected reader origin before accepting `zone_reader/ready` or answering `host/ai_complete`. Always specify a fixed `targetOrigin` in `postMessage` (never `'*'`).
2. Send `{ jsonrpc: "2.0", id: 1, method: "zone_reader/handshake", params: { hostName: "DeepSeek Harness", aiComplete: true } }`.
3. Call any tool with `{ jsonrpc: "2.0", id: 2, method: "zone_reader/import_text", params: { title, content } }`.
4. When `aiComplete: true`, handle incoming reverse requests `host/ai_complete` and reply with `{ jsonrpc: "2.0", id, result: { content } }` so users reuse your host's active model quota without re-entering API keys. Pass `aiComplete: false` in a later handshake to revoke bridge AI access.

### 3. Direct Model Presets

Standalone mode in `ai.js` ships OpenAI-compatible & native presets for `DeepSeek` (`deepseek-chat`), `DeepSeek R1` (`deepseek-reasoner`), `Kimi / Moonshot`, `Qwen`, `SiliconFlow`, `Ollama`, `OpenAI`, `Claude`, `Gemini`, `Grok`, and `OpenRouter`.
