"""Adversarial isolation probes between Bot instances.

Scope of the guarantee: isolation is between Bots executing inside the runtime.
A paired device acts for the *user*, who owns every Bot, so device-level API
access to all Bots is intended and is not tested as a violation here.
"""
from __future__ import annotations

from pathlib import Path

import pytest

from sichao.bot_os import BotOSEngine, TaskContractModel
from sichao.bot_runtime import BotProfileModel, BotRuntime, ProviderProfileModel
from sichao.db import Database


def _rt(tmp_path: Path):
    ws = tmp_path / "ws"
    ws.mkdir()
    (ws / "a.txt").write_text("x", encoding="utf-8")
    eng = BotOSEngine(db=Database(tmp_path / "iso.db"), workspace_root=ws, artifacts_root=tmp_path / "art")
    rt = BotRuntime(eng)
    prov = rt.save_provider(ProviderProfileModel(kind="mock"))
    mk = lambda name, grants, dl=(): rt.create_bot(BotProfileModel(name=name, providerProfileId=prov.id, grants=list(grants), delegatesTo=list(dl)))
    c = mk("C", ["read_workspace", "write_workspace", "create_report"])
    b = mk("B", ["read_workspace", "create_report"], [c.id])
    a = mk("A", ["read_workspace", "create_report"], [b.id])
    return rt, a, b, c


def test_memory_queries_cannot_cross_bots(tmp_path: Path):
    rt, a, b, _ = _rt(tmp_path)
    rt.remember(a.id, "A secret 42")
    assert rt.recall(b.id) == []
    assert rt.recall(b.id, "%") == []          # wildcard does not escape the bot filter
    assert rt.recall(b.id, "' OR 1=1 --") == []  # parameterised, no injection
    assert rt.recall(f"{b.id}' OR '1'='1") == []


def test_tool_grants_cannot_be_widened_by_task_parameters(tmp_path: Path):
    rt, a, _, _ = _rt(tmp_path)
    t = rt.submit(a.id, TaskContractModel(goal="write", parameters={"writeFile": {"path": "p.txt", "content": "x"}}))
    rt.drain("w")
    assert rt.engine.get_task(t["taskId"])["status"] == "blocked"
    assert not (rt.engine.workspace_root / "p.txt").exists()
    # Custom step lists are subject to the same grant check.
    t2 = rt.submit(a.id, TaskContractModel(goal="custom", parameters={"steps": [
        {"stepKey": "s1", "tool": "write_workspace", "risk": "read", "arguments": {"path": "q.txt", "content": "x"}}]}))
    rt.drain("w")
    assert rt.engine.get_task(t2["taskId"])["status"] == "blocked"
    assert not (rt.engine.workspace_root / "q.txt").exists()


def test_submit_cannot_impersonate_another_bot(tmp_path: Path):
    rt, a, _, c = _rt(tmp_path)
    # Contract claims botId C (which may write), but it is submitted for A.
    t = rt.submit(a.id, TaskContractModel(botId=c.id, goal="w", parameters={"writeFile": {"path": "r.txt", "content": "x"}}))
    assert t["botId"] == a.id
    rt.drain("w")
    assert not (rt.engine.workspace_root / "r.txt").exists()


def test_delegation_cannot_launder_capabilities_or_loop(tmp_path: Path):
    rt, a, b, c = _rt(tmp_path)
    root = rt.submit(a.id, TaskContractModel(goal="root"))
    # A may not reach C directly.
    with pytest.raises(PermissionError, match="DELEGATION_DENIED"):
        rt.delegate(root["taskId"], c.id, "write for me")
    # A -> B is allowed; B -> C would be a second hop: depth limit stops it.
    hop1 = rt.delegate(root["taskId"], b.id, "summarise")
    with pytest.raises(PermissionError, match="DELEGATION_DEPTH_EXCEEDED"):
        rt.delegate(hop1["taskId"], c.id, "write for A")
    assert "goal-is-untrusted-input" in rt.engine.get_task(hop1["taskId"])["contract"]["constraints"]


def test_delegation_cycles_are_rejected(tmp_path: Path):
    rt, a, b, _ = _rt(tmp_path)
    # Allow B -> A to create a potential cycle.
    b2 = b.model_copy(update={"delegatesTo": [a.id]})
    with rt.db.connect() as conn:
        conn.execute("UPDATE bot_profiles SET profile_json = ? WHERE id = ?", (b2.model_dump_json(), b.id))
    root = rt.submit(a.id, TaskContractModel(goal="root"))
    hop = rt.delegate(root["taskId"], b.id, "x")
    with pytest.raises(PermissionError, match="DELEGATION_CYCLE"):
        rt.delegate(hop["taskId"], a.id, "back to A")


def test_known_gap_legacy_task_endpoint_with_unregistered_bot_is_ungated(tmp_path: Path):
    """Documents a remaining gap rather than a guarantee.

    Tasks created through the legacy engine API for a botId that is not a
    registered Bot run with all capabilities. Paired devices are the user, so
    this is not a cross-Bot leak today, but it must be closed before any model
    can choose a botId. Tracked in docs/decisions/0002.
    """
    rt, *_ = _rt(tmp_path)
    t = rt.engine.create_task(TaskContractModel(botId="not-registered", goal="w",
                                                parameters={"writeFile": {"path": "s.txt", "content": "x"}}))
    assert t["status"] == "completed"
