# 0003 — AI accounts instead of API keys (Zbot 5.3.0, 2026-11-24)

## Decision

Users connect AI **accounts**, never paste API keys. Each connected account stores its own
credentials and the model list the provider reports for that account. Bots bind to
`{ accountId, model }` (`bot.ai`); every call path resolves credentials from that binding
(`accounts.js` → `ai.js` `resolveCallConfig`). There is no provider step when creating a bot:
the creator lists the models of all connected accounts.

## Providers (researched 2026-11-24)

| Path | Mechanism | Uses existing subscription? | Status in Zbot |
|---|---|---|---|
| ChatGPT | OpenAI "Sign in with ChatGPT" (OAuth 2.0 + PKCE, dynamic client `dynamic_agent_client`, loopback redirect `http://127.0.0.1:<port>/auth/callback`, scopes `offline_access resource.invoke chatgpt.tokens.use.direct`, resource `https://api.openai.com/v1`; calls the Responses API; `GET /v1/models` lists plan models) | Yes: Plus/Pro plan allowance. OpenAI offers plan usage to open-source projects, personal locally-run projects and selected private apps; paid/hosted apps must join OpenAI's waitlist. | Implemented (Android: system browser + in-app loopback listener `ZoneLoopbackAuth.java`; PC: `npm run serve` at 127.0.0.1). Protocol verified against live discovery doc; full sign-in needs the account owner. |
| OpenRouter | Official OAuth PKCE → user-scoped key | No (pay-as-you-go credits), but gives Claude/Gemini/GPT models without key entry | Implemented |
| My computer | `scripts/ai-bridge.mjs` runs official CLIs the user is signed in to (Codex CLI with ChatGPT plan; Gemini CLI). Models come from Codex's own catalog for the account. Codex runs in `~/ZbotWorkspace` with `workspace-write` sandbox. | Yes (ChatGPT plan via Codex CLI; Google account via Gemini CLI) | Implemented and verified with real calls |
| Claude (Pro/Max) | None for third parties. Anthropic's terms: third-party apps may not offer Claude.ai login or route requests through Free/Pro/Max plans. | No | Not offered; Claude models available via OpenRouter. `claude -p` deliberately not exposed by the bridge. |
| Gemini subscription | No third-party OAuth for consumer Gemini entitlements (Gemini API OAuth bills a Cloud project, not the subscription) | No | Not offered; via OpenRouter or Gemini CLI bridge |

Legacy `rr-ai` developer keys from earlier versions still work as a fallback but no consumer UI
creates them.

## Implementation notes (not code-copying)

The OpenAI DevKit is under a noncommercial license; Zbot implements the documented OAuth
protocol independently and does not include DevKit code.
