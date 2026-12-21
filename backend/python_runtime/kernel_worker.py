#!/usr/bin/env python3
"""
ForgeBox Isolated Python 3 Kernel Worker
---------------------------------------
Stateful persistent Python kernel executing real Python code, %pip / !pip
package installations confined to an isolated site-packages directory, and
an explicit google.colab.userdata compatibility layer backed strictly by
authorized ForgeBox server-side secrets (never logged or echoed).

Protocol:
  - Reads JSON command objects one per line from stdin.
  - Writes responses to original stdout prefixed with `__FORGEBOX_RPC__:`.
"""

from __future__ import annotations

import ast
import base64
import contextlib
import importlib
import importlib.metadata
import io
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
import traceback
import types
from pathlib import Path
from typing import Any

RPC_PREFIX = "__FORGEBOX_RPC__:"
_ORIG_STDOUT = sys.stdout
_ORIG_STDERR = sys.stderr

ENV_ROOT = Path(os.environ.get("FORGEBOX_PY_ENV", os.path.join(os.getcwd(), ".forgebox_py_env"))).resolve()
SITE_PACKAGES = ENV_ROOT / "site-packages"
PIP_BOOTSTRAP = ENV_ROOT / "pip_bootstrap"
SITE_PACKAGES.mkdir(parents=True, exist_ok=True)

# Ensure isolated user site-packages is searched first (never mutates system Python)
if str(SITE_PACKAGES) not in sys.path:
    sys.path.insert(0, str(SITE_PACKAGES))

# Authorized ForgeBox secrets injected ONLY via backend RPC (never from disk or logs)
_AUTHORIZED_SECRETS: dict[str, str] = {}

# Persistent execution namespace across cells in this kernel session
_USER_NS: dict[str, Any] = {
    "__name__": "__main__",
    "__doc__": None,
}

# Allowed flags for %pip / pip install inside the isolated workspace
_ALLOWED_PIP_FLAGS = {
    "-U", "--upgrade",
    "-q", "--quiet",
    "-v", "--verbose",
    "--no-deps",
    "--pre",
    "--prefer-binary",
    "--only-binary",
    "--no-cache-dir",
    "--force-reinstall",
}
_SAFE_PKG_SPEC_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._\[\],<>=!~+\-]*$")


def _send_rpc(payload: dict[str, Any]) -> None:
    line = json.dumps(payload, ensure_ascii=False, default=str)
    _ORIG_STDOUT.write(f"{RPC_PREFIX}{line}\n")
    _ORIG_STDOUT.flush()


def _redact_secrets(text: str) -> str:
    if not text or not _AUTHORIZED_SECRETS:
        return text
    out = text
    for secret_val in _AUTHORIZED_SECRETS.values():
        if secret_val and len(secret_val) >= 6 and secret_val in out:
            out = out.replace(secret_val, "[REDACTED_SECRET]")
    return out


def _sync_google_namespace_path() -> None:
    """
    Keep the `google` package namespace path synced with SITE_PACKAGES so that
    `from google import genai` resolves real installed wheels even though
    `google.colab` compatibility shim is registered in memory.
    """
    google_pkg = sys.modules.get("google")
    candidate = str(SITE_PACKAGES / "google")
    if google_pkg is not None:
        existing = list(getattr(google_pkg, "__path__", []))
        if os.path.isdir(candidate) and candidate not in existing:
            existing.insert(0, candidate)
        google_pkg.__path__ = existing  # type: ignore[attr-defined]


