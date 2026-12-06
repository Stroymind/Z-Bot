# Zbot 5.3.1 Autonomous Agent, Zero-Formalism Onboarding & Reader Update (2026-12-01) — read this first

Supersedes conflicting rules below (notably fake email OTP step, `#btn-empty-import` visible pill, `.swipe-pill.del` button, `.cb-shape-btn.on` square box, and old single-turn non-tool chat).

- **Latest Verified Deliverables (`2026-12-01`)**:
  1. **Signed Android Release APK**: `outputs/Zbot-5.3.1.apk` (`134.76 MB`, `141,305,202` B, `versionCode 10`, `verifiedWebAssets: 268`, SHA-256 `6e63319b7e5d28b41df942f49211749535e27c51118b8e5c85aacdb46bc464ec`).
  2. **Mobile Reader Plugin**: `outputs/Zbot-Reader-Plugin.zip` (`11.29 MB`, `11,843,060` B, `version 5.3.1`, SHA-256 `48740EAE7BCC960BFCEC1E43D83B9D29DBDCF5F01814BC1C510D57A83E2C68FB`).
  3. **Standalone Desktop Reader App**: `outputs/Zbot-Reader-Desktop/Zbot-Reader-Desktop.exe` + `outputs/Zbot-Reader-Desktop-5.3.1-win-x64.zip` (`11.54 MB`, `12,105,479` B, SHA-256 `235148A6F8C11DE6C626F7068768F088CE60730A95DF36DF9964119702C06740`).
  4. **Full Zbot Desktop Workspace**: `outputs/Zbot-Desktop/Zbot-Desktop.exe` + `outputs/Zbot-Desktop-5.3.1-win-x64.zip` (`11.54 MB`, `12,105,465` B, SHA-256 `7B36B7E43BF859954FE66C542EF5649801357AB0DBFD21231FA415726B871AB2`).
- **Key Agent Intelligence, UX & Reliability Fixes (`2026-12-01`)**:
  - **Runtime Self-Awareness & Autonomous Multi-Step Agent Harness (`agent-harness.js`, `app.js`, `agent-runtime.js`)**: Injects mounted plugins (`reading-cosmos` etc.), live library books/stacks/notes, and Phone Use real status into the system context; exposes 12+ structured built-in tools (`list_plugins_and_status`, `reader_list_library`, `reader_open_book`, `reader_import_books`, `reader_search_and_download`, `reader_switch_pane`, `reader_command`, `knowledge_search`, `knowledge_save`, `web_search`, `read_page`, `phone_use`, plus local connectors) in an up-to-6-step autonomous ReAct loop.
  - **Borderless Shimmer Cognitive Presence + Expressive Live Eye Gaze (`app.css`, `app.js`, `bots.js`)**: Replaced dead `• • •` bubbles and boxed trace cards with borderless shimmering inline thought status + collapsible 1-line summary; amplified 3D/2D eye tracking (`4.4%/3.2%`, unlocked down to `22px` avatars) to follow mouse cursor, chat input focus/typing, thinking, and tool execution states.
  - **Phone Use Dead-Loop & Vision Fix (`phone-use.js`, `ZonePhoneUsePlugin.java`, `ZonePhoneUseService.java`, `zone_accessibility_config.xml`)**: Added missing `android:canTakeScreenshot="true"` so Android 11+ SoM screenshots actually work; separated Chinese permission guidance from true irreversible danger confirmations with 15s deduplication + automatic `visibilitychange` resume; checked both `isRunning()` and `ENABLED_ACCESSIBILITY_SERVICES`; raised `MAX_STEPS` to 18 and added 12306/Amap/Meituan/Douyin/WeChat/Didi/Ctrip/Dianping/Eleme/JD/PDD/QQ/Feishu/DingTalk aliases + `scroll_down`/`scroll_up`.
  - **Transient Network Resilience (`ai.js`, `app.js`)**: Added 3-attempt exponential backoff retry on transient DNS/socket drops (`Unable to resolve host` / `Failed to fetch`) and replaced false `"AI 订阅与服务"` re-login buttons on network blips with a one-tap `"重新发送"` button.
  - **Zero-Formalism Onboarding, Multi-AI Web Sign-In, Required Bot Name & Boxless Bot Picker (`app.js`, `ai-accounts-ui.js`, `bots.js`, `app.css`)**: Eliminated the fake local email OTP step (`lang -> ai` directly); surfaced OpenRouter PKCE web OAuth (`Claude · Gemini · DeepSeek · Grok · Qwen`) alongside ChatGPT/Codex and Desktop Server; blocked nameless Bot creation with inline validation; removed harsh square `box-shadow` border on `.cb-shape-btn.on` and `.cb-design-btn.on`.
