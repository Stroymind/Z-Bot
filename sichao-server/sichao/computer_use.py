"""Zone Computer Use Companion Engine — Real desktop GUI + AST-guarded shell ReAct/Reflexion execution."""
from __future__ import annotations

import base64
import ctypes
import hashlib
import io
import json
import os
import platform
import re
import socket
import subprocess
import time
from typing import Any

import httpx

from .bot_os import analyze_shell_ast
from .gateway import resolve_chat_endpoint


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def get_screen_size() -> tuple[int, int]:
    if platform.system() == "Windows":
        try:
            user32 = ctypes.windll.user32
            try:
                user32.SetProcessDPIAware()
            except Exception:
                pass
            return int(user32.GetSystemMetrics(0)), int(user32.GetSystemMetrics(1))
        except Exception:
            pass
    return 1920, 1080


def capture_screenshot_b64(max_width: int = 1024) -> dict[str, Any]:
    """Capture desktop screenshot cleanly as JPEG data URL (PIL/mss if present; graceful fallback if headless)."""
    w, h = get_screen_size()
    try:
        from PIL import ImageGrab  # type: ignore

        img = ImageGrab.grab()
        w, h = img.size
        if w > max_width:
            ratio = max_width / float(w)
            img = img.resize((max_width, max(1, int(h * ratio))))
        buf = io.BytesIO()
        img.convert("RGB").save(buf, format="JPEG", quality=72)
        raw = buf.getvalue()
        return {
            "ok": True,
            "w": w,
            "h": h,
            "sha256": hashlib.sha256(raw).hexdigest()[:16],
            "dataUrl": "data:image/jpeg;base64," + base64.b64encode(raw).decode("ascii"),
        }
    except Exception as exc:
        return {"ok": False, "w": w, "h": h, "error": str(exc)}


def _win32_click(x: int, y: int, right: bool = False, double: bool = False) -> None:
    user32 = ctypes.windll.user32
    user32.SetCursorPos(int(x), int(y))
    down, up = (0x0008, 0x0010) if right else (0x0002, 0x0004)
    repeats = 2 if double else 1
    for _ in range(repeats):
        user32.mouse_event(down, 0, 0, 0, 0)
        time.sleep(0.03)
        user32.mouse_event(up, 0, 0, 0, 0)
        if double:
            time.sleep(0.06)


def _win32_scroll(delta: int) -> None:
    ctypes.windll.user32.mouse_event(0x0800, 0, 0, int(delta), 0)


def _win32_hotkey(keys: list[str]) -> None:
    vk_map = {
        "ctrl": 0x11, "control": 0x11, "alt": 0x12, "shift": 0x10,
        "win": 0x5B, "enter": 0x0D, "return": 0x0D, "esc": 0x1B, "escape": 0x1B,
        "tab": 0x09, "space": 0x20, "backspace": 0x08, "delete": 0x2E,
        "up": 0x26, "down": 0x28, "left": 0x25, "right": 0x27,
    }
    codes = []
    for k in keys:
        kl = k.strip().lower()
        if kl in vk_map:
            codes.append(vk_map[kl])
        elif len(kl) == 1:
            codes.append(ord(kl.upper()))
    user32 = ctypes.windll.user32
    for c in codes:
        user32.keybd_event(c, 0, 0, 0)
    time.sleep(0.04)
    for c in reversed(codes):
        user32.keybd_event(c, 0, 0x0002, 0)


def is_focused_password_field() -> bool:
    """Detect Windows password input controls via Win32 Edit ES_PASSWORD (0x0020) / UIA IsPassword to prevent credential leaks."""
    if platform.system() != "Windows":
        return False
    try:
        ps = (
            "Add-Type -AssemblyName UIAutomationClient; "
            "$el=[System.Windows.Automation.AutomationElement]::FocusedElement; "
            "if($el -and $el.Current.IsPassword){'PASSWORD'}else{'OK'}"
        )
        res = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=2.5)
        return "PASSWORD" in (res.stdout or "")
    except Exception:
        return False