def _install_colab_and_display_shims() -> None:
    """
    Explicitly registers:
      1. `google.colab.userdata` backed ONLY by user-authorized ForgeBox secrets.
      2. Explicit `ColabAPIUnavailableError` stubs for unavailable Colab APIs.
      3. Lightweight `display` / `IPython.display` helpers if IPython is absent.
    """
    # Ensure `google` is a real namespace-friendly package (never hides `google.genai`)
    if "google" not in sys.modules:
        google_mod = types.ModuleType("google")
        google_paths: list[str] = []
        site_google = str(SITE_PACKAGES / "google")
        if os.path.isdir(site_google):
            google_paths.append(site_google)
        google_mod.__path__ = google_paths  # type: ignore[attr-defined]
        sys.modules["google"] = google_mod
    else:
        _sync_google_namespace_path()

    class SecretNotFoundError(KeyError):
        pass

    class NotebookAccessError(PermissionError):
        pass

    class ColabAPIUnavailableError(RuntimeError):
        pass

    colab_mod = types.ModuleType("google.colab")
    userdata_mod = types.ModuleType("google.colab.userdata")
    userdata_mod.SecretNotFoundError = SecretNotFoundError  # type: ignore[attr-defined]
    userdata_mod.NotebookAccessError = NotebookAccessError  # type: ignore[attr-defined]

    def _userdata_get(key: str) -> str:
        name = str(key or "").strip()
        if not name:
            raise SecretNotFoundError("Secret name must be non-empty.")
        if name not in _AUTHORIZED_SECRETS or not _AUTHORIZED_SECRETS[name]:
            raise SecretNotFoundError(
                f"Secret '{name}' is not configured in ForgeBox Secrets. "
                f"Open the 'Secrets' button in the notebook toolbar to map '{name}' "
                f"to an authorized value (ForgeBox never reads private Google Colab secrets)."
            )
        return _AUTHORIZED_SECRETS[name]

    userdata_mod.get = _userdata_get  # type: ignore[attr-defined]
    colab_mod.userdata = userdata_mod  # type: ignore[attr-defined]

    def _make_unavailable_submodule(sub_name: str, reason: str) -> types.ModuleType:
        sub = types.ModuleType(f"google.colab.{sub_name}")

        def _blocked(*_args: Any, **_kwargs: Any) -> Any:
            raise ColabAPIUnavailableError(
                f"google.colab.{sub_name} is unavailable outside Google Colab. {reason}"
            )

        sub.__getattr__ = lambda _attr: _blocked  # type: ignore[attr-defined]
        return sub

    drive_mod = _make_unavailable_submodule(
        "drive", "Use ForgeBox Connectors (S3/GCS/MinIO) or upload files via the workspace."
    )
    files_mod = _make_unavailable_submodule(
        "files", "Use the ForgeBox .ipynb / file importer or data connectors."
    )
    auth_mod = _make_unavailable_submodule(
        "auth", "Configure OAuth or service credentials via ForgeBox Connections/Secrets."
    )

    colab_mod.drive = drive_mod  # type: ignore[attr-defined]
    colab_mod.files = files_mod  # type: ignore[attr-defined]
    colab_mod.auth = auth_mod  # type: ignore[attr-defined]

    sys.modules["google.colab"] = colab_mod
    sys.modules["google.colab.userdata"] = userdata_mod
    sys.modules["google.colab.drive"] = drive_mod
    sys.modules["google.colab.files"] = files_mod
    sys.modules["google.colab.auth"] = auth_mod
    setattr(sys.modules["google"], "colab", colab_mod)

    # Lightweight display helpers (used only if IPython isn't already installed)
    if "IPython.display" not in sys.modules:
        ipython_mod = types.ModuleType("IPython")
        display_mod = types.ModuleType("IPython.display")

        class _MarkdownObj:
            def __init__(self, data: str = "") -> None:
                self.data = str(data)

            def _repr_markdown_(self) -> str:
                return self.data

            def __repr__(self) -> str:
                return self.data

        class _JSONObj:
            def __init__(self, data: Any = None) -> None:
                self.data = data

            def _repr_json_(self) -> Any:
                return self.data

            def __repr__(self) -> str:
                return json.dumps(self.data, indent=2, default=str)

        class _ImageObj:
            def __init__(self, data: bytes | str | None = None, filename: str | None = None, format: str = "png") -> None:
                self.format = format.lower()
                if data is not None:
                    self._bytes = data.encode("utf-8") if isinstance(data, str) else data
                elif filename:
                    self._bytes = Path(filename).read_bytes()
                else:
                    self._bytes = b""

            def _repr_png_(self) -> str | None:
                if self.format == "png" and self._bytes:
                    return base64.b64encode(self._bytes).decode("ascii")
                return None

            def _repr_jpeg_(self) -> str | None:
                if self.format in {"jpg", "jpeg"} and self._bytes:
                    return base64.b64encode(self._bytes).decode("ascii")
                return None

        display_mod.Markdown = _MarkdownObj  # type: ignore[attr-defined]
        display_mod.JSON = _JSONObj  # type: ignore[attr-defined]
        display_mod.Image = _ImageObj  # type: ignore[attr-defined]
        display_mod.display = lambda *args, **_kwargs: _emit_display_objects(args)  # type: ignore[attr-defined]
        ipython_mod.display = display_mod  # type: ignore[attr-defined]
        sys.modules["IPython"] = ipython_mod
        sys.modules["IPython.display"] = display_mod