- **Automated Verification Suites (`2026-12-01`)**:
  - `node scripts/agent-intelligence-e2e.mjs` (`passed: true`, `errors: []`)
  - `node scripts/zone-smoke.mjs` (`passed: true`, `errors: []`, `externalRequests: []`)
  - `node scripts/reader-desktop-e2e.mjs` (`passed: true`, `errors: []`, real user EPUB `黄仁勋：英伟达之芯`)
  - `node scripts/model-binding-e2e.mjs` (`ALL PASSED`, 17/17 checks)
  - `node scripts/desktop-e2e.mjs` (`passed: true`, `errors: []`, `detectedModels: 13`)
  - `node scripts/chatgpt-responses-test.mjs` (`passed: true`, `calls: 3`)
  - `cd sichao-server && python -m pytest -q` (`52 passed`)
- **Key Reader UX & Engine Fixes (`2026-11-29`)**:
  - **Extensionless XHTML EPUB Auto-Repair (`epub-repair.js`)**: Automatically renames extensionless chapter entries (`EPUB/xhtml/cop1_1` -> `.xhtml`) and rewrites `content.opf` / `toc.ncx` / internal links; verified against the user's real `黄仁勋：英伟达之芯...epub` (`toc=62`, full chapter prose rendered, `0` errors).
  - **Touch Swipe-to-Turn & Zero-Button TOC (`engines.js`, `app.js`)**: Native `touchstart/touchmove/touchend` inside EPUB iframe and `#viewer` for smooth paginated swipes without breaking native OS text selection / `全选`; left-edge inward pull (`sx <= 32, dx >= 38`), top pull-down, forgiving center tap (`22%..78%`), and Desktop `Tab` summon `#panel` TOC.
  - **Direct Left-Swipe Delete with Confirmation & Zero Extra Buttons (`app.js`, `app.css`, `workspace.js`)**: Removed `.swipe-pill.del` button, visible `#btn-empty-import` pill, and empty-Knowledge CTA button; left-swiping a book card (`dx <= -64px`, crimson non-button `松手确认移除` hint) opens `#confirm-mask` directly.
  - **Standalone Floating Command Bar Outside Reading (`index.html`, `app.js`, `command.js`, `settings.js`)**: Upgraded `#command-bar` with `+` (`#cmd-add`), mic (`#cmd-mic`), input, and send (`#cmd-send`); summoned via swipe-up/long-press `#spatial-bar`, `#intent-mic`, or `Ctrl+K`; executes commands (e.g., `开墨水屏`, `找《三体》`, `导出到 Obsidian`) directly outside reading and from search boxes.
  - **One-Handed Silky `流 ↔ 知识 ↔ 星海` & Alternating L/R Deal Animation (`app.css`, `app.js`, `workspace.js`)**: Replaced `0.44s scale` with `220ms translate3d` slide + deferred `星海` canvas render; widened `#spatial-bar` thumb scrubber (`min(260px, 76vw) × 42px`); animated card-shuffling `.status.importing` + dramatic alternating `dealFromLeft`/`dealFromRight` deal-in animation.
- **Native Windows Full Zbot Desktop App (`Zbot-Desktop.exe` + `Zbot-Desktop-5.3.1-win-x64.zip`)**:
  - Compiled via `work/build-desktop.ps1` (`outputs/Zone/desktop-host/ZbotDesktopHost.cs`, Win32 Dark DWM + WebView2 + JobObject child lifecycle, zero-terminal launch).
  - 3-pane Desktop Workspace (`desktop.js` + `desktop.css`, `?desktop=1`): left navigation rail, Bot/Group sidebar with 6-digit phone pairing card, center workspace with in-header live subscription model switcher (`#zd-model-pill`), context compaction (`#zd-ctx-pill`), persistent FIFO queue (`zbot-fifo-queue-v1`), and right split-screen external `.zip` plugin dock (`#zd-plugin-dock`).
