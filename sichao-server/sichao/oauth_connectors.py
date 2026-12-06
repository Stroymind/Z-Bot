
from __future__ import annotations

import os
import secrets
import time
import urllib.parse
from typing import Any

import httpx

OAUTH_SPECS: dict[str, dict[str, Any]] = {
    "github": {
        "name": "GitHub",
        "auth_url": "https://github.com/login/oauth/authorize",
        "token_url": "https://github.com/login/oauth/access_token",
        "device_url": "https://github.com/login/device/code",
        "scopes": "repo read:user",
        "env_id": "GITHUB_OAUTH_CLIENT_ID",
        "env_secret": "GITHUB_OAUTH_CLIENT_SECRET",
        "quick_auth_url": "https://github.com/settings/tokens/new?scopes=repo,read:user&description=Zbot%20Agent",
    },
    "notion": {
        "name": "Notion",
        "auth_url": "https://api.notion.com/v1/oauth/authorize",
        "token_url": "https://api.notion.com/v1/oauth/token",
        "scopes": "",
        "env_id": "NOTION_OAUTH_CLIENT_ID",
        "env_secret": "NOTION_OAUTH_CLIENT_SECRET",
        "quick_auth_url": "https://www.notion.so/profile/integrations",
    },
    "linear": {
        "name": "Linear",
        "auth_url": "https://linear.app/oauth/authorize",
        "token_url": "https://api.linear.app/oauth/token",
        "scopes": "read,write,issues:create",
        "env_id": "LINEAR_OAUTH_CLIENT_ID",
        "env_secret": "LINEAR_OAUTH_CLIENT_SECRET",
        "quick_auth_url": "https://linear.app/settings/account/security",
    },
    "google-workspace": {
        "name": "Google Workspace",
        "auth_url": "https://accounts.google.com/o/oauth2/v2/auth",
        "token_url": "https://oauth2.googleapis.com/token",
        "scopes": "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly",
        "env_id": "GOOGLE_OAUTH_CLIENT_ID",
        "env_secret": "GOOGLE_OAUTH_CLIENT_SECRET",
        "quick_auth_url": "https://app.composio.dev",
    },
    "slack": {
        "name": "Slack",
        "auth_url": "https://slack.com/oauth/v2/authorize",
        "token_url": "https://slack.com/api/oauth.v2.access",
        "scopes": "channels:read,chat:write",
        "env_id": "SLACK_OAUTH_CLIENT_ID",
        "env_secret": "SLACK_OAUTH_CLIENT_SECRET",
        "quick_auth_url": "https://api.slack.com/apps",
    },
    "figma": {
        "name": "Figma",
        "auth_url": "https://www.figma.com/oauth",
        "token_url": "https://api.figma.com/v1/oauth/token",
        "scopes": "file_read",
        "env_id": "FIGMA_OAUTH_CLIENT_ID",
        "env_secret": "FIGMA_OAUTH_CLIENT_SECRET",
        "quick_auth_url": "https://www.figma.com/developers/api",
    },
}

_PENDING_STATES: dict[str, dict[str, Any]] = {}


def _prune_states() -> None:
    now = time.time()
    stale = [k for k, v in _PENDING_STATES.items() if now - float(v.get("created_at") or 0) > 600]
    for k in stale:
        _PENDING_STATES.pop(k, None)


def list_oauth_providers() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for cid, spec in OAUTH_SPECS.items():
        cid_val = os.getenv(spec["env_id"], "").strip()
        sec_val = os.getenv(spec["env_secret"], "").strip()
        mode = "oauth" if (cid_val and sec_val) else ("device" if (cid == "github" and cid_val) else "direct_page")
        out[cid] = {
            "id": cid,
            "name": spec["name"],
            "mode": mode,
            "oauthConfigured": bool(cid_val and sec_val),
            "deviceFlowConfigured": bool(cid == "github" and cid_val),
            "quickAuthUrl": spec["quick_auth_url"],
        }
    return out