def list_desktop_windows_and_controls(limit: int = 36) -> list[dict[str, Any]]:
    """Enumerate visible top-level windows and interactive controls on foreground window (Windows UIA)."""
    if platform.system() != "Windows":
        return []
    try:
        ps = (
            "Add-Type -AssemblyName UIAutomationClient; "
            "$root=[System.Windows.Automation.AutomationElement]::RootElement; "
            "$wins=$root.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition); "
            "$out=@(); "
            "foreach($w in $wins){ "
            "  $n=$w.Current.Name; if(-not $n -or $w.Current.IsOffscreen){continue}; "
            "  $r=$w.Current.BoundingRectangle; "
            "  if($r.Width -lt 40 -or $r.Height -lt 40){continue}; "
            "  $out += [pscustomobject]@{title=$n;pid=$w.Current.ProcessId;l=[int]$r.Left;t=[int]$r.Top;r=[int]$r.Right;b=[int]$r.Bottom}; "
            "  if($out.Count -ge 16){break} "
            "}; "
            "$out | ConvertTo-Json -Compress"
        )
        res = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=3.5)
        raw = (res.stdout or "").strip()
        if not raw:
            return []
        parsed = json.loads(raw)
        rows = parsed if isinstance(parsed, list) else [parsed]
        return [{"idx": i, **row} for i, row in enumerate(rows[:limit]) if isinstance(row, dict)]
    except Exception:
        return []


def _win32_type_text(text: str) -> bool:
    if is_focused_password_field():
        return False
    # Copy UTF-8 text to clipboard via PowerShell -NoProfile Set-Clipboard and press Ctrl+V reliably (supports CJK)
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", "Set-Clipboard -Value ([Console]::In.ReadToEnd())"],
        input=text,
        text=True,
        timeout=5,
        check=False,
    )
    _win32_hotkey(["ctrl", "v"])
    return True


def perform_desktop_step(step: dict[str, Any]) -> dict[str, Any]:
    act = str(step.get("action") or "").strip().lower()
    w, h = get_screen_size()
    # Accept normalized 0..999 coordinates or raw pixels
    nx = step.get("x")
    ny = step.get("y")
    px = int(float(nx) / 999.0 * w) if isinstance(nx, (int, float)) and 0 <= float(nx) <= 999 and not step.get("rawPixels") else int(float(nx or 0))
    py = int(float(ny) / 999.0 * h) if isinstance(ny, (int, float)) and 0 <= float(ny) <= 999 and not step.get("rawPixels") else int(float(ny or 0))

    if act == "shell":
        cmd = str(step.get("command") or "").strip()
        ast = analyze_shell_ast(cmd)
        if not ast.get("ok"):
            return {"ok": False, "blocked": True, "reason": ast.get("reason")}
        from pathlib import Path as _Path

        from .bot_os import run_command_with_tree_kill

        rc, out, err, timed_out = run_command_with_tree_kill(cmd, _Path.cwd(), timeout=15)
        return {"ok": rc == 0 and not timed_out, "exitCode": rc, "timedOut": timed_out, "stdout": out[:1500], "stderr": err[:600]}

    if platform.system() != "Windows":
        return {"ok": False, "error": f"Desktop GUI input unsupported on headless {platform.system()}"}

    if act in ("click", "tap"):
        _win32_click(px, py)
        return {"ok": True, "action": act, "x": px, "y": py}
    if act == "double_click":
        _win32_click(px, py, double=True)
        return {"ok": True, "action": act, "x": px, "y": py}
    if act == "right_click":
        _win32_click(px, py, right=True)
        return {"ok": True, "action": act, "x": px, "y": py}
    if act == "scroll":
        _win32_scroll(int(step.get("delta", -360)))
        return {"ok": True, "action": act}
    if act == "type":
        if not _win32_type_text(str(step.get("text") or "")):
            return {"ok": False, "blocked": True, "reason": "SECURE_PASSWORD_FIELD_REFUSED"}
        return {"ok": True, "action": act}
    if act == "hotkey":
        keys = step.get("keys") if isinstance(step.get("keys"), list) else str(step.get("text") or "").split("+")
        _win32_hotkey([str(k) for k in keys if str(k).strip()])
        return {"ok": True, "action": act}
    if act == "wait":
        time.sleep(min(3.0, max(0.2, float(step.get("seconds", 1.0)))))
        return {"ok": True, "action": act}
    return {"ok": False, "error": f"Unknown desktop action: {act}"}