_CURRENT_DISPLAY_OUTPUTS: list[dict[str, Any]] = []


def _format_rich_object(obj: Any, output_type: str = "execute_result") -> dict[str, Any]:
    data: dict[str, Any] = {}
    if hasattr(obj, "_repr_png_"):
        png = obj._repr_png_()
        if isinstance(png, bytes):
            data["image/png"] = base64.b64encode(png).decode("ascii")
        elif isinstance(png, str) and png:
            data["image/png"] = png
    if hasattr(obj, "_repr_jpeg_"):
        jpg = obj._repr_jpeg_()
        if isinstance(jpg, bytes):
            data["image/jpeg"] = base64.b64encode(jpg).decode("ascii")
        elif isinstance(jpg, str) and jpg:
            data["image/jpeg"] = jpg
    if hasattr(obj, "_repr_svg_"):
        svg = obj._repr_svg_()
        if isinstance(svg, str) and svg:
            data["image/svg+xml"] = svg
    if hasattr(obj, "_repr_markdown_"):
        md = obj._repr_markdown_()
        if isinstance(md, str) and md:
            data["text/markdown"] = [_redact_secrets(md)]
    if hasattr(obj, "_repr_json_"):
        js = obj._repr_json_()
        if js is not None:
            data["application/json"] = js
    data["text/plain"] = [_redact_secrets(repr(obj))]
    return {"output_type": output_type, "data": data, "metadata": {}}


def _emit_display_objects(objs: tuple[Any, ...]) -> None:
    for obj in objs:
        _CURRENT_DISPLAY_OUTPUTS.append(_format_rich_object(obj, output_type="display_data"))


def _pip_env() -> dict[str, str]:
    env = dict(os.environ)
    # Remove any user secrets from pip subprocess environment for safety
    for k in list(_AUTHORIZED_SECRETS.keys()):
        env.pop(k, None)
    paths = [str(SITE_PACKAGES)]
    if PIP_BOOTSTRAP.is_dir():
        paths.insert(0, str(PIP_BOOTSTRAP))
    if env.get("PYTHONPATH"):
        paths.append(env["PYTHONPATH"])
    env["PYTHONPATH"] = os.pathsep.join(paths)
    env["PIP_DISABLE_PIP_VERSION_CHECK"] = "1"
    env["PIP_ROOT_USER_ACTION"] = "ignore"
    return env


def _pip_available() -> bool:
    if PIP_BOOTSTRAP.is_dir() and (PIP_BOOTSTRAP / "pip").is_dir():
        return True
    try:
        res = subprocess.run(
            [sys.executable, "-m", "pip", "--version"],
            env=_pip_env(),
            capture_output=True,
            text=True,
            timeout=5,
        )
        return res.returncode == 0
    except Exception:
        return False