- **Mandatory Subscription Quota Import & Model Selection (`accounts.js`, `ai-accounts-ui.js`, `scripts/ai-bridge.mjs`)**:
  - **Zero API keys / BYOK, zero `#gate-ai-later` skip bypass, zero `NO_PROVIDER` / `"服务商"` / `"请充值"` copy**.
  - Fixed OpenAI Sign-in-with-ChatGPT (`chatgpt.tokens.use.direct`) `/v1/responses` calls (`ai.js` + `agent-runtime.js` + `app.js`): explicit `store: false`, `stream: true`, `instructions`, SSE parsing in both `fetch` and Android `CapacitorHttp`.
  - Removed `MainActivity.onActionModeStarted` menu clearing so Android native `[复制 | 全选 | 翻译]` works reliably; `.zg-pair-code-inp` accepts both 6-digit relay codes and `zbot1...` LAN direct tokens.
- **External `.zip` Plugins (`work/package-plugins.ps1`)**:
  - `outputs/Zbot-Sichao-Plugin.zip`, `outputs/Zbot-Reader-Plugin.zip`, and `outputs/Zbot-News-Plugin.zip` are strictly standalone external packages.
- **Automated Verification Suites (`2026-11-29`)**:
  - `node scripts/zone-smoke.mjs` (`passed: true`, `errors: []`, `externalRequests: []`)
  - `node scripts/reader-desktop-e2e.mjs` (`passed: true`, `errors: []`, real user EPUB `黄仁勋：英伟达之芯` + standalone desktop reader + touch swipe + left-swipe confirm-delete + `#command-bar` + `/v1/zlib/status` + `/v1/export/obsidian`)
  - `node scripts/model-binding-e2e.mjs` (`ALL PASSED`, 17/17 checks)
  - `node scripts/desktop-e2e.mjs` (`passed: true`, `errors: []`, `detectedModels: 13`)
  - `node scripts/chatgpt-responses-test.mjs` (`passed: true`, `calls: 3`)
  - `cd sichao-server && python -m pytest -q` (`52 passed`)

---

# Zbot 5.2 — Comprehensive AI Agent Handover & Knowledge Transfer

> **Prepared**: 2026-11-23  
> **Primary Project Root**: `<workspace-root>/outputs/Zone`  
> **Automation / Build Toolchain Root**: `<workspace-root>/work`  
> **Deliverables Output Dir**: `<workspace-root>/outputs`  
> **Upstream Repo**: `https://github.com/Stroymind/My-reader`  
> **Cloud Sync & Stateless BYOK Relay**: `https://sichao-v2-server.onrender.com` (PC Web Portal at `/web/`)  
> **Android App Identity**: `io.github.stroymind.myreader` | Label: `Zbot` | `versionName: 5.2.0` | `versionCode: 7`

> This document supersedes older historical notes in `HANDOFF.md` (Zone 1.3.0) and `ARCHITECTURE.md` (Zbot 5.1). Every file path, metric, and verification result below was verified directly against the live workspace on `2026-11-23`.

---

## 1. Executive Summary & Current Verified State

**Zbot 5.2** is an offline-resilient, mobile-first **Personal AI Agent Platform** (Android Capacitor 8.6.0 APK + Web PWA + FastAPI Python companion/cloud backend `sichao-server`) with pluggable capability packages — including a full-featured **Offline Reader + Card Stacks + Knowledge Graph (`星海` Cosmos)** plugin and a **News Push** plugin shipped as separate `.zip` packages.

### Latest Verified Deliverables (`2026-11-23`)

| Deliverable | Exact Size | Verification Status | Relative Path |
| :--- | :--- | :--- | :--- |
| **Zbot 5.2 Signed Release APK** | **134.12 MB** (`140,631,008` B) | Signed v2 (`signerSha256: 9b0d101f...`), `debuggable: false`, `verifiedWebAssets: 236`, SHA-256 `2d5b086345c6c32cd3c8a743d9810754f4c4f0329a9b5e9642f059c7da12a4d3` | `../Zbot-5.2.apk` |
| **Standalone Reader Plugin** | **10.65 MB** (`11,174,533` B) | Verified `237` entries including `i18n.js`, `manifest.json`, fonts, icons, PDF/EPUB/JSZip vendor assets | `../Zbot-Reader-Plugin.zip` |
| **Standalone News Plugin** | **2.19 KB** (`2,242` B) | Verified standalone `index.html`, `news-engine.js`, `manifest.json` (Hacker News + arXiv live fetch) | `../Zbot-News-Plugin.zip` |

### Latest Automated Test Verification (`2026-11-23`)

