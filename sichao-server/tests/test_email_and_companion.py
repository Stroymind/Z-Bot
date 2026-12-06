from __future__ import annotations

import asyncio
from pathlib import Path

from fastapi.testclient import TestClient

from sichao.app import create_app


def test_email_otp_single_button_login_and_companion_relay(tmp_path: Path) -> None:
    app = create_app(db_path=tmp_path / "zbot_test.db")
    with TestClient(app) as client:
        send_res = client.post("/api/auth/email/send-code", json={"email": "founder@zbot.dev"})
        assert send_res.status_code == 200
        send_data = send_res.json()
        assert send_data["ok"] is True
        code = send_data["code_hint"]
        assert len(code) == 6

        reg_srv = client.post(
            "/api/companion/register",
            json={
                "server_id": "srv_home_pc",
                "server_secret": "secret_home_pc_12345",
                "server_name": "Studio Desktop",
                "owner_email": "founder@zbot.dev",
                "pair_code": "839201",
                "models": [
                    {"id": "codex:gpt-6.2-sol", "name": "GPT-6.2-Sol", "owned_by": "chatgpt"},
                    {"id": "codex:gpt-6.1-terra", "name": "GPT-6.1 Terra", "owned_by": "chatgpt"},
                ],
                "lan_url": "http://192.168.1.20:8787/v1",
            },
        )
        assert reg_srv.status_code == 200

        ver_res = client.post(
            "/api/auth/email/verify-code",
            json={"email": "founder@zbot.dev", "code": code, "device_name": "Android 5G"},
        )
        assert ver_res.status_code == 200
        ver_data = ver_res.json()
        assert ver_data["ok"] is True
        assert ver_data["user"]["account"] == "founder@zbot.dev"
        assert len(ver_data["servers"]) == 1
        assert ver_data["servers"][0]["online"] is True

        pair_res = client.post("/api/companion/pair", json={"pair_code": "839 201"})
        assert pair_res.status_code == 200
        srv_info = pair_res.json()["server"]
        client_tok = srv_info["client_token"]

        models_res = client.get(
            "/api/companion/v1/models",
            headers={"Authorization": f"Bearer {client_tok}"},
        )
        assert models_res.status_code == 200
        assert len(models_res.json()["data"]) == 2

        db = app.state.db
        job_id = db.enqueue_companion_job(
            "srv_home_pc",
            bot_id="bot-builder",
            model="codex:gpt-6.2-sol",
            payload={"model": "codex:gpt-6.2-sol", "messages": [{"role": "user", "content": "hi"}]},
        )
        polled = client.get("/api/companion/poll?server_id=srv_home_pc", headers={"X-Server-Secret": "secret_home_pc_12345"})
        assert polled.status_code == 200
        jobs = polled.json()["jobs"]
        assert len(jobs) == 1 and jobs[0]["job_id"] == job_id and jobs[0]["bot_id"] == "bot-builder"

        done = client.post(
            "/api/companion/reply",
            json={
                "server_id": "srv_home_pc",
                "server_secret": "secret_home_pc_12345",
                "job_id": job_id,
                "ok": True,
                "reply": {
                    "id": "chatcmpl-1",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "Hello from ChatGPT session"}}],
                },
            },
        )
        assert done.status_code == 200
        assert db.get_companion_job(job_id)["status"] == "completed"