def _validate_pip_args(raw_args: list[str]) -> tuple[list[str], list[str]]:
    flags: list[str] = []
    pkgs: list[str] = []
    i = 0
    while i < len(raw_args):
        tok = raw_args[i]
        if tok == "--only-binary" and i + 1 < len(raw_args):
            flags.extend([tok, raw_args[i + 1]])
            i += 2
            continue
        if tok.startswith("-"):
            if tok not in _ALLOWED_PIP_FLAGS:
                raise ValueError(f"Unsupported or disallowed pip option: {tok}")
            flags.append(tok)
        else:
            if not _SAFE_PKG_SPEC_RE.match(tok):
                raise ValueError(f"Invalid package specification: {tok}")
            pkgs.append(tok)
        i += 1
    return flags, pkgs


def _run_pip_install(args: list[str], timeout_sec: int = 120) -> dict[str, Any]:
    started = time.perf_counter()
    if not _pip_available():
        return {
            "status": "error",
            "exitCode": 1,
            "durationMs": int((time.perf_counter() - started) * 1000),
            "outputs": [
                {
                    "output_type": "error",
                    "ename": "PipUnavailableError",
                    "evalue": "pip is not installed in the isolated Python runtime (.forgebox_py_env).",
                    "engine": "isolated-pip",
                    "traceback": ["Bootstrap pip into .forgebox_py_env/pip_bootstrap to enable package installation."],
                }
            ],
        }
    try:
        flags, pkgs = _validate_pip_args(args)
    except ValueError as err:
        return {
            "status": "error",
            "exitCode": 2,
            "durationMs": int((time.perf_counter() - started) * 1000),
            "outputs": [
                {
                    "output_type": "error",
                    "ename": "InvalidPackageSpecError",
                    "evalue": str(err),
                    "engine": "isolated-pip",
                    "traceback": [str(err)],
                }
            ],
        }
    if not pkgs:
        return {
            "status": "error",
            "exitCode": 2,
            "durationMs": int((time.perf_counter() - started) * 1000),
            "outputs": [
                {
                    "output_type": "error",
                    "ename": "InvalidPackageSpecError",
                    "evalue": "No package names provided to pip install.",
                    "engine": "isolated-pip",
                    "traceback": ["Provide at least one PEP 508 package name, e.g. google-genai>=1.0.0"],
                }
            ],
        }

    cmd = [
        sys.executable, "-m", "pip", "install",
        "--target", str(SITE_PACKAGES),
        "--no-warn-script-location",
        *flags,
        *pkgs,
    ]
    try:
        proc = subprocess.run(
            cmd,
            env=_pip_env(),
            capture_output=True,
            text=True,
            timeout=timeout_sec,
        )
    except subprocess.TimeoutExpired:
        return {
            "status": "error",
            "exitCode": 124,
            "durationMs": int((time.perf_counter() - started) * 1000),
            "outputs": [
                {
                    "output_type": "error",
                    "ename": "TimeoutError",
                    "evalue": f"pip install timed out after {timeout_sec}s.",
                    "engine": "isolated-pip",
                    "traceback": [f"Command timed out: pip install {' '.join(pkgs)}"],
                }
            ],
        }

    # Refresh import caches & google namespace path immediately so next cell imports work!
    importlib.invalidate_caches()
    _sync_google_namespace_path()

    outputs: list[dict[str, Any]] = []
    stdout_clean = _redact_secrets(proc.stdout or "")
    stderr_clean = _redact_secrets(proc.stderr or "")
    if stdout_clean:
        outputs.append({"output_type": "stream", "name": "stdout", "text": stdout_clean.splitlines(keepends=True)})
    if stderr_clean:
        outputs.append({"output_type": "stream", "name": "stderr", "text": stderr_clean.splitlines(keepends=True)})

    if proc.returncode != 0:
        err_summary = (stderr_clean or stdout_clean or f"pip exited with code {proc.returncode}").strip().splitlines()[-1]
        outputs.append(
            {
                "output_type": "error",
                "ename": "PipInstallError",
                "evalue": err_summary[:500],
                "engine": "isolated-pip",
                "hint": "Check package name, version constraint, and Python 3.11 compatibility on PyPI.",
                "traceback": [line for line in (stderr_clean or stdout_clean).splitlines()[-25:]],
            }
        )
        return {
            "status": "error",
            "exitCode": proc.returncode,
            "durationMs": int((time.perf_counter() - started) * 1000),
            "outputs": outputs,
        }

    if not outputs:
        outputs.append(
            {
                "output_type": "stream",
                "name": "stdout",
                "text": [f"Installed in isolated environment: {' '.join(pkgs)}\n"],
            }
        )
    return {
        "status": "ok",
        "exitCode": 0,
        "durationMs": int((time.perf_counter() - started) * 1000),
        "outputs": outputs,
    }


