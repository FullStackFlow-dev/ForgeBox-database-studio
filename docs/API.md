# ForgeBox Enterprise API Reference

## Health & Platform Configuration

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check and platform version |
| `GET` | `/api/v1/health` | FastAPI control plane health probe |
| `GET` | `/api/server/config` | Retrieve active server configuration, user session, and drivers |
| `PATCH` | `/api/server/config` | Update server configuration (Admin role required) |

## Connections & Navigator

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/connections` | List configured database and cloud connections |
| `POST` | `/api/connections` | Provision a new connection (with SSL/TLS and profile settings) |
| `POST` | `/api/connections/test` | Validate live connectivity (including Oracle Thin TCP) |
| `GET` | `/api/navigator/connections/:id/objects` | Introspect schemas, tables, views, routines, and principals |

## SQL Execution, Modeling, ETL & Governance

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/sql/execute` | Execute single or multi-statement SQL scripts |
| `POST` | `/api/sql/explain` | Generate logical execution plan cost tree |
| `GET` / `POST` | `/api/etl/pipelines` | Manage visual ETL pipelines |
| `POST` | `/api/etl/pipelines/:id/run` | Execute an ETL pipeline with audit logging |
| `GET` | `/api/governance/overview` | Retrieve Data Catalog, Glossary, and Lineage graph |
| `GET` | `/api/monitoring/snapshot` | Live cluster metrics and audit log stream |
| `POST` | `/api/ai/assist` | Server-side AI SQL generation, optimization, and DDL synthesis |
