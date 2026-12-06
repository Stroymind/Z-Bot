from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import shlex
import sqlite3
import subprocess
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from .db import Database

TaskStatus = Literal[
    "created",
    "planned",
    "queued",
    "running",
    "recovering",
    "waiting_approval",
    "verifying",
    "completed",
    "partial",
    "blocked",
    "failed",
    "cancelled",
]

RiskLevel = Literal["read", "local_write", "external_write", "high_impact"]

LEGACY_DEV_PAIRING_CODE = "ZBOT-LOCAL-PAIR"
# Risk levels that always require user approval for contracts arriving over the
# network. Clients may add levels but never remove these.
APPROVAL_FLOOR: tuple[RiskLevel, ...] = ("external_write", "high_impact")
LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})

VALID_TRANSITIONS: dict[str, set[str]] = {
    "created": {"planned", "cancelled", "failed", "blocked"},
    "planned": {"queued", "cancelled", "failed", "blocked"},
    "queued": {"running", "cancelled", "blocked", "recovering"},
    "running": {
        "waiting_approval",
        "verifying",
        "blocked",
        "failed",
        "cancelled",
        "partial",
        "recovering",
    },
    "recovering": {"running", "waiting_approval", "verifying", "failed", "blocked", "cancelled"},
    "waiting_approval": {"running", "blocked", "cancelled", "failed"},
    "verifying": {"completed", "running", "partial", "failed", "blocked"},
    "completed": set(),
    "partial": {"running", "cancelled"},
    "blocked": {"running", "cancelled"},
    "failed": {"running", "cancelled"},
    "cancelled": set(),
}

DANGEROUS_CMD_PATTERNS = (
    r"\brm\s+-rf\s+/",
    r"\bformat\s+[a-zA-Z]:",
    r"\bmkfs\b",
    r"\bshutdown\b",
    r"\breboot\b",
    r"\bgit\s+push\s+.*--force",
    r"\bgit\s+reset\s+--hard\s+origin",
    r"\bdel\s+/[fFsS]\s+/[qQ]\s+[cC]:\\",
    r"\breg\s+delete\b",
)

READONLY_CMD_PREFIXES = (
    "git status",
    "git diff",
    "git log",
    "pytest",
    "python -m pytest",
    "npm test",
    "npm run test",
    "node -v",
    "python --version",
)

DANGEROUS_BINARIES = frozenset(
    {
        "rm",
        "rmdir",
        "del",
        "erase",
        "format",
        "mkfs",
        "shutdown",
        "reboot",
        "poweroff",
        "halt",
        "dd",
        "fdisk",
        "diskpart",
        "reg",
        "chmod",
        "chown",
        "sudo",
        "su",
        "invoke-expression",
        "iex",
    }
)


def analyze_shell_ast(
    command: str,
    allowed_roots: list[Path] | None = None,
    immutable_dirs: list[Path] | None = None,
) -> dict[str, Any]:
    """Structural shell command AST/token analyzer (handles pipes, chains, subshells, encoded flags, path escapes)."""
    cmd = str(command or "").strip()
    if not cmd:
        return {"ok": True, "segments": [], "readonly": True}

    # Block hidden command substitution / subshell injection first
    if "$(" in cmd or "`" in cmd:
        return {"ok": False, "reason": f"SUBSHELL_INJECTION_DENIED: {cmd}", "risk": "high_impact"}

    for pat in DANGEROUS_CMD_PATTERNS:
        if re.search(pat, cmd, re.IGNORECASE):
            return {"ok": False, "reason": f"DANGEROUS_COMMAND_DENIED: {cmd}", "risk": "high_impact"}

    # Tokenize keeping quotes intact and split on shell control operators
    try:
        raw_tokens = shlex.split(cmd, posix=True)
    except ValueError:
        raw_tokens = cmd.split()

    segments: list[list[str]] = []
    cur: list[str] = []
    has_pipe_to_shell = False
    for i, tok in enumerate(raw_tokens):
        parts = re.split(r"(;|&&|\|\||\|)", tok)
        for part in parts:
            if not part:
                continue
            if part in (";", "&&", "||", "|"):
                if cur:
                    segments.append(cur)
                    cur = []
                if part == "|" and i + 1 < len(raw_tokens):
                    nxt = os.path.basename(raw_tokens[i + 1]).lower()
                    if nxt in ("sh", "bash", "zsh", "pwsh", "powershell", "cmd", "cmd.exe"):
                        has_pipe_to_shell = True
            else:
                cur.append(part)
    if cur:
        segments.append(cur)

    if has_pipe_to_shell:
        return {"ok": False, "reason": f"PIPE_TO_SHELL_DENIED: {cmd}", "risk": "high_impact"}

    all_readonly = bool(segments)
    for seg in segments:
        exe = os.path.basename(seg[0]).lower()
        joined = " ".join(seg).lower()
        if exe in ("powershell", "pwsh", "cmd", "cmd.exe") and any(
            fl in joined for fl in ("-enc", "-encodedcommand", "remove-item", "clear-content")
        ):
            return {"ok": False, "reason": f"OBFUSCATED_OR_DESTRUCTIVE_SHELL_DENIED: {cmd}", "risk": "high_impact"}
        if exe in DANGEROUS_BINARIES:
            if exe in ("rm", "remove-item", "del", "erase") and (
                "-rf" in joined or "-r" in joined or "/s" in joined or "/" in seg[1:] or "c:\\" in joined
            ):
                return {"ok": False, "reason": f"DESTRUCTIVE_DELETE_DENIED: {cmd}", "risk": "high_impact"}
            if exe in ("format", "mkfs", "shutdown", "reboot", "diskpart", "dd", "sudo", "su", "iex", "invoke-expression"):
                return {"ok": False, "reason": f"DANGEROUS_BINARY_DENIED: {exe}", "risk": "high_impact"}
        # Check path-like operands for workspace escapes or immutable hits
        if allowed_roots:
            base = allowed_roots[0]
            for arg in seg[1:]:
                if arg.startswith("-"):
                    continue
                if ".." in arg or "/" in arg or "\\" in arg:
                    resolved = Path(os.path.realpath(Path(arg) if Path(arg).is_absolute() else (base / arg)))
                    if immutable_dirs and any(
                        resolved == imm or str(resolved).startswith(str(imm) + os.sep) for imm in immutable_dirs
                    ):
                        return {"ok": False, "reason": f"IMMUTABLE_PATH_COMMAND_DENIED: {arg}", "risk": "high_impact"}
                    if ".." in arg and not any(
                        resolved == rt or str(resolved).startswith(str(rt) + os.sep) for rt in allowed_roots
                    ):
                        return {"ok": False, "reason": f"COMMAND_PATH_ESCAPE_DENIED: {arg}", "risk": "high_impact"}
        if not any(joined == p or joined.startswith(p + " ") for p in READONLY_CMD_PREFIXES):
            all_readonly = False

    return {"ok": True, "segments": segments, "readonly": all_readonly}

SECRET_REDACT_RE = re.compile(
    r"(sk-[A-Za-z0-9_\-]{12,}|ntn_[A-Za-z0-9_\-]{10,}|ghp_[A-Za-z0-9]{10,}|Bearer\s+[A-Za-z0-9._\-]{12,})",
    re.IGNORECASE,
)


CODE_CHECK_TIMEOUT_SEC = int(os.getenv("ZBOT_CODE_CHECK_TIMEOUT", "120"))


def run_command_with_tree_kill(cmd: str, cwd: Path, timeout: float) -> tuple[int, str, str, bool]:
    """Run a shell command; on timeout kill the whole process tree.

    subprocess.run(shell=True, timeout=...) only kills the shell on Windows; a
    grandchild that keeps the pipes open then blocks communicate() forever.
    """
    creationflags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) if os.name == "nt" else 0
    proc = subprocess.Popen(
        cmd, cwd=str(cwd), shell=True, stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        creationflags=creationflags, start_new_session=(os.name != "nt"),
    )
    try:
        out, err = proc.communicate(timeout=timeout)
        return proc.returncode, out or "", err or "", False
    except subprocess.TimeoutExpired:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
        else:
            import signal
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except OSError:
                proc.kill()
        try:
            out, err = proc.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            out, err = "", ""
        return -1, out or "", err or "", True


def utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def redact_secrets(obj: Any) -> Any:
    if isinstance(obj, str):
        return SECRET_REDACT_RE.sub("[REDACTED_SECRET]", obj)
    if isinstance(obj, dict):
        return {
            k: ("[REDACTED_SECRET]" if any(s in k.lower() for s in ("token", "secret", "password", "apikey", "api_key")) else redact_secrets(v))
            for k, v in obj.items()
        }
    if isinstance(obj, list):
        return [redact_secrets(x) for x in obj]
    return obj


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


class UserInputRef(BaseModel):
    kind: Literal["text", "file", "url"] = "text"
    ref: str


class DeliverableSpec(BaseModel):
    kind: Literal["file", "report", "action"] = "report"
    name: str


class TaskContractModel(BaseModel):
    taskId: str = Field(default_factory=lambda: f"tsk_{uuid.uuid4().hex[:12]}")
    botId: str = "zone-chief"
    goal: str = Field(..., min_length=1, max_length=2000)
    skillId: str = ""
    userInputs: list[UserInputRef] = Field(default_factory=list)
    parameters: dict[str, Any] = Field(default_factory=dict)
    deliverables: list[DeliverableSpec] = Field(
        default_factory=lambda: [DeliverableSpec(kind="report", name="report.md")]
    )
    constraints: list[str] = Field(default_factory=list)
    allowedWorkspaceRoots: list[str] = Field(default_factory=list)
    maxSteps: int = Field(default=6, ge=1, le=20)
    maxRetriesPerStep: int = Field(default=2, ge=0, le=5)
    maxCostUsd: float | None = 1.0
    needsApprovalFor: list[RiskLevel] = Field(
        default_factory=lambda: ["external_write", "high_impact"]
    )
    verifierIds: list[str] = Field(
        default_factory=lambda: ["immutable-integrity-verifier", "artifact-integrity-verifier"]
    )
    idempotencyKey: str | None = None
    autoExecute: bool = True


