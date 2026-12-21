"""Idempotent PostgreSQL seed & shared driver metadata for ForgeBox Enterprise."""

from __future__ import annotations

from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    AuditLogRecord,
    ComputeWarehouseRecord,
    ConnectionRecord,
    DataQualityRuleRecord,
    EtlPipelineRecord,
    GlossaryTermRecord,
    MarketplaceExtensionRecord,
    RbacPolicyRecord,
    SavedScriptRecord,
    ServerSettingsRecord,
    WorkspaceUserRecord,
)

DRIVERS: list[dict[str, object]] = [
    {
        "id": "postgresql:postgres-jdbc",
        "name": "PostgreSQL",
        "driverClassName": "org.postgresql.Driver",
        "defaultPort": "5432",
        "defaultDatabase": "postgres",
        "defaultUser": "postgres",
        "category": "Database",
        "supportsSsl": True,
        "description": "PostgreSQL relational database",
        "badgeColor": "#336791",
    },
    {
        "id": "sqlserver:microsoft",
        "name": "SQL Server",
        "driverClassName": "com.microsoft.sqlserver.jdbc.SQLServerDriver",
        "defaultPort": "1433",
        "defaultDatabase": "master",
        "defaultUser": "sa",
        "category": "Database",
        "supportsSsl": True,
        "description": "Microsoft SQL Server",
        "badgeColor": "#B91C1C",
    },
    {
        "id": "oracle:oracle_thin",
        "name": "Oracle",
        "driverClassName": "oracle.jdbc.OracleDriver",
        "defaultPort": "1521",
        "defaultDatabase": "ORCL",
        "defaultUser": "system",
        "category": "Database",
        "supportsSsl": True,
        "description": "Oracle Thin Mode direct TCP connector (agentless)",
        "badgeColor": "#DC2626",
    },
    {
        "id": "mysql:mysql8",
        "name": "MySQL",
        "driverClassName": "com.mysql.cj.jdbc.Driver",
        "defaultPort": "3306",
        "defaultDatabase": "mysql",
        "defaultUser": "root",
        "category": "Database",
        "supportsSsl": True,
        "description": "MySQL 8+ relational engine",
        "badgeColor": "#00758F",
    },
    {
        "id": "mysql:mariaDB",
        "name": "MariaDB",
        "driverClassName": "org.mariadb.jdbc.Driver",
        "defaultPort": "3306",
        "defaultDatabase": "mariadb",
        "defaultUser": "root",
        "category": "Database",
        "supportsSsl": True,
        "description": "MariaDB enterprise server",
        "badgeColor": "#C0765A",
    },
    {
        "id": "sqlite:sqlite_jdbc",
        "name": "SQLite",
        "driverClassName": "org.sqlite.JDBC",
        "defaultDatabase": "local.db",
        "category": "Database",
        "embedded": True,
        "description": "Embedded SQLite database",
        "badgeColor": "#0F766E",
    },
    {
        "id": "snowflake:snowflake_jdbc",
        "name": "Snowflake",
        "driverClassName": "net.snowflake.client.jdbc.SnowflakeDriver",
        "defaultPort": "443",
        "defaultDatabase": "ANALYTICS_DB",
        "defaultUser": "DATA_ENG",
        "category": "Data Warehouse",
        "supportsSsl": True,
        "description": "Snowflake Cloud Data Platform",
        "badgeColor": "#0284C7",
    },
    {
        "id": "mongodb:mongo_jdbc",
        "name": "MongoDB",
        "driverClassName": "com.mongodb.jdbc.MongoDriver",
        "defaultPort": "27017",
        "defaultDatabase": "app_docs",
        "defaultUser": "admin",
        "category": "NoSQL",
        "supportsSsl": True,
        "description": "MongoDB document store",
        "badgeColor": "#15803D",
    },
    {
        "id": "cloud:aws_rds",
        "name": "AWS RDS / Aurora",
        "driverClassName": "software.aws.rds.Driver",
        "defaultPort": "5432",
        "defaultDatabase": "rds_prod",
        "defaultUser": "rds_admin",
        "category": "Cloud",
        "supportsSsl": True,
        "description": "Amazon RDS & Aurora PostgreSQL/MySQL",
        "badgeColor": "#FF9900",
    },
    {
        "id": "cloud:google_cloud_sql",
        "name": "Google Cloud SQL",
        "driverClassName": "com.google.cloud.sql.postgres.SocketFactory",
        "defaultPort": "5432",
        "defaultDatabase": "cloudsql_prod",
        "defaultUser": "postgres",
        "category": "Cloud",
        "supportsSsl": True,
        "description": "GCP Managed PostgreSQL / MySQL / SQL Server",
        "badgeColor": "#4285F4",
    },
    {
        "id": "clickhouse:clickhouse_jdbc",
        "name": "ClickHouse",
        "driverClassName": "com.clickhouse.jdbc.ClickHouseDriver",
        "defaultPort": "8123",
        "defaultDatabase": "default",
        "defaultUser": "default",
        "category": "Analytical",
        "supportsSsl": True,
        "description": "High-performance columnar OLAP database",
        "badgeColor": "#F59E0B",
    },
    {
        "id": "duckdb:duckdb_jdbc",
        "name": "DuckDB",
        "driverClassName": "org.duckdb.DuckDBDriver",
        "defaultDatabase": ":memory:",
        "category": "Embedded",
        "embedded": True,
        "description": "In-process analytical SQL database",
        "badgeColor": "#EAB308",
    },
    {
        "id": "nosql:opensearch",
        "name": "OpenSearch",
        "driverClassName": "org.opensearch.jdbc.OpenSearchDriver",
        "defaultPort": "9200",
        "defaultDatabase": "logs-prod",
        "defaultUser": "admin",
        "category": "NoSQL",
        "supportsSsl": True,
        "description": "Open-source distributed search & analytics engine",
        "badgeColor": "#005EB8",
    },
    {
        "id": "nosql:scylladb",
        "name": "ScyllaDB",
        "driverClassName": "com.scylladb.driver.ScyllaSession",
        "defaultPort": "9042",
        "defaultDatabase": "analytics_ks",
        "defaultUser": "cassandra",
        "category": "NoSQL",
        "supportsSsl": True,
        "description": "Low-latency CQL-compatible wide-column NoSQL store",
        "badgeColor": "#0EA5E9",
    },
    {
        "id": "nosql:valkey",
        "name": "Valkey",
        "driverClassName": "io.valkey.client.ValkeyClient",
        "defaultPort": "6379",
        "defaultDatabase": "0",
        "defaultUser": "default",
        "category": "NoSQL",
        "supportsSsl": True,
        "description": "Open-source Redis-compatible in-memory key-value store",
        "badgeColor": "#7C3AED",
    },
    {
        "id": "nosql:cosmosdb",
        "name": "Azure Cosmos DB",
        "driverClassName": "com.azure.cosmos.CosmosClient",
        "defaultPort": "443",
        "defaultDatabase": "app_db",
        "defaultUser": "account",
        "category": "NoSQL",
        "supportsSsl": True,
        "description": "Microsoft globally distributed multi-model NoSQL database",
        "badgeColor": "#0078D4",
    },
]

