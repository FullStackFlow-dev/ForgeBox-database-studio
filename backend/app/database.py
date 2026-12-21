"""Serverless-ready PostgreSQL configuration for ForgeBox Enterprise FastAPI."""

from __future__ import annotations

import os
import threading
from typing import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool, QueuePool


class Base(DeclarativeBase):
    """Base class for ForgeBox PostgreSQL ORM models."""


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
        or os.getenv("SERVERLESS", "").lower() in {"1", "true", "yes"}
    )


def get_database_url() -> str | None:
    return _normalize_database_url(
        os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or os.getenv("POSTGRES_PRISMA_URL")
    )


_engine_lock = threading.Lock()
_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None
_schema_initialized = False


def get_engine() -> Engine | None:
    global _engine, _session_factory
    db_url = get_database_url()
    if not db_url:
        return None

    if _engine is not None:
        return _engine

    with _engine_lock:
        if _engine is not None:
            return _engine

        serverless = is_serverless_runtime()
        connect_args: dict[str, object] = {"connect_timeout": 5}
        if not serverless:
            # Keep TCP connections healthy for long-lived Docker/VPS workers
            pool_kwargs: dict[str, object] = {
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
        _session_factory = sessionmaker(bind=_engine, autoflush=False, autocommit=False, future=True)
        return _engine


def ensure_schema() -> bool:
    """Lazily initialize PostgreSQL tables and seed defaults without blocking cold import."""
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

        Base.metadata.create_all(bind=engine)
        # Idempotent schema evolution for pre-existing PostgreSQL tables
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
    """FastAPI dependency yielding a PostgreSQL Session when DATABASE_URL is configured."""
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
    engine = get_engine()
    if engine is None:
        return {"postgres": "unconfigured"}
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"postgres": "connected"}
    except Exception as exc:  # pragma: no cover - runtime connectivity check
        return {"postgres": f"error: {type(exc).__name__}"}
