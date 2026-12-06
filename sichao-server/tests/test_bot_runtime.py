"""End-to-end scenarios for the shared multi-Bot runtime (bot_runtime.py)."""
from __future__ import annotations

import threading
import time
from collections import Counter
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sichao.app import create_app
from sichao.bot_os import BotOSEngine, TaskContractModel
from sichao.bot_runtime import BotProfileModel, BotRuntime, ProviderProfileModel, AvatarRef
from sichao.db import Database


def _runtime(tmp_path: Path, lease_sec: float = 30.0) -> tuple[BotRuntime, Path]:
    ws = tmp_path / "ws"
    ws.mkdir(exist_ok=True)
    (ws / "package.json").write_text('{"name":"demo"}', encoding="utf-8")
    engine = BotOSEngine(db=Database(tmp_path / "rt.db"), workspace_root=ws, artifacts_root=tmp_path / "art")
    return BotRuntime(engine, lease_sec=lease_sec), ws


def _team(rt: BotRuntime) -> dict[str, BotProfileModel]:
    local = rt.save_provider(ProviderProfileModel(kind="mock", label="Offline planner"))
    remote = rt.save_provider(ProviderProfileModel(kind="api_key", label="OpenRouter", model="any", credentialRef="vault:or"))
    researcher = rt.create_bot(BotProfileModel(
        name="Researcher", persona="Careful analyst", avatar=AvatarRef(kind="bundled", id="sprite"),
        providerProfileId=local.id, grants=["read_workspace", "data_analyze", "create_report"], delegatesTo=[],
    ))
    writer = rt.create_bot(BotProfileModel(
        name="Writer", avatar=AvatarRef(kind="custom", id="user-upload-01"),
        providerProfileId=local.id, grants=["read_workspace", "create_report"],
    ))
    researcher = researcher.model_copy(update={"delegatesTo": [writer.id]})
    with rt.db.connect() as conn:
        conn.execute("UPDATE bot_profiles SET profile_json = ? WHERE id = ?", (researcher.model_dump_json(), researcher.id))
    coder = rt.create_bot(BotProfileModel(
        name="Coder", providerProfileId=remote.id, grants=["read_workspace", "code_check", "create_report"],
    ))
    return {"researcher": researcher, "writer": writer, "coder": coder}


def test_many_bots_with_separate_identity_memory_and_providers(tmp_path: Path):
    rt, _ = _runtime(tmp_path)
    team = _team(rt)
    extra = [rt.create_bot(BotProfileModel(name=f"Bot {i}", providerProfileId="")) for i in range(20)]
    assert len(rt.list_bots()) == 23  # no fixed limit tied to the avatar catalogue
    assert {b.avatar.kind for b in rt.list_bots()} == {"bundled", "custom"}

    rt.remember(team["researcher"].id, "User prefers sources from arXiv", kind="preference")
    rt.remember(team["coder"].id, "Repo uses pytest")
    assert [m["content"] for m in rt.recall(team["researcher"].id)] == ["User prefers sources from arXiv"]
    assert [m["content"] for m in rt.recall(team["coder"].id)] == ["Repo uses pytest"]
    assert rt.recall(extra[0].id) == []

    with pytest.raises(ValueError, match="UNKNOWN_CAPABILITY"):
        rt.create_bot(BotProfileModel(name="Bad", grants=["format_disk"]))


def test_grants_and_provider_availability_are_enforced_per_bot(tmp_path: Path):
    rt, ws = _runtime(tmp_path)
    team = _team(rt)
    # Researcher is not granted code_check.
    t1 = rt.submit(team["researcher"].id, TaskContractModel(goal="check build", skillId="code-project-check"))
    # Coder is granted code_check but its remote provider is unavailable offline.
    t2 = rt.submit(team["coder"].id, TaskContractModel(goal="check build", skillId="code-project-check"))
    # Writer can do a plain report.
    t3 = rt.submit(team["writer"].id, TaskContractModel(goal="summarise workspace"))
    rt.drain("w-test")
    s1, s2, s3 = (rt.engine.get_task(t["taskId"]) for t in (t1, t2, t3))
    assert s1["status"] == "blocked"
    assert "BOT_GRANT_DENIED" in rt.engine.list_events(t1["taskId"])[-1]["payload"]["reason"]
    assert s2["status"] == "blocked"
    assert "PROVIDER_UNAVAILABLE" in rt.engine.list_events(t2["taskId"])[-1]["payload"]["reason"]
    assert s3["status"] == "completed" and len(s3["artifacts"]) == 1


def test_concurrent_workers_execute_each_task_exactly_once(tmp_path: Path):
    rt, _ = _runtime(tmp_path)
    team = _team(rt)
    ids = []
    for i in range(12):
        bot = team["researcher"] if i % 2 else team["writer"]
        ids.append(rt.submit(bot.id, TaskContractModel(goal=f"report {i}"))["taskId"])

    claimed: list[str] = []
    lock = threading.Lock()

    def worker(wid: str) -> None:
        while True:
            tid = rt.run_once(wid)
            if tid is None:
                return
            with lock:
                claimed.append(tid)

    threads = [threading.Thread(target=worker, args=(f"w{i}",)) for i in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=60)

    assert sorted(claimed) == sorted(ids)  # every task claimed once, none twice
    for tid in ids:
        task = rt.engine.get_task(tid)
        assert task["status"] == "completed", (tid, task["status"])
        step_events = Counter(e["payload"]["stepKey"] for e in rt.engine.list_events(tid) if e["type"] == "step.completed")
        assert step_events and all(n == 1 for n in step_events.values())