TEAMS: list[dict[str, object]] = [
    {
        "teamId": "admin",
        "teamName": "Platform Administrators",
        "description": "Full RBAC control, security providers, connections, and audit trails.",
        "permissions": ["admin", "governance", "etl", "sql-execution"],
    },
    {
        "teamId": "data-engineer",
        "teamName": "Data Engineers",
        "description": "Manage ETL pipelines, data preparation, DDL modeling, and SQL execution.",
        "permissions": ["etl", "modeling", "sql-execution", "data-view"],
    },
    {
        "teamId": "user",
        "teamName": "Analysts & Developers",
        "description": "SQL workspace, query builder, explorer read/write, and data export.",
        "permissions": ["sql-execution", "data-view"],
    },
]

DEFAULT_WORKSPACE_USER: dict[str, object] = {
    "userId": "forgebox-admin",
    "displayName": "ForgeBox Workspace",
    "isAnonymous": False,
    "teams": ["admin", "data-engineer", "user"],
    "enabled": True,
}


def seed_initial_data(db: Session) -> None:
    """Populate initial PostgreSQL records on first initialization."""
    existing_settings = db.get(ServerSettingsRecord, "default")
    if existing_settings is None:
        db.add(
            ServerSettingsRecord(
                id="default",
                server_name="ForgeBox Enterprise Platform",
                version="26.3.0",
                anonymous_access_enabled=True,
                supports_custom_connections=True,
                resource_manager_enabled=True,
                public_credentials_save_enabled=True,
                sql_result_set_rows_limit=100000,
                sql_max_running_queries=100,
                theme="light",
                language="fr",
                auth_providers={
                    "rbac": True,
                    "ldap": False,
                    "oauth2": True,
                    "azureAd": True,
                    "googleWorkspace": True,
                },
            )
        )

    if db.scalar(select(WorkspaceUserRecord).limit(1)) is None:
        db.add_all(
            [
                WorkspaceUserRecord(
                    user_id="forgebox-admin",
                    display_name="ForgeBox Workspace",
                    teams=["admin", "data-engineer", "user"],
                    enabled=True,
                    last_login=datetime.now(timezone.utc),
                ),
                WorkspaceUserRecord(
                    user_id="developer",
                    display_name="Data Engineer",
                    teams=["data-engineer", "user"],
                    enabled=True,
                ),
                WorkspaceUserRecord(
                    user_id="analyst",
                    display_name="BI & Risk Analyst",
                    teams=["analyst"],
                    enabled=True,
                ),
                WorkspaceUserRecord(
                    user_id="viewer",
                    display_name="Compliance Viewer",
                    teams=["viewer"],
                    enabled=True,
                ),
            ]
        )

    if db.scalar(select(ComputeWarehouseRecord).limit(1)) is None:
        db.add_all(
            [
                ComputeWarehouseRecord(
                    id="wh-xs-dev",
                    name="COMPUTE_XS_DEV",
                    size="XS",
                    max_concurrency=4,
                    statement_timeout_ms=5000,
                    max_rows=200,
                    credits_per_hour=1,
                    auto_suspend_minutes=5,
                    status="RUNNING",
                ),
                ComputeWarehouseRecord(
                    id="wh-s-analytics",
                    name="ANALYTICS_WH_S",
                    size="S",
                    max_concurrency=8,
                    statement_timeout_ms=15000,
                    max_rows=1000,
                    credits_per_hour=2,
                    auto_suspend_minutes=10,
                    status="RUNNING",
                ),
                ComputeWarehouseRecord(
                    id="wh-m-etl",
                    name="TRANSFORM_WH_M",
                    size="M",
                    max_concurrency=16,
                    statement_timeout_ms=25000,
                    max_rows=5000,
                    credits_per_hour=4,
                    auto_suspend_minutes=15,
                    status="RUNNING",
                ),
                ComputeWarehouseRecord(
                    id="wh-l-ml",
                    name="LAKEHOUSE_WH_L",
                    size="L",
                    max_concurrency=32,
                    statement_timeout_ms=45000,
                    max_rows=25000,
                    credits_per_hour=8,
                    auto_suspend_minutes=5,
                    status="SUSPENDED",
                ),
            ]
        )

    if db.scalar(select(RbacPolicyRecord).limit(1)) is None:
        db.add_all(
            [
                RbacPolicyRecord(
                    role="admin",
                    allowed_connections=["*"],
                    allowed_schemas=["*"],
                    can_unmask_pii=True,
                    can_execute_write=True,
                    can_manage_admin=True,
                ),
                RbacPolicyRecord(
                    role="data-engineer",
                    allowed_connections=["*"],
                    allowed_schemas=["*"],
                    can_unmask_pii=True,
                    can_execute_write=True,
                    can_manage_admin=False,
                ),
                RbacPolicyRecord(
                    role="analyst",
                    allowed_connections=["*"],
                    allowed_schemas=["public", "PUBLIC", "ANALYTICS", "ERP"],
                    can_unmask_pii=False,
                    can_execute_write=False,
                    can_manage_admin=False,
                ),
                RbacPolicyRecord(
                    role="viewer",
                    allowed_connections=["*"],
                    allowed_schemas=["public", "PUBLIC", "ANALYTICS"],
                    can_unmask_pii=False,
                    can_execute_write=False,
                    can_manage_admin=False,
                ),
            ]
        )

    if db.scalar(select(DataQualityRuleRecord).limit(1)) is None:
        db.add_all(
            [
                DataQualityRuleRecord(
                    id="dq-rule-1",
                    name="Unique Connection Identifier",
                    connection_id="cb-pg-analytics",
                    schema_name="public",
                    table_name="fb_connections",
                    column_name="id",
                    rule_kind="UNIQUE",
                    config={},
                    severity="CRITICAL",
                    enabled=True,
                    last_status="PASS",
                    last_score=100,
                    last_message="Primary identifier uniqueness verified",
                ),
                DataQualityRuleRecord(
                    id="dq-rule-2",
                    name="SQL History Non-Null Query Text",
                    connection_id="cb-pg-analytics",
                    schema_name="public",
                    table_name="fb_sql_history",
                    column_name="sql_text",
                    rule_kind="NOT_NULL",
                    config={},
                    severity="CRITICAL",
                    enabled=True,
                    last_status="PASS",
                    last_score=100,
                    last_message="0 null statements detected",
                ),
            ]
        )

    if db.scalar(select(ConnectionRecord).limit(1)) is None:
        db.add_all(
            [
                ConnectionRecord(
                    id="cb-pg-analytics",
                    name="PostgreSQL Production Warehouse",
                    driver_id="postgresql:postgres-jdbc",
                    mode="in-memory",
                    host="postgres.forgebox.internal",
                    port="5432",
                    instance_name="pg-prod-cluster-01",
                    database_name="forgebox_prod",
                    username="postgres",
                    ssl_mode="verify-full",
                    tls_enabled=True,
                    profile="Production",
                    favorite=True,
                    group_name="Core Databases",
                    description="Primary PostgreSQL analytical & metadata store on Vercel / Cloud",
                    default_schema="public",
                    connected=True,
                    read_only=False,
                ),
                ConnectionRecord(
                    id="cb-oracle-demo",
                    name="Oracle ERP Core (Thin TCP)",
                    driver_id="oracle:oracle_thin",
                    mode="in-memory",
                    host="oracle-erp.internal",
                    port="1521",
                    instance_name="ORCLPDB1",
                    database_name="ORCL",
                    service_name="ORCLPDB1",
                    username="erp_reader",
                    ssl_mode="require",
                    tls_enabled=True,
                    profile="Production",
                    favorite=True,
                    group_name="Enterprise ERP",
                    description="Agentless Oracle Thin TCP ERP ledger source",
                    default_schema="ERP",
                    connected=True,
                    read_only=False,
                ),
            ]
        )

    if db.scalar(select(SavedScriptRecord).limit(1)) is None:
        db.add_all(
            [
                SavedScriptRecord(
                    id="script-1",
                    name="PostgreSQL Schema & Connection Health.sql",
                    connection_id="cb-pg-analytics",
                    content=(
                        "-- Inspect PostgreSQL connections & schemas\n"
                        "SELECT id, name, driver_id, host, database_name, ssl_mode\n"
                        "FROM fb_connections\n"
                        "ORDER BY created_at DESC;"
                    ),
                ),
                SavedScriptRecord(
                    id="script-2",
                    name="Oracle ERP Revenue Summary.sql",
                    connection_id="cb-oracle-demo",
                    content=(
                        "SELECT REGION, PRODUCT_CODE, SUM(REVENUE_EUR) AS TOTAL_EUR\n"
                        "FROM ERP.ERP_SALES\n"
                        "GROUP BY REGION, PRODUCT_CODE\n"
                        "ORDER BY TOTAL_EUR DESC;"
                    ),
                ),
            ]
        )

    if db.scalar(select(EtlPipelineRecord).limit(1)) is None:
        db.add(
            EtlPipelineRecord(
                id="etl-1",
                name="Oracle ERP Sales -> PostgreSQL Curated Warehouse",
                source_connection_id="cb-oracle-demo",
                source_sql="SELECT SALE_ID, REGION, PRODUCT_CODE, REVENUE_EUR, SALE_DATE FROM ERP.ERP_SALES;",
                transforms=[
                    {"id": "t1", "kind": "trim", "label": "Trim whitespace"},
                    {"id": "t2", "kind": "deduplicate", "label": "Deduplicate records"},
                ],
                destination_type="SQL_TABLE",
                destination_connection_id="cb-pg-analytics",
                destination_target="public.erp_sales_curated",
                last_run_at=datetime.now(timezone.utc),
                last_status="SUCCESS",
                last_rows_processed=5,
                last_message="Synced 5 row(s) to PostgreSQL warehouse",
            )
        )

    if db.scalar(select(GlossaryTermRecord).limit(1)) is None:
        db.add_all(
            [
                GlossaryTermRecord(
                    id="gl-1",
                    term="Customer PII",
                    domain="Identity & Compliance",
                    definition="Directly identifiable customer attributes including email and full name.",
                    steward="DPO Office",
                    sensitivity="Restricted (PII)",
                ),
                GlossaryTermRecord(
                    id="gl-2",
                    term="Recognized Revenue (EUR)",
                    domain="Finance & ERP",
                    definition="Net invoiced amount recorded in ERP_SALES after normalization.",
                    steward="Finance Controller",
                    sensitivity="Confidential",
                ),
            ]
        )

    if db.scalar(select(MarketplaceExtensionRecord).limit(1)) is None:
        db.add_all(
            [
                MarketplaceExtensionRecord(
                    id="ext-pg",
                    name="PostgreSQL Enterprise Pack",
                    category="Connector",
                    domain_category="Databases",
                    connector_id="postgresql",
                    documentation_url="https://www.postgresql.org/docs/",
                    vendor="ForgeBox Official",
                    version="17.2",
                    description="PostgreSQL relational & serverless pooled driver with schema introspection.",
                    installed=True,
                ),
                MarketplaceExtensionRecord(
                    id="ext-orcl",
                    name="Oracle Thin TCP Connector",
                    category="Connector",
                    domain_category="Databases",
                    connector_id="oracle",
                    documentation_url="https://docs.oracle.com/en/database/",
                    vendor="ForgeBox Official",
                    version="23ai",
                    description="Agentless Oracle Thin TCP connector.",
                    installed=True,
                ),
                MarketplaceExtensionRecord(
                    id="ext-snow",
                    name="Snowflake Data Cloud",
                    category="Connector",
                    domain_category="Databases",
                    connector_id="snowflake",
                    documentation_url="https://docs.snowflake.com/",
                    vendor="ForgeBox Official",
                    version="8.40",
                    description="Cloud Data Platform warehouse connector.",
                    installed=True,
                ),
            ]
        )

    if db.scalar(select(AuditLogRecord).limit(1)) is None:
        db.add(
            AuditLogRecord(
                id="aud-init-1",
                actor="forgebox-admin",
                category="ADMIN",
                action="Initialized PostgreSQL metadata catalog",
                target="ForgeBox Enterprise Platform",
                status="SUCCESS",
                duration_ms=8,
            )
        )

    db.commit()
