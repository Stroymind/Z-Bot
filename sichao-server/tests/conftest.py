"""Keep tests from touching the real home directory (task workspace, credential vault)."""
from __future__ import annotations

import os
import tempfile

import pytest

# Importing sichao.app builds a module-level app (for `uvicorn sichao.app:app`). Point it at a
# throwaway location before any test module imports it, so tests never touch the real home dir
# or the repo's data/ folder.
_SESSION_DIR = tempfile.mkdtemp(prefix="zbot-tests-")
os.environ.setdefault("ZBOT_WORKSPACE_ROOT", os.path.join(_SESSION_DIR, "workspace"))
os.environ.setdefault("ZONE_VAULT_DIR", os.path.join(_SESSION_DIR, "vault"))
os.environ.setdefault("SICHAO_DB_PATH", os.path.join(_SESSION_DIR, "sichao.db"))


@pytest.fixture(autouse=True)
def _isolated_host_dirs(tmp_path_factory, monkeypatch):
    base = tmp_path_factory.mktemp("host_dirs")
    ws = base / "workspace"
    ws.mkdir()
    monkeypatch.setenv("ZBOT_WORKSPACE_ROOT", str(ws))
    monkeypatch.setenv("ZONE_VAULT_DIR", str(base / "vault"))