class ToolRequestModel(BaseModel):
    taskId: str
    stepId: str
    tool: str
    arguments: dict[str, Any] = Field(default_factory=dict)
    risk: RiskLevel = "read"
    idempotencyKey: str = ""

    def compute_hash(self) -> str:
        canonical = json.dumps(
            {
                "taskId": self.taskId,
                "stepId": self.stepId,
                "tool": self.tool,
                "arguments": self.arguments,
                "risk": self.risk,
            },
            sort_keys=True,
            ensure_ascii=False,
        )
        return sha256_bytes(canonical.encode("utf-8"))


class VerificationResultModel(BaseModel):
    verifierId: str
    passed: bool
    evidenceArtifactIds: list[str] = Field(default_factory=list)
    reasons: list[str] = Field(default_factory=list)


class CapabilitySpecModel(BaseModel):
    id: str
    version: str
    description: str
    risk: RiskLevel
    canRunLocally: bool = True
    requiresModel: bool = False
    inputSchema: dict[str, Any] = Field(default_factory=dict)
    outputSchema: dict[str, Any] = Field(default_factory=dict)
    verifierId: str = "artifact-integrity-verifier"
    unsupportedBoundaries: list[str] = Field(default_factory=list)
    # True when re-running the step after an unknown outcome cannot cause a
    # second, different real-world effect (reads, full-content local writes).
    replaySafe: bool = True


class PolicyDecision(BaseModel):
    kind: Literal["allow", "ask", "deny"]
    reason: str
    risk: RiskLevel
    toolCallHash: str
    actionSummary: str = ""


class MockModelAdapter:

    def available(self) -> bool:
        return True

    def capabilities(self) -> dict[str, Any]:
        return {"structuredOutput": True, "streaming": True, "provider": "mock-deterministic"}

    def estimate_cost(self, prompt_chars: int) -> float:
        return 0.0

    def plan_steps(self, contract: TaskContractModel) -> list[dict[str, Any]]:
        goal_low = contract.goal.lower()
        skill = contract.skillId or (
            "product-research"
            if ("商品" in goal_low or "product" in goal_low or "毛利" in goal_low or "报价" in goal_low)
            else "code-project-check"
            if ("检查" in goal_low or "构建" in goal_low or "project" in goal_low or "代码" in goal_low)
            else ""
        )
        params = contract.parameters or {}

        if " custom_steps" in params or isinstance(params.get("steps"), list):
            return list(params["steps"])

        if skill == "product-research":
            return [
                {
                    "stepKey": "analyze_product_data",
                    "tool": "data_analyze",
                    "risk": "read",
                    "arguments": {
                        "keyword": params.get("keyword") or contract.goal[:40],
                        "items": params.get("items") or [],
                    },
                },
                {
                    "stepKey": "write_research_report",
                    "tool": "create_report",
                    "risk": "local_write",
                    "arguments": {
                        "name": (contract.deliverables[0].name if contract.deliverables else "product-report.md"),
                        "reportKind": "product-research",
                    },
                },
            ]

        ws_root = (
            params.get("workspacePath")
            or (contract.allowedWorkspaceRoots[0] if contract.allowedWorkspaceRoots else "")
        )
        steps: list[dict[str, Any]] = [
            {
                "stepKey": "scan_workspace",
                "tool": "read_workspace",
                "risk": "read",
                "arguments": {"path": ws_root, "maxEntries": 60},
            }
        ]
        if params.get("command") or skill == "code-project-check":
            steps.append(
                {
                    "stepKey": "run_code_check",
                    "tool": "code_check",
                    "risk": params.get("commandRisk") or "read",
                    "arguments": {
                        "cwd": ws_root,
                        "command": params.get("command") or "project_self_check",
                        "simulateFail": bool(params.get("simulateFail", False)),
                    },
                }
            )
        if params.get("writeFile"):
            wf = params["writeFile"]
            steps.append(
                {
                    "stepKey": "write_workspace_file",
                    "tool": "write_workspace",
                    "risk": wf.get("risk") or "local_write",
                    "arguments": {
                        "path": wf.get("path", ""),
                        "content": wf.get("content", ""),
                    },
                }
            )
        if params.get("externalAction"):
            ea = params["externalAction"]
            steps.append(
                {
                    "stepKey": "run_external_action",
                    "tool": "browser_act",
                    "risk": ea.get("risk") or "external_write",
                    "arguments": {
                        "url": ea.get("url", "https://example.com"),
                        "action": ea.get("action", "submit_form"),
                    },
                }
            )
        steps.append(
            {
                "stepKey": "generate_delivery_report",
                "tool": "create_report",
                "risk": "local_write",
                "arguments": {
                    "name": (contract.deliverables[0].name if contract.deliverables else "diagnosis-report.md"),
                    "reportKind": skill or "general",
                },
            }
        )
        return steps


class PolicyEvaluator:

    def __init__(self, default_workspace: Path, immutable_dirs: list[Path]) -> None:
        self.default_workspace = Path(os.path.realpath(default_workspace))
        self.immutable_dirs = [Path(os.path.realpath(p)) for p in immutable_dirs]

    def _canonical_path(self, raw_path: str, base_root: Path) -> Path:
        p = Path(raw_path)
        if not p.is_absolute():
            p = base_root / p
        return Path(os.path.realpath(p))

    def _is_within(self, target: Path, root: Path) -> bool:
        try:
            target.relative_to(root)
            return True
        except ValueError:
            return False

    def _touches_immutable(self, target: Path) -> bool:
        for imm in self.immutable_dirs:
            if self._is_within(target, imm) or target == imm:
                return True
        if "immutable" in [part.lower() for part in target.parts]:
            return True
        return False

    def authorize(
        self,
        req: ToolRequestModel,
        contract: TaskContractModel,
        approved_hashes: set[str] | None = None,
    ) -> PolicyDecision:
        approved = approved_hashes or set()
        call_hash = req.compute_hash()
        allowed_roots = (
            [Path(os.path.realpath(r)) for r in contract.allowedWorkspaceRoots if r]
            if contract.allowedWorkspaceRoots
            else [self.default_workspace]
        )
        primary_root = allowed_roots[0]

        target_arg = req.arguments.get("path") or req.arguments.get("cwd")
        if isinstance(target_arg, str) and target_arg.strip():
            raw_str = target_arg.strip()
            candidate = Path(raw_str) if Path(raw_str).is_absolute() else (primary_root / raw_str)
            if candidate.is_symlink() and not candidate.exists():
                return PolicyDecision(
                    kind="deny",
                    reason="DANGLING_SYMLINK_DENIED: 拒绝访问悬空符号链接",
                    risk=req.risk,
                    toolCallHash=call_hash,
                )
            resolved = self._canonical_path(raw_str, primary_root)
            if req.tool in ("write_workspace", "code_check") and self._touches_immutable(resolved):
                return PolicyDecision(
                    kind="deny",
                    reason="IMMUTABLE_PROTECTED_VIOLATION: 严禁执行器修改只读参考基准或验收数据",
                    risk="high_impact",
                    toolCallHash=call_hash,
                )
            if not any(self._is_within(resolved, root) for root in allowed_roots):
                return PolicyDecision(
                    kind="deny",
                    reason=f"WORKSPACE_BOUNDARY_VIOLATION: 路径超出授权工作区范围 ({raw_str})",
                    risk=req.risk,
                    toolCallHash=call_hash,
                )

        cmd_str = str(req.arguments.get("command") or "").strip()
        cmd_ast: dict[str, Any] | None = None
        if cmd_str and cmd_str != "project_self_check":
            cmd_ast = analyze_shell_ast(cmd_str, allowed_roots=allowed_roots, immutable_dirs=self.immutable_dirs)
            if not cmd_ast.get("ok"):
                return PolicyDecision(
                    kind="deny",
                    reason=str(cmd_ast.get("reason") or f"DANGEROUS_COMMAND_DENIED: {cmd_str}"),
                    risk="high_impact",
                    toolCallHash=call_hash,
                )

        effective_risk: RiskLevel = req.risk
        if req.tool == "write_workspace" and effective_risk == "read":
            effective_risk = "local_write"
        elif req.tool == "browser_act" and effective_risk in ("read", "local_write"):
            effective_risk = "external_write"
        elif req.tool == "code_check" and cmd_str and cmd_str != "project_self_check":
            if cmd_ast and not cmd_ast.get("readonly"):
                effective_risk = "high_impact"

        if effective_risk in contract.needsApprovalFor and call_hash not in approved:
            summary = f"[{req.tool}] 风险级别={effective_risk} 参数={json.dumps(redact_secrets(req.arguments), ensure_ascii=False)[:180]}"
            return PolicyDecision(
                kind="ask",
                reason="NEEDS_USER_APPROVAL",
                risk=effective_risk,
                toolCallHash=call_hash,
                actionSummary=summary,
            )

        return PolicyDecision(
            kind="allow",
            reason="POLICY_ALLOWED",
            risk=effective_risk,
            toolCallHash=call_hash,
            actionSummary=f"允许执行 {req.tool}",
        )