async def run_computer_use_loop(
    goal: str,
    *,
    api_key: str = "",
    base_url: str = "",
    model: str = "",
    max_steps: int = 6,
) -> dict[str, Any]:
    """ReAct + Reflexion Computer Use execution loop (0..999 visual grounding + AST shell guard)."""
    clean_goal = str(goal or "").strip()
    if not clean_goal:
        return {"ok": False, "detail": "Goal is required"}

    # Check if user API key is absent -> capture current desktop state cleanly without pretending execution
    if not api_key.strip():
        snap = capture_screenshot_b64()
        w, h = get_screen_size()
        return {
            "ok": True,
            "summary": f"Computer Use companion ready ({platform.system()} {w}x{h}). Connect your subscription or companion server in Zbot to drive multi-step GUI ReAct loops.",
            "screen": {"w": w, "h": h, "captured": snap.get("ok", False)},
            "steps": [],
        }

    endpoint, proto = resolve_chat_endpoint(base_url, model)
    chosen_model = model.strip() or ("gemini-2.5-flash" if "googleapis.com" in endpoint else "gpt-4o-mini")
    history: list[dict[str, Any]] = []
    prev_hash = ""
    stagnation = 0
    final_summary = ""

    async with httpx.AsyncClient(timeout=45.0) as client:
        for idx in range(1, max(1, min(10, max_steps)) + 1):
            snap = capture_screenshot_b64()
            cur_hash = snap.get("sha256", "")
            if prev_hash and cur_hash == prev_hash:
                stagnation += 1
            else:
                stagnation = 0
            prev_hash = cur_hash

            refl = (
                "REFLEXION: Screen unchanged for 2 steps. Change strategy or scroll/hotkey."
                if stagnation >= 2
                else ""
            )
            windows_info = list_desktop_windows_and_controls(12) if idx == 1 else []
            user_txt = (
                f"Goal: {clean_goal}\nPlatform: {platform.system()} ({snap.get('w')}x{snap.get('h')})\n"
                + (f"Visible Windows (UIA): {json.dumps(windows_info, ensure_ascii=False)}\n" if windows_info else "")
                + f"History: {json.dumps(history[-5:], ensure_ascii=False)}\n{refl}"
            )
            user_content: Any = (
                [{"type": "text", "text": user_txt}, {"type": "image_url", "image_url": {"url": snap["dataUrl"]}}]
                if snap.get("ok") and snap.get("dataUrl")
                else user_txt
            )
            sys_prompt = (
                "You are the built-in Computer Use module. Coordinates use 0..999 normalized grid.\n"
                'Emit ONE JSON object only: {"thought":"...","action":"click|double_click|right_click|type|hotkey|scroll|shell|wait|done","x":0,"y":0,"text":"","keys":[],"delta":-360,"command":"","summary":""}'
            )
            payload = {
                "model": chosen_model,
                "messages": [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_content}],
            }
            headers = {"Authorization": f"Bearer {api_key.strip()}", "Content-Type": "application/json"}
            if proto == "anthropic":
                headers = {"x-api-key": api_key.strip(), "anthropic-version": "2023-06-01", "Content-Type": "application/json"}
                payload = {"model": chosen_model, "max_tokens": 512, "system": sys_prompt, "messages": [{"role": "user", "content": user_txt}]}

            resp = await client.post(endpoint, headers=headers, json=payload)
            if resp.status_code >= 400:
                return {"ok": False, "detail": f"Model HTTP {resp.status_code}", "steps": history}
            data = resp.json()
            raw_txt = (
                data.get("content", [{}])[0].get("text", "")
                if proto == "anthropic"
                else data.get("choices", [{}])[0].get("message", {}).get("content", "")
            )
            m = re.search(r"\{[\s\S]*\}", str(raw_txt or ""))
            if not m:
                final_summary = str(raw_txt or "Computer Use halted: invalid action JSON")
                break
            try:
                step = json.loads(m.group(0))
            except Exception:
                final_summary = "Computer Use halted: unparseable action JSON"
                break

            if str(step.get("action") or "").lower() == "done":
                final_summary = str(step.get("summary") or step.get("thought") or "Computer Use completed")
                history.append({"step": idx, "action": "done", "summary": final_summary})
                break

            res = perform_desktop_step(step)
            history.append({"step": idx, "action": step.get("action"), "result": res, "thought": step.get("thought")})
            if res.get("blocked"):
                final_summary = f"Blocked by security policy: {res.get('reason')}"
                break
            await asyncio_sleep(0.55)

    return {"ok": True, "summary": final_summary or f"Completed {len(history)} Computer Use steps", "steps": history}


async def asyncio_sleep(sec: float) -> None:
    import asyncio

    await asyncio.sleep(sec)
