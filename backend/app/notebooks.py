"""ForgeBox Enterprise Platform - Jupyter Notebooks (nbformat 4.x) API Router.

Supports two server-configured kernel execution modes:
- NOTEBOOK_KERNEL_MODE=mock_sql (default, serverless/Vercel safe):
  Executes SQL cells and %sql / %%sql magics against configured ForgeBox PostgreSQL
  connections while returning a clear informational message for pure Python cells.
- NOTEBOOK_KERNEL_MODE=jupyter_gateway:
  Proxies Python 3 cell execution to an isolated Jupyter Kernel Gateway defined via
  JUPYTER_GATEWAY_URL and JUPYTER_GATEWAY_TOKEN (server-side only; never exposed).
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy import desc, select, text
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.database import get_db, is_serverless_runtime
from app.models import ComputeWarehouseRecord, ConnectionRecord, NotebookRecord
from app.python_kernel_manager import python_kernel_manager
from app.connection_uri import is_blocked_host, parse_connection_uri

router = APIRouter(prefix="/api/notebooks", tags=["notebooks"])

_MAX_MB = min(100, max(2, int(os.getenv("NOTEBOOK_MAX_MB", "25") or "25")))
NOTEBOOK_MAX_BYTES = _MAX_MB * 1024 * 1024
NOTEBOOK_MAX_CELLS = 1_000
NOTEBOOK_MAX_SOURCE_CHARS = 2_000_000
NOTEBOOK_MAX_MEDIA_CHARS = 5_000_000
_PII_RE = re.compile(
    r"(email|mail|phone|tel|mobile|ssn|iban|card|passport|salary|secret|token|password|address|full_name|customer_name)",
    re.I,
)
_WRITE_DDL_RE = re.compile(r"\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|TRUNCATE|MERGE)\b", re.I)
_BASE64_RE = re.compile(r"^[A-Za-z0-9+/=\r\n]+$")

# Ephemeral kernel session registry (safe for serverless single-request checks)
_KERNEL_SESSIONS: dict[str, dict[str, Any]] = {}
_CANCELLED_CELLS: set[str] = set()


def get_kernel_mode() -> str:
    raw = os.getenv("NOTEBOOK_KERNEL_MODE", "").strip().lower()
    if raw in {"local_python", "jupyter_gateway", "mock_sql"}:
        return raw
    if get_gateway_url():
        return "jupyter_gateway"
    # On persistent hosts (Railway, Docker, VPS) default to real isolated Python 3
    if not is_serverless_runtime() and python_kernel_manager.is_local_runtime_available():
        return "local_python"
    return "mock_sql"


def _resolve_user_id(request: Request) -> str:
    role = (request.headers.get("x-forgebox-role") or "admin").strip().lower()
    if role not in {"admin", "data-engineer", "analyst", "viewer"}:
        role = "viewer"
    return f"forgebox-{role}"


def get_gateway_url() -> str | None:
    raw = os.getenv("JUPYTER_GATEWAY_URL", "").strip().rstrip("/")
    if not raw:
        return None
    parsed = urlparse(raw)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    return raw


def get_notebook_limits() -> dict[str, int]:
    return {
        "timeoutMs": min(60_000, max(1_000, int(os.getenv("NOTEBOOK_TIMEOUT_MS", "15000")))),
        "maxRows": min(10_000, max(10, int(os.getenv("NOTEBOOK_MAX_ROWS", "500")))),
        "maxOutputBytes": min(1_048_576, max(8_192, int(os.getenv("NOTEBOOK_MAX_OUTPUT_BYTES", "256000")))),
    }


def _to_source_lines(source: Any) -> list[str]:
    if isinstance(source, list):
        joined = "".join(str(x or "") for x in source)
    else:
        joined = str(source or "")
    if len(joined) > NOTEBOOK_MAX_SOURCE_CHARS:
        raise HTTPException(
            status_code=400,
            detail=f"Cell source exceeds max length ({NOTEBOOK_MAX_SOURCE_CHARS} chars)",
        )
    if not joined:
        return []
    return re.findall(r"[^\n]*\n|[^\n]+$", joined)


def _source_text(source: Any) -> str:
    return "".join(str(x) for x in source) if isinstance(source, list) else str(source or "")


def _sanitize_output(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    kind = str(raw.get("output_type") or "")
    if kind == "stream":
        return {
            "output_type": "stream",
            "name": "stderr" if raw.get("name") == "stderr" else "stdout",
            "text": _to_source_lines(raw.get("text") or []),
        }
    if kind == "error":
        tb = raw.get("traceback") if isinstance(raw.get("traceback"), list) else []
        return {
            "output_type": "error",
            "ename": str(raw.get("ename") or "Error")[:120],
            "evalue": str(raw.get("evalue") or "")[:2000],
            "traceback": [str(line) for line in tb[:100]],
        }
    if kind in {"display_data", "execute_result"}:
        data_in = raw.get("data") if isinstance(raw.get("data"), dict) else {}
        safe_data: dict[str, Any] = {}
        if "text/plain" in data_in:
            safe_data["text/plain"] = _to_source_lines(data_in["text/plain"])
        for img_mime in ("image/png", "image/jpeg"):
            val = data_in.get(img_mime)
            if isinstance(val, str) and len(val) <= NOTEBOOK_MAX_MEDIA_CHARS and _BASE64_RE.match(val):
                safe_data[img_mime] = val
        raw_svg = data_in.get("image/svg+xml")
        svg_val = "".join(str(x or "") for x in raw_svg) if isinstance(raw_svg, list) else raw_svg
        if isinstance(svg_val, str) and len(svg_val) <= NOTEBOOK_MAX_MEDIA_CHARS:
            safe_data["image/svg+xml"] = svg_val
        tbl_val = data_in.get("application/vnd.forgebox.table+json")
        if isinstance(tbl_val, dict):
            safe_data["application/vnd.forgebox.table+json"] = tbl_val
        return {
            "output_type": kind,
            "execution_count": raw.get("execution_count") if isinstance(raw.get("execution_count"), int) else None,
            "data": safe_data,
            "metadata": raw.get("metadata") if isinstance(raw.get("metadata"), dict) else {},
        }
    return None


_VALID_LANGS = {"sql", "python", "json", "shell", "magic"}


def _is_hash_comment_only(source: str) -> bool:
    lines = [ln.strip() for ln in source.splitlines() if ln.strip()]
    return bool(lines) and all(ln.startswith("#") for ln in lines)


def _is_colab_form_header(source: str) -> bool:
    return bool(re.search(r"^[ \t]*#[ \t]*@(?:title|param|markdown)\b", source, re.I | re.M))


def _detect_language_from_source(source: str, default_lang: str = "sql") -> str:
    stripped = source.lstrip()
    if not stripped:
        return default_lang
    if re.match(r"^%%sql(?:[ \t]+[^\n]*)?\r?\n", stripped, re.I) or re.match(r"^%sql[ \t]+", stripped, re.I):
        return "sql"
    if re.match(r"^%%(?:bash|sh)\b", stripped, re.I) or re.match(r"^!(?!pip3?\b)\S+", stripped, re.I):
        return "shell"
    if (
        re.search(r"^(?:%pip3?|!pip3?)\s+", stripped, re.I | re.M)
        or re.search(r"^pip3?\s+install\b", stripped, re.I | re.M)
        or re.match(r"^%(?!sql\b)[a-zA-Z_][a-zA-Z0-9_]*\b", stripped)
    ):
        return "magic"
    if _is_colab_form_header(stripped) or _is_hash_comment_only(stripped):
        return "python"
    without_hash = "\n".join(ln for ln in stripped.splitlines() if not ln.strip().startswith("#")).lstrip()
    if (
        re.search(r"^\s*(?:from\s+[a-zA-Z_][\w.]*\s+import\b|import\s+[a-zA-Z_][\w.]*)", stripped, re.M)
        or re.search(r"^\s*(?:async\s+)?def\s+[a-zA-Z_]\w*\s*\(", stripped, re.M)
        or re.search(r"^\s*class\s+[a-zA-Z_]\w*(?:\s*\(|:)", stripped, re.M)
        or re.search(r"^\s*(?:try|except(?:\s+[\w., ()]+)?|finally|elif\b.*|else|for\s+.+\s+in\b.*|while\s+.+|with\s+.+\s+as\b.*)\s*:", without_hash, re.M)
        or re.search(r"\b(?:print|display|Markdown|asyncio|os\.environ|os\.getenv|google\.colab|google\.genai|IPython|pandas|numpy|matplotlib)\b", without_hash)
        or re.search(r"^\s*[a-zA-Z_]\w*\s*=\s*(?:['\"]|f['\"]|r['\"]|\{|\[|None\b|True\b|False\b|[a-zA-Z_][\w.]*\s*\()", without_hash, re.M)
    ):
        return "python"
    if (without_hash.startswith("{") and without_hash.endswith("}")) or (without_hash.startswith("[") and without_hash.endswith("]")):
        try:
            json.loads(without_hash)
            return "json"
        except Exception:
            pass
    if re.match(r"^(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|SHOW|DESCRIBE|DESC|EXPLAIN|MERGE|WITH\s+)", without_hash, re.I):
        return "sql"
    if stripped.startswith("#"):
        return "python"
    return default_lang


def _normalize_cell(raw: Any, idx: int, default_lang: str = "sql") -> dict[str, Any]:
    obj = raw if isinstance(raw, dict) else {}
    cell_type = "markdown" if obj.get("cell_type") == "markdown" else "code"
    meta = dict(obj.get("metadata") or {}) if isinstance(obj.get("metadata"), dict) else {}
    src_lines = _to_source_lines(obj.get("source") or [])
    src_text = _source_text(src_lines)
    if cell_type == "code":
        explicit = str(meta.get("language") or "").lower()
        meta["language"] = explicit if explicit in _VALID_LANGS else _detect_language_from_source(src_text, default_lang)
    raw_outputs = obj.get("outputs") if isinstance(obj.get("outputs"), list) else []
    outputs = [o for o in (_sanitize_output(item) for item in raw_outputs[:100]) if o is not None]
    raw_id = str(obj.get("id") or f"cell-{uuid.uuid4().hex[:8]}-{idx}")
    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "-", raw_id)[:64]
    return {
        "id": safe_id,
        "cell_type": cell_type,
        "source": src_lines,
        "execution_count": obj.get("execution_count") if (cell_type == "code" and isinstance(obj.get("execution_count"), int)) else None,
        "outputs": outputs if cell_type == "code" else [],
        "metadata": meta,
    }


def _detect_magic(source: str, declared_language: str = "sql") -> tuple[str, str]:
    stripped = source.lstrip()
    block_match = re.match(r"^%%sql(?:[ \t]+[^\n]*)?\r?\n([\s\S]*)$", stripped, re.I)
    if block_match:
        return "sql", block_match.group(1).strip()
    line_match = re.match(r"^%sql[ \t]+([\s\S]+)$", stripped, re.I)
    if line_match:
        return "sql", line_match.group(1).strip()
    if re.search(r"^(?:%pip3?|!pip3?)\s+", stripped, re.I | re.M) or re.search(r"^pip3?\s+install\b", stripped, re.I | re.M):
        return "magic", stripped
    if re.match(r"^%%(?:bash|sh)\b", stripped, re.I) or re.match(r"^!\S+", stripped):
        return "shell", stripped
    if re.match(r"^%(?!sql\b)[a-zA-Z_][a-zA-Z0-9_]*\b", stripped):
        return "magic", stripped
    if declared_language in {"json", "shell", "magic"}:
        return declared_language, source
    detected = _detect_language_from_source(stripped, declared_language)
    if declared_language == "sql" and detected in {"python", "magic", "shell"}:
        return detected, source
    return ("python" if declared_language == "python" else "sql"), source


def _mask_cell(col_name: str, val: Any) -> Any:
    if val is None:
        return None
    s = str(val)
    if "mail" in col_name.lower() and "@" in s:
        local, dom = s.split("@", 1)
        return f"{local[:1]}***@{dom}"
    return "***MASKED***"


def _serialize_notebook(row: NotebookRecord) -> dict[str, Any]:
    return {
        "id": row.id,
        "title": row.title,
        "connectionId": row.connection_id,
        "warehouseId": row.warehouse_id,
        "nbformat": 4,
        "nbformat_minor": row.nbformat_minor or 5,
        "metadata": row.metadata_json or {},
        "cells": row.cells_json or [],
        "createdAt": row.created_at.isoformat() if row.created_at else datetime.now(timezone.utc).isoformat(),
        "updatedAt": row.updated_at.isoformat() if row.updated_at else datetime.now(timezone.utc).isoformat(),
    }


def _summarize_notebook(row: NotebookRecord) -> dict[str, Any]:
    meta = row.metadata_json or {}
    ks = meta.get("kernelspec") if isinstance(meta.get("kernelspec"), dict) else {}
    return {
        "id": row.id,
        "title": row.title,
        "connectionId": row.connection_id,
        "warehouseId": row.warehouse_id,
        "cellCount": len(row.cells_json or []),
        "kernelName": ks.get("display_name") or "ForgeBox Kernel",
        "createdAt": row.created_at.isoformat() if row.created_at else datetime.now(timezone.utc).isoformat(),
        "updatedAt": row.updated_at.isoformat() if row.updated_at else datetime.now(timezone.utc).isoformat(),
    }


def _require_db(db: Session | None) -> Session:
    if db is None:
        raise HTTPException(
            status_code=503,
            detail="storage_mode=ephemeral: DATABASE_URL is not configured. Configure DATABASE_URL to enable persistent notebooks.",
        )
    return db


async def _probe_gateway() -> bool:
    url = get_gateway_url()
    if not url:
        return False
    token = os.getenv("JUPYTER_GATEWAY_TOKEN", "").strip()
    headers = {"Authorization": f"token {token}"} if token else {}
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            resp = await client.get(f"{url}/api/status", headers=headers)
            return resp.status_code < 400
    except Exception:
        return False


async def _gateway_action(action: str, kernel_id: str | None = None, kernel_name: str = "python3") -> dict[str, Any]:
    url = get_gateway_url()
    if not url:
        return {"ok": False, "state": "disconnected", "message": "JUPYTER_GATEWAY_URL is not configured."}
    token = os.getenv("JUPYTER_GATEWAY_TOKEN", "").strip()
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"token {token}"

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            if action == "start":
                resp = await client.post(f"{url}/api/kernels", headers=headers, json={"name": kernel_name})
                if resp.status_code >= 400:
                    return {"ok": False, "state": "error", "message": f"Gateway HTTP {resp.status_code}"}
                data = resp.json()
                return {
                    "ok": True,
                    "kernelId": data.get("id"),
                    "state": "busy" if data.get("execution_state") == "busy" else "idle",
                    "message": "Jupyter Kernel Gateway session started.",
                }
            if not kernel_id:
                return {"ok": False, "state": "error", "message": "kernelId is required."}
            if action == "delete":
                resp = await client.delete(f"{url}/api/kernels/{kernel_id}", headers=headers)
                return {"ok": resp.status_code in {200, 204, 404}, "state": "disconnected", "message": "Kernel terminated."}
            resp = await client.post(f"{url}/api/kernels/{kernel_id}/{action}", headers=headers)
            return {
                "ok": resp.status_code < 400,
                "kernelId": kernel_id,
                "state": "idle" if resp.status_code < 400 else "error",
                "message": f"Kernel {action} acknowledged." if resp.status_code < 400 else f"Gateway HTTP {resp.status_code}",
            }
    except Exception as exc:
        return {"ok": False, "state": "error", "message": f"Jupyter Gateway unreachable: {type(exc).__name__}"}


def _redact_secrets_in_text(text_val: str, secrets: dict[str, str] | None) -> str:
    if not text_val or not secrets:
        return text_val
    out = text_val
    for val in secrets.values():
        if val and len(val) >= 6 and val in out:
            out = out.replace(val, "[REDACTED_SECRET]")
    return out


def _redact_output(output: dict[str, Any], secrets: dict[str, str] | None) -> dict[str, Any]:
    if not secrets:
        return output
    kind = output.get("output_type")
    if kind == "stream":
        output["text"] = [_redact_secrets_in_text(str(t), secrets) for t in (output.get("text") or [])]
    elif kind == "error":
        output["evalue"] = _redact_secrets_in_text(str(output.get("evalue") or ""), secrets)
        output["traceback"] = [_redact_secrets_in_text(str(t), secrets) for t in (output.get("traceback") or [])]
    elif kind in {"display_data", "execute_result"} and isinstance(output.get("data"), dict):
        plain = output["data"].get("text/plain")
        if isinstance(plain, list):
            output["data"]["text/plain"] = [_redact_secrets_in_text(str(t), secrets) for t in plain]
    return output


async def _execute_python_on_gateway(
    kernel_id: str,
    code: str,
    timeout_s: float,
    secrets: dict[str, str] | None = None,
) -> tuple[list[dict[str, Any]], str]:
    """Execute Python 3 / %pip code over Jupyter Kernel Gateway WebSocket channels with secret sync & redaction."""
    base_url = get_gateway_url()
    if not base_url:
        return (
            [
                {
                    "output_type": "error",
                    "ename": "KernelGatewayError",
                    "evalue": "JUPYTER_GATEWAY_URL is not configured.",
                    "traceback": ["KernelGatewayError: JUPYTER_GATEWAY_URL is not configured."],
                }
            ],
            "error",
        )
    try:
        import websockets  # type: ignore[import-not-found]
    except ImportError:
        return (
            [
                {
                    "output_type": "error",
                    "ename": "DependencyMissingError",
                    "evalue": "Package 'websockets' is required for Python execution on jupyter_gateway.",
                    "traceback": ["Install websockets (included in backend/requirements.txt)."],
                }
            ],
            "error",
        )

    ws_base = base_url.replace("https://", "wss://", 1).replace("http://", "ws://", 1)
    token = os.getenv("JUPYTER_GATEWAY_TOKEN", "").strip()
    ws_url = f"{ws_base}/api/kernels/{kernel_id}/channels"
    if token:
        ws_url = f"{ws_url}?token={token}"

    session_id = uuid.uuid4().hex

    def _build_execute_msg(req_id: str, payload_code: str, silent: bool = False) -> dict[str, Any]:
        return {
            "header": {
                "msg_id": req_id,
                "username": "forgebox",
                "session": session_id,
                "msg_type": "execute_request",
                "version": "5.3",
            },
            "parent_header": {},
            "metadata": {},
            "content": {
                "code": payload_code,
                "silent": silent,
                "store_history": not silent,
                "user_expressions": {},
                "allow_stdin": False,
                "stop_on_error": True,
            },
            "channel": "shell",
        }

    msg_id = uuid.uuid4().hex
    outputs: list[dict[str, Any]] = []
    status = "ok"
    deadline = time.monotonic() + timeout_s
    connect_kwargs: dict[str, Any] = {"open_timeout": 5.0, "max_size": 2_000_000}
    if token:
        connect_kwargs["additional_headers"] = {"Authorization": f"token {token}"}

    try:
        try:
            ws_ctx = websockets.connect(ws_url, **connect_kwargs)
        except TypeError:
            connect_kwargs.pop("additional_headers", None)
            ws_ctx = websockets.connect(ws_url, **connect_kwargs)

        async with ws_ctx as ws:
            # Silent sync of authorized ForgeBox secrets + google namespace refresh (never echoed/logged)
            if secrets is not None:
                sync_id = uuid.uuid4().hex
                sync_code = (
                    f"__FORGEBOX_SECRETS__ = {json.dumps(secrets)}\n"
                    "try:\n"
                    "  import importlib\n"
                    "  importlib.invalidate_caches()\n"
                    "  if '_sync_google_namespace' in globals(): _sync_google_namespace()\n"
                    "except Exception:\n"
                    "  pass\n"
                )
                await ws.send(json.dumps(_build_execute_msg(sync_id, sync_code, silent=True)))
                sync_deadline = time.monotonic() + 5.0
                while time.monotonic() < sync_deadline:
                    raw_sync = await asyncio.wait_for(ws.recv(), timeout=max(0.1, sync_deadline - time.monotonic()))
                    sync_msg = json.loads(raw_sync)
                    if (sync_msg.get("parent_header") or {}).get("msg_id") == sync_id and (
                        (sync_msg.get("header") or {}).get("msg_type") == "execute_reply"
                    ):
                        break

            await ws.send(json.dumps(_build_execute_msg(msg_id, code, silent=False)))
            while time.monotonic() < deadline:
                remaining = max(0.1, deadline - time.monotonic())
                raw_msg = await asyncio.wait_for(ws.recv(), timeout=remaining)
                msg = json.loads(raw_msg)
                parent_id = (msg.get("parent_header") or {}).get("msg_id")
                if parent_id != msg_id:
                    continue
                msg_type = (msg.get("header") or {}).get("msg_type") or msg.get("msg_type")
                content = msg.get("content") or {}
                if msg_type == "stream":
                    sanitized = _sanitize_output(
                        {"output_type": "stream", "name": content.get("name", "stdout"), "text": content.get("text", "")}
                    )
                    if sanitized:
                        outputs.append(_redact_output(sanitized, secrets))
                elif msg_type in {"display_data", "execute_result"}:
                    sanitized = _sanitize_output(
                        {
                            "output_type": msg_type,
                            "execution_count": content.get("execution_count"),
                            "data": content.get("data") or {},
                            "metadata": content.get("metadata") or {},
                        }
                    )
                    if sanitized:
                        outputs.append(_redact_output(sanitized, secrets))
                elif msg_type == "error":
                    status = "error"
                    sanitized = _sanitize_output(
                        {
                            "output_type": "error",
                            "ename": content.get("ename", "PythonError"),
                            "evalue": content.get("evalue", ""),
                            "traceback": content.get("traceback") or [],
                        }
                    )
                    if sanitized:
                        outputs.append(_redact_output(sanitized, secrets))
                elif msg_type == "execute_reply":
                    if content.get("status") == "error":
                        status = "error"
                    break
    except asyncio.TimeoutError:
        status = "error"
        outputs.append(
            {
                "output_type": "error",
                "ename": "TimeoutError",
                "evalue": f"Kernel execution timed out after {int(timeout_s)}s",
                "traceback": [f"TimeoutError: Execution exceeded {int(timeout_s)}s limit."],
            }
        )
    except Exception as exc:
        status = "error"
        outputs.append(
            {
                "output_type": "error",
                "ename": "KernelGatewayError",
                "evalue": _redact_secrets_in_text(str(exc), secrets),
                "traceback": [f"KernelGatewayError: {type(exc).__name__}: {_redact_secrets_in_text(str(exc), secrets)}"],
            }
        )

    return outputs, status


# ------------------------------------------------------------------------------
# Kernels Routes (defined before /{notebook_id} to avoid route shadowing)
# ------------------------------------------------------------------------------


@router.get("/kernels")
async def list_kernels(request: Request, notebookId: str | None = None) -> dict[str, Any]:
    mode = get_kernel_mode()
    user_id = _resolve_user_id(request)
    configured = get_gateway_url() is not None
    reachable = await _probe_gateway() if (mode == "jupyter_gateway" and configured) else False
    runtime = python_kernel_manager.get_runtime_info()
    local_status = (
        python_kernel_manager.get_kernel_status(user_id, notebookId.strip())
        if (mode == "local_python" and notebookId and notebookId.strip())
        else None
    )
    return {
        "mode": mode,
        "gatewayConfigured": configured,
        "gatewayReachable": reachable,
        "localPythonAvailable": runtime["available"],
        "pipAvailable": runtime["pipBootstrapped"],
        "activePythonSessions": runtime["activeSessions"],
        "kernelStatus": local_status,
        "limits": get_notebook_limits(),
        "kernels": list(_KERNEL_SESSIONS.values()),
    }


@router.post("/kernels")
async def manage_kernel(request: Request) -> JSONResponse:
    body = await request.json()
    user_id = _resolve_user_id(request)
    action = str(body.get("action") or "start").lower()
    kernel_id = body.get("kernelId")
    notebook_id = body.get("notebookId")
    nb_key = str(notebook_id) if notebook_id else "__default__"
    kernel_name = str(body.get("name") or "python3")[:64]
    mode = get_kernel_mode()
    now_iso = datetime.now(timezone.utc).isoformat()

    if action in {"start", "connect", "reconnect"}:
        kid = f"kern-{user_id}-{nb_key}"
        state = "idle"
        msg = "Kernel ready."
        py_ver = ""
        pip_ok = False
        if mode == "local_python":
            try:
                if action == "reconnect":
                    res = await python_kernel_manager.restart_kernel(user_id, nb_key)
                    py_ver = str(res.get("pythonVersion") or "")
                    pip_ok = bool(res.get("pipAvailable"))
                    state = str(res.get("state") or "idle")
                    msg = f"Python {py_ver} kernel reconnected."
                else:
                    res = await python_kernel_manager.start_kernel(user_id, nb_key)
                    py_ver = str(res.get("pythonVersion") or "")
                    pip_ok = bool(res.get("pipAvailable"))
                    state = str(res.get("state") or "idle")
                    msg = f"Python {py_ver} isolated kernel connected."
            except Exception as exc:
                state = "error"
                msg = str(exc) or "Failed to start local Python kernel."
        elif mode == "jupyter_gateway":
            gw = await _gateway_action("start", kernel_name=kernel_name)
            if gw.get("ok") and gw.get("kernelId"):
                kid = str(gw["kernelId"])
                state = str(gw.get("state") or "idle")
                msg = str(gw.get("message") or "")
            else:
                state = "error"
                msg = str(gw.get("message") or "Gateway unavailable")
        else:
            msg = "mock_sql mode active (serverless without external kernel gateway)."

        session_obj = {
            "id": kid,
            "name": kernel_name,
            "notebookId": notebook_id,
            "mode": mode,
            "state": state,
            "executionCount": 0,
            "lastActivity": now_iso,
            "message": msg,
        }
        _KERNEL_SESSIONS[kid] = session_obj
        return JSONResponse(
            status_code=201 if action == "start" else 200,
            content={
                "kernel": session_obj,
                "ok": state != "error",
                "pythonVersion": py_ver,
                "pipAvailable": pip_ok,
                "message": msg,
            },
        )

    target = _KERNEL_SESSIONS.get(str(kernel_id)) if kernel_id else next(
        (k for k in _KERNEL_SESSIONS.values() if k.get("notebookId") == notebook_id),
        None,
    )
    if action == "interrupt":
        if notebook_id:
            _CANCELLED_CELLS.add(str(notebook_id))
        msg = "Interrupt signal sent."
        if mode == "local_python":
            hit = python_kernel_manager.interrupt_kernel(user_id, nb_key)
            msg = "SIGINT sent to Python kernel." if hit else "No running Python kernel to interrupt."
        elif mode == "jupyter_gateway" and target:
            gw = await _gateway_action("interrupt", target["id"])
            msg = str(gw.get("message") or msg)
        if target:
            target["state"] = "idle"
            target["lastActivity"] = now_iso
            target["message"] = msg
        return JSONResponse(content={"ok": True, "action": "interrupt", "kernel": target, "message": msg})

    if action == "restart":
        msg = "Kernel restarted."
        py_ver = ""
        if mode == "local_python":
            res = await python_kernel_manager.restart_kernel(user_id, nb_key)
            py_ver = str(res.get("pythonVersion") or "")
            msg = f"Python {py_ver} kernel restarted (fresh state)."
        elif mode == "jupyter_gateway" and target:
            gw = await _gateway_action("restart", target["id"])
            msg = str(gw.get("message") or msg)
        if target:
            target["executionCount"] = 0
            target["state"] = "idle"
            target["lastActivity"] = now_iso
            target["message"] = msg
        return JSONResponse(
            content={"ok": True, "action": "restart", "pythonVersion": py_ver, "kernel": target, "message": msg}
        )

    if action == "shutdown":
        if mode == "local_python":
            await python_kernel_manager.shutdown_kernel(user_id, nb_key)
        elif mode == "jupyter_gateway" and target:
            await _gateway_action("delete", target["id"])
        if target:
            _KERNEL_SESSIONS.pop(target["id"], None)
        return JSONResponse(content={"ok": True, "action": "shutdown", "message": "Kernel session closed."})

    raise HTTPException(status_code=400, detail=f"Unsupported kernel action: {action}")


@router.delete("/kernels")
async def delete_kernels(request: Request, kernelId: str | None = None, notebookId: str | None = None) -> dict[str, Any]:
    mode = get_kernel_mode()
    user_id = _resolve_user_id(request)
    if mode == "local_python" and notebookId:
        await python_kernel_manager.shutdown_kernel(user_id, notebookId)
    if kernelId:
        if mode == "jupyter_gateway":
            await _gateway_action("delete", kernelId)
        _KERNEL_SESSIONS.pop(kernelId, None)
        return {"deleted": True, "kernelId": kernelId}
    for kid in list(_KERNEL_SESSIONS.keys()):
        if mode == "jupyter_gateway":
            await _gateway_action("delete", kid)
        _KERNEL_SESSIONS.pop(kid, None)
    return {"deleted": True}


# ------------------------------------------------------------------------------
# Isolated Python Package Manager (/api/notebooks/packages)
# ------------------------------------------------------------------------------


@router.get("/packages")
async def list_packages() -> dict[str, Any]:
    if get_kernel_mode() != "local_python":
        return {"packages": [], "pipAvailable": False, "pythonVersion": ""}
    try:
        return await python_kernel_manager.list_packages()
    except Exception as exc:
        return {"packages": [], "pipAvailable": False, "pythonVersion": "", "error": str(exc)}


@router.post("/packages/install")
async def install_packages(request: Request) -> JSONResponse:
    if get_kernel_mode() != "local_python":
        return JSONResponse(
            status_code=400,
            content={
                "status": "error",
                "outputs": [
                    {
                        "output_type": "error",
                        "ename": "PackageInstallUnavailableError",
                        "evalue": "Package installation requires a persistent Python runtime (Railway/Docker).",
                        "traceback": ["Deploy the FastAPI backend on Railway with NOTEBOOK_KERNEL_MODE=local_python."],
                    }
                ],
                "durationMs": 0,
                "packages": [],
            },
        )
    body = await request.json()
    raw = str(body.get("spec") or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Package specification is required (e.g. google-genai>=1.0.0).")
    upgrade = bool(body.get("upgrade", True))
    specs = [s for s in raw.split() if s]
    args = (["--upgrade"] + specs) if upgrade else specs
    res = await python_kernel_manager.install_packages(args)
    return JSONResponse(status_code=200 if res.get("status") == "ok" else 400, content=res)


@router.post("/packages/uninstall")
async def uninstall_package(request: Request) -> JSONResponse:
    if get_kernel_mode() != "local_python":
        return JSONResponse(
            status_code=400,
            content={"status": "error", "message": "Requires NOTEBOOK_KERNEL_MODE=local_python.", "packages": []},
        )
    body = await request.json()
    pkg_name = str(body.get("package") or "").strip()
    if not pkg_name:
        raise HTTPException(status_code=400, detail="Package name is required.")
    res = await python_kernel_manager.uninstall_package(pkg_name)
    return JSONResponse(status_code=200 if res.get("status") == "ok" else 400, content=res)


# ------------------------------------------------------------------------------
# Write-only Notebook Secrets (/api/notebooks/secrets) — google.colab.userdata
# ------------------------------------------------------------------------------


@router.get("/secrets")
async def list_notebook_secrets(request: Request) -> dict[str, Any]:
    user_id = _resolve_user_id(request)
    return {"secrets": python_kernel_manager.list_secrets(user_id)}


@router.put("/secrets/{key}")
async def save_notebook_secret(key: str, request: Request) -> dict[str, Any]:
    user_id = _resolve_user_id(request)
    body = await request.json()
    value = body.get("value") if isinstance(body.get("value"), str) else ""
    try:
        saved = python_kernel_manager.set_secret(user_id, key, value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"secret": saved, "secrets": python_kernel_manager.list_secrets(user_id)}


@router.delete("/secrets/{key}")
async def delete_notebook_secret(key: str, request: Request) -> dict[str, Any]:
    user_id = _resolve_user_id(request)
    deleted = python_kernel_manager.delete_secret(user_id, key)
    return {"deleted": deleted, "secrets": python_kernel_manager.list_secrets(user_id)}


# ------------------------------------------------------------------------------
# Import (.ipynb)
# ------------------------------------------------------------------------------


@router.post("/import", status_code=201)
async def import_notebook(request: Request, db: Session | None = Depends(get_db)) -> dict[str, Any]:
    session = _require_db(db)
    body = await request.json()
    raw = body.get("notebook") or body.get("content")
    if raw is None:
        raise HTTPException(status_code=400, detail="Missing notebook payload.")
    if isinstance(raw, str):
        if len(raw) > NOTEBOOK_MAX_BYTES:
            raise HTTPException(status_code=400, detail=f"Notebook file exceeds {_MAX_MB} MB limit.")
        payload = json.loads(raw)
    else:
        payload = raw
    if not isinstance(payload, dict) or not isinstance(payload.get("cells"), list):
        raise HTTPException(status_code=400, detail="Invalid .ipynb format: 'cells' array required.")
    if payload.get("nbformat") is not None and int(payload.get("nbformat")) != 4:
        raise HTTPException(status_code=400, detail="Only nbformat 4.x notebooks are supported.")
    if len(payload["cells"]) > NOTEBOOK_MAX_CELLS:
        raise HTTPException(status_code=400, detail=f"Notebook exceeds {NOTEBOOK_MAX_CELLS} cells limit.")

    meta = payload.get("metadata") if isinstance(payload.get("metadata"), dict) else {}
    fb_meta = meta.get("forgebox") if isinstance(meta.get("forgebox"), dict) else {}
    ks = meta.get("kernelspec") if isinstance(meta.get("kernelspec"), dict) else {}
    li = meta.get("language_info") if isinstance(meta.get("language_info"), dict) else {}
    raw_nb_lang = str(ks.get("language") or li.get("name") or "").lower()
    default_lang = "python" if "python" in raw_nb_lang else "sql"
    title = re.sub(r"\.ipynb$", "", str(body.get("title") or fb_meta.get("title") or "Imported Notebook"), flags=re.I).strip() or "Imported Notebook"
    rec = NotebookRecord(
        id=f"nb-{uuid.uuid4().hex[:10]}",
        title=title[:160],
        connection_id=fb_meta.get("connectionId"),
        warehouse_id=fb_meta.get("warehouseId"),
        nbformat_minor=int(payload.get("nbformat_minor") or 5),
        metadata_json=meta,
        cells_json=[_normalize_cell(c, idx, default_lang) for idx, c in enumerate(payload["cells"])],
    )
    session.add(rec)
    session.commit()
    session.refresh(rec)
    return {"notebook": _serialize_notebook(rec)}


# ------------------------------------------------------------------------------
# Notebooks CRUD
# ------------------------------------------------------------------------------


@router.get("")
@router.get("/")
def list_notebooks(db: Session | None = Depends(get_db)) -> dict[str, Any]:
    if db is None:
        return {"notebooks": [], "kernelMode": get_kernel_mode(), "limits": get_notebook_limits()}
    rows = db.scalars(select(NotebookRecord).order_by(desc(NotebookRecord.updated_at))).all()
    return {
        "notebooks": [_summarize_notebook(r) for r in rows],
        "kernelMode": get_kernel_mode(),
        "limits": get_notebook_limits(),
    }


@router.post("", status_code=201)
@router.post("/", status_code=201)
async def create_notebook(request: Request, db: Session | None = Depends(get_db)) -> dict[str, Any]:
    session = _require_db(db)
    body = await request.json()
    title = str(body.get("title") or "Untitled Notebook").strip()[:160] or "Untitled Notebook"
    raw_cells = body.get("cells") if isinstance(body.get("cells"), list) else []
    if len(raw_cells) > NOTEBOOK_MAX_CELLS:
        raise HTTPException(status_code=400, detail=f"Notebook exceeds {NOTEBOOK_MAX_CELLS} cells limit.")
    mode = get_kernel_mode()
    meta = body.get("metadata") if isinstance(body.get("metadata"), dict) else {
        "kernelspec": {
            "name": "forgebox-sql-python",
            "display_name": "Python 3 + SQL (Jupyter Gateway)" if mode == "jupyter_gateway" else "SQL + Python (mock_sql)",
            "language": "python",
        },
        "language_info": {"name": "python", "version": "3.12"},
        "forgebox": {
            "connectionId": body.get("connectionId"),
            "warehouseId": body.get("warehouseId"),
            "kernelMode": mode,
        },
    }
    rec = NotebookRecord(
        id=f"nb-{uuid.uuid4().hex[:10]}",
        title=title,
        connection_id=body.get("connectionId"),
        warehouse_id=body.get("warehouseId"),
        nbformat_minor=5,
        metadata_json=meta,
        cells_json=[_normalize_cell(c, idx) for idx, c in enumerate(raw_cells)],
    )
    session.add(rec)
    session.commit()
    session.refresh(rec)
    return {"notebook": _serialize_notebook(rec)}


@router.get("/{notebook_id}")
def get_notebook(notebook_id: str, db: Session | None = Depends(get_db)) -> dict[str, Any]:
    session = _require_db(db)
    rec = session.get(NotebookRecord, notebook_id)
    if rec is None:
        raise HTTPException(status_code=404, detail="Notebook not found")
    return {"notebook": _serialize_notebook(rec)}


@router.patch("/{notebook_id}")
@router.put("/{notebook_id}")
async def update_notebook(notebook_id: str, request: Request, db: Session | None = Depends(get_db)) -> dict[str, Any]:
    session = _require_db(db)
    rec = session.get(NotebookRecord, notebook_id)
    if rec is None:
        raise HTTPException(status_code=404, detail="Notebook not found")
    body = await request.json()
    if isinstance(body.get("title"), str) and body["title"].strip():
        rec.title = body["title"].strip()[:160]
    if "connectionId" in body:
        rec.connection_id = body.get("connectionId")
    if "warehouseId" in body:
        rec.warehouse_id = body.get("warehouseId")
    if isinstance(body.get("cells"), list):
        if len(body["cells"]) > NOTEBOOK_MAX_CELLS:
            raise HTTPException(status_code=400, detail=f"Notebook exceeds {NOTEBOOK_MAX_CELLS} cells limit.")
        rec.cells_json = [_normalize_cell(c, idx) for idx, c in enumerate(body["cells"])]
    rec.updated_at = datetime.now(timezone.utc)
    session.commit()
    session.refresh(rec)
    return {"notebook": _serialize_notebook(rec)}


@router.delete("/{notebook_id}")
def delete_notebook(notebook_id: str, db: Session | None = Depends(get_db)) -> dict[str, bool]:
    session = _require_db(db)
    rec = session.get(NotebookRecord, notebook_id)
    if rec is not None:
        session.delete(rec)
        session.commit()
    return {"deleted": True}


@router.get("/{notebook_id}/export")
def export_notebook(notebook_id: str, db: Session | None = Depends(get_db)) -> JSONResponse:
    session = _require_db(db)
    rec = session.get(NotebookRecord, notebook_id)
    if rec is None:
        raise HTTPException(status_code=404, detail="Notebook not found")
    safe_name = re.sub(r"[^a-zA-Z0-9._-]+", "_", rec.title)[:80] or "notebook"
    payload = {
        "nbformat": 4,
        "nbformat_minor": rec.nbformat_minor or 5,
        "metadata": {
            **(rec.metadata_json or {}),
            "forgebox": {
                **((rec.metadata_json or {}).get("forgebox") or {}),
                "id": rec.id,
                "title": rec.title,
                "connectionId": rec.connection_id,
                "warehouseId": rec.warehouse_id,
            },
        },
        "cells": [
            {
                "id": c["id"],
                "cell_type": c["cell_type"],
                "source": c["source"],
                "metadata": c.get("metadata") or {},
                **({"execution_count": c.get("execution_count"), "outputs": c.get("outputs") or []} if c["cell_type"] == "code" else {}),
            }
            for c in (rec.cells_json or [])
        ],
    }
    return JSONResponse(
        content=payload,
        media_type="application/x-ipynb+json",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.ipynb"'},
    )


# ------------------------------------------------------------------------------
# Cell Execution
# ------------------------------------------------------------------------------


@router.post("/{notebook_id}/cells/{cell_id}/execute")
async def execute_cell(
    notebook_id: str,
    cell_id: str,
    request: Request,
    db: Session | None = Depends(get_db),
) -> dict[str, Any]:
    session = _require_db(db)
    rec = session.get(NotebookRecord, notebook_id)
    if rec is None:
        raise HTTPException(status_code=404, detail="Notebook not found")

    body = await request.json()
    cells = list(rec.cells_json or [])
    cell = next((c for c in cells if c.get("id") == cell_id), None)
    if cell is None:
        if "source" in body:
            cell = _normalize_cell(
                {
                    "id": cell_id,
                    "cell_type": "code",
                    "source": body["source"],
                    "metadata": {"language": "python" if body.get("language") == "python" else "sql"},
                },
                len(cells),
            )
            cells.append(cell)
        else:
            raise HTTPException(status_code=404, detail="Cell not found in notebook")

    if body.get("cell_type") == "code" and cell.get("cell_type") != "code":
        cell["cell_type"] = "code"
        cell["outputs"] = list(cell.get("outputs") or [])
        cell["metadata"] = dict(cell.get("metadata") or {})

    if cell.get("cell_type") != "code":
        raise HTTPException(status_code=400, detail="Only code cells can be executed")

    if "source" in body:
        cell["source"] = _to_source_lines(body["source"])
    meta = dict(cell.get("metadata") or {})
    body_lang = str(body.get("language") or "").lower()
    meta_lang = str(meta.get("language") or "").lower()
    declared_lang = body_lang if body_lang in _VALID_LANGS else (meta_lang if meta_lang in _VALID_LANGS else "sql")
    meta["language"] = declared_lang
    cell["metadata"] = meta

    src_text = _source_text(cell["source"])
    inline_uri = str(body.get("connectionUri") or body.get("connection_uri") or "").strip()
    effective_src = src_text
    magic_uri_match = re.match(r"^\s*%{1,2}sql\s+(\S+)(?:\r?\n|$)", src_text, re.I)
    if magic_uri_match and ("://" in magic_uri_match.group(1) or magic_uri_match.group(1).lower().startswith("jdbc:")):
        inline_uri = magic_uri_match.group(1)
        effective_src = src_text[magic_uri_match.end():]

    next_count = max([int(c.get("execution_count") or 0) for c in cells] + [0]) + 1
    mode = get_kernel_mode()
    limits = get_notebook_limits()
    started = time.perf_counter()
    masked_cols: list[str] = []
    outputs: list[dict[str, Any]] = []
    status = "ok"

    validated_uri_ok = False
    if inline_uri:
        parsed_uri = parse_connection_uri(inline_uri, include_secret=False)
        if not parsed_uri.get("ok") or (parsed_uri.get("host") and is_blocked_host(str(parsed_uri["host"]))):
            err_msg = (
                str(parsed_uri.get("error") or "Invalid connection URI")
                if not parsed_uri.get("ok")
                else f"Host '{parsed_uri.get('host')}' is blocked for security reasons."
            )
            duration_ms = max(1, int((time.perf_counter() - started) * 1000))
            err_outputs = [
                {
                    "output_type": "error",
                    "ename": "ConnectionUriError",
                    "evalue": err_msg,
                    "traceback": [f"ConnectionUriError: {err_msg}"],
                    "engine": "uri-guard",
                }
            ]
            cell["execution_count"] = next_count
            cell["outputs"] = err_outputs
            cell["metadata"]["lastDurationMs"] = duration_ms
            cell["metadata"]["lastExecutedAt"] = datetime.now(timezone.utc).isoformat()
            rec.cells_json = list(cells)
            flag_modified(rec, "cells_json")
            session.commit()
            return {
                "notebookId": rec.id,
                "cellId": cell["id"],
                "execution_count": next_count,
                "status": "error",
                "durationMs": duration_ms,
                "kernelMode": mode,
                "outputs": err_outputs,
                "maskedColumns": [],
                "cell": cell,
            }
        validated_uri_ok = True

    kind, exec_code = _detect_magic(effective_src, declared_lang)

    # Compute RBAC policy via request role header when AUTH_MODE=none
    req_role = (request.headers.get("x-forgebox-role") or "admin").strip().lower()
    is_priv = os.getenv("AUTH_MODE", "none").lower() == "none" and req_role in {"admin", "data-engineer"}

    if not exec_code.strip():
        outputs = []
    elif kind == "sql":
        conn_id = str(body.get("connectionId") or rec.connection_id or "")
        conn = session.get(ConnectionRecord, conn_id) if conn_id else None
        if conn is None and validated_uri_ok:
            conn = session.scalar(select(ConnectionRecord).limit(1))
        if conn is None:
            status = "error"
            outputs = [
                {
                    "output_type": "error",
                    "ename": "ConnectionRequiredError",
                    "evalue": "Select a valid ForgeBox database connection before running SQL cells.",
                    "traceback": ["ConnectionRequiredError: No active connection selected."],
                }
            ]
        elif _WRITE_DDL_RE.search(exec_code) and not is_priv:
            status = "error"
            outputs = [
                {
                    "output_type": "error",
                    "ename": "PermissionError",
                    "evalue": f"RBAC denied write/DDL execution for role '{req_role}'.",
                    "traceback": [f"PermissionError: Role '{req_role}' is read-only."],
                }
            ]
        else:
            wh_id = str(body.get("warehouseId") or rec.warehouse_id or "wh-s-analytics")
            wh = session.get(ComputeWarehouseRecord, wh_id)
            timeout_ms = min(limits["timeoutMs"], wh.statement_timeout_ms if wh else limits["timeoutMs"])
            max_rows = min(limits["maxRows"], wh.max_rows if wh else limits["maxRows"])
            try:
                session.execute(text(f"SET LOCAL statement_timeout = {int(timeout_ms)}"))
                res = session.execute(text(exec_code))
                if notebook_id in _CANCELLED_CELLS:
                    _CANCELLED_CELLS.discard(notebook_id)
                    status = "cancelled"
                    outputs = [
                        {
                            "output_type": "error",
                            "ename": "KeyboardInterrupt",
                            "evalue": "Execution interrupted by user.",
                            "traceback": ["KeyboardInterrupt: SQL cell execution cancelled."],
                        }
                    ]
                elif res.returns_rows:
                    keys = list(res.keys())
                    fetched = res.fetchmany(max_rows + 1)
                    truncated = len(fetched) > max_rows
                    fetched = fetched[:max_rows]
                    rows = []
                    for row in fetched:
                        out_row = []
                        for i, v in enumerate(row):
                            val = v.isoformat() if hasattr(v, "isoformat") else v
                            if not is_priv and _PII_RE.search(keys[i]):
                                out_row.append(_mask_cell(keys[i], val))
                            else:
                                out_row.append(val)
                        rows.append(out_row)
                    columns = []
                    for i, k in enumerate(keys):
                        masked = (not is_priv) and bool(_PII_RE.search(k))
                        if masked:
                            masked_cols.append(k)
                        columns.append(
                            {
                                "position": i,
                                "name": k,
                                "label": k,
                                "dataKind": "STRING",
                                "typeName": "TEXT",
                                "required": False,
                                "readOnly": True,
                                "masked": masked,
                            }
                        )
                    outputs = [
                        {
                            "output_type": "execute_result",
                            "execution_count": next_count,
                            "data": {
                                "text/plain": [f"{len(rows)} row(s) x {len(columns)} column(s)\n"],
                                "application/vnd.forgebox.table+json": {
                                    "columns": columns,
                                    "rows": rows,
                                    "totalRows": len(rows),
                                    "truncated": truncated,
                                    "maskedColumns": masked_cols or None,
                                    "statement": exec_code,
                                },
                            },
                            "metadata": {"truncated": truncated},
                        }
                    ]
                else:
                    session.commit()
                    outputs = [
                        {
                            "output_type": "stream",
                            "name": "stdout",
                            "text": [f"Statement executed. Affected rows: {max(0, res.rowcount or 0)}\n"],
                        }
                    ]
            except Exception as exc:
                session.rollback()
                status = "error"
                outputs = [
                    {
                        "output_type": "error",
                        "ename": type(exc).__name__,
                        "evalue": str(exc),
                        "traceback": [f"{type(exc).__name__}: {exc}"],
                    }
                ]
    elif kind == "json":
        try:
            parsed_json = json.loads(exec_code)
            outputs = [
                {
                    "output_type": "execute_result",
                    "execution_count": next_count,
                    "data": {
                        "application/json": parsed_json,
                        "text/plain": [json.dumps(parsed_json, indent=2)],
                    },
                    "metadata": {"engine": "json-validator"},
                }
            ]
        except Exception as exc:
            status = "error"
            outputs = [
                {
                    "output_type": "error",
                    "ename": "JSONSyntaxError",
                    "evalue": str(exc),
                    "traceback": [f"JSONSyntaxError: {exc}"],
                }
            ]
    elif kind in {"magic", "shell"}:
        is_pip_magic = bool(re.search(r"^\s*(?:%|!)?pip3?\s+", exec_code, re.I | re.M))
        user_id = _resolve_user_id(request)
        if mode == "local_python" and is_pip_magic:
            py_res = await python_kernel_manager.execute(
                user_id, notebook_id, exec_code, timeout_s=max(30.0, limits["timeoutMs"] / 1000.0)
            )
            status = py_res["status"]
            outputs = py_res["outputs"]
            if py_res.get("pythonVersion"):
                cell["metadata"]["lastEngine"] = f"python-{py_res['pythonVersion']}"
        elif mode == "jupyter_gateway" and is_pip_magic:
            kernel = next((k for k in _KERNEL_SESSIONS.values() if k.get("notebookId") == notebook_id), None)
            if kernel is None or kernel.get("state") == "error":
                gw = await _gateway_action("start", kernel_name="python3")
                if not gw.get("ok") or not gw.get("kernelId"):
                    status = "error"
                    outputs = [
                        {
                            "output_type": "error",
                            "ename": "KernelGatewayError",
                            "evalue": str(gw.get("message") or "Gateway unavailable"),
                            "traceback": [str(gw.get("message") or "Gateway unavailable")],
                        }
                    ]
                else:
                    kernel = {
                        "id": str(gw["kernelId"]),
                        "name": "python3",
                        "notebookId": notebook_id,
                        "mode": mode,
                        "state": "idle",
                        "executionCount": next_count,
                        "lastActivity": datetime.now(timezone.utc).isoformat(),
                    }
                    _KERNEL_SESSIONS[kernel["id"]] = kernel
            if kernel and status != "error":
                secrets_map = python_kernel_manager.get_secret_values(user_id)
                outputs, status = await _execute_python_on_gateway(
                    kernel["id"],
                    exec_code,
                    timeout_s=max(120.0, limits["timeoutMs"] / 1000.0),
                    secrets=secrets_map,
                )
                cell["metadata"]["lastEngine"] = "jupyter-gateway-python3"
        else:
            status = "error"
            outputs = [
                {
                    "output_type": "error",
                    "ename": "PackageInstallUnavailableError" if is_pip_magic else ("ShellExecutionRestrictedError" if kind == "shell" else "UnsupportedNotebookMagicError"),
                    "evalue": f"{kind.upper()} command intercepted and NOT sent to the SQL engine.",
                    "traceback": [
                        f"{exec_code.splitlines()[0][:120] if exec_code.splitlines() else exec_code}",
                        "Deploy the FastAPI backend on Railway (NOTEBOOK_KERNEL_MODE=local_python) or attach Jupyter Kernel Gateway.",
                    ],
                }
            ]
    else:
        if _is_hash_comment_only(exec_code):
            title_match = re.search(r"^[ \t]*#[ \t]*@title[ \t]*(.*)$", exec_code, re.I | re.M)
            label = title_match.group(1).strip() if title_match else "Python / Colab comment block"
            status = "ok"
            outputs = [
                {
                    "output_type": "stream",
                    "name": "stdout",
                    "text": [
                        f"[Comment-only cell — no executable statements] {label}\n",
                        "Nothing was sent to the SQL engine.\n",
                    ],
                }
            ]
        elif mode == "local_python":
            user_id = _resolve_user_id(request)
            py_res = await python_kernel_manager.execute(
                user_id, notebook_id, exec_code, timeout_s=max(30.0, limits["timeoutMs"] / 1000.0)
            )
            status = py_res["status"]
            outputs = py_res["outputs"]
            if py_res.get("pythonVersion"):
                cell["metadata"]["lastEngine"] = f"python-{py_res['pythonVersion']}"
        elif mode == "jupyter_gateway":
            user_id = _resolve_user_id(request)
            kernel = next((k for k in _KERNEL_SESSIONS.values() if k.get("notebookId") == notebook_id), None)
            if kernel is None or kernel.get("state") == "error":
                gw = await _gateway_action("start", kernel_name="python3")
                if not gw.get("ok") or not gw.get("kernelId"):
                    status = "error"
                    outputs = [
                        {
                            "output_type": "error",
                            "ename": "KernelGatewayError",
                            "evalue": str(gw.get("message") or "Gateway unavailable"),
                            "traceback": [str(gw.get("message") or "Gateway unavailable")],
                        }
                    ]
                else:
                    kernel = {
                        "id": str(gw["kernelId"]),
                        "name": "python3",
                        "notebookId": notebook_id,
                        "mode": mode,
                        "state": "idle",
                        "executionCount": next_count,
                        "lastActivity": datetime.now(timezone.utc).isoformat(),
                    }
                    _KERNEL_SESSIONS[kernel["id"]] = kernel
            if kernel and status != "error":
                secrets_map = python_kernel_manager.get_secret_values(user_id)
                outputs, status = await _execute_python_on_gateway(
                    kernel["id"],
                    exec_code,
                    timeout_s=max(30.0, limits["timeoutMs"] / 1000.0),
                    secrets=secrets_map,
                )
                cell["metadata"]["lastEngine"] = "jupyter-gateway-python3"
        elif re.search(r"\b(?:from|import)\s+google\.colab\b", exec_code):
            status = "error"
            outputs = [
                {
                    "output_type": "error",
                    "ename": "ColabEnvironmentUnavailableError",
                    "evalue": "Google Colab module(s) are not available in serverless mode.",
                    "traceback": [
                        "ColabEnvironmentUnavailableError: Deploy FastAPI on Railway with NOTEBOOK_KERNEL_MODE=local_python or jupyter_gateway.",
                        "No code was sent to SQL and no execution was simulated.",
                    ],
                }
            ]
        else:
            status = "error"
            outputs = [
                {
                    "output_type": "error",
                    "ename": "PythonKernelUnavailableError",
                    "evalue": "No real Python kernel is attached (NOTEBOOK_KERNEL_MODE=mock_sql).",
                    "traceback": [
                        "PythonKernelUnavailableError: Python code was NOT sent to the SQL engine.",
                        "Deploy the backend on Railway (NOTEBOOK_KERNEL_MODE=local_python) or configure JUPYTER_GATEWAY_URL.",
                    ],
                }
            ]

    duration_ms = max(1, int((time.perf_counter() - started) * 1000))
    now_iso = datetime.now(timezone.utc).isoformat()
    cell["execution_count"] = next_count
    cell["outputs"] = outputs
    cell["metadata"]["lastDurationMs"] = duration_ms
    cell["metadata"]["lastExecutedAt"] = now_iso
    rec.cells_json = list(cells)
    flag_modified(rec, "cells_json")
    rec.updated_at = datetime.now(timezone.utc)
    session.commit()

    return {
        "notebookId": rec.id,
        "cellId": cell["id"],
        "execution_count": next_count,
        "status": status,
        "durationMs": duration_ms,
        "kernelMode": mode,
        "outputs": outputs,
        "maskedColumns": masked_cols,
        "cell": cell,
    }
