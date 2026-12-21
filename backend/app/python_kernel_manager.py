"""ForgeBox Isolated Python 3 Kernel Manager for FastAPI (Railway / Docker / VPS).

Spawns `backend/python_runtime/kernel_worker.py` per `(user_id, notebook_id)` session
when NOTEBOOK_KERNEL_MODE=local_python on a persistent host (Railway, Docker, VPS).
Confines all pip installs to FORGEBOX_PY_ENV/site-packages and keeps secrets
write-only in memory, syncing them via stdin RPC and redacting values from outputs.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

RPC_PREFIX = "__FORGEBOX_RPC__:"
_SECRET_KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,127}$")


def _resolve_worker_script() -> Path:
    here = Path(__file__).resolve()
    candidates = [
        here.parent.parent / "python_runtime" / "kernel_worker.py",  # /app/python_runtime/... or backend/python_runtime/...
        Path.cwd() / "backend" / "python_runtime" / "kernel_worker.py",
        Path.cwd() / "python_runtime" / "kernel_worker.py",
    ]
    for c in candidates:
        if c.is_file():
            return c
    return candidates[0]


def _resolve_env_dir() -> Path:
    raw = os.getenv("FORGEBOX_PY_ENV", "").strip()
    if raw:
        return Path(raw).resolve()
    return (Path.cwd() / ".forgebox_py_env").resolve()


class _ManagedPythonKernel:
    def __init__(self, session_key: str) -> None:
        self.session_key = session_key
        self._proc: subprocess.Popen[str] | None = None
        self._lock = threading.Lock()
        self._req_counter = 0
        self.python_version = ""
        self.pip_available = False
        self.state = "disconnected"
        self.last_activity = datetime.now(timezone.utc).isoformat()

    @property
    def alive(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    @property
    def pid(self) -> int | None:
        return self._proc.pid if self.alive and self._proc else None

    def _ensure_started_sync(self) -> None:
        if self.alive:
            return
        worker = _resolve_worker_script()
        if not worker.is_file():
            self.state = "error"
            raise FileNotFoundError(f"Python kernel worker not found: {worker}")
        env_dir = _resolve_env_dir()
        env_dir.mkdir(parents=True, exist_ok=True)
        py_bin = os.getenv("PYTHON_BIN", "").strip() or sys.executable or "python3"
        env = {
            "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
            "HOME": os.environ.get("HOME", "/tmp"),
            "LANG": os.environ.get("LANG", "C.UTF-8"),
            "FORGEBOX_PY_ENV": str(env_dir),
            "PYTHONUNBUFFERED": "1",
        }
        self.state = "starting"
        proc = subprocess.Popen(
            [py_bin, "-u", str(worker)],
            cwd=str(Path.cwd()),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            bufsize=1,
            env=env,
        )
        self._proc = proc
        deadline = time.monotonic() + 8.0
        while time.monotonic() < deadline:
            if proc.stdout is None or proc.poll() is not None:
                break
            line = proc.stdout.readline()
            if not line:
                break
            if not line.startswith(RPC_PREFIX):
                continue
            try:
                msg = json.loads(line[len(RPC_PREFIX) :])
            except json.JSONDecodeError:
                continue
            if msg.get("event") == "ready":
                self.python_version = str(msg.get("pythonVersion") or "")
                self.pip_available = bool(msg.get("pipAvailable"))
                self.state = "idle"
                self.last_activity = datetime.now(timezone.utc).isoformat()
                return
        self.shutdown_sync()
        self.state = "error"
        raise RuntimeError("Python kernel failed to send ready handshake within 8s.")

    def send_sync(self, action: str, payload: dict[str, Any] | None = None, timeout_s: float = 30.0) -> dict[str, Any]:
        with self._lock:
            self._ensure_started_sync()
            assert self._proc is not None and self._proc.stdin is not None and self._proc.stdout is not None
            self._req_counter += 1
            req_id = f"r-{self._req_counter}-{int(time.time() * 1000)}"
            if action in {"execute", "install_packages"}:
                self.state = "busy"
            body = {"id": req_id, "action": action, **(payload or {})}
            self._proc.stdin.write(json.dumps(body) + "\n")
            self._proc.stdin.flush()

            deadline = time.monotonic() + timeout_s
            try:
                while time.monotonic() < deadline:
                    if self._proc.poll() is not None:
                        raise RuntimeError("Python kernel process exited unexpectedly.")
                    line = self._proc.stdout.readline()
                    if not line:
                        raise RuntimeError("Python kernel closed stdout.")
                    if not line.startswith(RPC_PREFIX):
                        continue
                    try:
                        msg = json.loads(line[len(RPC_PREFIX) :])
                    except json.JSONDecodeError:
                        continue
                    if msg.get("id") == req_id:
                        self.state = "idle"
                        self.last_activity = datetime.now(timezone.utc).isoformat()
                        return msg
                self.interrupt()
                self.state = "idle"
                raise TimeoutError(f"Python kernel '{action}' timed out after {int(timeout_s)}s.")
            except Exception:
                if not self.alive:
                    self.state = "disconnected"
                else:
                    self.state = "idle"
                raise

    def interrupt(self) -> bool:
        if self.alive and self._proc is not None:
            try:
                self._proc.send_signal(signal.SIGINT)
                return True
            except Exception:
                return False
        return False

    def shutdown_sync(self) -> None:
        proc = self._proc
        self._proc = None
        self.state = "disconnected"
        if proc is None:
            return
        try:
            if proc.stdin and not proc.stdin.closed:
                proc.stdin.write(json.dumps({"id": "shutdown", "action": "shutdown"}) + "\n")
                proc.stdin.flush()
                proc.stdin.close()
        except Exception:
            pass
        try:
            proc.terminate()
            proc.wait(timeout=1.5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass


class PythonKernelManager:
    def __init__(self) -> None:
        self._sessions: dict[str, _ManagedPythonKernel] = {}
        self._user_secrets: dict[str, dict[str, dict[str, str]]] = {}

    def _session_key(self, user_id: str, notebook_id: str) -> str:
        return f"{user_id}:{notebook_id}"

    def is_local_runtime_available(self) -> bool:
        return _resolve_worker_script().is_file()

    def get_runtime_info(self) -> dict[str, Any]:
        env_dir = _resolve_env_dir()
        pip_bootstrapped = (env_dir / "pip_bootstrap" / "pip").is_dir()
        # On Railway/Docker Python images, system `python3 -m pip` may also be installed.
        if not pip_bootstrapped:
            try:
                import importlib.util

                pip_bootstrapped = importlib.util.find_spec("pip") is not None
            except Exception:
                pip_bootstrapped = False
        return {
            "available": self.is_local_runtime_available(),
            "pipBootstrapped": pip_bootstrapped,
            "activeSessions": sum(1 for k in self._sessions.values() if k.alive),
        }

    # --- Write-only per-user secrets vault (never returns or logs raw values) ---

    def list_secrets(self, user_id: str) -> list[dict[str, str]]:
        store = self._user_secrets.get(user_id) or {}
        return [
            {"key": k, "updatedAt": v["updatedAt"], "masked": "••••••••"}
            for k, v in sorted(store.items())
        ]

    def set_secret(self, user_id: str, key: str, value: str) -> dict[str, str]:
        clean = str(key or "").strip()
        if not _SECRET_KEY_RE.match(clean):
            raise ValueError("Invalid secret key name. Use letters, digits, and underscores only.")
        if not isinstance(value, str) or not value:
            raise ValueError("Secret value must be a non-empty string.")
        now = datetime.now(timezone.utc).isoformat()
        bucket = self._user_secrets.setdefault(user_id, {})
        bucket[clean] = {"value": value, "updatedAt": now}
        return {"key": clean, "updatedAt": now, "masked": "••••••••"}

    def delete_secret(self, user_id: str, key: str) -> bool:
        bucket = self._user_secrets.get(user_id)
        if not bucket:
            return False
        return bucket.pop(str(key or "").strip(), None) is not None

    def _secret_values(self, user_id: str) -> dict[str, str]:
        bucket = self._user_secrets.get(user_id) or {}
        return {k: v["value"] for k, v in bucket.items()}

    def get_secret_values(self, user_id: str) -> dict[str, str]:
        """Server-side internal use only (never return in HTTP responses or logs)."""
        return self._secret_values(user_id)

    # --- Kernel lifecycle ---

    def _get_or_create(self, user_id: str, notebook_id: str) -> _ManagedPythonKernel:
        key = self._session_key(user_id, notebook_id)
        kernel = self._sessions.get(key)
        if kernel is None:
            kernel = _ManagedPythonKernel(key)
            self._sessions[key] = kernel
        return kernel

    async def start_kernel(self, user_id: str, notebook_id: str) -> dict[str, Any]:
        kernel = self._get_or_create(user_id, notebook_id)
        await asyncio.to_thread(kernel.send_sync, "set_secrets", {"secrets": self._secret_values(user_id)}, 5.0)
        return {
            "sessionKey": kernel.session_key,
            "state": kernel.state,
            "pythonVersion": kernel.python_version,
            "pipAvailable": kernel.pip_available,
            "pid": kernel.pid,
        }

    def get_kernel_status(self, user_id: str, notebook_id: str) -> dict[str, Any]:
        key = self._session_key(user_id, notebook_id)
        kernel = self._sessions.get(key)
        if kernel is None:
            return {
                "sessionKey": key,
                "connected": False,
                "state": "disconnected",
                "pythonVersion": "",
                "pipAvailable": self.get_runtime_info()["pipBootstrapped"],
                "pid": None,
            }
        return {
            "sessionKey": key,
            "connected": kernel.alive,
            "state": kernel.state,
            "pythonVersion": kernel.python_version,
            "pipAvailable": kernel.pip_available,
            "pid": kernel.pid,
        }

    async def execute(self, user_id: str, notebook_id: str, code: str, timeout_s: float = 30.0) -> dict[str, Any]:
        kernel = self._get_or_create(user_id, notebook_id)
        await asyncio.to_thread(kernel.send_sync, "set_secrets", {"secrets": self._secret_values(user_id)}, 5.0)
        is_pip = bool(re.search(r"^\s*(?:%|!)?pip3?\s+", code, re.I | re.M))
        effective_timeout = max(timeout_s, 120.0) if is_pip else timeout_s
        res = await asyncio.to_thread(
            kernel.send_sync,
            "execute",
            {"code": code, "timeoutSec": int(effective_timeout)},
            effective_timeout + 5.0,
        )
        return {
            "status": "ok" if res.get("status") == "ok" else "error",
            "outputs": res.get("outputs") if isinstance(res.get("outputs"), list) else [],
            "durationMs": int(res.get("durationMs") or 1),
            "pythonVersion": kernel.python_version,
        }

    def interrupt_kernel(self, user_id: str, notebook_id: str) -> bool:
        kernel = self._sessions.get(self._session_key(user_id, notebook_id))
        return kernel.interrupt() if kernel else False

    async def restart_kernel(self, user_id: str, notebook_id: str) -> dict[str, Any]:
        kernel = self._get_or_create(user_id, notebook_id)
        await asyncio.to_thread(kernel.shutdown_sync)
        await asyncio.to_thread(kernel.send_sync, "set_secrets", {"secrets": self._secret_values(user_id)}, 5.0)
        return {
            "pythonVersion": kernel.python_version,
            "pipAvailable": kernel.pip_available,
            "state": "idle" if kernel.alive else "error",
        }

    async def shutdown_kernel(self, user_id: str, notebook_id: str) -> None:
        key = self._session_key(user_id, notebook_id)
        kernel = self._sessions.pop(key, None)
        if kernel is not None:
            await asyncio.to_thread(kernel.shutdown_sync)

    # --- Isolated Package Manager ---

    def _utility_kernel(self) -> _ManagedPythonKernel:
        return self._get_or_create("__system__", "pkg-manager")

    async def list_packages(self) -> dict[str, Any]:
        kernel = self._utility_kernel()
        res = await asyncio.to_thread(kernel.send_sync, "list_packages", {}, 15.0)
        return {
            "packages": res.get("packages") if isinstance(res.get("packages"), list) else [],
            "pipAvailable": bool(res.get("pipAvailable")),
            "pythonVersion": kernel.python_version,
        }

    async def install_packages(self, args: list[str]) -> dict[str, Any]:
        kernel = self._utility_kernel()
        res = await asyncio.to_thread(kernel.send_sync, "install_packages", {"args": args, "timeoutSec": 120}, 130.0)
        listing = await asyncio.to_thread(kernel.send_sync, "list_packages", {}, 15.0)
        return {
            "status": "ok" if res.get("status") == "ok" else "error",
            "outputs": res.get("outputs") if isinstance(res.get("outputs"), list) else [],
            "durationMs": int(res.get("durationMs") or 0),
            "packages": listing.get("packages") if isinstance(listing.get("packages"), list) else [],
        }

    async def uninstall_package(self, pkg_name: str) -> dict[str, Any]:
        kernel = self._utility_kernel()
        res = await asyncio.to_thread(kernel.send_sync, "uninstall_package", {"package": pkg_name}, 30.0)
        listing = await asyncio.to_thread(kernel.send_sync, "list_packages", {}, 15.0)
        return {
            "status": "ok" if res.get("status") == "ok" else "error",
            "message": str(res.get("message") or ""),
            "packages": listing.get("packages") if isinstance(listing.get("packages"), list) else [],
        }


python_kernel_manager = PythonKernelManager()