def _list_installed_packages() -> list[dict[str, str]]:
    items: list[dict[str, str]] = []
    seen: set[str] = set()
    for dist in importlib.metadata.distributions(path=[str(SITE_PACKAGES)]):
        name = dist.metadata.get("Name") or dist.name
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        items.append({"name": name, "version": dist.version, "scope": "isolated"})
    items.sort(key=lambda x: x["name"].lower())
    return items


def _uninstall_package(pkg_name: str) -> dict[str, Any]:
    norm = re.sub(r"[-_.]+", "-", pkg_name.strip().lower())
    if not _SAFE_PKG_SPEC_RE.match(pkg_name.strip()):
        return {"status": "error", "message": f"Invalid package name: {pkg_name}"}
    removed = 0
    for dist in list(importlib.metadata.distributions(path=[str(SITE_PACKAGES)])):
        d_name = re.sub(r"[-_.]+", "-", (dist.metadata.get("Name") or dist.name or "").lower())
        if d_name != norm:
            continue
        files = dist.files or []
        for f in files:
            target = (SITE_PACKAGES / f).resolve()
            if str(target).startswith(str(SITE_PACKAGES) + os.sep) and target.exists():
                if target.is_file() or target.is_symlink():
                    target.unlink(missing_ok=True)
                    removed += 1
        dist_path = Path(str(dist._path)).resolve()  # type: ignore[attr-defined]
        if str(dist_path).startswith(str(SITE_PACKAGES) + os.sep) and dist_path.exists():
            shutil.rmtree(dist_path, ignore_errors=True)
            removed += 1
    importlib.invalidate_caches()
    if removed == 0:
        return {"status": "error", "message": f"Package '{pkg_name}' was not found in the isolated environment."}
    return {"status": "ok", "message": f"Removed '{pkg_name}' ({removed} entries) from isolated environment."}