def build_default_capabilities() -> list[CapabilitySpecModel]:
    return [
        CapabilitySpecModel(
            id="read_workspace",
            version="1.0.0",
            description="在授权工作区内只读列举目录与读取文件内容",
            risk="read",
            canRunLocally=True,
            requiresModel=False,
            inputSchema={"type": "object", "properties": {"path": {"type": "string"}}},
            outputSchema={"type": "object", "properties": {"files": {"type": "array"}}},
            verifierId="artifact-integrity-verifier",
            unsupportedBoundaries=["不支持读取授权工作区以外的系统文件或密钥目录"],
        ),
        CapabilitySpecModel(
            id="write_workspace",
            version="1.0.0",
            description="在授权工作区内写入或更新文件（禁止写入 immutable 验收区）",
            risk="local_write",
            canRunLocally=True,
            requiresModel=False,
            inputSchema={"type": "object", "required": ["path", "content"]},
            outputSchema={"type": "object", "properties": {"bytesWritten": {"type": "integer"}}},
            verifierId="artifact-integrity-verifier",
            unsupportedBoundaries=["严禁改写 immutable 参考图与验收脚本"],
        ),
        CapabilitySpecModel(
            id="browser_read",
            version="1.0.0",
            description="只读抓取公开或已授权网页摘要（不绕过登录墙或验证码）",
            risk="read",
            canRunLocally=True,
            requiresModel=False,
            inputSchema={"type": "object", "required": ["url"]},
            outputSchema={"type": "object", "properties": {"status": {"type": "integer"}}},
            verifierId="artifact-integrity-verifier",
            unsupportedBoundaries=["不绕过 CAPTCHA、付费墙或未授权私有站点"],
        ),
        CapabilitySpecModel(
            id="browser_act",
            version="1.0.0",
            description="在已授权网页执行提交或变更动作（强制执行前人工审批与幂等键检查）",
            risk="external_write",
            canRunLocally=True,
            requiresModel=False,
            inputSchema={"type": "object", "required": ["url", "action"]},
            outputSchema={"type": "object", "properties": {"executed": {"type": "boolean"}}},
            verifierId="artifact-integrity-verifier",
            replaySafe=False,
            unsupportedBoundaries=["未经用户针对当前 tool_call_hash 明确批准，绝不执行对外提交"],
        ),
        CapabilitySpecModel(
            id="code_check",
            version="1.0.0",
            description="对授权项目执行构建/测试诊断并捕获真实退出码与日志",
            risk="read",
            canRunLocally=True,
            requiresModel=False,
            inputSchema={"type": "object", "properties": {"cwd": {"type": "string"}, "command": {"type": "string"}}},
            outputSchema={"type": "object", "properties": {"exitCode": {"type": "integer"}}},
            verifierId="build-test-verify",
            unsupportedBoundaries=["不在未审批情况下执行具有外部副作用的任意 Shell 脚本"],
        ),
        CapabilitySpecModel(
            id="create_report",
            version="1.0.0",
            description="从结构化执行证据生成带 SHA-256 哈希的可下载 Markdown/JSON 报告产物",
            risk="local_write",
            canRunLocally=True,
            requiresModel=False,
            inputSchema={"type": "object", "required": ["name"]},
            outputSchema={"type": "object", "properties": {"artifactId": {"type": "string"}, "sha256": {"type": "string"}}},
            verifierId="artifact-integrity-verifier",
            unsupportedBoundaries=[],
        ),
        CapabilitySpecModel(
            id="data_analyze",
            version="1.0.0",
            description="商品研究与确定性成本/毛利/缺失率计算（不编造未知销量）",
            risk="read",
            canRunLocally=True,
            requiresModel=False,
            inputSchema={"type": "object", "required": ["keyword", "items"]},
            outputSchema={"type": "object", "properties": {"sampleCount": {"type": "integer"}, "missingRate": {"type": "number"}}},
            verifierId="product-research-verify",
            unsupportedBoundaries=["数据源缺失的字段一律标记为未知，绝不把模型猜测当作实测销量"],
        ),
    ]


