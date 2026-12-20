"""Short-lived Codex stdio client. No access to login files or browser storage."""
import json
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path


def decode_limits(result):
    limits = (result.get("rateLimitsByLimitId") or {}).get("codex") or result.get("rateLimits") or {}
    windows = {}
    if limits.get("limitId") not in (None, "codex"):
        return windows
    for name in ("primary", "secondary"):
        slot = limits.get(name) or {}
        duration = slot.get("windowDurationMins")
        used = slot.get("usedPercent")
        if duration in (300, 10080) and isinstance(used, (int, float)) and 0 <= used <= 100:
            windows[str(duration)] = dict(left=100-used, reset=slot.get("resetsAt"))
    return windows


def fetch():
    executable = shutil.which("codex.exe")
    if not executable:
        root = Path(os.environ["LOCALAPPDATA"])/"OpenAI"/"Codex"/"bin"
        executable = max(root.glob("*/codex.exe"), key=lambda p:p.stat().st_mtime, default=None)
    if not executable:
        raise FileNotFoundError("Codex CLI")
    with subprocess.Popen([executable, "app-server", "--listen", "stdio://"],
                          cwd=Path.home(), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
                          creationflags=subprocess.CREATE_NO_WINDOW) as child:
        timer = threading.Timer(20, child.kill)
        timer.start()
        try:
            def send(**data):
                child.stdin.write(json.dumps(data) + "\n")
                child.stdin.flush()

            send(method="initialize", id=1, params={"clientInfo": {
                "name": "command_center", "title": "Command Center", "version": "1.0.0"}})
            for raw in child.stdout:
                reply = json.loads(raw)
                if reply.get("id") == 1 and "result" in reply:
                    send(method="initialized", params={})
                    send(method="account/rateLimits/read", id=2)
                elif reply.get("id") == 2:
                    return decode_limits(reply.get("result") or {})
                elif "error" in reply:
                    break
            return {}
        finally:
            timer.cancel()
            child.stdin.close()
            try:
                child.wait(timeout=2)
            except subprocess.TimeoutExpired:
                child.kill()


class Quotas:
    def __init__(self):
        self.refresh = threading.Event()
        self.status = {"busy": False, "values": {}, "updated": None}

    def run(self, manual):
        while True:
            self.refresh.clear()
            if not manual():
                self.status = {**self.status, "busy": True}
                try:
                    values = fetch()
                except Exception:
                    values = {}
                self.status = dict(busy=False, values=values, updated=int(time.time()))
            self.refresh.wait(300)
