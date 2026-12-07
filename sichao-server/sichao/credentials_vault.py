"""Scoped Credential Vault & Secret Redaction Engine (adapted from PiBot Apache-2.0 pattern).

Design principles:
1. Plaintext secrets & passwords are stored encrypted-at-rest and NEVER returned to LLMs,
   tool transcripts, logs, or chat bubbles.
2. Bots and tools only receive opaque handles (e.g. ``cred:github_pat``) plus masked display
   labels (e.g. ``c***@example.com``).
3. Runtime substitution resolves ``cred:<name>`` ONLY inside the outbound host executor after
   checking bot assignment + scope, while registering the plaintext with the redactor so any
   accidental echo in stdout/HTTP responses is scrubbed immediately.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

HANDLE_RE = re.compile(r"cred:([a-zA-Z0-9_.\-]{1,64})")

_TOKEN_PATTERNS = (
    re.compile(r"sk-[A-Za-z0-9_\-]{12,}"),
    re.compile(r"ntn_[A-Za-z0-9_\-]{10,}"),
    re.compile(r"ghp_[A-Za-z0-9]{10,}"),
    re.compile(r"github_pat_[A-Za-z0-9_]{16,}"),
    re.compile(r"xox[baprs]-[A-Za-z0-9\-]{10,}"),
    re.compile(r"AIza[0-9A-Za-z_\-]{20,}"),
    re.compile(r"Bearer\s+[A-Za-z0-9._\-]{12,}", re.IGNORECASE),
)


def mask_account(username: str) -> str:
    """Mask email/username cleanly without exposing full identity."""
    val = str(username or "").strip()
    if not val:
        return "***"
    at = val.find("@")
    local = val[:at] if at > 0 else val
    domain = val[at:] if at > 0 else ""
    if len(local) <= 4:
        shown = f"{local[:1]}***"
    else:
        tail = "" if domain else local[-1]
        shown = f"{local[:2]}***{tail}"
    return (shown + domain)[:200] or "***"


class SecretRedactor:
    """In-memory redactor registering live plaintext secrets & pattern scrubbers."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._values: set[str] = set()

    def register(self, secret_value: str) -> None:
        v = str(secret_value or "")
        if len(v) >= 4:
            with self._lock:
                self._values.add(v)

    def redact(self, text: str) -> str:
        out = str(text or "")
        if not out:
            return out
        with self._lock:
            secrets_snapshot = sorted(self._values, key=len, reverse=True)
        for val in secrets_snapshot:
            if val in out:
                out = out.replace(val, "[REDACTED_SECRET]")
        for pat in _TOKEN_PATTERNS:
            out = pat.sub("[REDACTED_SECRET]", out)
        return out

    def redact_obj(self, obj: Any) -> Any:
        if isinstance(obj, str):
            return self.redact(obj)
        if isinstance(obj, list):
            return [self.redact_obj(x) for x in obj]
        if isinstance(obj, dict):
            cleaned: dict[str, Any] = {}
            for k, v in obj.items():
                kl = str(k).lower()
                if any(w in kl for w in ("secret", "password", "token", "api_key", "apikey", "totp")):
                    cleaned[k] = "[REDACTED_SECRET]" if v else ""
                else:
                    cleaned[k] = self.redact_obj(v)
            return cleaned
        return obj


class _StreamCipher:
    """Lightweight authenticated XOR-HMAC stream cipher backed by an installation key."""

    def __init__(self, master_key: bytes) -> None:
        self._enc_key = hashlib.sha256(b"zone-cred-enc:" + master_key).digest()
        self._mac_key = hashlib.sha256(b"zone-cred-mac:" + master_key).digest()

    def _keystream(self, nonce: bytes, length: int) -> bytes:
        chunks = []
        counter = 0
        total = 0
        while total < length:
            block = hashlib.sha256(self._enc_key + nonce + counter.to_bytes(4, "big")).digest()
            chunks.append(block)
            total += len(block)
            counter += 1
        return b"".join(chunks)[:length]

    def seal(self, plaintext: str) -> str:
        raw = plaintext.encode("utf-8")
        nonce = os.urandom(16)
        ks = self._keystream(nonce, len(raw))
        ct = bytes(a ^ b for a, b in zip(raw, ks))
        tag = hmac.new(self._mac_key, nonce + ct, hashlib.sha256).digest()
        return base64.urlsafe_b64encode(nonce + tag + ct).decode("ascii")

    def unseal(self, blob: str) -> str:
        raw = base64.urlsafe_b64decode(blob.encode("ascii"))
        if len(raw) < 48:
            raise ValueError("corrupted_credential_blob")
        nonce, tag, ct = raw[:16], raw[16:48], raw[48:]
        expected = hmac.new(self._mac_key, nonce + ct, hashlib.sha256).digest()
        if not hmac.compare_digest(tag, expected):
            raise ValueError("credential_mac_mismatch")
        ks = self._keystream(nonce, len(ct))
        pt = bytes(a ^ b for a, b in zip(ct, ks))
        return pt.decode("utf-8")