def _handle_pip_lines(code: str, timeout_sec: int = 120) -> dict[str, Any] | None:
    """
    If the cell contains %pip / !pip / pip install lines, executes them
    cleanly inside the isolated site-packages environment before any remaining Python lines.
    """
    lines = code.splitlines()
    pip_lines: list[str] = []
    python_lines: list[str] = []
    for ln in lines:
        stripped = ln.strip()
        if re.match(r"^(?:%|!)?pip3?\s+(?:install|uninstall|list|show|freeze)\b", stripped, re.I):
            pip_lines.append(stripped)
        else:
            python_lines.append(ln)

    if not pip_lines:
        return None

    combined_outputs: list[dict[str, Any]] = []
    total_ms = 0
    for pl in pip_lines:
        tokens = shlex.split(pl)
        if len(tokens) < 2:
            continue
        subcmd = tokens[1].lower()
        rest = tokens[2:]
        if subcmd == "install":
            res = _run_pip_install(rest, timeout_sec=timeout_sec)
            combined_outputs.extend(res["outputs"])
            total_ms += res["durationMs"]
            if res["status"] != "ok":
                return {"status": "error", "outputs": combined_outputs, "durationMs": total_ms}
        elif subcmd == "list":
            pkgs = _list_installed_packages()
            txt = "\n".join(f"{p['name']}=={p['version']}" for p in pkgs) + ("\n" if pkgs else "No isolated packages installed.\n")
            combined_outputs.append({"output_type": "stream", "name": "stdout", "text": [txt]})
        elif subcmd == "uninstall":
            target_pkgs = [t for t in rest if not t.startswith("-")]
            for tp in target_pkgs:
                u = _uninstall_package(tp)
                combined_outputs.append({
                    "output_type": "stream",
                    "name": "stdout" if u["status"] == "ok" else "stderr",
                    "text": [u["message"] + "\n"],
                })
        else:
            combined_outputs.append({
                "output_type": "stream",
                "name": "stderr",
                "text": [f"Unsupported pip subcommand: {subcmd}\n"],
            })

    remaining = "\n".join(python_lines).strip()
    if remaining:
        py_res = _execute_python(remaining)
        combined_outputs.extend(py_res["outputs"])
        total_ms += py_res["durationMs"]
        return {"status": py_res["status"], "outputs": combined_outputs, "durationMs": total_ms}

    return {"status": "ok", "outputs": combined_outputs, "durationMs": total_ms}


def _execute_python(code: str) -> dict[str, Any]:
    global _CURRENT_DISPLAY_OUTPUTS
    _CURRENT_DISPLAY_OUTPUTS = []
    _USER_NS["display"] = lambda *args, **_kwargs: _emit_display_objects(args)
    _sync_google_namespace_path()

    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    started = time.perf_counter()
    outputs: list[dict[str, Any]] = []
    status = "ok"

    try:
        tree = ast.parse(code, filename="<forgebox-cell>", mode="exec")
        last_expr: ast.Expression | None = None
        if tree.body and isinstance(tree.body[-1], ast.Expr):
            last_expr = ast.Expression(tree.body[-1].value)
            tree.body = tree.body[:-1]

        with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
            if tree.body:
                exec(compile(tree, "<forgebox-cell>", "exec"), _USER_NS)
            result_val = None
            has_result = False
            if last_expr is not None:
                result_val = eval(compile(last_expr, "<forgebox-cell>", "eval"), _USER_NS)
                has_result = result_val is not None

        out_text = _redact_secrets(stdout_buf.getvalue())
        err_text = _redact_secrets(stderr_buf.getvalue())
        if out_text:
            outputs.append({"output_type": "stream", "name": "stdout", "text": out_text.splitlines(keepends=True)})
        if err_text:
            outputs.append({"output_type": "stream", "name": "stderr", "text": err_text.splitlines(keepends=True)})
        outputs.extend(_CURRENT_DISPLAY_OUTPUTS)
        if has_result:
            outputs.append(_format_rich_object(result_val, output_type="execute_result"))
    except BaseException as exc:
        status = "error"
        out_text = _redact_secrets(stdout_buf.getvalue())
        err_text = _redact_secrets(stderr_buf.getvalue())
        if out_text:
            outputs.append({"output_type": "stream", "name": "stdout", "text": out_text.splitlines(keepends=True)})
        if err_text:
            outputs.append({"output_type": "stream", "name": "stderr", "text": err_text.splitlines(keepends=True)})
        outputs.extend(_CURRENT_DISPLAY_OUTPUTS)

        tb_lines = [_redact_secrets(ln) for ln in traceback.format_exception(type(exc), exc, exc.__traceback__)]
        line_no = None
        tb_cur = exc.__traceback__
        while tb_cur is not None:
            if tb_cur.tb_frame.f_code.co_filename == "<forgebox-cell>":
                line_no = tb_cur.tb_lineno
            tb_cur = tb_cur.tb_next
        if line_no is None and isinstance(exc, SyntaxError):
            line_no = exc.lineno

        err_entry: dict[str, Any] = {
            "output_type": "error",
            "ename": type(exc).__name__,
            "evalue": _redact_secrets(str(exc)),
            "engine": f"python-{sys.version_info.major}.{sys.version_info.minor}",
            "traceback": [ln.rstrip("\n") for ln in tb_lines],
        }
        if isinstance(line_no, int):
            err_entry["line"] = line_no
        outputs.append(err_entry)

    duration_ms = max(1, int((time.perf_counter() - started) * 1000))
    return {"status": status, "outputs": outputs, "durationMs": duration_ms}


