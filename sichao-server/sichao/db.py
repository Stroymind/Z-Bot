from __future__ import annotations

import hashlib
import json
import secrets
import sqlite3
import time
import uuid
from pathlib import Path
from typing import Any

EVIDENCE_STATUSES = (
    "CONFIRMED",
    "CLAIMED",
    "REPORTED",
    "INFERRED",
    "HYPOTHESIS",
    "DISPUTED",
    "UNKNOWN",
    "NOT FOUND",
)


class Database:
    def __init__(self, db_path: str | Path = "data/sichao.db") -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sources (
                    source_id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    platform TEXT NOT NULL,
                    region TEXT NOT NULL,
                    language TEXT NOT NULL,
                    domain TEXT NOT NULL,
                    category TEXT NOT NULL,
                    access_method TEXT NOT NULL,
                    url TEXT NOT NULL,
                    auth_required INTEGER NOT NULL DEFAULT 0,
                    collection_permission TEXT NOT NULL DEFAULT 'public',
                    frequency_minutes INTEGER NOT NULL DEFAULT 60,
                    last_fetch_at REAL,
                    last_update_at REAL,
                    reliability_score REAL NOT NULL DEFAULT 0.75,
                    discovery_yield INTEGER NOT NULL DEFAULT 0,
                    consecutive_failures INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL DEFAULT 'active',
                    last_error TEXT DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS documents (
                    doc_id TEXT PRIMARY KEY,
                    source_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    url TEXT NOT NULL,
                    published_at REAL,
                    fetched_at REAL NOT NULL,
                    language TEXT NOT NULL DEFAULT 'en',
                    content_text TEXT NOT NULL DEFAULT '',
                    content_hash TEXT NOT NULL UNIQUE,
                    event_id TEXT,
                    FOREIGN KEY(source_id) REFERENCES sources(source_id)
                );

                CREATE TABLE IF NOT EXISTS events (
                    event_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    domain TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    fact_layer_json TEXT NOT NULL DEFAULT '[]',
                    historical_baseline TEXT NOT NULL DEFAULT '',
                    change_summary TEXT NOT NULL DEFAULT '',
                    unknown_variables_json TEXT NOT NULL DEFAULT '[]',
                    pitfalls TEXT NOT NULL DEFAULT '',
                    ai_verdict TEXT NOT NULL DEFAULT 'B',
                    ai_reason TEXT NOT NULL DEFAULT '',
                    counterpoints TEXT NOT NULL DEFAULT '',
                    expert_perspectives_json TEXT NOT NULL DEFAULT '[]',
                    analysis_16d_json TEXT NOT NULL DEFAULT '{}',
                    quality_passed INTEGER NOT NULL DEFAULT 1,
                    status TEXT NOT NULL DEFAULT 'published',
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS evidence (
                    evidence_id TEXT PRIMARY KEY,
                    event_id TEXT NOT NULL,
                    claim TEXT NOT NULL,
                    status TEXT NOT NULL,
                    source_name TEXT NOT NULL,
                    source_url TEXT NOT NULL DEFAULT '',
                    observed_at REAL NOT NULL,
                    FOREIGN KEY(event_id) REFERENCES events(event_id)
                );

                CREATE TABLE IF NOT EXISTS research_tasks (
                    task_id TEXT PRIMARY KEY,
                    task_type TEXT NOT NULL,
                    trigger_type TEXT NOT NULL,
                    priority INTEGER NOT NULL DEFAULT 5,
                    status TEXT NOT NULL DEFAULT 'queued',
                    created_at REAL NOT NULL,
                    started_at REAL,
                    finished_at REAL,
                    retry_count INTEGER NOT NULL DEFAULT 0,
                    max_retries INTEGER NOT NULL DEFAULT 2,
                    budget_steps INTEGER NOT NULL DEFAULT 6,
                    steps_json TEXT NOT NULL DEFAULT '[]',
                    input_refs_json TEXT NOT NULL DEFAULT '{}',
                    output_refs_json TEXT NOT NULL DEFAULT '{}',
                    error_details TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS judgments (
                    judgment_id TEXT PRIMARY KEY,
                    event_id TEXT NOT NULL UNIQUE,
                    initial_verdict TEXT NOT NULL,
                    initial_confidence INTEGER NOT NULL,
                    initial_rationale TEXT NOT NULL DEFAULT '',
                    key_variable TEXT NOT NULL DEFAULT '',
                    recon_query TEXT NOT NULL DEFAULT '',
                    recon_result TEXT NOT NULL DEFAULT '',
                    initial_submitted_at REAL NOT NULL,
                    second_verdict TEXT,
                    second_confidence INTEGER,
                    second_rationale TEXT,
                    second_submitted_at REAL,
                    evidence_snapshot_json TEXT NOT NULL DEFAULT '[]',
                    FOREIGN KEY(event_id) REFERENCES events(event_id)
                );

                CREATE TABLE IF NOT EXISTS hypotheses (
                    hypothesis_id TEXT PRIMARY KEY,
                    event_id TEXT NOT NULL,
                    proposition TEXT NOT NULL,
                    supporting_json TEXT NOT NULL DEFAULT '[]',
                    opposing_json TEXT NOT NULL DEFAULT '[]',
                    unknowns_json TEXT NOT NULL DEFAULT '[]',
                    falsification_criteria TEXT NOT NULL DEFAULT '',
                    created_at REAL NOT NULL,
                    d7_at REAL NOT NULL,
                    d30_at REAL NOT NULL,
                    d90_at REAL NOT NULL,
                    reality_status TEXT NOT NULL DEFAULT 'pending',
                    reality_notes TEXT NOT NULL DEFAULT '',
                    last_checked_at REAL,
                    FOREIGN KEY(event_id) REFERENCES events(event_id)
                );

                CREATE TABLE IF NOT EXISTS discovery_audits (
                    audit_id TEXT PRIMARY KEY,
                    event_title TEXT NOT NULL,
                    first_public_at REAL,
                    detected_at REAL,
                    reason_code TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    recommendation TEXT NOT NULL DEFAULT '',
                    created_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS runtime_state (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS kb_items (
                    space_hash TEXT NOT NULL,
                    item_id TEXT NOT NULL,
                    title TEXT NOT NULL DEFAULT '',
                    content TEXT NOT NULL DEFAULT '',
                    kind TEXT NOT NULL DEFAULT 'memory',
                    source TEXT NOT NULL DEFAULT '手动录入',
                    scope TEXT NOT NULL DEFAULT 'global',
                    updated_at REAL NOT NULL,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (space_hash, item_id)
                );

                CREATE INDEX IF NOT EXISTS idx_kb_space_upd ON kb_items(space_hash, deleted, updated_at DESC);

                CREATE TABLE IF NOT EXISTS shared_decks (
                    share_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    subtitle TEXT NOT NULL DEFAULT '',
                    kind TEXT NOT NULL DEFAULT 'stack',
                    payload_json TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    views INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS users (
                    user_id TEXT PRIMARY KEY,
                    account TEXT NOT NULL UNIQUE,
                    display_name TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    salt TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS user_sessions (
                    token TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    device_name TEXT NOT NULL DEFAULT '',
                    created_at REAL NOT NULL,
                    last_seen_at REAL NOT NULL,
                    FOREIGN KEY(user_id) REFERENCES users(user_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS user_sync_state (
                    user_id TEXT PRIMARY KEY,
                    state_json TEXT NOT NULL DEFAULT '{}',
                    revision INTEGER NOT NULL DEFAULT 0,
                    updated_at REAL NOT NULL,
                    FOREIGN KEY(user_id) REFERENCES users(user_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS email_otp_codes (
                    email TEXT PRIMARY KEY,
                    code_hash TEXT NOT NULL,
                    expires_at REAL NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    created_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS companion_servers (
                    server_id TEXT PRIMARY KEY,
                    owner_email TEXT NOT NULL DEFAULT '',
                    server_name TEXT NOT NULL DEFAULT 'Zbot Server',
                    pair_code TEXT NOT NULL DEFAULT '',
                    server_secret TEXT NOT NULL,
                    client_token TEXT NOT NULL,
                    models_json TEXT NOT NULL DEFAULT '[]',
                    lan_url TEXT NOT NULL DEFAULT '',
                    last_seen_at REAL NOT NULL,
                    created_at REAL NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_comp_srv_email ON companion_servers(owner_email);
                CREATE INDEX IF NOT EXISTS idx_comp_srv_pair ON companion_servers(pair_code);

                CREATE TABLE IF NOT EXISTS companion_jobs (
                    job_id TEXT PRIMARY KEY,
                    server_id TEXT NOT NULL,
                    bot_id TEXT NOT NULL DEFAULT '',
                    model TEXT NOT NULL DEFAULT '',
                    payload_json TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending',
                    reply_json TEXT NOT NULL DEFAULT '{}',
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_comp_jobs_srv ON companion_jobs(server_id, status, created_at ASC);
                """
            )

    def get_state(self, key: str, default: str = "") -> str:
        with self.connect() as conn:
            row = conn.execute("SELECT value FROM runtime_state WHERE key = ?", (key,)).fetchone()
            return row["value"] if row else default

    def set_state(self, key: str, value: str) -> None:
        with self.connect() as conn:
            conn.execute(
                "INSERT INTO runtime_state(key, value) VALUES(?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, value),
            )

    def list_sources(self) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute("SELECT * FROM sources ORDER BY domain, name").fetchall()
            return [dict(r) for r in rows]

    def upsert_source(self, src: dict[str, Any]) -> None:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO sources(
                    source_id, name, platform, region, language, domain, category,
                    access_method, url, auth_required, collection_permission,
                    frequency_minutes, reliability_score, status
                ) VALUES(
                    :source_id, :name, :platform, :region, :language, :domain, :category,
                    :access_method, :url, :auth_required, :collection_permission,
                    :frequency_minutes, :reliability_score, :status
                )
                ON CONFLICT(source_id) DO UPDATE SET
                    name = excluded.name,
                    url = excluded.url,
                    status = excluded.status
                """,
                {
                    "auth_required": 0,
                    "collection_permission": "public",
                    "frequency_minutes": 60,
                    "reliability_score": 0.75,
                    "status": "active",
                    **src,
                },
            )

    def record_source_health(self, source_id: str, ok: bool, new_docs: int = 0, error: str = "") -> None:
        now = time.time()
        with self.connect() as conn:
            if ok:
                conn.execute(
                    """
                    UPDATE sources
                    SET last_fetch_at = ?,
                        last_update_at = CASE WHEN ? > 0 THEN ? ELSE last_update_at END,
                        discovery_yield = discovery_yield + ?,
                        consecutive_failures = 0,
                        status = 'active',
                        last_error = ''
                    WHERE source_id = ?
                    """,
                    (now, new_docs, now, new_docs, source_id),
                )
            else:
                conn.execute(
                    """
                    UPDATE sources
                    SET last_fetch_at = ?,
                        consecutive_failures = consecutive_failures + 1,
                        status = CASE WHEN consecutive_failures + 1 >= 3 THEN 'degraded' ELSE status END,
                        last_error = ?
                    WHERE source_id = ?
                    """,
                    (now, error[:300], source_id),
                )

    def insert_document(self, doc: dict[str, Any]) -> bool:
        with self.connect() as conn:
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO documents(
                    doc_id, source_id, title, url, published_at, fetched_at,
                    language, content_text, content_hash, event_id
                ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    doc["doc_id"],
                    doc["source_id"],
                    doc["title"],
                    doc["url"],
                    doc.get("published_at"),
                    doc.get("fetched_at", time.time()),
                    doc.get("language", "en"),
                    doc.get("content_text", ""),
                    doc["content_hash"],
                    doc.get("event_id"),
                ),
            )
            return cur.rowcount > 0

    def upsert_event(self, ev: dict[str, Any], evidence_list: list[dict[str, Any]] | None = None) -> None:
        now = time.time()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO events(
                    event_id, title, domain, summary, fact_layer_json, historical_baseline,
                    change_summary, unknown_variables_json, pitfalls, ai_verdict, ai_reason,
                    counterpoints, expert_perspectives_json, analysis_16d_json,
                    quality_passed, status, created_at, updated_at
                ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(event_id) DO UPDATE SET
                    summary = excluded.summary,
                    fact_layer_json = excluded.fact_layer_json,
                    unknown_variables_json = excluded.unknown_variables_json,
                    updated_at = excluded.updated_at
                """,
                (
                    ev["event_id"],
                    ev["title"],
                    ev.get("domain", "全球前沿"),
                    ev.get("summary", ""),
                    json.dumps(ev.get("facts", []), ensure_ascii=False),
                    ev.get("historical_baseline", ""),
                    ev.get("change", ""),
                    json.dumps(ev.get("unknowns", []), ensure_ascii=False),
                    ev.get("pitfalls", ""),
                    ev.get("ai_verdict", "B"),
                    ev.get("ai_reason", ""),
                    ev.get("counterpoints", ""),
                    json.dumps(ev.get("expert_perspectives", []), ensure_ascii=False),
                    json.dumps(ev.get("analysis_16d", {}), ensure_ascii=False),
                    1 if ev.get("quality_passed", True) else 0,
                    ev.get("status", "published"),
                    ev.get("created_at", now),
                    now,
                ),
            )
            if evidence_list:
                for item in evidence_list:
                    status = item.get("status", "REPORTED")
                    if status not in EVIDENCE_STATUSES:
                        status = "REPORTED"
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO evidence(
                            evidence_id, event_id, claim, status, source_name, source_url, observed_at
                        ) VALUES(?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            item["evidence_id"],
                            ev["event_id"],
                            item["claim"],
                            status,
                            item.get("source_name", "公开来源"),
                            item.get("source_url", ""),
                            item.get("observed_at", now),
                        ),
                    )

    def sync_kb_items(self, space_hash: str, incoming: list[dict[str, Any]]) -> list[dict[str, Any]]:
        now = time.time()
        with self.connect() as conn:
            for raw in incoming[:400]:
                item_id = str(raw.get("id") or "").strip()[:80]
                if not item_id:
                    continue
                updated_at = float(raw.get("updatedAt") or raw.get("updated_at") or now)
                deleted = 1 if raw.get("deleted") else 0
                title = str(raw.get("title") or "").strip()[:160]
                content = str(raw.get("text") or raw.get("content") or "").strip()[:16000]
                kind = str(raw.get("kind") or "memory").strip()[:24]
                source = str(raw.get("source") or "手动录入").strip()[:60]
                scope = str(raw.get("scope") or "global").strip()[:60]
                if not deleted and not content:
                    continue
                conn.execute(
                    """
                    INSERT INTO kb_items(space_hash, item_id, title, content, kind, source, scope, updated_at, deleted)
                    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(space_hash, item_id) DO UPDATE SET
                        title = CASE WHEN excluded.updated_at >= kb_items.updated_at THEN excluded.title ELSE kb_items.title END,
                        content = CASE WHEN excluded.updated_at >= kb_items.updated_at THEN excluded.content ELSE kb_items.content END,
                        kind = CASE WHEN excluded.updated_at >= kb_items.updated_at THEN excluded.kind ELSE kb_items.kind END,
                        source = CASE WHEN excluded.updated_at >= kb_items.updated_at THEN excluded.source ELSE kb_items.source END,
                        scope = CASE WHEN excluded.updated_at >= kb_items.updated_at THEN excluded.scope ELSE kb_items.scope END,
                        deleted = CASE WHEN excluded.updated_at >= kb_items.updated_at THEN excluded.deleted ELSE kb_items.deleted END,
                        updated_at = MAX(kb_items.updated_at, excluded.updated_at)
                    """,
                    (space_hash, item_id, title, content, kind, source, scope, updated_at, deleted),
                )
            rows = conn.execute(
                """
                SELECT item_id, title, content, kind, source, scope, updated_at, deleted
                FROM kb_items
                WHERE space_hash = ?
                ORDER BY updated_at DESC
                LIMIT 500
                """,
                (space_hash,),
            ).fetchall()
        return [
            {
                "id": r["item_id"],
                "title": r["title"],
                "text": r["content"],
                "kind": r["kind"],
                "source": r["source"],
                "scope": r["scope"],
                "updatedAt": r["updated_at"],
                "deleted": bool(r["deleted"]),
            }
            for r in rows
        ]

    def list_kb_items(self, space_hash: str) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                """
                SELECT item_id, title, content, kind, source, scope, updated_at, deleted
                FROM kb_items
                WHERE space_hash = ? AND deleted = 0
                ORDER BY updated_at DESC
                LIMIT 500
                """,
                (space_hash,),
            ).fetchall()
        return [
            {
                "id": r["item_id"],
                "title": r["title"],
                "text": r["content"],
                "kind": r["kind"],
                "source": r["source"],
                "scope": r["scope"],
                "updatedAt": r["updated_at"],
                "deleted": False,
            }
            for r in rows
        ]

    def create_shared_deck(self, share_id: str, title: str, subtitle: str, kind: str, payload: dict[str, Any]) -> None:
        now = time.time()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO shared_decks(share_id, title, subtitle, kind, payload_json, created_at, views)
                VALUES(?, ?, ?, ?, ?, ?, 0)
                """,
                (share_id, title[:120], subtitle[:200], kind[:16], json.dumps(payload, ensure_ascii=False), now),
            )

    def get_shared_deck(self, share_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM shared_decks WHERE share_id = ?", (share_id,)).fetchone()
            if not row:
                return None
            conn.execute("UPDATE shared_decks SET views = views + 1 WHERE share_id = ?", (share_id,))
            d = dict(row)
            d["views"] = int(d.get("views") or 0) + 1
            try:
                d["payload"] = json.loads(d.get("payload_json") or "{}")
            except Exception:
                d["payload"] = {}
            return d

    @staticmethod
    def _hash_password(password: str, salt: str) -> str:
        return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000).hex()

    @staticmethod
    def _merge_by_id(
        base_list: list[dict[str, Any]],
        inc_list: list[dict[str, Any]],
        deleted_ids: set[str],
        cap: int = 200,
    ) -> list[dict[str, Any]]:
        merged: dict[str, dict[str, Any]] = {}
        order: list[str] = []
        for item in base_list:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            iid = str(item["id"])
            if iid in deleted_ids:
                continue
            merged[iid] = dict(item)
            order.append(iid)
        for item in inc_list:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            iid = str(item["id"])
            if iid in deleted_ids:
                merged.pop(iid, None)
                continue
            if iid not in merged:
                merged[iid] = dict(item)
                order.append(iid)
            else:
                old_ts = float(merged[iid].get("updatedAt") or merged[iid].get("createdAt") or 0)
                new_ts = float(item.get("updatedAt") or item.get("createdAt") or 0)
                if new_ts >= old_ts:
                    merged[iid] = {**merged[iid], **item}
        out = [merged[iid] for iid in order if iid in merged]
        return out[:cap]

    @staticmethod
    def _msg_key(m: dict[str, Any]) -> str:
        role = str(m.get("role") or "")
        at = int(m.get("at") or 0)
        card = m.get("card") if isinstance(m.get("card"), dict) else None
        if card and card.get("id"):
            return f"card:{card['id']}"
        content = str(m.get("content") or "")[:96]
        bot_id = str(m.get("botId") or "")
        return f"{role}:{at}:{bot_id}:{content}"

    @classmethod
    def _merge_threads(
        cls,
        base_threads: list[dict[str, Any]],
        inc_threads: list[dict[str, Any]],
        deleted_ids: set[str],
    ) -> list[dict[str, Any]]:
        def thread_key(t: dict[str, Any]) -> str:
            if t.get("groupId"):
                return f"grp:{t['groupId']}"
            if t.get("botId"):
                return f"bot:{t['botId']}"
            return f"id:{t.get('id') or ''}"

        bucket: dict[str, dict[str, Any]] = {}
        for src in (base_threads, inc_threads):
            for t in src:
                if not isinstance(t, dict) or not t.get("id"):
                    continue
                if str(t["id"]) in deleted_ids:
                    continue
                k = thread_key(t)
                if k not in bucket:
                    bucket[k] = {
                        **t,
                        "messages": list(t.get("messages") or [])[-120:],
                    }
                    continue
                cur = bucket[k]
                seen: dict[str, dict[str, Any]] = {}
                for m in list(cur.get("messages") or []) + list(t.get("messages") or []):
                    if not isinstance(m, dict):
                        continue
                    mk = cls._msg_key(m)
                    if mk not in seen:
                        seen[mk] = m
                    else:
                        prev = seen[mk]
                        if m.get("inCosmos") and not prev.get("inCosmos"):
                            seen[mk] = {**prev, "inCosmos": True}
                        if isinstance(m.get("card"), dict) and m["card"].get("resolved"):
                            seen[mk] = m
                msgs = sorted(seen.values(), key=lambda x: float(x.get("at") or 0))[-120:]
                cur["messages"] = msgs
                cur["updatedAt"] = max(float(cur.get("updatedAt") or 0), float(t.get("updatedAt") or 0))
                if t.get("title"):
                    cur["title"] = t["title"]
        out = sorted(bucket.values(), key=lambda x: float(x.get("updatedAt") or 0), reverse=True)
        return out[:40]

    def register_user(self, account: str, password: str, display_name: str = "", device_name: str = "") -> dict[str, Any]:
        acct = account.strip().lower()
        now = time.time()
        user_id = f"u-{uuid.uuid4().hex[:12]}"
        salt = secrets.token_hex(16)
        pw_hash = self._hash_password(password, salt)
        dname = (display_name or "").strip()[:32] or (acct.split("@")[0] if "@" in acct else acct)[:32]
        token = secrets.token_urlsafe(32)
        with self.connect() as conn:
            exists = conn.execute("SELECT user_id FROM users WHERE account = ?", (acct,)).fetchone()
            if exists:
                raise ValueError("ACCOUNT_EXISTS")
            conn.execute(
                """
                INSERT INTO users(user_id, account, display_name, password_hash, salt, created_at, updated_at)
                VALUES(?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, acct, dname, pw_hash, salt, now, now),
            )
            conn.execute(
                """
                INSERT INTO user_sessions(token, user_id, device_name, created_at, last_seen_at)
                VALUES(?, ?, ?, ?, ?)
                """,
                (token, user_id, device_name[:64], now, now),
            )
            conn.execute(
                """
                INSERT INTO user_sync_state(user_id, state_json, revision, updated_at)
                VALUES(?, '{}', 0, ?)
                """,
                (user_id, now),
            )
        return {
            "token": token,
            "user": {"user_id": user_id, "account": acct, "display_name": dname},
            "revision": 0,
            "devices_count": 1,
        }

    def login_user(self, account: str, password: str, device_name: str = "") -> dict[str, Any] | None:
        acct = account.strip().lower()
        now = time.time()
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM users WHERE account = ?", (acct,)).fetchone()
            if not row:
                return None
            expected = self._hash_password(password, row["salt"])
            if not secrets.compare_digest(expected, row["password_hash"]):
                return None
            token = secrets.token_urlsafe(32)
            conn.execute(
                """
                INSERT INTO user_sessions(token, user_id, device_name, created_at, last_seen_at)
                VALUES(?, ?, ?, ?, ?)
                """,
                (token, row["user_id"], device_name[:64], now, now),
            )
            st = conn.execute("SELECT revision FROM user_sync_state WHERE user_id = ?", (row["user_id"],)).fetchone()
            cnt = conn.execute("SELECT COUNT(*) AS c FROM user_sessions WHERE user_id = ?", (row["user_id"],)).fetchone()["c"]
        return {
            "token": token,
            "user": {"user_id": row["user_id"], "account": row["account"], "display_name": row["display_name"]},
            "revision": int(st["revision"]) if st else 0,
            "devices_count": int(cnt or 1),
        }

    def get_session_user(self, token: str) -> dict[str, Any] | None:
        tok = (token or "").strip()
        if not tok:
            return None
        now = time.time()
        with self.connect() as conn:
            row = conn.execute(
                """
                SELECT u.user_id, u.account, u.display_name, s.device_name
                FROM user_sessions s
                JOIN users u ON u.user_id = s.user_id
                WHERE s.token = ?
                """,
                (tok,),
            ).fetchone()
            if not row:
                return None
            conn.execute("UPDATE user_sessions SET last_seen_at = ? WHERE token = ?", (now, tok))
            cnt = conn.execute("SELECT COUNT(*) AS c FROM user_sessions WHERE user_id = ?", (row["user_id"],)).fetchone()["c"]
        return {
            "user_id": row["user_id"],
            "account": row["account"],
            "display_name": row["display_name"],
            "devices_count": int(cnt or 1),
        }

    def logout_session(self, token: str) -> None:
        tok = (token or "").strip()
        if not tok:
            return
        with self.connect() as conn:
            conn.execute("DELETE FROM user_sessions WHERE token = ?", (tok,))

    def get_user_sync_state(self, user_id: str) -> dict[str, Any]:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT state_json, revision, updated_at FROM user_sync_state WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            cnt = conn.execute("SELECT COUNT(*) AS c FROM user_sessions WHERE user_id = ?", (user_id,)).fetchone()["c"]
        if not row:
            return {"state": {}, "revision": 0, "updated_at": 0.0, "devices_count": int(cnt or 1)}
        try:
            state = json.loads(row["state_json"] or "{}")
        except Exception:
            state = {}
        return {
            "state": state if isinstance(state, dict) else {},
            "revision": int(row["revision"] or 0),
            "updated_at": float(row["updated_at"] or 0.0),
            "devices_count": int(cnt or 1),
        }

    def exchange_user_sync_state(self, user_id: str, incoming: dict[str, Any]) -> dict[str, Any]:
        now = time.time()
        deleted = incoming.get("deletedIds") if isinstance(incoming.get("deletedIds"), dict) else {}
        del_bots = {str(x) for x in (deleted.get("bots") or [])}
        del_groups = {str(x) for x in (deleted.get("groups") or [])}
        del_threads = {str(x) for x in (deleted.get("threads") or [])}
        del_stacks = {str(x) for x in (deleted.get("stacks") or [])}

        with self.connect() as conn:
            row = conn.execute(
                "SELECT state_json, revision FROM user_sync_state WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            base: dict[str, Any] = {}
            rev = 0
            if row:
                rev = int(row["revision"] or 0)
                try:
                    parsed = json.loads(row["state_json"] or "{}")
                    if isinstance(parsed, dict):
                        base = parsed
                except Exception:
                    base = {}

            merged_bots = self._merge_by_id(
                base.get("bots") if isinstance(base.get("bots"), list) else [],
                incoming.get("bots") if isinstance(incoming.get("bots"), list) else [],
                del_bots,
                cap=60,
            )
            merged_groups = self._merge_by_id(
                base.get("groups") if isinstance(base.get("groups"), list) else [],
                incoming.get("groups") if isinstance(incoming.get("groups"), list) else [],
                del_groups,
                cap=40,
            )
            merged_threads = self._merge_threads(
                base.get("threads") if isinstance(base.get("threads"), list) else [],
                incoming.get("threads") if isinstance(incoming.get("threads"), list) else [],
                del_threads,
            )
            merged_memories = self._merge_by_id(
                base.get("memories") if isinstance(base.get("memories"), list) else [],
                incoming.get("memories") if isinstance(incoming.get("memories"), list) else [],
                set(),
                cap=400,
            )
            merged_stacks = self._merge_by_id(
                base.get("stacks") if isinstance(base.get("stacks"), list) else [],
                incoming.get("stacks") if isinstance(incoming.get("stacks"), list) else [],
                del_stacks,
                cap=80,
            )
            merged_plugins = self._merge_by_id(
                base.get("plugins") if isinstance(base.get("plugins"), list) else [],
                incoming.get("plugins") if isinstance(incoming.get("plugins"), list) else [],
                set(),
                cap=80,
            )
            merged_autos = self._merge_by_id(
                base.get("automations") if isinstance(base.get("automations"), list) else [],
                incoming.get("automations") if isinstance(incoming.get("automations"), list) else [],
                set(),
                cap=60,
            )
            base_bp = base.get("botPlugins") if isinstance(base.get("botPlugins"), dict) else {}
            inc_bp = incoming.get("botPlugins") if isinstance(incoming.get("botPlugins"), dict) else {}
            merged_bp = {**base_bp, **inc_bp}

            merged_state = {
                "bots": merged_bots,
                "groups": merged_groups,
                "threads": merged_threads,
                "memories": merged_memories,
                "stacks": merged_stacks,
                "plugins": merged_plugins,
                "botPlugins": merged_bp,
                "automations": merged_autos,
                "activeBotId": incoming.get("activeBotId") or base.get("activeBotId") or "",
            }
            new_rev = rev + 1
            conn.execute(
                """
                INSERT INTO user_sync_state(user_id, state_json, revision, updated_at)
                VALUES(?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    state_json = excluded.state_json,
                    revision = excluded.revision,
                    updated_at = excluded.updated_at
                """,
                (user_id, json.dumps(merged_state, ensure_ascii=False), new_rev, now),
            )
            cnt = conn.execute("SELECT COUNT(*) AS c FROM user_sessions WHERE user_id = ?", (user_id,)).fetchone()["c"]
        return {
            "state": merged_state,
            "revision": new_rev,
            "updated_at": now,
            "devices_count": int(cnt or 1),
        }

    def create_email_otp(self, email: str, ttl_sec: int = 600) -> str:
        acct = email.strip().lower()
        code = f"{secrets.randbelow(900000) + 100000:06d}"
        now = time.time()
        code_hash = hashlib.sha256(f"zbot-otp:{acct}:{code}".encode("utf-8")).hexdigest()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO email_otp_codes(email, code_hash, expires_at, attempts, created_at)
                VALUES(?, ?, ?, 0, ?)
                ON CONFLICT(email) DO UPDATE SET
                    code_hash = excluded.code_hash,
                    expires_at = excluded.expires_at,
                    attempts = 0,
                    created_at = excluded.created_at
                """,
                (acct, code_hash, now + ttl_sec, now),
            )
        return code

    def verify_email_otp_and_login(self, email: str, code: str, device_name: str = "") -> dict[str, Any] | None:
        acct = email.strip().lower()
        clean_code = "".join(ch for ch in str(code or "") if ch.isdigit())
        if len(clean_code) != 6:
            return None
        now = time.time()
        expected = hashlib.sha256(f"zbot-otp:{acct}:{clean_code}".encode("utf-8")).hexdigest()
        with self.connect() as conn:
            otp_row = conn.execute("SELECT * FROM email_otp_codes WHERE email = ?", (acct,)).fetchone()
            if not otp_row:
                return None
            if float(otp_row["expires_at"]) < now or int(otp_row["attempts"]) >= 6:
                conn.execute("DELETE FROM email_otp_codes WHERE email = ?", (acct,))
                return None
            if not secrets.compare_digest(expected, otp_row["code_hash"]):
                conn.execute("UPDATE email_otp_codes SET attempts = attempts + 1 WHERE email = ?", (acct,))
                return None
            conn.execute("DELETE FROM email_otp_codes WHERE email = ?", (acct,))

            row = conn.execute("SELECT * FROM users WHERE account = ?", (acct,)).fetchone()
            if not row:
                user_id = f"u-{uuid.uuid4().hex[:12]}"
                salt = secrets.token_hex(16)
                pw_hash = self._hash_password(secrets.token_urlsafe(24), salt)
                dname = (acct.split("@")[0] if "@" in acct else acct)[:32]
                conn.execute(
                    """
                    INSERT INTO users(user_id, account, display_name, password_hash, salt, created_at, updated_at)
                    VALUES(?, ?, ?, ?, ?, ?, ?)
                    """,
                    (user_id, acct, dname, pw_hash, salt, now, now),
                )
                conn.execute(
                    "INSERT INTO user_sync_state(user_id, state_json, revision, updated_at) VALUES(?, '{}', 0, ?)",
                    (user_id, now),
                )
                row = conn.execute("SELECT * FROM users WHERE user_id = ?", (user_id,)).fetchone()

            token = secrets.token_urlsafe(32)
            conn.execute(
                """
                INSERT INTO user_sessions(token, user_id, device_name, created_at, last_seen_at)
                VALUES(?, ?, ?, ?, ?)
                """,
                (token, row["user_id"], device_name[:64], now, now),
            )
            st = conn.execute("SELECT revision FROM user_sync_state WHERE user_id = ?", (row["user_id"],)).fetchone()
            cnt = conn.execute("SELECT COUNT(*) AS c FROM user_sessions WHERE user_id = ?", (row["user_id"],)).fetchone()["c"]
        return {
            "token": token,
            "user": {"user_id": row["user_id"], "account": row["account"], "display_name": row["display_name"]},
            "revision": int(st["revision"]) if st else 0,
            "devices_count": int(cnt or 1),
            "servers": self.list_companion_servers_for_email(acct),
        }

    def upsert_companion_server(
        self,
        server_id: str,
        server_secret: str,
        server_name: str = "Zbot Server",
        owner_email: str = "",
        pair_code: str = "",
        models: list[dict[str, Any]] | None = None,
        lan_url: str = "",
    ) -> dict[str, Any]:
        sid = server_id.strip()[:64]
        now = time.time()
        email_clean = owner_email.strip().lower()[:80]
        code_clean = "".join(ch for ch in str(pair_code or "") if ch.isalnum()).upper()[:12]
        models_str = json.dumps(models or [], ensure_ascii=False)
        with self.connect() as conn:
            existing = conn.execute("SELECT * FROM companion_servers WHERE server_id = ?", (sid,)).fetchone()
            if existing and not secrets.compare_digest(existing["server_secret"], server_secret):
                raise ValueError("SERVER_SECRET_MISMATCH")
            client_token = existing["client_token"] if existing else f"zsrv_{secrets.token_urlsafe(24)}"
            conn.execute(
                """
                INSERT INTO companion_servers(
                    server_id, owner_email, server_name, pair_code, server_secret,
                    client_token, models_json, lan_url, last_seen_at, created_at
                ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(server_id) DO UPDATE SET
                    owner_email = CASE WHEN excluded.owner_email != '' THEN excluded.owner_email ELSE companion_servers.owner_email END,
                    server_name = excluded.server_name,
                    pair_code = CASE WHEN excluded.pair_code != '' THEN excluded.pair_code ELSE companion_servers.pair_code END,
                    models_json = excluded.models_json,
                    lan_url = excluded.lan_url,
                    last_seen_at = excluded.last_seen_at
                """,
                (sid, email_clean, server_name[:64], code_clean, server_secret, client_token, models_str, lan_url[:200], now, now),
            )
            row = conn.execute("SELECT * FROM companion_servers WHERE server_id = ?", (sid,)).fetchone()
        return self._serialize_companion_server(dict(row), include_token=True)

    def _serialize_companion_server(self, row: dict[str, Any], include_token: bool = False) -> dict[str, Any]:
        try:
            models = json.loads(row.get("models_json") or "[]")
        except Exception:
            models = []
        online = (time.time() - float(row.get("last_seen_at") or 0)) < 45.0
        out: dict[str, Any] = {
            "server_id": row["server_id"],
            "server_name": row["server_name"],
            "owner_email": row.get("owner_email") or "",
            "models": models if isinstance(models, list) else [],
            "lan_url": row.get("lan_url") or "",
            "online": online,
            "last_seen_at": float(row.get("last_seen_at") or 0),
        }
        if include_token:
            out["client_token"] = row["client_token"]
        return out

    def list_companion_servers_for_email(self, email: str) -> list[dict[str, Any]]:
        acct = (email or "").strip().lower()
        if not acct:
            return []
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM companion_servers WHERE owner_email = ? ORDER BY last_seen_at DESC LIMIT 8",
                (acct,),
            ).fetchall()
        return [self._serialize_companion_server(dict(r), include_token=True) for r in rows]

    def pair_companion_server(self, pair_code: str = "", server_id: str = "", owner_email: str = "") -> dict[str, Any] | None:
        code_clean = "".join(ch for ch in str(pair_code or "") if ch.isalnum()).upper()
        sid = (server_id or "").strip()
        acct = (owner_email or "").strip().lower()
        with self.connect() as conn:
            row = None
            if code_clean:
                row = conn.execute(
                    "SELECT * FROM companion_servers WHERE pair_code = ? ORDER BY last_seen_at DESC LIMIT 1",
                    (code_clean,),
                ).fetchone()
            elif sid and acct:
                row = conn.execute(
                    "SELECT * FROM companion_servers WHERE server_id = ? AND owner_email = ?",
                    (sid, acct),
                ).fetchone()
        if not row:
            return None
        return self._serialize_companion_server(dict(row), include_token=True)

    def get_companion_server_by_client_token(self, token: str) -> dict[str, Any] | None:
        tok = (token or "").strip()
        if not tok:
            return None
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM companion_servers WHERE client_token = ?", (tok,)).fetchone()
        return self._serialize_companion_server(dict(row), include_token=True) if row else None

    def enqueue_companion_job(self, server_id: str, bot_id: str, model: str, payload: dict[str, Any]) -> str:
        jid = f"cjob_{uuid.uuid4().hex[:14]}"
        now = time.time()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO companion_jobs(job_id, server_id, bot_id, model, payload_json, status, reply_json, created_at, updated_at)
                VALUES(?, ?, ?, ?, ?, 'pending', '{}', ?, ?)
                """,
                (jid, server_id, (bot_id or "")[:64], (model or "")[:80], json.dumps(payload, ensure_ascii=False), now, now),
            )
        return jid

    def poll_companion_jobs(self, server_id: str, server_secret: str, limit: int = 4) -> list[dict[str, Any]]:
        now = time.time()
        with self.connect() as conn:
            srv = conn.execute("SELECT server_secret FROM companion_servers WHERE server_id = ?", (server_id,)).fetchone()
            if not srv or not secrets.compare_digest(srv["server_secret"], server_secret):
                raise ValueError("UNAUTHORIZED_SERVER")
            conn.execute("UPDATE companion_servers SET last_seen_at = ? WHERE server_id = ?", (now, server_id))
            rows = conn.execute(
                "SELECT * FROM companion_jobs WHERE server_id = ? AND status = 'pending' ORDER BY created_at ASC LIMIT ?",
                (server_id, limit),
            ).fetchall()
            out = []
            for r in rows:
                conn.execute("UPDATE companion_jobs SET status = 'running', updated_at = ? WHERE job_id = ?", (now, r["job_id"]))
                try:
                    payload = json.loads(r["payload_json"] or "{}")
                except Exception:
                    payload = {}
                out.append({"job_id": r["job_id"], "bot_id": r["bot_id"], "model": r["model"], "payload": payload})
        return out

    def complete_companion_job(self, server_id: str, server_secret: str, job_id: str, ok: bool, reply: dict[str, Any]) -> bool:
        now = time.time()
        with self.connect() as conn:
            srv = conn.execute("SELECT server_secret FROM companion_servers WHERE server_id = ?", (server_id,)).fetchone()
            if not srv or not secrets.compare_digest(srv["server_secret"], server_secret):
                raise ValueError("UNAUTHORIZED_SERVER")
            cur = conn.execute(
                "UPDATE companion_jobs SET status = ?, reply_json = ?, updated_at = ? WHERE job_id = ? AND server_id = ?",
                ("completed" if ok else "failed", json.dumps(reply, ensure_ascii=False), now, job_id, server_id),
            )
            return cur.rowcount > 0

    def get_companion_job(self, job_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM companion_jobs WHERE job_id = ?", (job_id,)).fetchone()
        if not row:
            return None
        try:
            reply = json.loads(row["reply_json"] or "{}")
        except Exception:
            reply = {}
        return {"job_id": row["job_id"], "status": row["status"], "reply": reply}
