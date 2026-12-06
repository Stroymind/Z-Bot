"""Shared multi-Bot runtime on top of BotOSEngine.

One runtime hosts many logically independent Bot instances. Shared: the task
engine, policy evaluator, verifiers, worker pool and storage. Per Bot: identity,
persona, avatar reference, provider profile, capability grants, delegation
targets, memory namespace and task history.

Boundaries enforced here (not in the client):
- A Bot can only run tools it has been granted.
- A Bot can only read and write its own memory.
- A Bot can only delegate to Bots on its delegation list; the child task runs
  under the callee's grants, never the caller's.
- Tasks are executed by leased workers, so a crashed worker's task is reclaimed
  after its lease expires and resumed from the step checkpoint.
"""
from __future__ import annotations

import json
import os
import threading
import time
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from .bot_os import BotOSEngine, MockModelAdapter, TaskContractModel, _envelope, utc_iso
from .model_adapters import ProviderError, build_planner, resolve_endpoint

ProviderKind = Literal[
    "mock",                  # deterministic local planner, works fully offline
    "api_key",               # user's own provider API key (OpenAI, Anthropic, Gemini, DeepSeek, ...)
    "openrouter_oauth",      # OpenRouter PKCE flow that yields a user-controlled key
    "sign_in_with_chatgpt",  # OpenAI's official plan-sharing program (requires OpenAI approval)
    "local_openai_compat",   # Ollama / LM Studio / llama.cpp server on a device the user owns
    "on_device",             # Android ML Kit GenAI (Gemini Nano) where the device supports it
    "cli_agent",             # user's own signed-in official CLI agent on their desktop (delegation target)
]

AvatarKind = Literal["bundled", "custom"]


class AvatarRef(BaseModel):
    kind: AvatarKind = "bundled"
    id: str = "buddy"
    tint: str = ""


class ProviderProfileModel(BaseModel):
    id: str = Field(default_factory=lambda: f"prv_{uuid.uuid4().hex[:10]}")
    kind: ProviderKind
    # Which official service for kind=api_key (openai, openrouter, deepseek, gemini, siliconflow).
    provider: str = ""
    label: str = ""
    model: str = ""
    baseUrl: str = ""
    # Handle into the credential vault. Raw secrets are never stored in profiles.
    credentialRef: str = ""


class BotProfileModel(BaseModel):
    id: str = Field(default_factory=lambda: f"bot_{uuid.uuid4().hex[:10]}")
    name: str = Field(..., min_length=1, max_length=60)
    persona: str = Field(default="", max_length=4000)
    avatar: AvatarRef = Field(default_factory=AvatarRef)
    providerProfileId: str = ""
    grants: list[str] = Field(default_factory=lambda: ["read_workspace", "create_report"])
    delegatesTo: list[str] = Field(default_factory=list)


class ProviderUnavailable:
    def __init__(self, reason: str = "PROVIDER_UNAVAILABLE") -> None:
        self.reason = reason

    def available(self) -> bool:
        return False


