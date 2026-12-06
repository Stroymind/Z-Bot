# ADR 0002: Shared runtime with multiple Bot instances

Status: proposed (validated by a vertical slice, not yet wired into the app UI)
Date: 2026-11-23

## Product requirements (as clarified by the owner)
- Users create any number of Bots. Each has its own name, avatar, persona,
  instructions, memory, tools/permissions, tasks and model provider.
- The 12 bundled characters are an avatar catalogue, not a Bot limit or a set of
  runtimes. Users may later create custom avatars.
- Bots may collaborate (delegate) but must not leak memory or escalate permissions.
- AI is connected per need, via any officially supported method, not a mandatory key gate.
- The installed app is complete for its core experience without post-install downloads.

## Options compared
| Option | Isolation | Cost / complexity | Concurrency | Persistence | Verdict |
|---|---|---|---|---|---|
| A. Single agent + personas | none (shared memory, grants, provider) | lowest | one queue | simple | rejected: cannot satisfy per-Bot memory, grants or providers |
| B. Process/container per Bot | strongest | high RAM/battery on Android, N copies of state | natural | fragmented | rejected: cost grows with Bot count, poor on mobile |
| C. Shared runtime, Bot = scoped record | enforced at runtime boundary (grants, memory namespace, provider) | moderate, one engine | worker pool with leases | one event log | **chosen** |

C is the actor model: a Bot is an identity plus policy plus mailbox (its tasks);
infrastructure is shared. Delegation is a child task on the callee's mailbox,
executed under the callee's grants, linked to the parent.

## Implemented in the slice (`sichao-server/sichao/bot_runtime.py`)
- `bot_profiles`, `provider_profiles` (credential *references* only), `bot_memory`
  (per-Bot namespace; only direct user input is marked trusted).
- Grants enforced inside `BotOSEngine.run_task` (`BOT_GRANT_DENIED`).
- Per-Bot provider resolution; an unavailable provider blocks with
  `PROVIDER_UNAVAILABLE` instead of silently switching models.
- Leased workers (`task_leases`): exactly-once claiming across threads/processes,
  crashed-worker reclaim after lease expiry, resume from step checkpoint.
- Delegation allow-list (`delegatesTo`), `task_links` parent/child records.
- Authenticated `/v1/bots`, `/v1/providers`, `/v1/bots/{id}/memory`,
  `/v1/bots/{id}/tasks`, `/v1/tasks/{id}/delegate`.
- Verified by `tests/test_bot_runtime.py` (6 scenarios) on top of the existing suite.

## Not yet done / open
- Real provider adapters (only `mock` plans today).
- Frontend still stores Bots in localStorage (`zone-bots-v3`); it must become a
  client of this runtime (with an offline cache), and `task-engine.js` local
  policy must be retired to avoid two policy engines.
- Where the runtime lives on Android when no desktop host is reachable
  (on-device runtime vs host-only) is undecided; see the assessment notes.
