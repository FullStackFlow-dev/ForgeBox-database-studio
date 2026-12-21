"""ForgeBox IPython startup hook for Jupyter Kernel Gateway.

1. Places isolated user packages directory (`/opt/forgebox_packages/site-packages`)
   first on `sys.path` and points `pip` installs there via `PIP_TARGET`.
2. Installs a namespace-safe `google.colab` compatibility shim backed strictly by
   ForgeBox per-session secrets (`__FORGEBOX_SECRETS__` injected silently by the
   backend over WebSocket — never fetched from private Google Colab accounts).
3. Raises explicit `ColabAPIUnavailableError` for unavailable Colab APIs
   (`drive`, `files`, `auth`).
"""

from __future__ import annotations

import os
import sys
import types
from pathlib import Path

_ENV_ROOT = Path(os.environ.get("FORGEBOX_PY_ENV", "/opt/forgebox_packages")).resolve()
_SITE_PACKAGES = _ENV_ROOT / "site-packages"
try:
    _SITE_PACKAGES.mkdir(parents=True, exist_ok=True)
except Exception:
    pass

if _SITE_PACKAGES.is_dir() and str(_SITE_PACKAGES) not in sys.path:
    sys.path.insert(0, str(_SITE_PACKAGES))

# Direct `%pip install` inside Jupyter to the isolated package folder
os.environ.setdefault("PIP_TARGET", str(_SITE_PACKAGES))
os.environ.setdefault("PIP_DISABLE_PIP_VERSION_CHECK", "1")
os.environ.setdefault("PIP_NO_CACHE_DIR", "1")

# Server-injected secrets dictionary (updated silently before cell execution)
if "__FORGEBOX_SECRETS__" not in globals() or not isinstance(globals().get("__FORGEBOX_SECRETS__"), dict):
    __FORGEBOX_SECRETS__: dict[str, str] = {}


def _sync_google_namespace() -> None:
    """Keep `google` namespace path synced so `from google import genai` resolves real wheels."""
    google_pkg = sys.modules.get("google")
    candidate = str(_SITE_PACKAGES / "google")
    if google_pkg is not None:
        existing = list(getattr(google_pkg, "__path__", []))
        if os.path.isdir(candidate) and candidate not in existing:
            existing.insert(0, candidate)
        google_pkg.__path__ = existing  # type: ignore[attr-defined]


class ColabAPIUnavailableError(RuntimeError):
    """Raised when a Google Colab-only API has no runtime equivalent in ForgeBox."""


def _register_forgebox_colab_shim() -> None:
    if "google" not in sys.modules:
        google_mod = types.ModuleType("google")
        site_google = str(_SITE_PACKAGES / "google")
        google_mod.__path__ = [site_google] if os.path.isdir(site_google) else []  # type: ignore[attr-defined]
        sys.modules["google"] = google_mod
    else:
        _sync_google_namespace()

    google_mod = sys.modules["google"]
    colab_mod = types.ModuleType("google.colab")
    colab_mod.__doc__ = (
        "ForgeBox compatibility layer for google.colab. "
        "Secrets map strictly to the ForgeBox Secrets Manager."
    )

    # google.colab.userdata
    userdata_mod = types.ModuleType("google.colab.userdata")

    class SecretNotFoundError(KeyError):
        pass

    class NotebookAccessError(PermissionError):
        pass

    def _userdata_get(key: str) -> str:
        clean = str(key or "").strip()
        secrets_map = globals().get("__FORGEBOX_SECRETS__") or {}
        if clean in secrets_map and secrets_map[clean]:
            return str(secrets_map[clean])
        env_val = os.environ.get(clean)
        if env_val:
            return env_val
        raise SecretNotFoundError(
            f"Secret '{clean}' is not configured in ForgeBox Secrets Manager. "
            "Add it via the Secrets button in the Notebook toolbar."
        )

    userdata_mod.SecretNotFoundError = SecretNotFoundError  # type: ignore[attr-defined]
    userdata_mod.NotebookAccessError = NotebookAccessError  # type: ignore[attr-defined]
    userdata_mod.get = _userdata_get  # type: ignore[attr-defined]
    colab_mod.userdata = userdata_mod  # type: ignore[attr-defined]
    sys.modules["google.colab.userdata"] = userdata_mod

    # Explicit stubs for Colab-only APIs unavailable outside Google Colab
    def _unavailable(api_name: str, alt: str) -> None:
        raise ColabAPIUnavailableError(
            f"{api_name} is unavailable outside Google Colab. {alt}"
        )

    drive_mod = types.ModuleType("google.colab.drive")
    drive_mod.mount = lambda *_a, **_kw: _unavailable(  # type: ignore[attr-defined]
        "google.colab.drive",
        "Use ForgeBox Connectors (S3/GCS/MinIO) or upload files via the workspace.",
    )
    colab_mod.drive = drive_mod  # type: ignore[attr-defined]
    sys.modules["google.colab.drive"] = drive_mod

    files_mod = types.ModuleType("google.colab.files")
    files_mod.upload = lambda *_a, **_kw: _unavailable(  # type: ignore[attr-defined]
        "google.colab.files.upload",
        "Import data via ForgeBox Connectors or Data Import.",
    )
    files_mod.download = lambda *_a, **_kw: _unavailable(  # type: ignore[attr-defined]
        "google.colab.files.download",
        "Export results from the ForgeBox Data Grid or Export menu.",
    )
    colab_mod.files = files_mod  # type: ignore[attr-defined]
    sys.modules["google.colab.files"] = files_mod

    auth_mod = types.ModuleType("google.colab.auth")
    auth_mod.authenticate_user = lambda *_a, **_kw: _unavailable(  # type: ignore[attr-defined]
        "google.colab.auth",
        "Configure Google Cloud credentials in ForgeBox server-side environment variables.",
    )
    colab_mod.auth = auth_mod  # type: ignore[attr-defined]
    sys.modules["google.colab.auth"] = auth_mod

    google_mod.colab = colab_mod  # type: ignore[attr-defined]
    sys.modules["google.colab"] = colab_mod


_register_forgebox_colab_shim()