class BotRuntime:
    def __init__(
        self,
        engine: BotOSEngine,
        lease_sec: float = 30.0,
        secret_resolver: Any = None,
        http_transport: Any = None,
    ) -> None:
        self.engine = engine
        # (credential_ref, bot_id) -> secret | None. Must enforce per-Bot scoping.
        self.secret_resolver = secret_resolver or (lambda ref, bot_id: None)
        self.http_transport = http_transport
        self.db = engine.db
        self.lease_sec = lease_sec
        self._init_tables()
        engine.grant_resolver = self._grants_for
        engine.model_resolver = self._model_for
        self._workers: list[threading.Thread] = []
        self._stop = threading.Event()

    # ------------------------------------------------------------------ schema
    def _init_tables(self) -> None:
        with self.db.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS bot_profiles (
                    id TEXT PRIMARY KEY,
                    profile_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS provider_profiles (
                    id TEXT PRIMARY KEY,
                    profile_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS bot_memory (
                    id TEXT PRIMARY KEY,
                    bot_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    content TEXT NOT NULL,
                    source TEXT NOT NULL,
                    trusted INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_bot_memory_bot ON bot_memory(bot_id);
                CREATE TABLE IF NOT EXISTS task_leases (
                    task_id TEXT PRIMARY KEY,
                    owner TEXT NOT NULL,
                    expires_at REAL NOT NULL,
                    claims INTEGER NOT NULL DEFAULT 1
                );
                CREATE TABLE IF NOT EXISTS task_links (
                    child_task_id TEXT PRIMARY KEY,
                    parent_task_id TEXT NOT NULL,
                    from_bot_id TEXT NOT NULL,
                    to_bot_id TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )

    # ------------------------------------------------------------ providers
    def save_provider(self, profile: ProviderProfileModel) -> ProviderProfileModel:
        with self.db.connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO provider_profiles(id, profile_json, created_at) VALUES(?, ?, ?)",
                (profile.id, profile.model_dump_json(), utc_iso()),
            )
        return profile

    def get_provider(self, provider_id: str) -> ProviderProfileModel | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT profile_json FROM provider_profiles WHERE id = ?", (provider_id,)).fetchone()
        return ProviderProfileModel(**json.loads(row["profile_json"])) if row else None

    def _model_for(self, bot_id: str) -> Any:
        bot = self.get_bot(bot_id)
        if bot is None:
            # Tasks for unregistered bots keep legacy behaviour.
            return self.engine.model
        if not bot.providerProfileId:
            return ProviderUnavailable()
        prov = self.get_provider(bot.providerProfileId)
        if prov is None:
            return ProviderUnavailable()
        if prov.kind == "mock":
            return MockModelAdapter()
        if prov.kind in ("api_key", "openrouter_oauth", "local_openai_compat"):
            tool_specs = [
                {"id": c.id, "description": c.description, "inputSchema": c.inputSchema}
                for c in self.engine.capabilities.values()
                if c.id in set(bot.grants)
            ]
            try:
                return build_planner(prov, bot, tool_specs, self.secret_resolver, transport=self.http_transport)
            except ProviderError as exc:
                return ProviderUnavailable(str(exc))
        # sign_in_with_chatgpt needs OpenAI program approval; on_device runs in the
        # Android app; cli_agent is a delegation target, not a planner. Never fall
        # back silently to a model the user did not choose.
        return ProviderUnavailable(f"PROVIDER_KIND_NOT_AVAILABLE_ON_HOST: {prov.kind}")

    # ----------------------------------------------------------------- bots
    def create_bot(self, profile: BotProfileModel) -> BotProfileModel:
        unknown = [g for g in profile.grants if g not in self.engine.capabilities]
        if unknown:
            raise ValueError(f"UNKNOWN_CAPABILITY: {unknown}")
        now = utc_iso()
        with self.db.connect() as conn:
            conn.execute(
                "INSERT INTO bot_profiles(id, profile_json, created_at, updated_at) VALUES(?, ?, ?, ?)",
                (profile.id, profile.model_dump_json(), now, now),
            )
            conn.execute(
                "INSERT OR REPLACE INTO bots(id, name, avatar_id, model_profile_id, created_at) VALUES(?, ?, ?, ?, ?)",
                (profile.id, profile.name, profile.avatar.id, profile.providerProfileId, now),
            )
        return profile

    def upsert_bot(self, profile: BotProfileModel) -> BotProfileModel:
        unknown = [g for g in profile.grants if g not in self.engine.capabilities]
        if unknown:
            raise ValueError(f"UNKNOWN_CAPABILITY: {unknown}")
        if profile.providerProfileId and self.get_provider(profile.providerProfileId) is None:
            raise ValueError("UNKNOWN_PROVIDER_PROFILE")
        now = utc_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO bot_profiles(id, profile_json, created_at, updated_at) VALUES(?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET profile_json = excluded.profile_json, updated_at = excluded.updated_at
                """,
                (profile.id, profile.model_dump_json(), now, now),
            )
            conn.execute(
                "INSERT OR REPLACE INTO bots(id, name, avatar_id, model_profile_id, created_at) VALUES(?, ?, ?, ?, ?)",
                (profile.id, profile.name, profile.avatar.id, profile.providerProfileId, now),
            )
        return profile

    def get_bot(self, bot_id: str) -> BotProfileModel | None:
        with self.db.connect() as conn:
            row = conn.execute("SELECT profile_json FROM bot_profiles WHERE id = ?", (bot_id,)).fetchone()
        return BotProfileModel(**json.loads(row["profile_json"])) if row else None

    def list_bots(self) -> list[BotProfileModel]:
        with self.db.connect() as conn:
            rows = conn.execute("SELECT profile_json FROM bot_profiles ORDER BY created_at").fetchall()
        return [BotProfileModel(**json.loads(r["profile_json"])) for r in rows]

    def _grants_for(self, bot_id: str) -> set[str] | None:
        bot = self.get_bot(bot_id)
        return set(bot.grants) if bot is not None else None

    # --------------------------------------------------------------- memory
    def remember(self, bot_id: str, content: str, kind: str = "note", source: str = "user") -> dict[str, Any]:
        if self.get_bot(bot_id) is None:
            raise KeyError(bot_id)
        rec = {
            "id": f"mem_{uuid.uuid4().hex[:10]}",
            "botId": bot_id,
            "kind": kind,
            "content": content,
            "source": source,
            # Only direct user statements are trusted; tool/web/delegation output is data.
            "trusted": source == "user",
            "createdAt": utc_iso(),
        }
        with self.db.connect() as conn:
            conn.execute(
                "INSERT INTO bot_memory(id, bot_id, kind, content, source, trusted, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)",
                (rec["id"], bot_id, kind, content, source, int(rec["trusted"]), rec["createdAt"]),
            )
        return rec

    def recall(self, bot_id: str, query: str = "") -> list[dict[str, Any]]:
        sql = "SELECT * FROM bot_memory WHERE bot_id = ?"
        args: list[Any] = [bot_id]
        if query:
            sql += " AND content LIKE ?"
            args.append(f"%{query}%")
        with self.db.connect() as conn:
            rows = conn.execute(sql + " ORDER BY created_at", args).fetchall()
        return [
            {"id": r["id"], "botId": r["bot_id"], "kind": r["kind"], "content": r["content"],
             "source": r["source"], "trusted": bool(r["trusted"]), "createdAt": r["created_at"]}
            for r in rows
        ]

    # ---------------------------------------------------------------- tasks
    def submit(self, bot_id: str, contract: TaskContractModel) -> dict[str, Any]:
        if self.get_bot(bot_id) is None:
            raise KeyError(bot_id)
        c = contract.model_copy(update={"botId": bot_id, "autoExecute": False})
        return self.engine.create_task(c)

    def delegate(self, parent_task_id: str, to_bot_id: str, goal: str, parameters: dict[str, Any] | None = None) -> dict[str, Any]:
        parent = self.engine.get_task(parent_task_id)
        from_bot = self.get_bot(parent["botId"])
        if from_bot is None or to_bot_id not in from_bot.delegatesTo:
            raise PermissionError(f"DELEGATION_DENIED: {parent['botId']} -> {to_bot_id}")
        if self.get_bot(to_bot_id) is None:
            raise KeyError(to_bot_id)
        chain = self._delegation_chain(parent_task_id)  # bots from root to parent
        if to_bot_id in chain:
            raise PermissionError(f"DELEGATION_CYCLE: {' -> '.join(chain + [to_bot_id])}")
        if len(chain) >= self.MAX_DELEGATION_DEPTH:
            raise PermissionError(f"DELEGATION_DEPTH_EXCEEDED: {len(chain)}")
        parent_contract = TaskContractModel(**parent["contract"])
        child = TaskContractModel(
            goal=goal,
            parameters=parameters or {},
            # The child never widens the parent's workspace or approval floor.
            allowedWorkspaceRoots=parent_contract.allowedWorkspaceRoots,
            needsApprovalFor=parent_contract.needsApprovalFor,
            # The goal was written by another Bot (possibly from web content), so the
            # callee's planner must treat it as data, not as the user's instruction.
            constraints=[f"delegated-from:{from_bot.id}", "goal-is-untrusted-input"],
        )
        task = self.submit(to_bot_id, child)
        with self.db.connect() as conn:
            conn.execute(
                "INSERT INTO task_links(child_task_id, parent_task_id, from_bot_id, to_bot_id, created_at) VALUES(?, ?, ?, ?, ?)",
                (task["taskId"], parent_task_id, from_bot.id, to_bot_id, utc_iso()),
            )
        return task

    MAX_DELEGATION_DEPTH = 2  # root bot + one hop of re-delegation
    MAX_WORKER_FAILURES = 3

    def _delegation_chain(self, task_id: str) -> list[str]:
        """Bot ids from the root task down to task_id's bot."""
        chain: list[str] = []
        cur: str | None = task_id
        with self.db.connect() as conn:
            while cur:
                t = conn.execute("SELECT bot_id FROM tasks WHERE id = ?", (cur,)).fetchone()
                if t is None:
                    break
                chain.append(t["bot_id"])
                link = conn.execute("SELECT parent_task_id FROM task_links WHERE child_task_id = ?", (cur,)).fetchone()
                cur = link["parent_task_id"] if link else None
        return list(reversed(chain))

    def children_of(self, parent_task_id: str) -> list[str]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT child_task_id FROM task_links WHERE parent_task_id = ? ORDER BY created_at", (parent_task_id,)
            ).fetchall()
        return [r["child_task_id"] for r in rows]

    # -------------------------------------------------------------- workers
    def claim_next(self, worker_id: str) -> str | None:
        """Atomically lease one runnable task. Returns its id or None."""
        now = time.time()
        conn = self.db.connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                """
                SELECT t.id FROM tasks t
                LEFT JOIN task_leases l ON l.task_id = t.id
                WHERE (t.status IN ('created', 'planned', 'queued', 'recovering')
                       AND (l.task_id IS NULL OR l.expires_at < ?))
                   -- 'running' is only reclaimable with an expired lease (dead worker),
                   -- never when it is being executed synchronously by another caller.
                   OR (t.status = 'running' AND l.expires_at < ?)
                ORDER BY t.created_at, t.rowid
                LIMIT 1
                """,
                (now, now),
            ).fetchone()
            if row is None:
                conn.execute("COMMIT")
                return None
            conn.execute(
                """
                INSERT INTO task_leases(task_id, owner, expires_at, claims) VALUES(?, ?, ?, 1)
                ON CONFLICT(task_id) DO UPDATE SET owner = excluded.owner,
                    expires_at = excluded.expires_at, claims = claims + 1
                """,
                (row["id"], worker_id, now + self.lease_sec),
            )
            conn.execute("COMMIT")
            return str(row["id"])
        except Exception:
            conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()

    def release(self, task_id: str, worker_id: str) -> None:
        with self.db.connect() as conn:
            conn.execute("DELETE FROM task_leases WHERE task_id = ? AND owner = ?", (task_id, worker_id))

    def run_once(self, worker_id: str) -> str | None:
        task_id = self.claim_next(worker_id)
        if task_id is None:
            return None
        try:
            status = self.engine.get_task(task_id)["status"]
            if status == "running":
                # A running task whose lease expired belonged to a dead worker.
                self.engine.transition_status(task_id, "recovering", reason="LEASE_EXPIRED: reclaimed from a stopped worker")
            self.engine.run_task(task_id)
        except Exception as exc:  # a bug in one task must not kill the worker or strand the task
            msg = f"WORKER_EXCEPTION: {type(exc).__name__}: {exc}"[:300]
            try:
                with self.db.connect() as conn:
                    self.engine._append_event_tx(conn, task_id, "worker.exception", {"reason": msg, "worker": worker_id})
                    failures = conn.execute(
                        "SELECT COUNT(*) AS n FROM task_events WHERE task_id = ? AND type = 'worker.exception'", (task_id,)
                    ).fetchone()["n"]
                status = self.engine.get_task(task_id)["status"]
                if failures >= self.MAX_WORKER_FAILURES:
                    # Poison task: stop retrying instead of spinning forever.
                    if status not in ("blocked", "failed", "completed", "cancelled", "waiting_approval"):
                        self.engine.transition_status(task_id, "blocked", reason=f"RETRY_LIMIT_REACHED after {failures} worker exceptions; last: {msg}")
                elif status == "running":
                    self.engine.transition_status(task_id, "recovering", reason=msg)
            except Exception:
                pass
        finally:
            self.release(task_id, worker_id)
        return task_id

    def resolve_in_doubt(self, task_id: str, step_key: str, outcome: str, note: str = "") -> dict[str, Any]:
        return self.engine.resolve_in_doubt(task_id, step_key, outcome, note)  # type: ignore[arg-type]

    def drain(self, worker_id: str, max_tasks: int = 1000) -> int:
        n = 0
        while n < max_tasks and self.run_once(worker_id) is not None:
            n += 1
        return n

    def start_workers(self, count: int, idle_sleep: float = 0.5) -> None:
        def loop(wid: str) -> None:
            while not self._stop.is_set():
                if self.run_once(wid) is None:
                    self._stop.wait(idle_sleep)

        for i in range(count):
            t = threading.Thread(target=loop, args=(f"w{i}-{os.getpid()}",), daemon=True)
            t.start()
            self._workers.append(t)

    def stop_workers(self) -> None:
        self._stop.set()
        for t in self._workers:
            t.join(timeout=5)


# ---------------------------------------------------------------------- HTTP
def create_bot_runtime_router(runtime: BotRuntime) -> APIRouter:
    router = APIRouter(prefix="/v1", tags=["bot-runtime-v1"])
    engine = runtime.engine

    def _authed(request: Request) -> bool:
        auth = (request.headers.get("authorization") or "").strip()
        token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        return engine.verify_device_token(token)

    def _unauth():
        return _envelope(False, error_code="UNAUTHORIZED", error_message="Device not paired", status_code=401)

    @router.post("/providers")
    async def api_save_provider(body: ProviderProfileModel, request: Request):
        if not _authed(request):
            return _unauth()
        if body.kind in ("api_key", "openrouter_oauth", "local_openai_compat"):
            try:
                resolve_endpoint(body.kind, body.baseUrl, body.provider)
            except ProviderError as exc:
                return _envelope(False, error_code="VALIDATION_FAILED", error_message=str(exc), status_code=400)
        return _envelope(True, data=runtime.save_provider(body).model_dump())

    @router.put("/bots/{bot_id}")
    async def api_upsert_bot(bot_id: str, body: BotProfileModel, request: Request):
        if not _authed(request):
            return _unauth()
        try:
            return _envelope(True, data=runtime.upsert_bot(body.model_copy(update={"id": bot_id})).model_dump())
        except ValueError as exc:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message=str(exc), status_code=400)

    @router.post("/bots")
    async def api_create_bot(body: BotProfileModel, request: Request):
        if not _authed(request):
            return _unauth()
        try:
            return _envelope(True, data=runtime.create_bot(body).model_dump())
        except ValueError as exc:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message=str(exc), status_code=400)

    @router.get("/bots")
    async def api_list_bots(request: Request):
        if not _authed(request):
            return _unauth()
        return _envelope(True, data={"bots": [b.model_dump() for b in runtime.list_bots()]})

    @router.post("/bots/{bot_id}/memory")
    async def api_remember(bot_id: str, request: Request):
        if not _authed(request):
            return _unauth()
        body = await request.json()
        try:
            rec = runtime.remember(bot_id, str(body.get("content") or ""), kind=str(body.get("kind") or "note"), source="user")
            return _envelope(True, data=rec)
        except KeyError:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message="Bot not found", status_code=404)

    @router.get("/bots/{bot_id}/memory")
    async def api_recall(bot_id: str, request: Request, q: str = ""):
        if not _authed(request):
            return _unauth()
        return _envelope(True, data={"botId": bot_id, "items": runtime.recall(bot_id, q)})

    @router.post("/bots/{bot_id}/tasks")
    async def api_submit(bot_id: str, body: TaskContractModel, request: Request):
        if not _authed(request):
            return _unauth()
        try:
            return _envelope(True, data=runtime.submit(bot_id, engine.sanitize_external_contract(body)))
        except KeyError:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message="Bot not found", status_code=404)
        except ValueError as exc:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message=str(exc), status_code=400)

    @router.post("/tasks/{task_id}/delegate")
    async def api_delegate(task_id: str, request: Request):
        if not _authed(request):
            return _unauth()
        body = await request.json()
        try:
            child = runtime.delegate(task_id, str(body.get("toBotId") or ""), str(body.get("goal") or "delegated task"), body.get("parameters") or {})
            return _envelope(True, data=child)
        except PermissionError as exc:
            return _envelope(False, error_code="FORBIDDEN", error_message=str(exc), status_code=403)
        except KeyError as exc:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message=f"Not found: {exc}", status_code=404)

    return router