def _main() -> None:
    _install_colab_and_display_shims()
    _send_rpc(
        {
            "event": "ready",
            "pythonVersion": sys.version.split()[0],
            "sitePackages": str(SITE_PACKAGES),
            "pipAvailable": _pip_available(),
            "pid": os.getpid(),
        }
    )

    for raw_line in sys.stdin:
        raw_line = raw_line.strip()
        if not raw_line:
            continue
        req_id = None
        try:
            msg = json.loads(raw_line)
            req_id = msg.get("id")
            action = msg.get("action")

            if action == "ping":
                _send_rpc(
                    {
                        "id": req_id,
                        "ok": True,
                        "pythonVersion": sys.version.split()[0],
                        "pipAvailable": _pip_available(),
                        "pid": os.getpid(),
                    }
                )
            elif action == "set_secrets":
                secrets_in = msg.get("secrets")
                if isinstance(secrets_in, dict):
                    _AUTHORIZED_SECRETS.clear()
                    for k, v in secrets_in.items():
                        if isinstance(k, str) and isinstance(v, str) and k.strip():
                            _AUTHORIZED_SECRETS[k.strip()] = v
                _send_rpc({"id": req_id, "ok": True, "count": len(_AUTHORIZED_SECRETS)})
            elif action == "reset":
                _USER_NS.clear()
                _USER_NS["__name__"] = "__main__"
                _USER_NS["__doc__"] = None
                _install_colab_and_display_shims()
                _send_rpc({"id": req_id, "ok": True})
            elif action == "list_packages":
                _send_rpc({"id": req_id, "ok": True, "packages": _list_installed_packages(), "pipAvailable": _pip_available()})
            elif action == "install_packages":
                args = msg.get("args") or []
                res = _run_pip_install([str(a) for a in args], timeout_sec=int(msg.get("timeoutSec") or 120))
                _send_rpc({"id": req_id, "ok": res["status"] == "ok", **res})
            elif action == "uninstall_package":
                res = _uninstall_package(str(msg.get("package") or ""))
                _send_rpc({"id": req_id, "ok": res["status"] == "ok", **res})
            elif action == "execute":
                code = str(msg.get("code") or "")
                timeout_sec = int(msg.get("timeoutSec") or 120)
                pip_handled = _handle_pip_lines(code, timeout_sec=timeout_sec)
                if pip_handled is not None:
                    _send_rpc({"id": req_id, "ok": True, **pip_handled})
                else:
                    py_res = _execute_python(code)
                    _send_rpc({"id": req_id, "ok": True, **py_res})
            elif action == "shutdown":
                _send_rpc({"id": req_id, "ok": True})
                break
            else:
                _send_rpc({"id": req_id, "ok": False, "error": f"Unknown action: {action}"})
        except Exception as exc:
            _send_rpc(
                {
                    "id": req_id,
                    "ok": False,
                    "status": "error",
                    "outputs": [
                        {
                            "output_type": "error",
                            "ename": type(exc).__name__,
                            "evalue": _redact_secrets(str(exc)),
                            "traceback": [_redact_secrets(traceback.format_exc())],
                        }
                    ],
                }
            )


if __name__ == "__main__":
    _main()