- **Frontend / E2E Browser Suite (`npm run test:zone`)**: `passed: true`, `errors: []`, `externalRequests: []` — **37 end-to-end assertions passed** (3-step launch gate, language toggle, zero preset bots, pure 3D eyes, 2D expressions, Bot creation, Group Chat, Bot-to-Bot silent relay, Connect Apps, Reader plugin isolation, Card Stacks, Cosmos `星海`, multi-format offline importers, Bot OS policy/verifier, and Service Worker offline reload).
- **Backend Python Suite (`cd sichao-server && python -m pytest -q`)**: **`19 passed in 13.05s`** (`test_bot_os.py`, `test_pibot_modules.py`, `test_sichao_v2.py`).
- **JS Syntax Sweep**: All `25` root JS modules in `outputs/Zone/` verified via `node --check`.
- **Android Build & Byte-for-Byte Asset Audit**: `work/build-zone.ps1` + `work/check-zone.py` passed with `0` errors (`verifiedWebAssets: 236`).

**Uncommitted Working Tree State**: The latest git commits in `outputs/Zone` stop at `7d022c0` (`2026-11-22`). All `2026-11-23` work (Vosk offline ASR + ONNX Runtime `134 MB` APK, `i18n.js`, 3-step hard launch gate, zero preset bots, strict 3D vs 2D eye separation, URL-input & reset-usage removal, `ZoneAuthBrowserActivity.java` OAuth/PKCE callback capture, CJK comment cleanup, and backend PiBot-inspired modules) currently sits **uncommitted** in `outputs/Zone/`. Do **not** blindly run `git add -A` (see Section 7 for forbidden files).

---

## 2. Project History: Inception to Present (`2026-11-04` → `2026-11-23`)

1. **Phase 1 — Static Offline Ebook Reader (`2026-11-04` – `2026-11-06`, `405266f`..`eb14ef0`)**:
   - Started as `My-reader`, a single-page vanilla JS offline EPUB/PDF/TXT reader published to GitHub Pages, then wrapped into an installable Capacitor Android APK (`io.github.stroymind.myreader`).
   - Sibling directory `outputs/My-reader/` is an **older, unmerged branch** (IndexedDB v1, `1.2.0`, `versionCode 3`). **Never overwrite `outputs/Zone/` files from `outputs/My-reader/`.**
2. **Phase 2 — Personal Knowledge Workspace & Zone 1.3.0 (`cursor/ai-knowledge-workspace-f314` → `2026-11-20`)**:
   - Upgraded IndexedDB `shufang` from v1 to **v3** (`books`, `files`, `meta`, `xlate`, `notes`, `links`).
   - Renamed to **Zone**, redesigned with a frameless 3-pane flow (`流` Stream / `知识` Knowledge / `星海` Cosmos), manual overlapping **Card Stacks** (`stacks.js`, `rr-stacks`), and a single bottom breathing hairline (`#spatial-bar`).
3. **Phase 3 — Mobile AI Agent Platform (`2026-11-21`, `4d5dd26`..`7633b9d`)**:
   - Pivoted the home screen to an AI Agent Hub (`bots.js`) while turning Reading + Knowledge + Cosmos into a mountable per-Bot plugin (`reading-cosmos`).
   - Built native Android **Phone-Use** AccessibilityService (`ZonePhoneUseService.java`), Desktop **Computer-Use** bridge (`computer_use.py`), multi-Bot Group Chat, silent Bot-to-Bot relay (`relayBotToBotMessage`), Connect Apps (`connectors.js`), Cloud Knowledge Base (`memory.js`), and strict zero-platform-token BYOK cloud multi-step agent execution (`sichao-server/sichao/agent.py`).
4. **Phase 4 — Zone 5.0 → Zbot 5.1 → Zbot 5.2 (`2026-11-22`, `ac09de8` → `5e81948` → `7d022c0`)**:
   - **Zone 5.0**: Spatial gestures, Phone ↔ PC cloud account sync (`sync.js`), Bot reading cards, Liquid-Glass AI sheet.
   - **Zbot 5.1**: Completely removed standalone Trends (`思潮` / `sichao.js`) from frontend; introduced obsidian full-bleed hollow-eye icon; added `scripts/ai-bridge.mjs` local CLI subscription bridge; kept News Push strictly inside Bot chats.
   - **Zbot 5.2 (`7d022c0`)**: Rendered **12 Blender 5.1 Cycles 512×512 UHD 3D plush sprites** (`icons/bots/*.webp`); added SSE streaming + native Function Calling (`agent-runtime.js`); built **Bot OS V1.0** (`task-engine.js` + `sichao-server/sichao/bot_os.py`: persistent SQLite task state machine, `PolicyEvaluator`, `IndependentVerifier`, `skills/code-project-check` & `skills/product-research`); eliminated right-edge dock & floating `.drag-ghost` bugs; simplified reader bottom bar to 2 core buttons.
