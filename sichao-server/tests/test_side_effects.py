"""Crash-between-effect-and-checkpoint scenarios.

Leases give exactly-once *claiming*, not exactly-once *effects*. These tests pin
down what the runtime guarantees when a worker dies after a tool has acted but
before its result was checkpointed.
"""
from __future__ import annotations

import time
from pathlib import Path

import pytest

from sichao.bot_os import BotOSEngine, TaskContractModel
from sichao.bot_runtime import BotProfileModel, BotRuntime, ProviderProfileModel
from sichao.db import Database


class SimulatedCrash(BaseException):
    """Process death: not an Exception, so nothing in the engine swallows it."""


def _setup(tmp_path: Path):
    ws = tmp_path / "ws"
    ws.mkdir()
    (ws / "package.json").write_text("{}", encoding="utf-8")
    engine = BotOSEngine(db=Database(tmp_path / "se.db"), workspace_root=ws, artifacts_root=tmp_path / "art")
    rt = BotRuntime(engine)
    prov = rt.save_provider(ProviderProfileModel(kind="mock"))
    bot = rt.create_bot(BotProfileModel(
        name="Ops", providerProfileId=prov.id,
        grants=["read_workspace", "write_workspace", "browser_act", "create_report"],
    ))
    return rt, ws, bot


def _crash_after_effect(engine: BotOSEngine, tool: str, effects: list):
    original = engine._execute_tool_step

    def wrapped(**kw):
        result = original(**kw)
        if kw["req"].tool == tool:
            effects.append(kw["req"].arguments)
            raise SimulatedCrash()
        return result

    engine._execute_tool_step = wrapped  # type: ignore[method-assign]


def _restart(tmp_path: Path, ws: Path) -> BotRuntime:
    engine2 = BotOSEngine(db=Database(tmp_path / "se.db"), workspace_root=ws, artifacts_root=tmp_path / "art")
    return BotRuntime(engine2)


def _expire_leases(rt: BotRuntime) -> None:
    with rt.db.connect() as conn:
        conn.execute("UPDATE task_leases SET expires_at = ?", (time.time() - 1,))


def test_external_side_effect_is_not_replayed_after_crash(tmp_path: Path):
    rt, ws, bot = _setup(tmp_path)
    task = rt.submit(bot.id, TaskContractModel(
        goal="notify",
        parameters={"externalAction": {"url": "https://example.com/hook", "action": "post"}},
        needsApprovalFor=["high_impact"],  # external_write auto-approved here to isolate the crash path
    ))
    tid = task["taskId"]
    effects: list = []
    assert rt.claim_next("A") == tid
    _crash_after_effect(rt.engine, "browser_act", effects)
    with pytest.raises(SimulatedCrash):
        rt.engine.run_task(tid)
    assert len(effects) == 1

    _expire_leases(rt)
    rt2 = _restart(tmp_path, ws)
    effects2: list = []
    _crash_after_effect(rt2.engine, "never", effects2)  # count without crashing
    calls: list = []
    orig = rt2.engine._execute_tool_step
    rt2.engine._execute_tool_step = lambda **kw: (calls.append(kw["req"].tool), orig(**kw))[1]  # type: ignore[method-assign]
    rt2.run_once("B")

    t = rt2.engine.get_task(tid)
    assert "browser_act" not in calls, "external action was replayed after crash"
    assert t["status"] == "blocked"
    assert "IN_DOUBT_SIDE_EFFECT" in rt2.engine.list_events(tid)[-1]["payload"]["reason"]

    # The user (or a reconciler) confirms it happened: task resumes without re-sending.
    done = rt2.resolve_in_doubt(tid, "run_external_action", outcome="already_done")
    assert done["status"] == "completed"
    assert "browser_act" not in calls


