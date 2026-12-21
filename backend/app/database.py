"""Serverless-ready PostgreSQL configuration with strict dev-only SQLite fallback."""

from __future__ import annotations

import hashlib
import os
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool, QueuePool


class Base(DeclarativeBase):
    """Base class for ForgeBox ORM models."""


_DEFAULT_SQLITE_REL_PATH = os.path.join(".data", "forgebox-dev.sqlite")


def _is_truthy(raw: str | None) -> bool:
    return (raw or "").strip().lower() in {"1", "true", "yes"}


def _normalize_database_url(raw_url: str | None) -> str | None:
    if not raw_url:
        return None
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


def is_serverless_runtime() -> bool:
    return bool(
        os.getenv("VERCEL")
        or os.getenv("VERCEL_ENV")
        or os.getenv("AWS_LAMBDA_FUNCTION_NAME")
        or _is_truthy(os.getenv("SERVERLESS"))
    )


def is_production_runtime() -> bool:
    node_env = (os.getenv("NODE_ENV") or "").strip().lower()
    app_env = (os.getenv("APP_ENV") or "").strip().lower()
    return node_env == "production" or app_env in {"production", "prod"}


def get_postgres_url() -> str | None:
    return _normalize_database_url(
        os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or os.getenv("POSTGRES_PRISMA_URL")
    )


def is_sqlite_fallback_allowed() -> bool:
    """Allow local SQLite fallback strictly in dev outside prod/serverless when Postgres URL is unset."""
    if get_postgres_url():
        return False
    if is_serverless_runtime() or is_production_runtime():
        return False
    node_env = (os.getenv("NODE_ENV") or "").strip().lower()
    app_env = (os.getenv("APP_ENV") or "").strip().lower()
    return node_env == "development" or app_env in {"dev", "development"} or _is_truthy(os.getenv("ALLOW_SQLITE_FALLBACK"))


def get_dev_sqlite_path() -> str:
    return (os.getenv("SQLITE_DEV_PATH") or "").strip() or _DEFAULT_SQLITE_REL_PATH


def get_database_url() -> str | None:
    pg_url = get_postgres_url()
    if pg_url:
        return pg_url
    if is_sqlite_fallback_allowed():
        sqlite_rel = get_dev_sqlite_path()
        abs_path = Path(sqlite_rel).resolve()
        abs_path.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{abs_path}"
    return None


_engine_lock = threading.Lock()
_engine: Engine | None = None
_engine_url: str | None = None
_session_factory: sessionmaker[Session] | None = None
_schema_initialized = False


def get_engine() -> Engine | None:
    global _engine, _engine_url, _session_factory, _schema_initialized
    db_url = get_database_url()
    if not db_url:
        return None

    if _engine is not None and _engine_url == db_url:
        return _engine

    with _engine_lock:
        if _engine is not None and _engine_url == db_url:
            return _engine

        is_sqlite = db_url.startswith("sqlite:")
        if is_sqlite:
            connect_args: dict[str, object] = {"check_same_thread": False}
            pool_kwargs: dict[str, object] = {"poolclass": NullPool}
        else:
            serverless = is_serverless_runtime()
            connect_args = {"connect_timeout": 5}
            if not serverless:
                # Keep TCP connections healthy for long-lived Docker/VPS workers
                pool_kwargs = {
                    "poolclass": QueuePool,
                    "pool_size": 5,
                    "max_overflow": 10,
                    "pool_pre_ping": True,
                    "pool_recycle": 300,
                }
            else:
                # Ephemeral serverless lambdas must not hold idle sockets across invocations
                pool_kwargs = {"poolclass": NullPool}

        _engine = create_engine(
            db_url,
            connect_args=connect_args,
            future=True,
            **pool_kwargs,
        )
        _engine_url = db_url
        _schema_initialized = False
        _session_factory = sessionmaker(bind=_engine, autoflush=False, autocommit=False, future=True)
        return _engine


_MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"
_FORBIDDEN_PORTABLE_RE = re.compile(
    r"\b(BIG)?SERIAL\b|\bJSONB\b|\bILIKE\b|\bNOW\s*\(\s*\)|\bAUTOINCREMENT\b|::\s*[a-z_]+",
    re.IGNORECASE,
)