def test_task_survives_worker_crash_and_process_restart(tmp_path: Path):
    rt, ws = _runtime(tmp_path, lease_sec=30)
    team = _team(rt)
    tid = rt.submit(team["writer"].id, TaskContractModel(goal="long report"))["taskId"]

    # Worker A claims the task, completes the first step, then dies holding the lease.
    assert rt.claim_next("worker-A") == tid
    eng = rt.engine
    contract = TaskContractModel(**eng.get_task(tid)["contract"])
    plan = eng.model.plan_steps(contract)
    eng.transition_status(tid, "planned", checkpoint={"plan": plan, "completedSteps": [], "stepOutputs": {}})
    eng.transition_status(tid, "queued")
    eng.transition_status(tid, "running", checkpoint={
        "plan": plan, "completedSteps": [plan[0]["stepKey"]],
        "stepOutputs": {plan[0]["stepKey"]: {"ok": True, "filesScanned": 1}},
    })
    # While the lease is live, nobody else may take it.
    assert rt.claim_next("worker-B") is None
    # Simulate the lease running out (worker A never renews it).
    with rt.db.connect() as conn:
        conn.execute("UPDATE task_leases SET expires_at = ? WHERE task_id = ?", (time.time() - 1, tid))

    # New process: fresh engine + runtime over the same database file.
    engine2 = BotOSEngine(db=Database(tmp_path / "rt.db"), workspace_root=ws, artifacts_root=tmp_path / "art")
    rt2 = BotRuntime(engine2, lease_sec=30)
    assert rt2.run_once("worker-C") == tid
    final = engine2.get_task(tid)
    assert final["status"] == "completed"
    events = engine2.list_events(tid)
    assert any(e["type"] == "status.recovering" for e in events)
    done_steps = [e["payload"]["stepKey"] for e in events if e["type"] == "step.completed"]
    assert plan[0]["stepKey"] not in done_steps  # checkpointed step was not re-run


def test_delegation_runs_under_callee_grants_and_respects_allow_list(tmp_path: Path):
    rt, _ = _runtime(tmp_path)
    team = _team(rt)
    parent = rt.submit(team["researcher"].id, TaskContractModel(goal="research and hand off"))
    child = rt.delegate(parent["taskId"], team["writer"].id, "write the summary")
    assert child["botId"] == team["writer"].id
    assert rt.children_of(parent["taskId"]) == [child["taskId"]]
    with pytest.raises(PermissionError, match="DELEGATION_DENIED"):
        rt.delegate(parent["taskId"], team["coder"].id, "run the build")
    # Delegating a code check to Writer: the child is blocked by Writer's grants.
    child2 = rt.delegate(parent["taskId"], team["writer"].id, "check build", {"command": "git status"})
    rt.drain("w")
    assert rt.engine.get_task(child["taskId"])["status"] == "completed"
    assert rt.engine.get_task(child2["taskId"])["status"] == "blocked"
    # Callee cannot read caller memory.
    rt.remember(team["researcher"].id, "private research notes")
    assert rt.recall(team["writer"].id) == []


def test_two_devices_share_bots_and_task_state_over_http(tmp_path: Path):
    app = create_app(db_path=str(tmp_path / "http.db"), enable_scheduler=False, profile="host")
    client = TestClient(app)
    rt: BotRuntime = app.state.bot_runtime

    def pair(name: str) -> dict[str, str]:
        code = rt.engine.issue_pairing_code()
        tok = client.post("/v1/devices/pair", json={"pairingCode": code, "deviceName": name}).json()["data"]["deviceToken"]
        return {"Authorization": f"Bearer {tok}"}

    phone, desktop = pair("Android"), pair("Windows")
    assert client.get("/v1/bots").status_code == 401

    prov = client.post("/v1/providers", headers=phone, json={"kind": "mock", "label": "local"}).json()["data"]
    bot = client.post("/v1/bots", headers=phone, json={
        "name": "Scout", "providerProfileId": prov["id"], "avatar": {"kind": "bundled", "id": "butter-cloud"},
        "grants": ["read_workspace", "create_report"],
    }).json()["data"]
    client.post(f"/v1/bots/{bot['id']}/memory", headers=phone, json={"content": "Call me Sam"})

    # Desktop sees the same Bot and memory.
    assert [b["name"] for b in client.get("/v1/bots", headers=desktop).json()["data"]["bots"]] == ["Scout"]
    assert client.get(f"/v1/bots/{bot['id']}/memory", headers=desktop).json()["data"]["items"][0]["content"] == "Call me Sam"

    # Phone submits; a host worker executes; desktop follows the event stream.
    r = client.post(f"/v1/bots/{bot['id']}/tasks", headers=phone, json={"goal": "summarise", "needsApprovalFor": []})
    tid = r.json()["data"]["taskId"]
    assert r.json()["data"]["status"] == "created"
    assert {"external_write", "high_impact"} <= set(r.json()["data"]["contract"]["needsApprovalFor"])
    rt.drain("host-worker")
    ev = client.get(f"/v1/tasks/{tid}/events?after=1", headers=desktop).json()["data"]["events"]
    assert ev[-1]["type"] == "status.completed"
    assert client.get(f"/v1/tasks/{tid}", headers=desktop).json()["data"]["status"] == "completed"