5. **Phase 5 — Product Hardening, Native Weight & Onboarding Overhaul (`2026-11-23`, current working tree)**:
   - Upgraded Android native runtime to **134.12 MB** (`>= 100 MB` real native offline capability): bundled `vosk-android:0.3.75` + real offline Mandarin model (`assets/vosk-model-cn/`) + `onnxruntime-android:1.32.0` (`arm64-v8a` & `armeabi-v7a`), wired real offline Vosk ASR fallback in `ZoneVoicePlugin.java`.
   - Built native In-App OAuth/PKCE browser (`ZoneAuthBrowserActivity.java`) capturing `zone://oauth/callback`, `http://127.0.0.1:1455/auth/callback`, `http://localhost:1455/auth/callback`, DOM tokens, and clipboard tokens.
   - Harvested Apache-2.0 patterns from PiBot into `sichao-server` (`credentials_vault.py`, `browser_use.py`, `oauth_connectors.py`, `strip_leaked_tool_markup`).
   - Built **3-step mandatory hard launch gate** (`1 Choose Language` → `2 Sign In / Sync` → `3 Connect AI OAuth/Key`) locking `#library` until completed, with **zero skip button** and **zero URL inputs anywhere in the app**.
   - Removed fake billing / "Reset Usage" UI; introduced `i18n.js` (`zh-CN` / `en`) with Profile switcher; set `DEFAULT_BOTS = []` (zero preset bots on fresh launch); enforced strict 3D vs 2D eye separation (`eyeOverlay = ''` for 3D `.webp`); separated Reader & News into standalone `.zip` plugin packages; purged bloated Chinese prose comments across 23 frontend files.

---

## 3. Non-Negotiable User Product Philosophy & Hard Constraints

1. **Mandatory 3-Step Launch Gate (No Bypass)**:
   - On first launch, `html.gate-locked` hides `#library` completely until the user completes:
     1. **Language Selection** (`简体中文` / `English`) — must happen *before* entering the app.
     2. **Account Login / Registration** (for multi-device sync; explicit offline fallback appears *only* if cloud server is unreachable so server outages never brick/white-screen the app).
     3. **AI Account Connection** (OpenRouter official PKCE OAuth, official provider console login cards, or desktop CLI bridge).
   - **Never re-add a "Skip / Enter without configuring" button (`#gate-ai-skip`).**
2. **ZERO Raw API URL Inputs Anywhere**:
   - Base URL / endpoint URL inputs (`#gate-ai-base`, `#gate-sync-api`, `#ai-base`) are permanently banned from every UI screen. Provider selection silently maps to official endpoints in code.
3. **ZERO Fake Billing / "Reset Usage" Controls**:
   - Zbot does not sell AI tokens; do not re-introduce "Reset Usage / Recharge Balance" rows in Profile.
4. **Zero Preset Bots, Single Creator Entry, Peer-Equal Architecture**:
   - Fresh launch MUST start with `listBots().length === 0` (`DEFAULT_BOTS = []`). Show quiet empty copy pointing to the **single** `+` Bot Creator (`#btn-hub-newbot`). Do not add duplicate create/edit buttons on avatar/profile sheets.
   - Do **not** render a bot's name below the hero avatar (`#zone-hero-name` stays hidden).
   - **Every Bot is an equal peer/dispatcher** — never hardcode a special single "master dispatcher bot".
5. **Strict 3D vs 2D Visual Separation**:
   - **3D (`plush`)** MUST render ONLY the pure Blender-modeled `.webp` (`icons/bots/${imgId}.webp`) with its sculpted 3D eyes (`eyeOverlay = ''`, zero `.bot-eye-layer` SVG overlays, zero eye-style picker strip).
   - **2D (`flat`)** renders pure 2D vector chassis + expressive 2D facial expressions (`EYE_STYLES`: 6 styles).