def apply_portable_migrations(engine: Engine, migrations_dir: Path | None = None) -> str | None:
    """Apply versioned portable SQL migrations from backend/migrations/ on SQLite or PostgreSQL."""
    target_dir = migrations_dir or _MIGRATIONS_DIR
    if not target_dir.exists():
        return None
    sql_files = sorted(
        (p for p in target_dir.iterdir() if p.is_file() and re.match(r"^\d+_.+\.sql$", p.name)),
        key=lambda p: p.name,
    )
    if not sql_files:
        return None

    latest: str | None = None
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE IF NOT EXISTS fb_schema_migrations (
                  version TEXT PRIMARY KEY,
                  checksum TEXT NOT NULL,
                  applied_at TEXT NOT NULL
                )
                """
            )
        )
        rows = conn.execute(text("SELECT version, checksum FROM fb_schema_migrations")).fetchall()
        existing = {str(r[0]): str(r[1]) for r in rows}

        for path_obj in sql_files:
            raw_sql = path_obj.read_text(encoding="utf-8")
            uncommented = "\n".join(
                line for line in raw_sql.splitlines() if not line.strip().startswith("--")
            )
            if _FORBIDDEN_PORTABLE_RE.search(uncommented):
                raise ValueError(f"Non-portable SQL syntax detected in migration {path_obj.name}")
            checksum = hashlib.sha256(raw_sql.encode("utf-8")).hexdigest()[:16]
            version = path_obj.stem
            latest = version
            if version in existing:
                if existing[version] != checksum:
                    raise RuntimeError(
                        f"Migration checksum mismatch for {version}: expected {existing[version]}, got {checksum}"
                    )
                continue
            for stmt in (s.strip() for s in uncommented.split(";")):
                if stmt:
                    conn.execute(text(stmt))
            conn.execute(
                text(
                    "INSERT INTO fb_schema_migrations (version, checksum, applied_at) VALUES (:v, :c, :t)"
                ),
                {"v": version, "c": checksum, "t": datetime.now(timezone.utc).isoformat()},
            )
    return latest


def ensure_schema() -> bool:
    """Lazily initialize tables via portable migrations + ORM and seed defaults."""
    global _schema_initialized
    if _schema_initialized:
        return True

    engine = get_engine()
    if engine is None or _session_factory is None:
        return False

    with _engine_lock:
        if _schema_initialized:
            return True
        from app import models as _models  # noqa: F401
        from app.seed import seed_initial_data

        apply_portable_migrations(engine)
        Base.metadata.create_all(bind=engine)
        # Idempotent schema evolution for pre-existing PostgreSQL tables (skipped on SQLite)
        if engine.dialect.name == "postgresql":
            with engine.begin() as conn:
                for ddl in (
                    "ALTER TABLE fb_sql_history ADD COLUMN IF NOT EXISTS bytes_scanned INTEGER DEFAULT 0",
                    "ALTER TABLE fb_sql_history ADD COLUMN IF NOT EXISTS status VARCHAR(16) DEFAULT 'SUCCESS'",
                    "ALTER TABLE fb_sql_history ADD COLUMN IF NOT EXISTS warehouse_id VARCHAR(64)",
                    "ALTER TABLE fb_sql_history ADD COLUMN IF NOT EXISTS warehouse_name VARCHAR(120)",
                    "ALTER TABLE fb_sql_history ADD COLUMN IF NOT EXISTS explain_nodes JSON DEFAULT '[]'::json",
                    "ALTER TABLE fb_etl_pipelines ADD COLUMN IF NOT EXISTS trigger_type VARCHAR(16) DEFAULT 'manual'",
                    "ALTER TABLE fb_etl_pipelines ADD COLUMN IF NOT EXISTS schedule_cron VARCHAR(64)",
                    "ALTER TABLE fb_etl_pipelines ADD COLUMN IF NOT EXISTS max_retries INTEGER DEFAULT 1",
                    "ALTER TABLE fb_etl_pipelines ADD COLUMN IF NOT EXISTS tasks JSON DEFAULT '[]'::json",
                    "ALTER TABLE fb_etl_pipelines ADD COLUMN IF NOT EXISTS structured_logs JSON DEFAULT '[]'::json",
                    "ALTER TABLE fb_etl_pipelines ADD COLUMN IF NOT EXISTS schema_evolution_preview JSON DEFAULT '[]'::json",
                    "ALTER TABLE fb_connections ADD COLUMN IF NOT EXISTS has_password BOOLEAN DEFAULT FALSE",
                    "ALTER TABLE fb_connections ADD COLUMN IF NOT EXISTS encrypted_password TEXT",
                    "ALTER TABLE fb_connections ADD COLUMN IF NOT EXISTS encrypted_connection_string TEXT",
                    "ALTER TABLE fb_connections ADD COLUMN IF NOT EXISTS masked_connection_string TEXT",
                    "ALTER TABLE fb_connections ADD COLUMN IF NOT EXISTS connection_scheme VARCHAR(64)",
                    "ALTER TABLE fb_connections ADD COLUMN IF NOT EXISTS is_nosql BOOLEAN DEFAULT FALSE",
                ):
                    conn.execute(text(ddl))
        with _session_factory() as session:
            seed_initial_data(session)
        _schema_initialized = True
        return True


def get_db() -> Generator[Session | None, None, None]:
    """FastAPI dependency yielding a DB Session (PostgreSQL or dev-only SQLite fallback)."""
    engine = get_engine()
    if engine is None or _session_factory is None:
        yield None
        return

    ensure_schema()
    db = _session_factory()
    try:
        yield db
    finally:
        db.close()


def check_postgres_health() -> dict[str, str]:
    pg_url = get_postgres_url()
    if not pg_url:
        if is_sqlite_fallback_allowed():
            try:
                engine = get_engine()
                if engine is not None:
                    ensure_schema()
                    with engine.connect() as conn:
                        conn.execute(text("SELECT 1"))
                    return {
                        "postgres": "unconfigured",
                        "sqlite": "connected",
                        "sqlite_path": get_dev_sqlite_path(),
                    }
            except Exception as exc:  # pragma: no cover - runtime connectivity check
                return {"postgres": "unconfigured", "sqlite": f"error: {type(exc).__name__}"}
        return {"postgres": "unconfigured"}

    engine = get_engine()
    if engine is None:
        return {"postgres": "unconfigured"}
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"postgres": "connected"}
    except Exception as exc:  # pragma: no cover - runtime connectivity check
        return {"postgres": f"error: {type(exc).__name__}"}


def get_storage_mode(pg_status: dict[str, str] | None = None) -> str:
    """Return 'persistent' (PostgreSQL), 'sqlite_local' (dev fallback), or 'ephemeral'."""
    status = pg_status if pg_status is not None else check_postgres_health()
    if status.get("postgres") == "connected":
        return "persistent"
    if status.get("sqlite") == "connected":
        return "sqlite_local"
    return "ephemeral"