class ScopedCredentialVault:
    """SQLite-backed scoped credential & opaque handle vault."""

    def __init__(self, db_path: Path, redactor: SecretRedactor | None = None) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.redactor = redactor or SecretRedactor()
        key_file = self.db_path.with_suffix(".vault.key")
        try:
            open_flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0)
            fd = os.open(str(key_file), open_flags, 0o600)
            try:
                master_key = os.urandom(32)
                os.write(fd, master_key)
            finally:
                os.close(fd)
            try:
                os.chmod(key_file, 0o600)
            except OSError:
                pass
        except FileExistsError:
            master_key = key_file.read_bytes()
        if len(master_key) != 32:
            raise ValueError("invalid_vault_master_key")
        self._cipher = _StreamCipher(master_key)
        self._lock = threading.Lock()
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        con = sqlite3.connect(str(self.db_path), timeout=5.0)
        con.row_factory = sqlite3.Row
        return con

    def _init_db(self) -> None:
        with self._lock, self._connect() as con:
            con.execute(
                """
                CREATE TABLE IF NOT EXISTS scoped_credentials (
                    id TEXT PRIMARY KEY,
                    name TEXT UNIQUE NOT NULL,
                    kind TEXT NOT NULL DEFAULT 'secret',
                    site TEXT NOT NULL DEFAULT '',
                    label TEXT NOT NULL DEFAULT '',
                    masked_account TEXT NOT NULL DEFAULT '',
                    bot_ids_json TEXT NOT NULL DEFAULT '["*"]',
                    scopes_json TEXT NOT NULL DEFAULT '["http","browser"]',
                    cipher_blob TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL,
                    last_used_at REAL
                )
                """
            )
            con.commit()
            # Pre-register stored values with redactor so even pre-existing secrets scrub cleanly.
            for row in con.execute("SELECT cipher_blob FROM scoped_credentials").fetchall():
                try:
                    payload = json.loads(self._cipher.unseal(str(row["cipher_blob"])))
                    for k in ("secret", "password"):
                        if payload.get(k):
                            self.redactor.register(str(payload[k]))
                except Exception:
                    continue

    @staticmethod
    def _clean_name(raw: str) -> str:
        clean = re.sub(r"[^a-zA-Z0-9_.\-]", "_", str(raw or "").strip())[:64]
        if not clean:
            raise ValueError("credential_name_required")
        return clean

    def save_secret(
        self,
        *,
        name: str,
        secret: str,
        kind: str = "secret",
        site: str = "",
        username: str = "",
        label: str = "",
        bot_ids: list[str] | None = None,
        scopes: list[str] | None = None,
    ) -> dict[str, Any]:
        clean_name = self._clean_name(name)
        secret_str = str(secret or "")
        if not secret_str:
            raise ValueError("secret_value_required")
        self.redactor.register(secret_str)
        now = time.time()
        payload = json.dumps(
            {
                "secret": secret_str,
                "username": str(username or ""),
                "password": secret_str if kind == "site_login" else "",
            },
            ensure_ascii=False,
        )
        blob = self._cipher.seal(payload)
        bots = [str(b) for b in (bot_ids or ["*"]) if str(b).strip()] or ["*"]
        scope_list = [str(s) for s in (scopes or ["http", "browser"]) if str(s).strip()] or ["http", "browser"]
        masked = mask_account(username) if username else "***"
        disp_label = str(label or clean_name).strip()[:80]
        with self._lock, self._connect() as con:
            existing = con.execute("SELECT id FROM scoped_credentials WHERE name = ?", (clean_name,)).fetchone()
            cred_id = str(existing["id"]) if existing else uuid.uuid4().hex[:16]
            if existing:
                con.execute(
                    """
                    UPDATE scoped_credentials
                    SET kind=?, site=?, label=?, masked_account=?, bot_ids_json=?, scopes_json=?, cipher_blob=?, updated_at=?
                    WHERE name=?
                    """,
                    (kind, site.strip(), disp_label, masked, json.dumps(bots), json.dumps(scope_list), blob, now, clean_name),
                )
            else:
                con.execute(
                    """
                    INSERT INTO scoped_credentials
                    (id, name, kind, site, label, masked_account, bot_ids_json, scopes_json, cipher_blob, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (cred_id, clean_name, kind, site.strip(), disp_label, masked, json.dumps(bots), json.dumps(scope_list), blob, now, now),
                )
            con.commit()
        return {
            "id": cred_id,
            "name": clean_name,
            "handle": f"cred:{clean_name}",
            "kind": kind,
            "site": site.strip(),
            "label": disp_label,
            "maskedAccount": masked,
            "botIds": bots,
            "scopes": scope_list,
        }

    def list_metadata(self, bot_id: str | None = None) -> list[dict[str, Any]]:
        """List non-secret credential metadata for UI and Bot discovery."""
        with self._lock, self._connect() as con:
            rows = con.execute(
                "SELECT id, name, kind, site, label, masked_account, bot_ids_json, scopes_json, created_at, updated_at, last_used_at "
                "FROM scoped_credentials ORDER BY name"
            ).fetchall()
        out: list[dict[str, Any]] = []
        for r in rows:
            bots = json.loads(r["bot_ids_json"])
            if bot_id and "*" not in bots and bot_id not in bots:
                continue
            out.append(
                {
                    "id": r["id"],
                    "name": r["name"],
                    "handle": f"cred:{r['name']}",
                    "kind": r["kind"],
                    "site": r["site"],
                    "label": self.redactor.redact(r["label"]),
                    "maskedAccount": r["masked_account"],
                    "botIds": bots,
                    "scopes": json.loads(r["scopes_json"]),
                    "lastUsedAt": r["last_used_at"],
                }
            )
        return out

    def delete_secret(self, name: str) -> bool:
        clean_name = self._clean_name(name)
        with self._lock, self._connect() as con:
            cur = con.execute("DELETE FROM scoped_credentials WHERE name = ?", (clean_name,))
            con.commit()
            return cur.rowcount > 0

    @staticmethod
    def _site_matches(allowed_site: str, target_site: str) -> bool:
        allowed = str(allowed_site or "").strip().lower()
        if not allowed:
            return True
        raw_target = str(target_site or "").strip()
        if not raw_target:
            return False
        t_norm = raw_target if "://" in raw_target else f"https://{raw_target}"
        tp = urlparse(t_norm)
        t_scheme = (tp.scheme or "").lower()
        t_host = (tp.hostname or "").lower()
        if not t_host or t_scheme not in ("http", "https"):
            return False
        try:
            t_port = tp.port or (443 if t_scheme == "https" else 80)
        except ValueError:
            return False
        if "://" in allowed:
            ap = urlparse(allowed)
            a_scheme = (ap.scheme or "").lower()
            a_host = (ap.hostname or "").lower()
            try:
                a_port = ap.port or (443 if a_scheme == "https" else 80)
            except ValueError:
                return False
            return bool(a_host) and (a_scheme, a_host, a_port) == (t_scheme, t_host, t_port)
        ap = urlparse(f"https://{allowed}")
        a_host = (ap.hostname or "").lower()
        if not a_host or t_host != a_host:
            return False
        try:
            if ap.port is not None and t_port != ap.port:
                return False
        except ValueError:
            return False
        return True

    def resolve_handle(
        self,
        handle_or_name: str,
        *,
        bot_id: str = "*",
        scope: str = "http",
        site: str = "",
    ) -> dict[str, str]:
        """Resolve an opaque handle into transient secrets ONLY for sandboxed execution."""
        raw = str(handle_or_name or "").strip()
        m = HANDLE_RE.fullmatch(raw)
        name = m.group(1) if m else self._clean_name(raw)
        with self._lock, self._connect() as con:
            row = con.execute(
                "SELECT name, kind, site, bot_ids_json, scopes_json, cipher_blob FROM scoped_credentials WHERE name = ?",
                (name,),
            ).fetchone()
            if not row:
                raise PermissionError(f"credential_not_found:{name}")
            bots = json.loads(row["bot_ids_json"])
            if "*" not in bots and bot_id not in bots:
                raise PermissionError(f"credential_bot_denied:{name}")
            scopes = json.loads(row["scopes_json"])
            if "*" not in scopes and scope not in scopes:
                raise PermissionError(f"credential_scope_denied:{name}:{scope}")
            allowed_site = str(row["site"] or "").strip().lower()
            if allowed_site and not self._site_matches(allowed_site, site):
                raise PermissionError(f"credential_site_mismatch:{name}:{site}")
            con.execute("UPDATE scoped_credentials SET last_used_at = ? WHERE name = ?", (time.time(), name))
            con.commit()
        payload = json.loads(self._cipher.unseal(str(row["cipher_blob"])))
        sec = str(payload.get("secret") or "")
        if sec:
            self.redactor.register(sec)
        return {
            "name": name,
            "kind": str(row["kind"]),
            "username": str(payload.get("username") or ""),
            "secret": sec,
        }

    def substitute_handles_in_text(self, text: str, *, bot_id: str = "*", scope: str = "http", site: str = "") -> str:
        """Replace `cred:<name>` placeholders transiently for outbound tool calls."""
        def _repl(match: re.Match[str]) -> str:
            resolved = self.resolve_handle(match.group(1), bot_id=bot_id, scope=scope, site=site)
            return resolved["secret"]

        return HANDLE_RE.sub(_repl, str(text or ""))