def build_oauth_authorize_url(connector_id: str, callback_base: str, client_return: str = "zone://oauth/callback") -> dict[str, Any]:
    cid = str(connector_id or "").strip().lower()
    spec = OAUTH_SPECS.get(cid)
    if not spec:
        return {"ok": False, "error": f"unsupported_oauth_connector:{cid}"}
    client_id = os.getenv(spec["env_id"], "").strip()
    client_secret = os.getenv(spec["env_secret"], "").strip()
    if not client_id or not client_secret:
        return {
            "ok": True,
            "mode": "direct_page",
            "authorizeUrl": spec["quick_auth_url"],
            "connectorId": cid,
        }

    _prune_states()
    state = secrets.token_urlsafe(24)
    redirect_uri = f"{callback_base.rstrip('/')}/api/oauth/callback"
    _PENDING_STATES[state] = {
        "connector_id": cid,
        "redirect_uri": redirect_uri,
        "client_return": client_return,
        "created_at": time.time(),
    }
    params: dict[str, str] = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "state": state,
    }
    if spec["scopes"]:
        params["scope"] = spec["scopes"]
    if cid == "notion":
        params["owner"] = "user"
    return {
        "ok": True,
        "mode": "oauth",
        "state": state,
        "authorizeUrl": f"{spec['auth_url']}?{urllib.parse.urlencode(params)}",
        "connectorId": cid,
    }


async def start_github_device_flow(client_id: str = "") -> dict[str, Any]:
    cid = (client_id or os.getenv("GITHUB_OAUTH_CLIENT_ID", "")).strip()
    if not cid:
        return {"ok": False, "error": "github_client_id_not_configured"}
    async with httpx.AsyncClient(timeout=12.0) as client:
        r = await client.post(
            OAUTH_SPECS["github"]["device_url"],
            headers={"Accept": "application/json"},
            data={"client_id": cid, "scope": OAUTH_SPECS["github"]["scopes"]},
        )
        if r.status_code != 200:
            return {"ok": False, "error": f"device_start_failed:{r.status_code}"}
        data = r.json()
        if data.get("error"):
            return {"ok": False, "error": data.get("error_description") or data["error"]}
        return {
            "ok": True,
            "deviceCode": data.get("device_code", ""),
            "userCode": data.get("user_code", ""),
            "verificationUri": data.get("verification_uri", "https://github.com/login/device"),
            "expiresIn": int(data.get("expires_in") or 900),
            "interval": int(data.get("interval") or 5),
        }


async def poll_github_device_flow(device_code: str, client_id: str = "") -> dict[str, Any]:
    cid = (client_id or os.getenv("GITHUB_OAUTH_CLIENT_ID", "")).strip()
    if not cid:
        return {"ok": False, "error": "github_client_id_not_configured"}
    async with httpx.AsyncClient(timeout=12.0) as client:
        r = await client.post(
            OAUTH_SPECS["github"]["token_url"],
            headers={"Accept": "application/json"},
            data={
                "client_id": cid,
                "device_code": str(device_code or "").strip(),
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
            },
        )
        if r.status_code != 200:
            return {"ok": False, "error": f"device_poll_http_{r.status_code}"}
        data = r.json()
        if data.get("access_token"):
            return {"ok": True, "status": "authorized", "token": data["access_token"]}
        err = data.get("error") or "authorization_pending"
        return {"ok": True, "status": err}


async def exchange_oauth_code(code: str, state: str) -> dict[str, Any]:
    _prune_states()
    pending = _PENDING_STATES.pop(str(state or "").strip(), None)
    if not pending:
        return {"ok": False, "error": "invalid_or_expired_oauth_state"}
    cid = pending["connector_id"]
    spec = OAUTH_SPECS[cid]
    client_id = os.getenv(spec["env_id"], "").strip()
    client_secret = os.getenv(spec["env_secret"], "").strip()
    async with httpx.AsyncClient(timeout=15.0) as client:
        headers = {"Accept": "application/json"}
        if cid == "notion":
            r = await client.post(
                spec["token_url"],
                auth=(client_id, client_secret),
                headers=headers,
                json={"grant_type": "authorization_code", "code": code, "redirect_uri": pending["redirect_uri"]},
            )
        else:
            r = await client.post(
                spec["token_url"],
                headers=headers,
                data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "code": code,
                    "redirect_uri": pending["redirect_uri"],
                    "grant_type": "authorization_code",
                },
            )
        if r.status_code != 200:
            return {"ok": False, "error": f"token_exchange_http_{r.status_code}", "connectorId": cid, "clientReturn": pending["client_return"]}
        data = r.json()
        tok = str(data.get("access_token") or (data.get("authed_user") or {}).get("access_token") or "").strip()
        if not tok:
            return {"ok": False, "error": str(data.get("error") or "missing_access_token"), "connectorId": cid, "clientReturn": pending["client_return"]}
        return {
            "ok": True,
            "connectorId": cid,
            "token": tok,
            "clientReturn": pending["client_return"],
        }