6. **Tactile Quality & Clean Chat UX**:
   - Native Android vibrator (`MainActivity.ZoneNativeHaptic.tick`: `20–36ms`, `195–255` amplitude) + CSS `.is-pressing` spring scale. Do not add a haptics toggle back to Profile.
   - Never display `"思考中…"` text or leaked `<think>` / DSML tool markup.
   - `#zone-chat-send` must turn deep ink immediately when text is typed OR during Chinese IME composition (`compositionupdate` + `.ready` + `:has()`).
7. **Real Offline-First App Package (`>= 100 MB` APK) & Separated Plugins**:
   - Never ship an APK under `100 MB`. Keep genuine native offline runtimes (`vosk-android` + `vosk-model-cn` + `onnxruntime-android`) and all offline assets bundled.
   - Always ship **3 separate deliverables**: `Zbot-5.2.apk`, `Zbot-Reader-Plugin.zip`, and `Zbot-News-Plugin.zip`.
8. **Code Hygiene, Language Consistency & Legal Boundaries**:
   - **Zero Chinese prose/fluff comments in source code**. Write clean English code and comments only; keep user-facing localized copy strictly inside `i18n.js` dictionaries.
   - **Strict License Firewall**: `OpenBot` is PolyForm Noncommercial 1.0.0 — **never copy a single line of OpenBot code**. Use documented, sanctioned OAuth/API paths only.

---

## 4. Architecture & Codebase Map

### 4.1 Frontend Modules (`outputs/Zone/`)

Always edit root files in `outputs/Zone/`, **never** generated `outputs/Zone/www/` or `android/app/src/main/assets/public/`. Run `npm run sync:www` to copy and validate imports.

| File | Size | Responsibility |
| :--- | :--- | :--- |
| `index.html` | 32.8 KB | Shell: `#auth-gate` (3 steps: `#gate-step-lang`, `#gate-step-account`, `#gate-step-ai`), `#zone-agent-hub` (with `#zone-empty-bots`), `#zone-chat-modal`, `#library` (`#pane-shelf`, `#pane-knowledge`, `#pane-graph`), `#reader`, `#settings-mask`, `#intent-mask` |
| `app.css` | 154.4 KB | Ceramic light/dark OLED tokens, `html.gate-locked #library { display: none !important }`, 3-step gate styles, Bot 3D/2D animations, tactile `.is-pressing`, Card Stacks, Cosmos, Reader themes |
| `app.js` | 327.4 KB | Main orchestrator: 3-step hard launch gate (`initOnboardingModelGate`, `openAuthGate`, `unlockAppIfReady`, OpenRouter PKCE exchange), Agent Hub (`renderAgentHub`, `renderBotRoster`), Bot/Group Chat (`chatWithActiveBot`, `relayBotToBotMessage`), Profile sheet (Language & Appearance subviews), Reader/Stack/Gesture lifecycle, `window.__app` |
| `i18n.js` | 14.3 KB | `SUPPORTED_LANGS`, `getLang`, `getSavedLang`, `hasChosenLang`, `setLang`, `t(key, vars)`, `applyI18nToDom` (`zh-CN` & `en`) |
| `bots.js` | 67.8 KB | `DEFAULT_BOTS = []`, `SHAPES` (12 Blender `.webp` + 2D flat paths), `EYE_STYLES` (6 2D expressions), `renderBotSvg` (strict 3D pure `.webp` vs 2D SVG eyes), `listBots`, `getPrimaryBot`, `getActiveBot`, `deleteBotById`, `listGroups`, `listPlugins`, `toggleBotPlugin`, `openBotStudio` |
| `ai.js` | 25.5 KB | `AI_PRESETS`, `resolveChatEndpoint` (OpenAI, OpenAI Responses for Codex, Anthropic native, Gemini OpenAI-compat), `nativePostJson`/`nativeGetJson`, `getAiConfig`, `saveAiConfig`, `aiConfigured`, `complete`, `explainText`, `testAi` |
| `agent-runtime.js` | 10.3 KB | SSE streaming client (`streamCloudByokAgent`, `streamDirectByokChat`) |
| `connectors.js` | 54.2 KB | Connect Apps view, 14+ brand SVG connectors, `callLocalConnectorTool`, in-app OAuth launcher, `.zip/.json` plugin importer, per-Bot plugin mounting chips |
| `sync.js` | 10.2 KB | Cloud auth (`cloudAuthLogin`, `cloudAuthRegister`, `cloudAuthLogout`) and bi-directional sync (`syncNow`, `pollSyncDelta`, `recordSyncDeletion`, `scheduleCloudSync`) |
| `task-engine.js` | 21.7 KB | Bot OS V1.0 client: 12-state `VALID_TASK_TRANSITIONS`, `mapTaskStatusToAvatarState`, `VERIFIED_CAPABILITIES`, `evaluateLocalToolPolicy`, `computeToolCallHash`, `runDurableTaskSync`, `probeHostGateway` |
| `memory.js` | 25.7 KB | Knowledge Base / Memory import, sync, and `buildMemoryContextForBot` |
| `workspace.js` | 46.9 KB | Knowledge pane, Cosmos graph orchestration, AI Assistant drawer (`openAssistant`, `openAiSettingsDialog`) |
| `cosmos.js` | 71.0 KB | Painterly Impressionist `星海` canvas atlas |
| `engines.js` | 49.4 KB | EPUB, PDF, TXT, Booklet reading render engines |
| `command.js` | 48.4 KB | Voice command controller & natural-language parser (**P0 target for AI Tool-Calling refactor**) |
| `db.js`, `knowledge.js`, `stacks.js`, `importer.js`, `formats.js`, `epub-repair.js`, `bilingual.js`, `book-finder.js`, `settings.js`, `phone-use.js`, `agent-surface.js`, `sw.js` | — | IndexedDB v3 wrapper, note/link graph, manual stacks, multi-format importers, settings, Phone-Use bridge, micro-apps, Service Worker (`zbot-5.2.0-v54`) |

