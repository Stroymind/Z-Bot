from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from sichao.agent import strip_leaked_tool_markup
from sichao.app import create_app
from sichao.browser_use import BrowserSessionManager, UNTRUSTED_BANNER, _extract_dom_refs, validate_browser_url
from sichao.credentials_vault import ScopedCredentialVault, mask_account


def test_mask_account_hides_middle() -> None:
    assert mask_account("alice9@example.com") == "al***@example.com"
    assert mask_account("alice") == "al***e"
    assert mask_account("bob") == "b***"


def test_scoped_credential_vault_and_redaction(tmp_path: Path) -> None:
    vault = ScopedCredentialVault(tmp_path / "vault.sqlite3")
    meta = vault.save_secret(
        name="github_pat",
        secret="ghp_superSecretTokenValue12345",
        kind="site_login",
        site="github.com",
        username="dev_user@github.com",
        label="GitHub Bot Account",
        bot_ids=["bot_coder"],
        scopes=["browser", "http"],
    )
    assert meta["handle"] == "cred:github_pat"
    assert meta["maskedAccount"] == "de***@github.com"

    listed = vault.list_metadata(bot_id="bot_coder")
    assert len(listed) == 1
    assert "ghp_superSecretTokenValue12345" not in str(listed)

    # Scoped access checks
    assert vault.list_metadata(bot_id="bot_other") == []
    try:
        vault.resolve_handle("cred:github_pat", bot_id="bot_other", scope="browser", site="https://github.com")
        raise AssertionError("Expected bot denial")
    except PermissionError:
        pass

    try:
        vault.resolve_handle("cred:github_pat", bot_id="bot_coder", scope="browser", site="https://evil.example.org")
        raise AssertionError("Expected site mismatch")
    except PermissionError:
        pass

    resolved = vault.resolve_handle("cred:github_pat", bot_id="bot_coder", scope="browser", site="https://github.com/login")
    assert resolved["secret"] == "ghp_superSecretTokenValue12345"

    # Redactor must scrub raw secret from arbitrary tool output
    scrubbed = vault.redactor.redact("Token leaked: ghp_superSecretTokenValue12345 in logs")
    assert "ghp_superSecretTokenValue12345" not in scrubbed
    assert "[REDACTED_SECRET]" in scrubbed


def test_browser_ssrf_and_dom_refs() -> None:
    assert validate_browser_url("http://127.0.0.1:8080/admin")[0] is False
    assert validate_browser_url("http://192.168.1.5/")[0] is False
    assert validate_browser_url("https://example.org/docs")[0] is True

    html_doc = """
    <html><head><title>Zbot Docs</title></head>
    <body>
      <a href="/guide">Quick Start</a>
      <button type="submit">Run</button>
      <input type="text" name="query" placeholder="Search" />
    </body></html>
    """
    title, refs, snap = _extract_dom_refs(html_doc, "https://example.org/home")
    assert title == "Zbot Docs"
    assert len(refs) == 3
    assert refs[0]["ref"] == "e1"
    assert refs[0]["href"] == "https://example.org/guide"
    assert "[e1]" in snap and "[e2]" in snap and "[e3]" in snap


def test_strip_leaked_tool_markup_and_think() -> None:
    raw = "<think>internal chain of thought</think>你好！这是最终答案。<｜DSML｜function_calls><｜DSML｜invoke name=\"grep\"/>"
    cleaned = strip_leaked_tool_markup(raw)
    assert cleaned == "你好！这是最终答案。"

    raw2 = "已为你整理好要点。\n<|tool_calls_section_begin|>{\"tool\":\"web_search\"}"
    assert strip_leaked_tool_markup(raw2) == "已为你整理好要点。"


def test_app_credentials_and_browser_endpoints(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("ZONE_VAULT_DIR", str(tmp_path / "vault_env"))
    app = create_app(db_path=str(tmp_path / "app.db"), profile="host")
    anon = TestClient(app)
    assert anon.get("/api/credentials/list").status_code == 401
    code = app.state.bot_os.issue_pairing_code()
    tok = anon.post("/v1/devices/pair", json={"pairingCode": code}).json()["data"]["deviceToken"]
    client = TestClient(app, headers={"Authorization": f"Bearer {tok}"})

    r_save = client.post(
        "/api/credentials/save",
        json={"name": "notion_key", "secret": "ntn_abc123456789xyz", "label": "Notion"},
    )
    assert r_save.status_code == 200
    assert r_save.json()["item"]["handle"] == "cred:notion_key"

    r_list = client.get("/api/credentials/list")
    assert r_list.status_code == 200
    assert "ntn_abc123456789xyz" not in r_list.text

    r_red = client.post("/api/credentials/redact-check", json={"text": "leak ntn_abc123456789xyz"})
    assert r_red.status_code == 200
    assert "ntn_abc123456789xyz" not in r_red.json()["text"]

    r_ssrf = client.post("/api/browser-use/open", json={"url": "http://localhost:8000"})
    assert r_ssrf.status_code == 200
    assert r_ssrf.json()["ok"] is False

    mgr = BrowserSessionManager()
    assert mgr.snapshot()["ok"] is False
    assert "untrusted data" in UNTRUSTED_BANNER

    r_prov = client.get("/api/oauth/providers")
    assert r_prov.status_code == 200
    assert "github" in r_prov.json()["providers"]

    r_start = client.post("/api/oauth/start", json={"connector_id": "github"})
    assert r_start.status_code == 200
    assert r_start.json()["ok"] is True
    assert "github.com" in r_start.json()["authorizeUrl"]


def test_vault_site_binding_and_gateway_ssrf(tmp_path: Path, monkeypatch) -> None:
    import socket
    import pytest
    from sichao.gateway import _is_private_target

    vault = ScopedCredentialVault(tmp_path / "vault_site.sqlite3")
    vault.save_secret(
        name="gh_strict",
        secret="ghp_strictSecretValue12345",
        site="github.com",
        bot_ids=["bot_1"],
        scopes=["http"],
    )
    # Empty target site or substring lookalikes must be rejected
    for bad_site in ("", "https://evil-github.com", "https://evil.com/?next=github.com", "https://github.com.evil.org"):
        with pytest.raises(PermissionError):
            vault.resolve_handle("cred:gh_strict", bot_id="bot_1", scope="http", site=bad_site)
    assert vault.resolve_handle("cred:gh_strict", bot_id="bot_1", scope="http", site="https://github.com/login")["secret"] == "ghp_strictSecretValue12345"

    assert _is_private_target("http://127.0.0.1/v1") is True
    assert _is_private_target("http://[::ffff:127.0.0.1]/v1") is True
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **kw: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.5", 443))])
    assert _is_private_target("https://rebind.example.com/v1") is True
