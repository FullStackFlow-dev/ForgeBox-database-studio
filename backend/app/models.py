"""PostgreSQL ORM models for ForgeBox Enterprise Platform."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class ServerSettingsRecord(Base):
    __tablename__ = "fb_server_settings"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default="default")
    server_name: Mapped[str] = mapped_column(String(160), default="ForgeBox Database Studio Server")
    version: Mapped[str] = mapped_column(String(32), default="26.3.0")
    anonymous_access_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    supports_custom_connections: Mapped[bool] = mapped_column(Boolean, default=True)
    resource_manager_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    public_credentials_save_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    sql_result_set_rows_limit: Mapped[int] = mapped_column(Integer, default=100000)
    sql_max_running_queries: Mapped[int] = mapped_column(Integer, default=100)
    theme: Mapped[str] = mapped_column(String(16), default="light")
    language: Mapped[str] = mapped_column(String(8), default="fr")
    auth_providers: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now, onupdate=_utc_now)


class WorkspaceUserRecord(Base):
    __tablename__ = "fb_workspace_users"

    user_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    display_name: Mapped[str] = mapped_column(String(160))
    teams: Mapped[list] = mapped_column(JSON, default=list)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ConnectionRecord(Base):
    __tablename__ = "fb_connections"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    driver_id: Mapped[str] = mapped_column(String(120))
    mode: Mapped[str] = mapped_column(String(32), default="in-memory")
    host: Mapped[str] = mapped_column(String(255), default="localhost")
    port: Mapped[str] = mapped_column(String(16), default="5432")
    instance_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    database_name: Mapped[str] = mapped_column(String(120), default="postgres")
    service_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    username: Mapped[str] = mapped_column(String(120), default="postgres")
    has_password: Mapped[bool] = mapped_column(Boolean, default=False)
    encrypted_password: Mapped[str | None] = mapped_column(Text, nullable=True)
    encrypted_connection_string: Mapped[str | None] = mapped_column(Text, nullable=True)
    masked_connection_string: Mapped[str | None] = mapped_column(Text, nullable=True)
    connection_scheme: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_nosql: Mapped[bool] = mapped_column(Boolean, default=False)
    ssl_mode: Mapped[str] = mapped_column(String(32), default="require")
    tls_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    profile: Mapped[str] = mapped_column(String(32), default="Development")
    favorite: Mapped[bool] = mapped_column(Boolean, default=False)
    group_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    default_schema: Mapped[str] = mapped_column(String(64), default="public")
    connected: Mapped[bool] = mapped_column(Boolean, default=True)
    read_only: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class SavedScriptRecord(Base):
    __tablename__ = "fb_saved_scripts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    connection_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    content: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now, onupdate=_utc_now)


class SqlHistoryRecord(Base):
    __tablename__ = "fb_sql_history"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    connection_id: Mapped[str] = mapped_column(String(64))
    connection_name: Mapped[str] = mapped_column(String(160))
    sql_text: Mapped[str] = mapped_column(Text)
    executed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
    duration_ms: Mapped[int] = mapped_column(Integer, default=1)
    row_count: Mapped[int] = mapped_column(Integer, default=0)
    bytes_scanned: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="SUCCESS")
    warehouse_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    warehouse_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    explain_nodes: Mapped[list] = mapped_column(JSON, default=list)
    favorite: Mapped[bool] = mapped_column(Boolean, default=False)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)


class EtlPipelineRecord(Base):
    __tablename__ = "fb_etl_pipelines"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    source_connection_id: Mapped[str] = mapped_column(String(64))
    source_sql: Mapped[str] = mapped_column(Text)
    transforms: Mapped[list] = mapped_column(JSON, default=list)
    destination_type: Mapped[str] = mapped_column(String(32), default="SQL_TABLE")
    destination_connection_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    destination_target: Mapped[str] = mapped_column(String(255))
    trigger_type: Mapped[str] = mapped_column(String(16), default="manual")
    schedule_cron: Mapped[str | None] = mapped_column(String(64), nullable=True)
    max_retries: Mapped[int] = mapped_column(Integer, default=1)
    tasks: Mapped[list] = mapped_column(JSON, default=list)
    structured_logs: Mapped[list] = mapped_column(JSON, default=list)
    schema_evolution_preview: Mapped[list] = mapped_column(JSON, default=list)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    last_rows_processed: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_message: Mapped[str | None] = mapped_column(Text, nullable=True)


class ComputeWarehouseRecord(Base):
    __tablename__ = "fb_compute_warehouses"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    size: Mapped[str] = mapped_column(String(8), default="S")
    max_concurrency: Mapped[int] = mapped_column(Integer, default=8)
    statement_timeout_ms: Mapped[int] = mapped_column(Integer, default=15000)
    max_rows: Mapped[int] = mapped_column(Integer, default=1000)
    running_queries: Mapped[int] = mapped_column(Integer, default=0)
    queue_count: Mapped[int] = mapped_column(Integer, default=0)
    credits_per_hour: Mapped[int] = mapped_column(Integer, default=2)
    auto_suspend_minutes: Mapped[int] = mapped_column(Integer, default=10)
    status: Mapped[str] = mapped_column(String(16), default="RUNNING")


class LakehouseSnapshotRecord(Base):
    __tablename__ = "fb_lakehouse_snapshots"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    connection_id: Mapped[str] = mapped_column(String(64))
    schema_name: Mapped[str] = mapped_column(String(64))
    table_name: Mapped[str] = mapped_column(String(120))
    version: Mapped[int] = mapped_column(Integer, default=1)
    operation: Mapped[str] = mapped_column(String(32), default="WRITE")
    row_count: Mapped[int] = mapped_column(Integer, default=0)
    table_format: Mapped[str] = mapped_column(String(32), default="DELTA_LAKE")
    summary: Mapped[str] = mapped_column(Text, default="")
    rows_json: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class DataQualityRuleRecord(Base):
    __tablename__ = "fb_quality_rules"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    connection_id: Mapped[str] = mapped_column(String(64))
    schema_name: Mapped[str] = mapped_column(String(64))
    table_name: Mapped[str] = mapped_column(String(120))
    column_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    rule_kind: Mapped[str] = mapped_column(String(32))
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    severity: Mapped[str] = mapped_column(String(16), default="CRITICAL")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    last_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_message: Mapped[str | None] = mapped_column(Text, nullable=True)


class QualityRunHistoryRecord(Base):
    __tablename__ = "fb_quality_run_history"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    rule_id: Mapped[str] = mapped_column(String(64))
    rule_name: Mapped[str] = mapped_column(String(160))
    table_name: Mapped[str] = mapped_column(String(160))
    executed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
    status: Mapped[str] = mapped_column(String(16), default="PASS")
    compliance_score: Mapped[int] = mapped_column(Integer, default=100)
    failed_rows: Mapped[int] = mapped_column(Integer, default=0)
    message: Mapped[str] = mapped_column(Text, default="")


class RbacPolicyRecord(Base):
    __tablename__ = "fb_rbac_policies"

    role: Mapped[str] = mapped_column(String(64), primary_key=True)
    allowed_connections: Mapped[list] = mapped_column(JSON, default=list)
    allowed_schemas: Mapped[list] = mapped_column(JSON, default=list)
    can_unmask_pii: Mapped[bool] = mapped_column(Boolean, default=False)
    can_execute_write: Mapped[bool] = mapped_column(Boolean, default=False)
    can_manage_admin: Mapped[bool] = mapped_column(Boolean, default=False)


class GlossaryTermRecord(Base):
    __tablename__ = "fb_glossary_terms"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    term: Mapped[str] = mapped_column(String(160))
    domain: Mapped[str] = mapped_column(String(120))
    definition: Mapped[str] = mapped_column(Text)
    steward: Mapped[str] = mapped_column(String(120))
    sensitivity: Mapped[str] = mapped_column(String(32), default="Internal")


class AuditLogRecord(Base):
    __tablename__ = "fb_audit_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
    actor: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(32))
    action: Mapped[str] = mapped_column(Text)
    target: Mapped[str] = mapped_column(String(255))
    status: Mapped[str] = mapped_column(String(16), default="SUCCESS")
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)


class MarketplaceExtensionRecord(Base):
    __tablename__ = "fb_marketplace_extensions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(32))
    domain_category: Mapped[str | None] = mapped_column(String(32), nullable=True)
    connector_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    documentation_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    vendor: Mapped[str] = mapped_column(String(120))
    version: Mapped[str] = mapped_column(String(32))
    description: Mapped[str] = mapped_column(Text)
    installed: Mapped[bool] = mapped_column(Boolean, default=False)


class NotebookRecord(Base):
    __tablename__ = "fb_notebooks"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(160), default="Untitled Notebook")
    connection_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    warehouse_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    nbformat_minor: Mapped[int] = mapped_column(Integer, default=5)
    metadata_json: Mapped[dict] = mapped_column(JSON, default=dict)
    cells_json: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now, onupdate=_utc_now)