def test_in_doubt_retry_is_an_explicit_choice(tmp_path: Path):
    rt, ws, bot = _setup(tmp_path)
    tid = rt.submit(bot.id, TaskContractModel(
        goal="notify",
        parameters={"externalAction": {"url": "https://example.com/hook", "action": "post"}},
        needsApprovalFor=["high_impact"],
    ))["taskId"]
    rt.claim_next("A")
    _crash_after_effect(rt.engine, "browser_act", [])
    with pytest.raises(SimulatedCrash):
        rt.engine.run_task(tid)
    _expire_leases(rt)
    rt2 = _restart(tmp_path, ws)
    rt2.run_once("B")
    assert rt2.engine.get_task(tid)["status"] == "blocked"
    calls: list = []
    orig = rt2.engine._execute_tool_step
    rt2.engine._execute_tool_step = lambda **kw: (calls.append(kw["req"].tool), orig(**kw))[1]  # type: ignore[method-assign]
    res = rt2.resolve_in_doubt(tid, "run_external_action", outcome="retry")
    assert calls.count("browser_act") == 1
    assert res["status"] == "completed"


def test_replay_safe_local_write_is_redone_after_crash(tmp_path: Path):
    rt, ws, bot = _setup(tmp_path)
    tid = rt.submit(bot.id, TaskContractModel(
        goal="write file",
        parameters={"writeFile": {"path": "out.txt", "content": "hello"}},
    ))["taskId"]
    rt.claim_next("A")
    _crash_after_effect(rt.engine, "write_workspace", [])
    with pytest.raises(SimulatedCrash):
        rt.engine.run_task(tid)
    _expire_leases(rt)
    rt2 = _restart(tmp_path, ws)
    rt2.run_once("B")
    t = rt2.engine.get_task(tid)
    assert t["status"] == "completed"
    assert (ws / "out.txt").read_text(encoding="utf-8") == "hello"
    assert any(e["type"] == "step.replayed" for e in rt2.engine.list_events(tid))


def test_worker_exception_does_not_strand_task(tmp_path: Path):
    rt, ws, bot = _setup(tmp_path)
    tid = rt.submit(bot.id, TaskContractModel(goal="plain report"))["taskId"]
    orig = rt.engine._execute_tool_step
    state = {"n": 0}

    def flaky(**kw):
        state["n"] += 1
        if state["n"] == 1:
            raise RuntimeError("transient bug")
        return orig(**kw)

    rt.engine._execute_tool_step = flaky  # type: ignore[method-assign]
    rt.run_once("A")  # must not raise out of the worker loop
    assert rt.engine.get_task(tid)["status"] in ("recovering", "completed")
    rt.drain("A")
    assert rt.engine.get_task(tid)["status"] == "completed"


def test_relative_cwd_runs_inside_workspace_not_server_dir(tmp_path: Path):
    """Regression: policy resolved '.' against the workspace but the executor used the process cwd."""
    ws = tmp_path / "ws"
    ws.mkdir()
    eng = BotOSEngine(db=Database(tmp_path / "cwd.db"), workspace_root=ws, artifacts_root=tmp_path / "art")
    t = eng.create_task(TaskContractModel(
        goal="where am i", allowedWorkspaceRoots=[str(ws)], needsApprovalFor=[],
        parameters={"steps": [{"stepKey": "run_code_check", "tool": "code_check", "risk": "read",
                               "arguments": {"cwd": ".", "command": 'python -c "import os;print(os.getcwd())"'}}]},
    ))
    out = t["checkpoint"]["stepOutputs"]["run_code_check"]
    assert Path(out["stdout"].strip()).resolve() == ws.resolve()


def test_timeout_kills_grandchildren_and_returns(tmp_path: Path):
    from sichao.bot_os import run_command_with_tree_kill
    cmd = ('python -c "import subprocess,sys,time;'
           "subprocess.Popen([sys.executable,'-c','import time;time.sleep(60)']);time.sleep(60)\"")
    t0 = time.time()
    rc, _, _, timed_out = run_command_with_tree_kill(cmd, tmp_path, timeout=2)
    assert timed_out and rc == -1
    assert time.time() - t0 < 20


def test_poison_task_stops_after_retry_limit(tmp_path: Path):
    rt, ws, bot = _setup(tmp_path)
    tid = rt.submit(bot.id, TaskContractModel(goal="always broken"))["taskId"]

    def boom(**kw):
        raise RuntimeError("deterministic bug")

    rt.engine._execute_tool_step = boom  # type: ignore[method-assign]
    n = rt.drain("w", max_tasks=50)
    assert n <= rt.MAX_WORKER_FAILURES
    t = rt.engine.get_task(tid)
    assert t["status"] == "blocked"
    assert "RETRY_LIMIT_REACHED" in rt.engine.list_events(tid)[-1]["payload"]["reason"]