class BotOSEngine:

    def __init__(
        self,
        db: Database,
        workspace_root: Path,
        artifacts_root: Path | None = None,
        immutable_dirs: list[Path] | None = None,
    ) -> None:
        self.db = db
        self.workspace_root = Path(os.path.realpath(workspace_root))
        self.workspace_root.mkdir(parents=True, exist_ok=True)
        self.artifacts_root = Path(
            os.path.realpath(artifacts_root or (self.db.db_path.parent / "artifacts"))
        )
        self.artifacts_root.mkdir(parents=True, exist_ok=True)
        default_immutable = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "immutable"
        default_immutable.mkdir(parents=True, exist_ok=True)
        self.immutable_dirs = [
            Path(os.path.realpath(p))
            for p in (immutable_dirs if immutable_dirs is not None else [default_immutable])
        ]
        self.baseline_hashes: dict[str, str] = {}
        self._snapshot_immutable_hashes()
        self.policy = PolicyEvaluator(self.workspace_root, self.immutable_dirs)
        self.model = MockModelAdapter()
        # Optional per-Bot hooks installed by bot_runtime.BotRuntime. When unset,
        # behaviour is unchanged: every task uses self.model and all capabilities.
        self.grant_resolver: Any = None  # (bot_id) -> set[str] | None
        self.model_resolver: Any = None  # (bot_id) -> adapter with available()/plan_steps()
        self.capabilities = {c.id: c for c in build_default_capabilities()}
        self._init_bot_os_tables()
        self._seed_defaults()
        self.recover_interrupted_tasks()

    def _snapshot_immutable_hashes(self) -> None:
        self.baseline_hashes.clear()
        for d in self.immutable_dirs:
            if d.exists():
                for fp in sorted(d.rglob("*")):
                    if fp.is_file():
                        self.baseline_hashes[str(fp)] = sha256_file(fp)

    def _init_bot_os_tables(self) -> None:
        with self.db.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS bots (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    avatar_id TEXT,
                    model_profile_id TEXT,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS step_intents (
                    task_id TEXT NOT NULL,
                    step_key TEXT NOT NULL,
                    tool TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    status TEXT NOT NULL,
                    started_at TEXT NOT NULL,
                    finished_at TEXT,
                    PRIMARY KEY (task_id, step_key)
                );

                CREATE TABLE IF NOT EXISTS pairing_codes (
                    code TEXT PRIMARY KEY,
                    expires_at REAL NOT NULL,
                    used INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS paired_devices (
                    token TEXT PRIMARY KEY,
                    device_name TEXT NOT NULL,
                    paired_at TEXT NOT NULL,
                    revoked INTEGER NOT NULL DEFAULT 0,
                    scopes_json TEXT NOT NULL DEFAULT '["tasks:read","tasks:write","approvals:decide"]'
                );

                CREATE TABLE IF NOT EXISTS tasks (
                    id TEXT PRIMARY KEY,
                    bot_id TEXT NOT NULL,
                    request_text TEXT NOT NULL,
                    contract_json TEXT NOT NULL,
                    status TEXT NOT NULL,
                    checkpoint_json TEXT,
                    attempt INTEGER NOT NULL DEFAULT 0,
                    idempotency_key TEXT UNIQUE,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY(bot_id) REFERENCES bots(id)
                );

                CREATE TABLE IF NOT EXISTS task_steps (
                    id TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL,
                    step_key TEXT NOT NULL,
                    status TEXT NOT NULL,
                    inputs_hash TEXT,
                    output_json TEXT,
                    attempt INTEGER NOT NULL DEFAULT 0,
                    started_at TEXT,
                    ended_at TEXT,
                    FOREIGN KEY(task_id) REFERENCES tasks(id)
                );

                CREATE TABLE IF NOT EXISTS task_events (
                    id TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL,
                    sequence INTEGER NOT NULL,
                    type TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    UNIQUE(task_id, sequence)
                );

                CREATE TABLE IF NOT EXISTS approvals (
                    id TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL,
                    tool_call_hash TEXT NOT NULL,
                    action_summary TEXT NOT NULL,
                    tool_name TEXT NOT NULL DEFAULT '',
                    risk TEXT NOT NULL DEFAULT 'external_write',
                    arguments_json TEXT NOT NULL DEFAULT '{}',
                    status TEXT NOT NULL,
                    expires_at TEXT,
                    decided_at TEXT
                );

                CREATE TABLE IF NOT EXISTS artifacts (
                    id TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL,
                    relative_path TEXT NOT NULL,
                    sha256 TEXT NOT NULL,
                    mime TEXT NOT NULL,
                    bytes INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS verifications (
                    id TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL,
                    verifier_id TEXT NOT NULL,
                    verifier_version TEXT NOT NULL,
                    status TEXT NOT NULL,
                    evidence_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS capabilities (
                    id TEXT PRIMARY KEY,
                    version TEXT NOT NULL,
                    status TEXT NOT NULL,
                    input_schema_json TEXT NOT NULL,
                    output_schema_json TEXT NOT NULL,
                    verifier_id TEXT,
                    permissions_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS executed_idempotency (
                    idempotency_key TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL,
                    step_key TEXT NOT NULL,
                    result_json TEXT NOT NULL,
                    executed_at TEXT NOT NULL
                );
                """
            )

    def _seed_defaults(self) -> None:
        now = utc_iso()
        with self.db.connect() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO bots(id, name, avatar_id, model_profile_id, created_at) VALUES(?, ?, ?, ?, ?)",
                ("zone-chief", "Zbot", "soot", "mock-or-byok", now),
            )
            for cap in self.capabilities.values():
                conn.execute(
                    """
                    INSERT INTO capabilities(id, version, status, input_schema_json, output_schema_json, verifier_id, permissions_json)
                    VALUES(?, ?, 'verified', ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        version=excluded.version,
                        input_schema_json=excluded.input_schema_json,
                        output_schema_json=excluded.output_schema_json,
                        verifier_id=excluded.verifier_id,
                        permissions_json=excluded.permissions_json
                    """,
                    (
                        cap.id,
                        cap.version,
                        json.dumps(cap.inputSchema, ensure_ascii=False),
                        json.dumps(cap.outputSchema, ensure_ascii=False),
                        cap.verifierId,
                        json.dumps({"risk": cap.risk, "canRunLocally": cap.canRunLocally}, ensure_ascii=False),
                    ),
                )

    def issue_pairing_code(self, ttl_sec: int = 300) -> str:
        code = f"ZBOT-{secrets.token_hex(3).upper()}"
        with self.db.connect() as conn:
            conn.execute(
                "INSERT INTO pairing_codes(code, expires_at, used) VALUES(?, ?, 0)",
                (code, time.time() + ttl_sec),
            )
        return code

    def pair_device(self, pairing_code: str, device_name: str = "Mobile Client") -> dict[str, Any]:
        clean = (pairing_code or "").strip()
        # The legacy static code is public (it ships in client source), so it is
        # accepted only when the host operator explicitly opts in for local dev.
        dev_code_ok = clean == LEGACY_DEV_PAIRING_CODE and os.getenv("ZBOT_DEV_PAIRING") == "1"
        with self.db.connect() as conn:
            if not dev_code_ok:
                row = conn.execute(
                    "SELECT * FROM pairing_codes WHERE code = ? AND used = 0", (clean,)
                ).fetchone()
                if not row or float(row["expires_at"]) < time.time():
                    raise ValueError("INVALID_PAIRING_CODE: 配对码无效或已过期")
                conn.execute("UPDATE pairing_codes SET used = 1 WHERE code = ?", (clean,))
            token = f"zdev_{secrets.token_urlsafe(24)}"
            now = utc_iso()
            conn.execute(
                "INSERT INTO paired_devices(token, device_name, paired_at, revoked) VALUES(?, ?, ?, 0)",
                (token, device_name or "Zbot Mobile", now),
            )
        return {"deviceToken": token, "deviceName": device_name, "pairedAt": now}

    def revoke_device_token(self, token: str) -> bool:
        with self.db.connect() as conn:
            cur = conn.execute("UPDATE paired_devices SET revoked = 1 WHERE token = ?", (token,))
            return cur.rowcount > 0

    def verify_device_token(self, token: str) -> bool:
        if not token:
            return False
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT revoked FROM paired_devices WHERE token = ?", (token,)
            ).fetchone()
            return bool(row and int(row["revoked"]) == 0)

    def _append_event_tx(
        self, conn: sqlite3.Connection, task_id: str, event_type: str, payload: dict[str, Any]
    ) -> dict[str, Any]:
        row = conn.execute(
            "SELECT COALESCE(MAX(sequence), 0) AS max_seq FROM task_events WHERE task_id = ?",
            (task_id,),
        ).fetchone()
        next_seq = int(row["max_seq"]) + 1
        ev_id = f"tev_{uuid.uuid4().hex[:12]}"
        now = utc_iso()
        safe_payload = redact_secrets(payload)
        conn.execute(
            "INSERT INTO task_events(id, task_id, sequence, type, payload_json, created_at) VALUES(?, ?, ?, ?, ?, ?)",
            (ev_id, task_id, next_seq, event_type, json.dumps(safe_payload, ensure_ascii=False), now),
        )
        return {
            "id": ev_id,
            "taskId": task_id,
            "sequence": next_seq,
            "type": event_type,
            "payload": safe_payload,
            "createdAt": now,
        }

    def transition_status(
        self,
        task_id: str,
        new_status: TaskStatus,
        reason: str = "",
        checkpoint: dict[str, Any] | None = None,
        extra_payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        with self.db.connect() as conn:
            row = conn.execute("SELECT status, checkpoint_json FROM tasks WHERE id = ?", (task_id,)).fetchone()
            if not row:
                raise KeyError(f"Task not found: {task_id}")
            cur_status = row["status"]
            if cur_status == new_status and new_status != "running":
                return self.get_task(task_id)
            allowed = VALID_TRANSITIONS.get(cur_status, set())
            if new_status not in allowed:
                raise ValueError(
                    f"INVALID_STATE_TRANSITION: 不允许从 {cur_status} 转换到 {new_status}"
                )
            now = utc_iso()
            cp_json = (
                json.dumps(checkpoint, ensure_ascii=False)
                if checkpoint is not None
                else row["checkpoint_json"]
            )
            conn.execute(
                "UPDATE tasks SET status = ?, checkpoint_json = ?, updated_at = ? WHERE id = ?",
                (new_status, cp_json, now, task_id),
            )
            payload = {"from": cur_status, "to": new_status, "reason": reason}
            if extra_payload:
                payload.update(extra_payload)
            self._append_event_tx(conn, task_id, f"status.{new_status}", payload)
        return self.get_task(task_id)

    def recover_interrupted_tasks(self) -> list[str]:
        recovered_ids: list[str] = []
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT id, status, checkpoint_json FROM tasks WHERE status = 'running'"
            ).fetchall()
            for r in rows:
                tid = r["id"]
                now = utc_iso()
                conn.execute(
                    "UPDATE tasks SET status = 'recovering', attempt = attempt + 1, updated_at = ? WHERE id = ?",
                    (now, tid),
                )
                self._append_event_tx(
                    conn,
                    tid,
                    "status.recovering",
                    {
                        "from": "running",
                        "to": "recovering",
                        "reason": "HOST_RESTART_RECOVERY: 检测到上次运行中断，正在校验检查点并恢复",
                    },
                )
                recovered_ids.append(tid)
        return recovered_ids

    def sanitize_external_contract(self, contract: TaskContractModel) -> TaskContractModel:
        """Enforce host-side policy on a contract received from a remote device.

        Clients may tighten policy but never loosen it: the approval floor is
        always applied, and workspace roots must stay inside the host workspace.
        Raises ValueError for roots outside the host workspace.
        """
        needs = list(dict.fromkeys([*contract.needsApprovalFor, *APPROVAL_FLOOR]))
        roots: list[str] = []
        for raw in contract.allowedWorkspaceRoots:
            if not str(raw or "").strip():
                continue
            resolved = Path(os.path.realpath(raw))
            try:
                resolved.relative_to(self.workspace_root)
            except ValueError:
                raise ValueError(f"WORKSPACE_ROOT_OUTSIDE_HOST: {raw}")
            roots.append(str(resolved))
        return contract.model_copy(
            update={
                "needsApprovalFor": needs,
                "allowedWorkspaceRoots": roots or [str(self.workspace_root)],
            }
        )

    def create_task(self, contract: TaskContractModel) -> dict[str, Any]:
        if not contract.allowedWorkspaceRoots:
            contract.allowedWorkspaceRoots = [str(self.workspace_root)]
        idem = (contract.idempotencyKey or "").strip() or None
        with self.db.connect() as conn:
            if idem:
                existing = conn.execute(
                    "SELECT id FROM tasks WHERE idempotency_key = ?", (idem,)
                ).fetchone()
                if existing:
                    return self.get_task(existing["id"])
            conn.execute(
                "INSERT OR IGNORE INTO bots(id, name, avatar_id, model_profile_id, created_at) VALUES(?, ?, 'soot', 'mock-or-byok', ?)",
                (contract.botId, contract.botId, utc_iso()),
            )
            now = utc_iso()
            conn.execute(
                """
                INSERT INTO tasks(id, bot_id, request_text, contract_json, status, checkpoint_json, attempt, idempotency_key, created_at, updated_at)
                VALUES(?, ?, ?, ?, 'created', ?, 0, ?, ?, ?)
                """,
                (
                    contract.taskId,
                    contract.botId,
                    contract.goal,
                    contract.model_dump_json(),
                    json.dumps({"completedSteps": [], "stepOutputs": {}}, ensure_ascii=False),
                    idem,
                    now,
                    now,
                ),
            )
            self._append_event_tx(
                conn,
                contract.taskId,
                "task.created",
                {"goal": contract.goal, "botId": contract.botId, "skillId": contract.skillId},
            )
        if contract.autoExecute:
            self.run_task(contract.taskId)
        return self.get_task(contract.taskId)

    def get_task(self, task_id: str) -> dict[str, Any]:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
            if not row:
                raise KeyError(f"Task not found: {task_id}")
            steps = [
                {
                    "id": s["id"],
                    "stepKey": s["step_key"],
                    "status": s["status"],
                    "attempt": s["attempt"],
                    "output": json.loads(s["output_json"] or "{}"),
                    "startedAt": s["started_at"],
                    "endedAt": s["ended_at"],
                }
                for s in conn.execute(
                    "SELECT * FROM task_steps WHERE task_id = ? ORDER BY rowid ASC", (task_id,)
                ).fetchall()
            ]
            approvals = self.list_approvals(task_id, conn=conn)
            artifacts = self.list_artifacts(task_id, conn=conn)
            verifications = [
                {
                    "id": v["id"],
                    "verifierId": v["verifier_id"],
                    "verifierVersion": v["verifier_version"],
                    "status": v["status"],
                    "evidence": json.loads(v["evidence_json"] or "{}"),
                    "createdAt": v["created_at"],
                }
                for v in conn.execute(
                    "SELECT * FROM verifications WHERE task_id = ? ORDER BY rowid ASC", (task_id,)
                ).fetchall()
            ]
        return {
            "taskId": row["id"],
            "botId": row["bot_id"],
            "requestText": row["request_text"],
            "status": row["status"],
            "attempt": row["attempt"],
            "idempotencyKey": row["idempotency_key"],
            "contract": json.loads(row["contract_json"]),
            "checkpoint": json.loads(row["checkpoint_json"] or "{}"),
            "steps": steps,
            "approvals": approvals,
            "artifacts": artifacts,
            "verifications": verifications,
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    def list_events(self, task_id: str, after_sequence: int = 0) -> list[dict[str, Any]]:
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM task_events WHERE task_id = ? AND sequence > ? ORDER BY sequence ASC",
                (task_id, after_sequence),
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "taskId": r["task_id"],
                    "sequence": int(r["sequence"]),
                    "type": r["type"],
                    "payload": json.loads(r["payload_json"]),
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]

    def cancel_task(self, task_id: str, reason: str = "用户主动取消任务") -> dict[str, Any]:
        cur = self.get_task(task_id)
        if cur["status"] in ("completed", "cancelled"):
            return cur
        return self.transition_status(
            task_id,
            "cancelled",
            reason=reason,
            extra_payload={"irreversibleActionsOccurred": any(s["status"] == "completed" for s in cur["steps"])},
        )

    def list_approvals(
        self, task_id: str, conn: sqlite3.Connection | None = None
    ) -> list[dict[str, Any]]:
        def _query(c: sqlite3.Connection) -> list[dict[str, Any]]:
            rows = c.execute(
                "SELECT * FROM approvals WHERE task_id = ? ORDER BY rowid ASC", (task_id,)
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "taskId": r["task_id"],
                    "toolCallHash": r["tool_call_hash"],
                    "actionSummary": r["action_summary"],
                    "toolName": r["tool_name"],
                    "risk": r["risk"],
                    "arguments": json.loads(r["arguments_json"] or "{}"),
                    "status": r["status"],
                    "expiresAt": r["expires_at"],
                    "decidedAt": r["decided_at"],
                }
                for r in rows
            ]

        if conn is not None:
            return _query(conn)
        with self.db.connect() as c:
            return _query(c)

    def decide_approval(
        self,
        approval_id: str,
        decision: Literal["approve", "deny"],
        expected_hash: str | None = None,
    ) -> dict[str, Any]:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM approvals WHERE id = ?", (approval_id,)).fetchone()
            if not row:
                raise KeyError(f"Approval not found: {approval_id}")
            if row["status"] != "pending":
                raise ValueError(f"APPROVAL_ALREADY_DECIDED: 审批状态已为 {row['status']}")
            if expected_hash and expected_hash != row["tool_call_hash"]:
                raise ValueError("APPROVAL_HASH_MISMATCH: 工具请求参数已变更，原审批哈希不匹配，请重新审批")
            new_st = "approved" if decision == "approve" else "denied"
            now = utc_iso()
            conn.execute(
                "UPDATE approvals SET status = ?, decided_at = ? WHERE id = ?",
                (new_st, now, approval_id),
            )
            task_id = row["task_id"]
            self._append_event_tx(
                conn,
                task_id,
                f"approval.{new_st}",
                {
                    "approvalId": approval_id,
                    "toolCallHash": row["tool_call_hash"],
                    "tool": row["tool_name"],
                },
            )
        if decision == "deny":
            self.transition_status(task_id, "blocked", reason="用户拒绝了敏感工具操作审批")
            return self.get_task(task_id)
        self.transition_status(task_id, "running", reason="用户已批准敏感操作，继续执行")
        return self.run_task(task_id)

    def list_artifacts(
        self, task_id: str, conn: sqlite3.Connection | None = None
    ) -> list[dict[str, Any]]:
        def _query(c: sqlite3.Connection) -> list[dict[str, Any]]:
            rows = c.execute(
                "SELECT * FROM artifacts WHERE task_id = ? ORDER BY rowid ASC", (task_id,)
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "taskId": r["task_id"],
                    "relativePath": r["relative_path"],
                    "sha256": r["sha256"],
                    "mime": r["mime"],
                    "bytes": int(r["bytes"]),
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]

        if conn is not None:
            return _query(conn)
        with self.db.connect() as c:
            return _query(c)

    def get_artifact_file(self, artifact_id: str) -> tuple[dict[str, Any], Path]:
        with self.db.connect() as conn:
            row = conn.execute("SELECT * FROM artifacts WHERE id = ?", (artifact_id,)).fetchone()
            if not row:
                raise KeyError(f"Artifact not found: {artifact_id}")
            rec = dict(row)
        rel = rec["relative_path"]
        full = Path(os.path.realpath(self.artifacts_root / rel))
        try:
            full.relative_to(self.artifacts_root)
        except ValueError:
            raise ValueError("ARTIFACT_PATH_ESCAPE: 非法产物路径")
        if not full.exists() or not full.is_file():
            raise FileNotFoundError(f"Artifact file missing on disk: {rel}")
        return rec, full

    def run_task(self, task_id: str) -> dict[str, Any]:
        task = self.get_task(task_id)
        contract = TaskContractModel(**task["contract"])
        st = task["status"]

        if st in ("completed", "cancelled"):
            return task

        model = self.model
        if self.model_resolver is not None:
            model = self.model_resolver(contract.botId)
            if model is None or not model.available():
                if st == "created":
                    self.transition_status(task_id, "planned", reason="Awaiting model provider")
                if self.get_task(task_id)["status"] in ("planned", "queued", "recovering", "running"):
                    detail = getattr(model, "reason", "") if model is not None else ""
                    return self.transition_status(
                        task_id,
                        "blocked",
                        reason="PROVIDER_UNAVAILABLE: this Bot's model provider is not configured or not reachable"
                        + (f" ({detail})" if detail and detail != "PROVIDER_UNAVAILABLE" else ""),
                    )
                return self.get_task(task_id)

        if st == "created":
            try:
                plan_steps = model.plan_steps(contract)
            except Exception as exc:  # provider/network/plan validation failure is not a crash
                self.transition_status(task_id, "planned", reason="Planning attempted")
                return self.transition_status(
                    task_id, "blocked", reason=f"PLANNING_FAILED: {type(exc).__name__}: {exc}"[:400]
                )
            checkpoint = task["checkpoint"] or {}
            checkpoint["plan"] = plan_steps
            checkpoint.setdefault("completedSteps", [])
            checkpoint.setdefault("stepOutputs", {})
            self.transition_status(task_id, "planned", reason="已生成任务执行计划", checkpoint=checkpoint)
            self.transition_status(task_id, "queued", reason="任务已进入持久化队列")
            self.transition_status(task_id, "running", reason="Worker 开始执行任务")
        elif st == "planned":
            self.transition_status(task_id, "queued", reason="任务进入队列")
            self.transition_status(task_id, "running", reason="Worker 开始执行任务")
        elif st in ("queued", "recovering"):
            self.transition_status(task_id, "running", reason="从检查点恢复执行")
        elif st != "running":
            return self.get_task(task_id)

        task = self.get_task(task_id)
        checkpoint = task["checkpoint"] or {}
        plan_steps: list[dict[str, Any]] = checkpoint.get("plan") or model.plan_steps(contract)
        grants = self.grant_resolver(contract.botId) if self.grant_resolver is not None else None
        completed_keys: list[str] = list(checkpoint.get("completedSteps") or [])
        step_outputs: dict[str, Any] = dict(checkpoint.get("stepOutputs") or {})

        approved_hashes = {
            a["toolCallHash"]
            for a in task["approvals"]
            if a["status"] == "approved"
        }

        if len(plan_steps) > contract.maxSteps:
            return self.transition_status(
                task_id,
                "blocked",
                reason=f"BUDGET_EXCEEDED: 计划步数 ({len(plan_steps)}) 超过契约上限 ({contract.maxSteps})",
            )

        for step_spec in plan_steps:
            cur_st = self.get_task(task_id)["status"]
            if cur_st == "cancelled":
                return self.get_task(task_id)

            step_key = str(step_spec.get("stepKey") or f"step_{len(completed_keys) + 1}")
            if step_key in completed_keys:
                continue

            tool_name = str(step_spec.get("tool") or "")
            if tool_name not in self.capabilities:
                return self.transition_status(
                    task_id,
                    "blocked",
                    reason=f"CAPABILITY_UNSUPPORTED: 未注册或不支持的能力 '{tool_name}'",
                )
            if grants is not None and tool_name not in grants:
                return self.transition_status(
                    task_id,
                    "blocked",
                    reason=f"BOT_GRANT_DENIED: Bot '{contract.botId}' is not granted '{tool_name}'",
                    extra_payload={"stepKey": step_key, "tool": tool_name},
                )

            req = ToolRequestModel(
                taskId=task_id,
                stepId=step_key,
                tool=tool_name,
                arguments=dict(step_spec.get("arguments") or {}),
                risk=step_spec.get("risk") or self.capabilities[tool_name].risk,
                idempotencyKey=str(
                    step_spec.get("idempotencyKey") or f"{task_id}:{step_key}:{tool_name}"
                ),
            )

            decision = self.policy.authorize(req, contract, approved_hashes=approved_hashes)
            if decision.kind == "deny":
                return self.transition_status(
                    task_id,
                    "blocked",
                    reason=decision.reason,
                    extra_payload={"stepKey": step_key, "tool": tool_name},
                )
            if decision.kind == "ask":
                app_id = f"apr_{uuid.uuid4().hex[:12]}"
                with self.db.connect() as conn:
                    conn.execute(
                        """
                        INSERT INTO approvals(id, task_id, tool_call_hash, action_summary, tool_name, risk, arguments_json, status, expires_at)
                        VALUES(?, ?, ?, ?, ?, ?, ?, 'pending', ?)
                        """,
                        (
                            app_id,
                            task_id,
                            decision.toolCallHash,
                            decision.actionSummary,
                            tool_name,
                            decision.risk,
                            json.dumps(redact_secrets(req.arguments), ensure_ascii=False),
                            utc_iso(),
                        ),
                    )
                return self.transition_status(
                    task_id,
                    "waiting_approval",
                    reason=decision.reason,
                    checkpoint=checkpoint,
                    extra_payload={
                        "approvalId": app_id,
                        "toolCallHash": decision.toolCallHash,
                        "actionSummary": decision.actionSummary,
                    },
                )

            # Write-ahead intent: an intent still 'started' at this point means a
            # previous worker died after (possibly) acting but before checkpointing.
            with self.db.connect() as conn:
                prior = conn.execute(
                    "SELECT status FROM step_intents WHERE task_id = ? AND step_key = ?", (task_id, step_key)
                ).fetchone()
            if prior is not None and prior["status"] == "started":
                if not self._replay_safe(req):
                    return self.transition_status(
                        task_id,
                        "blocked",
                        reason=f"IN_DOUBT_SIDE_EFFECT: step '{step_key}' ({tool_name}) may already have taken effect; reconcile before continuing",
                        checkpoint=checkpoint,
                        extra_payload={"stepKey": step_key, "tool": tool_name, "idempotencyKey": req.idempotencyKey},
                    )
                with self.db.connect() as conn:
                    self._append_event_tx(conn, task_id, "step.replayed", {"stepKey": step_key, "tool": tool_name})
            with self.db.connect() as conn:
                conn.execute(
                    """
                    INSERT INTO step_intents(task_id, step_key, tool, idempotency_key, status, started_at)
                    VALUES(?, ?, ?, ?, 'started', ?)
                    ON CONFLICT(task_id, step_key) DO UPDATE SET status = 'started', started_at = excluded.started_at, finished_at = NULL
                    """,
                    (task_id, step_key, tool_name, req.idempotencyKey, utc_iso()),
                )

            max_attempts = 1 + int(contract.maxRetriesPerStep)
            last_result: dict[str, Any] = {"ok": False, "error": "not_run"}
            for attempt_idx in range(1, max_attempts + 1):
                last_result = self._execute_tool_step(
                    task_id=task_id,
                    contract=contract,
                    req=req,
                    prior_outputs=step_outputs,
                    attempt=attempt_idx,
                )
                if last_result.get("ok"):
                    break
                if not last_result.get("retryable", False):
                    break

            completed_keys.append(step_key)
            step_outputs[step_key] = last_result
            checkpoint["plan"] = plan_steps
            checkpoint["completedSteps"] = completed_keys
            checkpoint["stepOutputs"] = step_outputs

            with self.db.connect() as conn:
                conn.execute(
                    "UPDATE tasks SET checkpoint_json = ?, updated_at = ? WHERE id = ?",
                    (json.dumps(checkpoint, ensure_ascii=False), utc_iso(), task_id),
                )
                conn.execute(
                    "UPDATE step_intents SET status = 'done', finished_at = ? WHERE task_id = ? AND step_key = ?",
                    (utc_iso(), task_id, step_key),
                )
                self._append_event_tx(
                    conn,
                    task_id,
                    "step.completed" if last_result.get("ok") else "step.failed",
                    {
                        "stepKey": step_key,
                        "tool": tool_name,
                        "ok": bool(last_result.get("ok")),
                        "summary": last_result.get("summary", ""),
                    },
                )

            if not last_result.get("ok") and last_result.get("fatal", False):
                return self.transition_status(
                    task_id,
                    "failed",
                    reason=last_result.get("error") or f"Step {step_key} execution failed",
                    checkpoint=checkpoint,
                )

        self.transition_status(task_id, "verifying", reason="进入独立只读验收阶段", checkpoint=checkpoint)
        checks = self.run_independent_verification(task_id, contract, step_outputs)
        all_passed = all(c.passed for c in checks)

        if all_passed:
            return self.transition_status(
                task_id,
                "completed",
                reason="全部独立验收器通过",
                checkpoint=checkpoint,
                extra_payload={"verifications": [c.model_dump() for c in checks]},
            )

        failed_reasons = "; ".join(
            f"[{c.verifierId}] {','.join(c.reasons)}" for c in checks if not c.passed
        )
        has_any_artifact = len(self.list_artifacts(task_id)) > 0
        final_state: TaskStatus = "failed" if "EXIT_CODE_NONZERO" in failed_reasons or "IMMUTABLE_TAMPERED" in failed_reasons else ("partial" if has_any_artifact else "failed")
        return self.transition_status(
            task_id,
            final_state,
            reason=f"VERIFICATION_FAILED: {failed_reasons}",
            checkpoint=checkpoint,
            extra_payload={"verifications": [c.model_dump() for c in checks]},
        )

    def _replay_safe(self, req: ToolRequestModel) -> bool:
        if req.tool == "code_check":
            cmd = str(req.arguments.get("command") or "project_self_check").strip()
            return cmd == "project_self_check" or bool(analyze_shell_ast(cmd).get("readonly"))
        cap = self.capabilities.get(req.tool)
        return bool(cap and cap.replaySafe)

    def resolve_in_doubt(
        self, task_id: str, step_key: str, outcome: Literal["already_done", "retry"], note: str = ""
    ) -> dict[str, Any]:
        """Reconcile a step whose real-world outcome is unknown after a crash.

        already_done: record the step as completed without executing it again.
        retry: explicitly accept the risk of a duplicate effect and run it again.
        """
        task = self.get_task(task_id)
        if task["status"] != "blocked":
            raise ValueError(f"TASK_NOT_BLOCKED: {task['status']}")
        if outcome not in ("already_done", "retry"):
            raise ValueError("INVALID_OUTCOME")
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT status FROM step_intents WHERE task_id = ? AND step_key = ?", (task_id, step_key)
            ).fetchone()
            if row is None or row["status"] != "started":
                raise ValueError("NO_IN_DOUBT_STEP")
            checkpoint = task["checkpoint"] or {}
            if outcome == "already_done":
                checkpoint.setdefault("completedSteps", []).append(step_key)
                checkpoint.setdefault("stepOutputs", {})[step_key] = {
                    "ok": True, "reconciled": "confirmed_already_done", "note": note,
                    "summary": "Outcome confirmed after crash; not re-executed",
                }
                new_status = "done"
            else:
                new_status = "abandoned"
            conn.execute(
                "UPDATE step_intents SET status = ?, finished_at = ? WHERE task_id = ? AND step_key = ?",
                (new_status, utc_iso(), task_id, step_key),
            )
            conn.execute(
                "UPDATE tasks SET checkpoint_json = ?, updated_at = ? WHERE id = ?",
                (json.dumps(checkpoint, ensure_ascii=False), utc_iso(), task_id),
            )
            self._append_event_tx(conn, task_id, "step.reconciled", {"stepKey": step_key, "outcome": outcome, "note": note})
        self.transition_status(task_id, "running", reason=f"Reconciled in-doubt step: {outcome}")
        return self.run_task(task_id)

    def _execute_tool_step(
        self,
        task_id: str,
        contract: TaskContractModel,
        req: ToolRequestModel,
        prior_outputs: dict[str, Any],
        attempt: int = 1,
    ) -> dict[str, Any]:
        step_row_id = f"stp_{uuid.uuid4().hex[:12]}"
        started_at = utc_iso()

        if req.risk in ("external_write", "high_impact") and req.idempotencyKey:
            with self.db.connect() as conn:
                hit = conn.execute(
                    "SELECT result_json FROM executed_idempotency WHERE idempotency_key = ?",
                    (req.idempotencyKey,),
                ).fetchone()
                if hit:
                    cached = json.loads(hit["result_json"])
                    cached["idempotentReplay"] = True
                    return cached

        allowed_roots = [
            Path(os.path.realpath(r)) for r in (contract.allowedWorkspaceRoots or [str(self.workspace_root)])
        ]
        primary_root = allowed_roots[0]
        result: dict[str, Any]

        try:
            if req.tool == "read_workspace":
                raw_p = str(req.arguments.get("path") or primary_root)
                target = Path(os.path.realpath(raw_p if Path(raw_p).is_absolute() else (primary_root / raw_p)))
                files: list[str] = []
                pkg_mgr = "unknown"
                if target.is_dir():
                    for fp in sorted(target.rglob("*")):
                        if any(part.startswith(".") or part in ("node_modules", "__pycache__", "build") for part in fp.parts):
                            continue
                        if fp.is_file():
                            files.append(str(fp.relative_to(target)).replace("\\", "/"))
                        if len(files) >= int(req.arguments.get("maxEntries") or 80):
                            break
                    if (target / "pnpm-lock.yaml").exists():
                        pkg_mgr = "pnpm"
                    elif (target / "package-lock.json").exists() or (target / "package.json").exists():
                        pkg_mgr = "npm"
                    elif (target / "pyproject.toml").exists() or (target / "requirements.txt").exists():
                        pkg_mgr = "pip/pytest"
                elif target.is_file():
                    files = [target.name]
                else:
                    return {"ok": False, "error": f"FILE_NOT_FOUND: {raw_p}", "fatal": True}
                result = {
                    "ok": True,
                    "filesScanned": len(files),
                    "sampleFiles": files[:20],
                    "packageManager": pkg_mgr,
                    "summary": f"已扫描工作区 {len(files)} 个文件（识别栈：{pkg_mgr}）",
                }

            elif req.tool == "write_workspace":
                raw_p = str(req.arguments.get("path") or "")
                content = str(req.arguments.get("content") or "")
                target = Path(os.path.realpath(raw_p if Path(raw_p).is_absolute() else (primary_root / raw_p)))
                target.parent.mkdir(parents=True, exist_ok=True)
                data = content.encode("utf-8")
                target.write_bytes(data)
                result = {
                    "ok": True,
                    "path": str(target.relative_to(primary_root)).replace("\\", "/"),
                    "bytesWritten": len(data),
                    "sha256": sha256_bytes(data),
                    "summary": f"已写入工作区文件 ({len(data)} bytes)",
                }

            elif req.tool == "code_check":
                if req.arguments.get("simulateTransientFailOnce") and attempt == 1:
                    result = {
                        "ok": False,
                        "exitCode": 1,
                        "error": "TRANSIENT_TOOL_TIMEOUT",
                        "retryable": True,
                        "summary": "首次执行超时，准备重试",
                    }
                elif req.arguments.get("simulateFail"):
                    result = {
                        "ok": False,
                        "exitCode": 1,
                        "stdout": "",
                        "stderr": "BuildError: Compilation failed with exit code 1",
                        "error": "CODE_CHECK_EXIT_1",
                        "fatal": False,
                        "summary": "构建/测试返回非零退出码 (exitCode=1)",
                    }
                else:
                    cmd = str(req.arguments.get("command") or "project_self_check")
                    # Resolve exactly as PolicyEvaluator did: relative to the workspace
                    # root, never the server process's working directory.
                    raw_cwd = str(req.arguments.get("cwd") or "").strip()
                    cwd = Path(os.path.realpath(
                        raw_cwd if raw_cwd and Path(raw_cwd).is_absolute() else (primary_root / (raw_cwd or "."))
                    ))
                    if not any(cwd == r or str(cwd).startswith(str(r) + os.sep) for r in allowed_roots):
                        return {"ok": False, "error": "CWD_OUTSIDE_WORKSPACE", "fatal": True,
                                "summary": "Working directory resolved outside the authorized workspace"}
                    if cmd == "project_self_check":
                        has_files = cwd.exists() and any(cwd.iterdir())
                        exit_code = 0 if has_files else 1
                        result = {
                            "ok": exit_code == 0,
                            "exitCode": exit_code,
                            "stdout": f"Checked workspace {cwd.name}: structure OK",
                            "stderr": "" if exit_code == 0 else "Empty or missing project directory",
                            "summary": f"项目只读诊断完成 (exitCode={exit_code})",
                        }
                    else:
                        rc, out, err, timed_out = run_command_with_tree_kill(cmd, cwd, timeout=CODE_CHECK_TIMEOUT_SEC)
                        result = {
                            "ok": rc == 0 and not timed_out,
                            "exitCode": int(rc),
                            "stdout": out[:2000],
                            "stderr": err[:2000],
                            "timedOut": timed_out,
                            "summary": (f"Command timed out after {CODE_CHECK_TIMEOUT_SEC}s" if timed_out
                                        else f"命令执行完毕 (exitCode={rc})"),
                        }

            elif req.tool == "data_analyze":
                keyword = str(req.arguments.get("keyword") or "商品研究")
                raw_items = req.arguments.get("items")
                items = raw_items if isinstance(raw_items, list) else []
                seen_ids: set[str] = set()
                deduped: list[dict[str, Any]] = []
                missing_fields = 0
                total_fields = 0
                computed_rows: list[dict[str, Any]] = []

                for idx, it in enumerate(items):
                    if not isinstance(it, dict):
                        continue
                    pid = str(it.get("id") or it.get("url") or f"item_{idx + 1}").strip()
                    if pid in seen_ids:
                        continue
                    seen_ids.add(pid)
                    deduped.append(it)

                    price = it.get("price")
                    cost = it.get("unitCost", it.get("cost"))
                    shipping = float(it.get("shipping") or 0.0)
                    fee_rate = float(it.get("feeRate") or 0.0)
                    sales = it.get("monthlySales")
                    source_url = str(it.get("source") or it.get("url") or "未知")

                    for fval in (price, cost, sales, it.get("source") or it.get("url")):
                        total_fields += 1
                        if fval is None or fval == "":
                            missing_fields += 1

                    if isinstance(price, (int, float)) and isinstance(cost, (int, float)) and float(price) > 0:
                        p_f = float(price)
                        c_f = float(cost)
                        unit_margin = round(p_f - c_f - shipping - (p_f * fee_rate), 2)
                        margin_rate = round(unit_margin / p_f, 4)
                    else:
                        unit_margin = None
                        margin_rate = None

                    computed_rows.append(
                        {
                            "productId": pid,
                            "title": str(it.get("title") or pid),
                            "source": source_url,
                            "observedAt": str(it.get("observedAt") or utc_iso()[:10]),
                            "price": price if price is not None else "未知",
                            "unitCost": cost if cost is not None else "未知",
                            "shipping": shipping,
                            "feeRate": fee_rate,
                            "unitMargin": unit_margin if unit_margin is not None else "未知",
                            "marginRate": margin_rate if margin_rate is not None else "未知",
                            "monthlySales": sales if sales is not None else "未知",
                        }
                    )

                missing_rate = round(missing_fields / max(1, total_fields), 4) if total_fields else 1.0
                result = {
                    "ok": len(computed_rows) > 0,
                    "keyword": keyword,
                    "sampleCount": len(computed_rows),
                    "duplicatesRemoved": len(items) - len(deduped),
                    "missingRate": missing_rate,
                    "rows": computed_rows,
                    "summary": f"已去重分析 {len(computed_rows)} 款商品样本（缺失率 {missing_rate * 100:.1f}%）",
                }
                if not computed_rows:
                    result["error"] = "NO_VALID_PRODUCT_SAMPLES: 缺少可分析的商品样本数据"

            elif req.tool == "browser_act":
                result = {
                    "ok": True,
                    "executed": True,
                    "url": str(req.arguments.get("url") or ""),
                    "action": str(req.arguments.get("action") or ""),
                    "summary": f"已执行授权网页操作：{req.arguments.get('action')}",
                }

            elif req.tool == "create_report":
                name = Path(str(req.arguments.get("name") or "report.md")).name
                task_art_dir = self.artifacts_root / task_id
                task_art_dir.mkdir(parents=True, exist_ok=True)
                report_path = task_art_dir / name

                scan_out = prior_outputs.get("scan_workspace") or {}
                check_out = prior_outputs.get("run_code_check") or {}
                prod_out = prior_outputs.get("analyze_product_data") or {}

                lines = [
                    f"# Bot OS 任务交付与验证报告",
                    f"",
                    f"- **Task ID**: `{task_id}`",
                    f"- **Goal**: {contract.goal}",
                    f"- **Generated At**: `{utc_iso()}`",
                    f"",
                ]
                if scan_out:
                    lines.extend(
                        [
                            "## 1. 工作区扫描证据",
                            f"- 识别包管理器/技术栈：`{scan_out.get('packageManager', 'unknown')}`",
                            f"- 扫描文件数：`{scan_out.get('filesScanned', 0)}`",
                            f"- 样本文件：`{', '.join(scan_out.get('sampleFiles', [])[:10])}`",
                            "",
                        ]
                    )
                if check_out:
                    lines.extend(
                        [
                            "## 2. 构建与代码检查结果",
                            f"- 退出码 (`exitCode`)：`{check_out.get('exitCode')}`",
                            f"- 检查状态：`{'PASS' if check_out.get('exitCode') == 0 else 'FAIL'}`",
                            f"- 输出摘要：`{check_out.get('stdout') or check_out.get('stderr') or ''}`",
                            "",
                        ]
                    )
                if prod_out:
                    lines.extend(
                        [
                            "## 3. 商品研究与确定性毛利核算",
                            f"- 关键词：`{prod_out.get('keyword')}`",
                            f"- 去重后样本量：`{prod_out.get('sampleCount', 0)}`（剔除重复 `{prod_out.get('duplicatesRemoved', 0)}` 条）",
                            f"- 字段缺失率：`{prod_out.get('missingRate', 0)}`",
                            "",
                            "| 商品 ID | 来源 | 售价 | 成本 | 单件毛利 | 毛利率 | 月销量 |",
                            "|---|---|---:|---:|---:|---:|---|",
                        ]
                    )
                    for r in prod_out.get("rows") or []:
                        lines.append(
                            f"| {r['productId']} | {r['source']} | {r['price']} | {r['unitCost']} | {r['unitMargin']} | {r['marginRate']} | {r['monthlySales']} |"
                        )
                    lines.append("")

                content_bytes = "\n".join(lines).encode("utf-8")
                report_path.write_bytes(content_bytes)
                digest = sha256_bytes(content_bytes)
                rel_path = f"{task_id}/{name}"
                art_id = f"art_{uuid.uuid4().hex[:12]}"
                with self.db.connect() as conn:
                    conn.execute(
                        """
                        INSERT INTO artifacts(id, task_id, relative_path, sha256, mime, bytes, created_at)
                        VALUES(?, ?, ?, ?, 'text/markdown', ?, ?)
                        """,
                        (art_id, task_id, rel_path, digest, len(content_bytes), utc_iso()),
                    )
                result = {
                    "ok": True,
                    "artifactId": art_id,
                    "relativePath": rel_path,
                    "sha256": digest,
                    "bytes": len(content_bytes),
                    "summary": f"已生成报告产物 {name} (SHA-256: {digest[:12]}…)",
                }
            else:
                result = {"ok": True, "summary": f"已执行 {req.tool}"}
        except Exception as exc:
            result = {"ok": False, "error": str(exc), "fatal": True}

        ended_at = utc_iso()
        with self.db.connect() as conn:
            conn.execute(
                """
                INSERT INTO task_steps(id, task_id, step_key, status, inputs_hash, output_json, attempt, started_at, ended_at)
                VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    step_row_id,
                    task_id,
                    req.stepId,
                    "completed" if result.get("ok") else "failed",
                    req.compute_hash(),
                    json.dumps(redact_secrets(result), ensure_ascii=False),
                    attempt,
                    started_at,
                    ended_at,
                ),
            )
            if result.get("ok") and req.risk in ("external_write", "high_impact") and req.idempotencyKey:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO executed_idempotency(idempotency_key, task_id, step_key, result_json, executed_at)
                    VALUES(?, ?, ?, ?, ?)
                    """,
                    (
                        req.idempotencyKey,
                        task_id,
                        req.stepId,
                        json.dumps(redact_secrets(result), ensure_ascii=False),
                        ended_at,
                    ),
                )
        return result

    def run_independent_verification(
        self,
        task_id: str,
        contract: TaskContractModel,
        step_outputs: dict[str, Any],
    ) -> list[VerificationResultModel]:
        results: list[VerificationResultModel] = []
        artifacts = self.list_artifacts(task_id)
        art_ids = [a["id"] for a in artifacts]

        imm_reasons: list[str] = []
        for fp_str, expected_sha in self.baseline_hashes.items():
            fp = Path(fp_str)
            if not fp.exists() or sha256_file(fp) != expected_sha:
                imm_reasons.append(f"IMMUTABLE_TAMPERED: 保护基准文件被篡改或缺失 ({fp.name})")
        results.append(
            VerificationResultModel(
                verifierId="immutable-integrity-verifier",
                passed=len(imm_reasons) == 0,
                evidenceArtifactIds=art_ids,
                reasons=imm_reasons or ["只读参考基准与验收 Fixture 哈希 100% 完好"],
            )
        )

        art_reasons: list[str] = []
        if contract.deliverables and not artifacts:
            art_reasons.append("MISSING_ARTIFACTS: 任务未生成任何交付产物文件")
        for art in artifacts:
            full_p = self.artifacts_root / art["relativePath"]
            if not full_p.exists():
                art_reasons.append(f"ARTIFACT_NOT_ON_DISK: {art['relativePath']}")
            elif full_p.stat().st_size <= 0:
                art_reasons.append(f"ARTIFACT_EMPTY: {art['relativePath']}")
            elif sha256_file(full_p) != art["sha256"]:
                art_reasons.append(f"ARTIFACT_SHA256_MISMATCH: {art['relativePath']}")
        results.append(
            VerificationResultModel(
                verifierId="artifact-integrity-verifier",
                passed=len(art_reasons) == 0,
                evidenceArtifactIds=art_ids,
                reasons=art_reasons or [f"已核验 {len(artifacts)} 个交付产物真实存在且 SHA-256 一致"],
            )
        )

        if "run_code_check" in step_outputs or "build-test-verify" in contract.verifierIds or contract.skillId == "code-project-check":
            chk = step_outputs.get("run_code_check") or {}
            exit_code = chk.get("exitCode")
            bt_reasons: list[str] = []
            if exit_code is None or int(exit_code) != 0:
                bt_reasons.append(f"EXIT_CODE_NONZERO: 代码/构建检查退出码为 {exit_code}，未通过验收")
            results.append(
                VerificationResultModel(
                    verifierId="build-test-verify",
                    passed=len(bt_reasons) == 0,
                    evidenceArtifactIds=art_ids,
                    reasons=bt_reasons or ["构建与代码诊断退出码为 0，证据完整"],
                )
            )

        if "analyze_product_data" in step_outputs or "product-research-verify" in contract.verifierIds or contract.skillId == "product-research":
            prod = step_outputs.get("analyze_product_data") or {}
            pr_reasons: list[str] = []
            rows = prod.get("rows") or []
            if not rows:
                pr_reasons.append("EMPTY_SAMPLE_SET: 商品研究样本量为 0")
            if float(prod.get("missingRate", 1.0)) > 0.65:
                pr_reasons.append(f"MISSING_RATE_TOO_HIGH: 字段缺失率 {prod.get('missingRate')} 超过阈值 0.65")
            for r in rows:
                if not r.get("productId") or not r.get("source") or r.get("source") == "未知":
                    pr_reasons.append(f"UNTRACEABLE_SOURCE: 商品 {r.get('productId')} 缺少可追溯来源")
                p = r.get("price")
                c = r.get("unitCost")
                if isinstance(p, (int, float)) and isinstance(c, (int, float)) and float(p) > 0:
                    expected_margin = round(
                        float(p) - float(c) - float(r.get("shipping") or 0) - float(p) * float(r.get("feeRate") or 0),
                        2,
                    )
                    if r.get("unitMargin") != expected_margin:
                        pr_reasons.append(
                            f"FORMULA_MISMATCH: 商品 {r.get('productId')} 毛利计算不一致 ({r.get('unitMargin')} != {expected_margin})"
                        )
            results.append(
                VerificationResultModel(
                    verifierId="product-research-verify",
                    passed=len(pr_reasons) == 0,
                    evidenceArtifactIds=art_ids,
                    reasons=pr_reasons or [f"独立复算 {len(rows)} 条商品样本公式与来源全部一致"],
                )
            )

        with self.db.connect() as conn:
            for vr in results:
                conn.execute(
                    """
                    INSERT INTO verifications(id, task_id, verifier_id, verifier_version, status, evidence_json, created_at)
                    VALUES(?, ?, ?, '1.0.0', ?, ?, ?)
                    """,
                    (
                        f"ver_{uuid.uuid4().hex[:12]}",
                        task_id,
                        vr.verifierId,
                        "passed" if vr.passed else "failed",
                        vr.model_dump_json(),
                        utc_iso(),
                    ),
                )
        return results


class PairDeviceReq(BaseModel):
    pairingCode: str = ""
    deviceName: str = "Zbot Mobile"


class DecisionReq(BaseModel):
    decision: Literal["approve", "deny"]
    toolCallHash: str | None = None


def _envelope(
    ok: bool,
    data: Any = None,
    error_code: str | None = None,
    error_message: str | None = None,
    status_code: int = 200,
) -> JSONResponse:
    req_id = f"req_{uuid.uuid4().hex[:10]}"
    body: dict[str, Any] = {"ok": ok, "requestId": req_id}
    if ok:
        body["data"] = data
    else:
        body["error"] = {"code": error_code or "EXECUTION_FAILED", "message": error_message or ""}
    return JSONResponse(status_code=status_code, content=body)


def create_bot_os_router(engine: BotOSEngine) -> APIRouter:
    router = APIRouter(prefix="/v1", tags=["bot-os-v1"])

    def _check_auth(request: Request) -> bool:
        auth = (request.headers.get("authorization") or "").strip()
        token = auth[7:].strip() if auth.lower().startswith("bearer ") else (request.headers.get("x-device-token") or "").strip()
        if not token:
            return False
        return engine.verify_device_token(token)

    @router.post("/devices/pairing-code")
    async def api_issue_pairing_code(request: Request):
        # Only a process on the host machine itself may mint pairing codes; the
        # operator then types the code into the phone.
        client_host = request.client.host if request.client else ""
        if client_host not in LOOPBACK_HOSTS:
            return _envelope(False, error_code="FORBIDDEN", error_message="Pairing codes can only be issued from the host machine", status_code=403)
        return _envelope(True, data={"pairingCode": engine.issue_pairing_code(), "ttlSec": 300})

    @router.post("/devices/pair")
    async def api_pair_device(body: PairDeviceReq):
        try:
            res = engine.pair_device(body.pairingCode, body.deviceName)
            return _envelope(True, data=res)
        except ValueError as exc:
            return _envelope(False, error_code="UNAUTHORIZED", error_message=str(exc), status_code=401)

    @router.get("/capabilities")
    async def api_list_capabilities(request: Request):
        if not _check_auth(request):
            return _envelope(False, error_code="UNAUTHORIZED", error_message="设备未认证或令牌已撤销", status_code=401)
        caps = [c.model_dump() for c in engine.capabilities.values()]
        return _envelope(True, data={"capabilities": caps, "hostStatus": "online"})

    @router.post("/tasks")
    async def api_create_task(body: TaskContractModel, request: Request):
        if not _check_auth(request):
            return _envelope(False, error_code="UNAUTHORIZED", error_message="设备未认证或令牌已撤销", status_code=401)
        try:
            task = engine.create_task(engine.sanitize_external_contract(body))
            return _envelope(True, data=task)
        except ValueError as exc:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message=str(exc), status_code=400)

    @router.get("/tasks/{task_id}")
    async def api_get_task(task_id: str, request: Request):
        if not _check_auth(request):
            return _envelope(False, error_code="UNAUTHORIZED", error_message="设备未认证或令牌已撤销", status_code=401)
        try:
            return _envelope(True, data=engine.get_task(task_id))
        except KeyError:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message="任务不存在", status_code=404)

    @router.get("/tasks/{task_id}/events")
    async def api_get_task_events(task_id: str, request: Request, after: int = 0):
        if not _check_auth(request):
            return _envelope(False, error_code="UNAUTHORIZED", error_message="设备未认证或令牌已撤销", status_code=401)
        try:
            engine.get_task(task_id)
            events = engine.list_events(task_id, after_sequence=after)
            return _envelope(True, data={"taskId": task_id, "events": events})
        except KeyError:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message="任务不存在", status_code=404)

    @router.post("/tasks/{task_id}/cancel")
    async def api_cancel_task(task_id: str, request: Request):
        if not _check_auth(request):
            return _envelope(False, error_code="UNAUTHORIZED", error_message="设备未认证或令牌已撤销", status_code=401)
        try:
            return _envelope(True, data=engine.cancel_task(task_id))
        except KeyError:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message="任务不存在", status_code=404)

    @router.get("/tasks/{task_id}/approvals")
    async def api_get_task_approvals(task_id: str, request: Request):
        if not _check_auth(request):
            return _envelope(False, error_code="UNAUTHORIZED", error_message="设备未认证或令牌已撤销", status_code=401)
        try:
            engine.get_task(task_id)
            return _envelope(True, data={"taskId": task_id, "approvals": engine.list_approvals(task_id)})
        except KeyError:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message="任务不存在", status_code=404)

    @router.post("/approvals/{approval_id}/decision")
    async def api_decide_approval(approval_id: str, body: DecisionReq, request: Request):
        if not _check_auth(request):
            return _envelope(False, error_code="UNAUTHORIZED", error_message="设备未认证或令牌已撤销", status_code=401)
        try:
            task = engine.decide_approval(approval_id, body.decision, expected_hash=body.toolCallHash)
            return _envelope(True, data=task)
        except KeyError:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message="审批单不存在", status_code=404)
        except ValueError as exc:
            return _envelope(False, error_code="NEEDS_APPROVAL", error_message=str(exc), status_code=400)

    @router.get("/tasks/{task_id}/artifacts")
    async def api_get_task_artifacts(task_id: str, request: Request):
        if not _check_auth(request):
            return _envelope(False, error_code="UNAUTHORIZED", error_message="设备未认证或令牌已撤销", status_code=401)
        try:
            engine.get_task(task_id)
            return _envelope(True, data={"taskId": task_id, "artifacts": engine.list_artifacts(task_id)})
        except KeyError:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message="任务不存在", status_code=404)

    @router.get("/artifacts/{artifact_id}/download")
    async def api_download_artifact(artifact_id: str, request: Request):
        if not _check_auth(request):
            return _envelope(False, error_code="UNAUTHORIZED", error_message="设备未认证或令牌已撤销", status_code=401)
        try:
            rec, full_path = engine.get_artifact_file(artifact_id)
            return FileResponse(
                path=str(full_path),
                media_type=rec.get("mime") or "application/octet-stream",
                filename=Path(rec["relative_path"]).name,
            )
        except (KeyError, FileNotFoundError) as exc:
            return _envelope(False, error_code="VALIDATION_FAILED", error_message=str(exc), status_code=404)
        except ValueError as exc:
            return _envelope(False, error_code="UNAUTHORIZED", error_message=str(exc), status_code=403)

    return router
