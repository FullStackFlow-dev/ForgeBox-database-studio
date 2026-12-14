# ForgeBox Enterprise Platform — Product Roadmap

## Version 1 — Core Data Engineering Foundation
- **Database Explorer**: Multi-engine catalog navigation (`Server -> Instance -> Database -> Schema`) across PostgreSQL, Oracle, SQL Server, MySQL, MariaDB, SQLite, Snowflake, and MongoDB.
- **SQL Workspace**: Syntax-highlighted SQL IDE, schema-aware autocomplete, multi-statement execution, inline grid editing, and execution plan analysis.
- **ERD Studio**: Interactive entity-relationship modeling with Star Schema, Snowflake Schema, and multi-dialect DDL generation.

## Version 2 — Orchestration & Pipelines
- **ETL Studio**: Visual pipeline designer connecting heterogeneous SQL sources, data preparation transforms, and warehouse/lakehouse targets.
- **Scheduling**: Automated recurring sync jobs, REST/webhook data streaming (including direct agentless Oracle TCP bridges), and pipeline run telemetry.

## Version 3 — Discovery & Metadata Intelligence
- **Data Catalog**: Enterprise metadata registry with domain tagging, ownership assignment, PII classification, and business glossary.
- **Data Lineage**: End-to-end column and dataset dependency tracking across source systems, ETL jobs, and curated targets.

## Version 4 — Enterprise Governance & Ecosystem
- **Governance**: Automated data quality profiling (completeness, uniqueness, consistency), RBAC policies, and immutable compliance audit trails.
- **Marketplace**: Enterprise connector gallery spanning Databases, Cloud Providers (AWS, Azure, GCP, OCI), Big Data, Analytics/BI, Storage, ERP, and CRM integrations.