### 4.2 Android Native Layer (`outputs/Zone/android/app/src/main/`)

- `build.gradle`: `versionCode 7`, `versionName "5.2.0"`, `ndk { abiFilters 'arm64-v8a', 'armeabi-v7a' }`, `com.alphacephei:vosk-android:0.3.75`, `com.microsoft.onnxruntime:onnxruntime-android:1.32.0`, keystore `shufang-release.keystore` (`alias: shufang`).
- Bundled native assets: `assets/vosk-model-cn/` (`vosk-model-small-cn-0.22`, ~43.9 MB), `assets/public/`.
- Java sources (`java/io/github/stroymind/myreader/`): `MainActivity.java`, `ZoneAuthBrowserActivity.java`, `ZoneVoicePlugin.java`, `ZonePhoneUsePlugin.java`, `ZonePhoneUseService.java`, `ZoneShortcutPlugin.java`, `ZoneWidgetProvider.java`, `ZoneEdgeDockPlugin.java` (stub cleared on startup).

### 4.3 Backend Server (`outputs/Zone/sichao-server/`)

FastAPI + SQLite WAL monolith deployed on Render (`render.yaml`) and runnable as a Windows Desktop Companion Host (`start-computer-host.ps1`, default port `8765`):
- `sichao/app.py`, `sichao/bot_os.py`, `sichao/agent.py`, `sichao/gateway.py`, `sichao/credentials_vault.py`, `sichao/browser_use.py`, `sichao/oauth_connectors.py`, `sichao/connectors.py`, `sichao/computer_use.py`, `sichao/db.py`, `sichao/discovery.py`, `sichao/runtime.py`.

---

## 5. Persistence & Data Invariants

1. **IndexedDB `shufang` (Version 3 — DO NOT BREAK)**:
   - Stores: `books` (`id`), `files` (`id`), `meta` (`key`), `xlate` (`key`), `notes` (`id`), `links` (`id`).
   - Never rename `shufang`, never downgrade/bump schema without migration, and always delete books via `deleteBookBundle()`.
2. **`localStorage` Contracts**:
   - `zone-lang`, `zone-auth`, `zone-cloud-account-v1`, `rr-ai` (never uploaded during sync), `zone-bots-v3` (defaults `[]`), `zone-groups-v1`, `zone-task-threads-v1`, `zone-skill-plugins-v4`, `zone-automations-v2`, `zone-memory-v1`, `zone-bot-os-tasks-v1`, `zone-sichao-api`, `zone-sync-deleted-v1`, `rr-stacks`, `rr-settings`, `rr-appearance`.

---

## 6. Competitive Research & Architectural Intelligence

