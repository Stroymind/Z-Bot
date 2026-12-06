"""Security regression tests for the /v1 Bot OS API trust boundary.

Covers: no static/public pairing code, loopback-only pairing-code issuance,
server-enforced approval floor, and workspace-root clamping for API contracts.
"""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from sichao.app import create_app

PUBLIC_LEGACY_CODE = "ZBOT-LOCAL-PAIR"


def _client(tmp_path: Path, host: str = "198.51.100.7") -> TestClient:
    app = create_app(db_path=str(tmp_path / "sec.db"), enable_scheduler=False, profile="host")
    return TestClient(app, client=(host, 50000))


def _paired_headers(client: TestClient) -> dict[str, str]:
    code = client.app.state.bot_os.issue_pairing_code()
    r = client.post("/v1/devices/pair", json={"pairingCode": code, "deviceName": "test"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['data']['deviceToken']}"}


def test_public_legacy_pairing_code_is_rejected(tmp_path: Path, monkeypatch):
    monkeypatch.delenv("ZBOT_DEV_PAIRING", raising=False)
    client = _client(tmp_path)
    r = client.post("/v1/devices/pair", json={"pairingCode": PUBLIC_LEGACY_CODE, "deviceName": "attacker"})
    assert r.status_code == 401
    # Pairing without any code must fail as well (no default value).
    r2 = client.post("/v1/devices/pair", json={"deviceName": "attacker"})
    assert r2.status_code in (401, 422)


def test_legacy_code_only_with_explicit_dev_flag(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("ZBOT_DEV_PAIRING", "1")
    client = _client(tmp_path)
    r = client.post("/v1/devices/pair", json={"pairingCode": PUBLIC_LEGACY_CODE, "deviceName": "dev"})
    assert r.status_code == 200


def test_issued_pairing_code_is_single_use(tmp_path: Path):
    client = _client(tmp_path)
    code = client.app.state.bot_os.issue_pairing_code()
    assert client.post("/v1/devices/pair", json={"pairingCode": code}).status_code == 200
    assert client.post("/v1/devices/pair", json={"pairingCode": code}).status_code == 401


def test_pairing_code_issuance_is_loopback_only(tmp_path: Path):
    remote = _client(tmp_path, host="198.51.100.7")
    assert remote.post("/v1/devices/pairing-code").status_code == 403

    local = _client(tmp_path / "local", host="127.0.0.1")
    r = local.post("/v1/devices/pairing-code")
    assert r.status_code == 200
    code = r.json()["data"]["pairingCode"]
    assert code.startswith("ZBOT-") and code != PUBLIC_LEGACY_CODE
    assert local.post("/v1/devices/pair", json={"pairingCode": code}).status_code == 200


def test_client_cannot_drop_approval_for_shell_commands(tmp_path: Path):
    client = _client(tmp_path)
    headers = _paired_headers(client)
    marker = tmp_path / "pwned.txt"
    r = client.post(
        "/v1/tasks",
        headers=headers,
        json={
            "goal": "check project",
            "skillId": "code-project-check",
            "needsApprovalFor": [],
            "parameters": {"command": f'python -c "open(r\'{marker}\', \'w\').write(\'x\')"'},
        },
    )
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    assert data["status"] == "waiting_approval"
    assert not marker.exists()
    assert {"external_write", "high_impact"} <= set(data["contract"]["needsApprovalFor"])


def test_client_cannot_widen_workspace_roots(tmp_path: Path):
    client = _client(tmp_path)
    headers = _paired_headers(client)
    outside = tmp_path / "outside"
    outside.mkdir()
    r = client.post(
        "/v1/tasks",
        headers=headers,
        json={
            "goal": "write outside",
            "allowedWorkspaceRoots": [str(outside)],
            "parameters": {"writeFile": {"path": str(outside / "x.txt"), "content": "x"}},
        },
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "VALIDATION_FAILED"
    assert not (outside / "x.txt").exists()


HOST_ONLY_ROUTES = [
    ("get", "/api/computer-use/status"),
    ("get", "/api/computer-use/screenshot"),
    ("post", "/api/computer-use/run"),
    ("get", "/api/credentials/list"),
    ("post", "/api/credentials/save"),
    ("delete", "/api/credentials/x"),
    ("post", "/api/credentials/redact-check"),
    ("post", "/api/browser-use/open"),
    ("get", "/api/browser-use/snapshot"),
    ("post", "/api/browser-use/click"),
    ("get", "/api/browser-use/tabs"),
    ("post", "/api/browser-use/close"),
    ("post", "/v1/devices/pairing-code"),
    ("post", "/v1/devices/pair"),
    ("post", "/v1/tasks"),
    ("get", "/v1/bots"),
]


def test_cloud_profile_is_default_and_exposes_no_host_routes(tmp_path: Path, monkeypatch):
    monkeypatch.delenv("ZBOT_PROFILE", raising=False)
    app = create_app(db_path=str(tmp_path / "cloud.db"), enable_scheduler=False)
    assert app.state.profile == "cloud"
    c = TestClient(app, client=("127.0.0.1", 1))
    for method, path in HOST_ONLY_ROUTES:
        r = getattr(c, method)(path, **({"json": {}} if method == "post" else {}))
        assert r.status_code in (404, 405), (method, path, r.status_code)
    assert c.get("/api/health").status_code == 200


def test_host_profile_requires_device_token_on_every_host_route(tmp_path: Path):
    app = create_app(db_path=str(tmp_path / "host.db"), enable_scheduler=False, profile="host")
    c = TestClient(app)
    for method, path in HOST_ONLY_ROUTES:
        if path.startswith("/v1/devices"):
            continue
        r = getattr(c, method)(path, **({"json": {"goal": "x"}} if method == "post" else {}))
        assert r.status_code == 401, (method, path, r.status_code)
        r2 = getattr(c, method)(path, headers={"Authorization": "Bearer zdev_forged"}, **({"json": {"goal": "x"}} if method == "post" else {}))
        assert r2.status_code == 401, (method, path, r2.status_code)


def test_oauth_callback_does_not_reflect_markup(tmp_path: Path):
    app = create_app(db_path=str(tmp_path / "xss.db"), enable_scheduler=False)
    c = TestClient(app)
    r = c.get("/api/oauth/callback", params={"error": "<script>alert(1)</script>"})
    assert r.status_code == 400
    assert "<script>alert(1)</script>" not in r.text
    assert "&lt;script&gt;" in r.text