Reference notes live under `outputs/Zone/research/*/SOURCE_NOTES.md`:
- **Grok Bot (`Sand`)**: Bundles `@anysphere/jpeg-napi`, `cursor-proclist`, `sand-window-capture`, `tree-sitter-bash`; exemplifies lightweight dispatcher delegating heavy execution to specialized workers.
- **Pi Bot (Apache-2.0)**: Brain ↔ `local`/`runner:*`/`acp:*` split, `WorkspaceSnapshotSchema`, `EventBuffer.resume(afterSeq)`, Two-Phase Draft approval, Bot Browser `takeover`/`handBack`, static `pibot.json` manifests.
- **OpenBot (PolyForm Noncommercial — ZERO CODE COPYING)**: BYOP account model, `openbot-cli.mjs` Agent-as-a-Service HTTP API (`--id <retryKey>`, `needs-person` exit code 3), SQLite `setAuthorizer` shared blackboard (`tableOwnedByAnother`).
- **Open Standards**: Agent Client Protocol (ACP, JSON-RPC 2.0 over stdio), OpenRouter Official PKCE OAuth (`openrouter.ai/auth` → `/api/v1/auth/keys`), CodeAct/PTC, Durable Execution.

---

## 7. Gotchas, Pitfalls & Hard-Won Lessons

1. **Three-Place Sync Rule**: Every new ES module in `outputs/Zone/` MUST be added to `scripts/sync-www.mjs`, `sw.js` (and bump `VERSION`), AND `work/package-plugins.ps1` (`$readerFiles`).
2. **Service Worker `controllerchange` During E2E Tests**: `sw.js` precaches `236` assets asynchronously (~15s). Never leave `apiKey` cleared across a reload or long span in `zone-smoke.mjs`, or `controllerchange` will reload and re-trigger `html.gate-locked`.
3. **Android Offline Build**: `work/build-zone.ps1` runs Gradle `--offline` using `work/android-toolchain/paths.json`. Keep only one `VIBRATE` permission in `AndroidManifest.xml`, and ensure Java lambda variables are `final`.
4. **Forbidden Git Files**: Never stage `android/app/capacitor.build.gradle`, `android/capacitor.settings.gradle`, `miniprogra/`, `agent-session.jsonl`, `build-activity.log`, or `test-results/`.
5. **Windows PowerShell**: `rg`/`fd` are unavailable; use `Select-String` / `Get-ChildItem`.

---

## 8. Verified Build, Test & Release Runbook

```powershell
# 1. Sync & validate www/
Set-Location "<workspace-root>\outputs\Zone"
npm run sync:www

# 2. Run 37-check Puppeteer E2E smoke suite (requires errors: [] and externalRequests: [])
npm run test:zone

# 3. Run 19 backend Python tests
Set-Location "<workspace-root>\outputs\Zone\sichao-server"
python -m pytest -q

# 4. Package standalone Reader & News plugin zips
Set-Location "<workspace-root>"
powershell -ExecutionPolicy Bypass -File work\package-plugins.ps1

# 5. Build signed release APK (>= 100 MB) and verify signature + assets
powershell -ExecutionPolicy Bypass -File work\build-zone.ps1
python work\check-zone.py
```

---

## 9. Prioritized Roadmap for the Incoming AI Agent

1. **P0 — AI-Native Tool-Calling Refactor & Full Codebase Language Unification**:
   - Strip legacy Chinese intent regexes (`isBotReadingRequest`, `command.js` keyword patterns) and replace them with thin deterministic Tool primitives + declarative plugin `SKILL.md` / JSON schemas driven by the connected AI model (automatically supporting all languages).
   - Migrate remaining hardcoded Chinese UI strings in `bots.js`, `connectors.js`, `workspace.js`, `app.js`, and `memory.js` into `i18n.js` (`zh-CN` & `en`), and clean remaining CJK comments in Python/scripts.
2. **P1 — Peer-Equal Zero-Blocking Commander & Multi-Node Execution**:
   - Upgrade `chatWithActiveBot()` to emit non-blocking **Live Task Cards** immediately while freeing the input bar; keep every Bot an equal peer capable of dispatching tools, peer Bots (`relayBotToBotMessage`), or paired Desktop Runners/ACP CLIs (`cursor agent acp`, `codex`, `claude`, `gemini`).
   - Implement owner-scoped Group Blackboard (`blackboard_entries`) and wire `waiting_approval` / `needs_person` states directly to `ZoneAuthBrowserActivity` human takeover/resume.
3. **P2 — Git Commit & Release Hygiene**:
   - Stage only clean source/asset changes in `outputs/Zone/` (excluding generated Gradle files & logs) and commit the Zbot 5.2 milestone upon user confirmation.
