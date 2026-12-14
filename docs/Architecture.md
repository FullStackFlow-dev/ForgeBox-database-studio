# ForgeBox Enterprise Platform — Architecture

## System Overview

ForgeBox Enterprise Platform separates presentation, control-plane APIs, multi-engine connectivity, and stateful metadata infrastructure into clean, horizontally scalable layers.

```text
+-------------------------------------------------------------------+
|                           Browser Client                          |
|   React 19 + TypeScript + Vite + Tailwind + Syntax SQL IDE        |
+---------------------------------+---------------------------------+
                                  | HTTPS / TLS
                                  v
+-------------------------------------------------------------------+
|                      API Gateway / Reverse Proxy                  |
|            Nginx Ingress / Kubernetes TLS Termination             |
+----------------+----------------------------------+---------------+
                 |                                  |
                 v                                  v
+---------------------------------+  +------------------------------+
|   Studio Server & Web Runtime   |  |  FastAPI Control Plane API   |
|    Express + TypeScript (3000)  |  |   Python + FastAPI (8000)    |
+----------------+----------------+  +--------------+---------------+
                 |                                  |
                 +----------------+-----------------+
                                  |
                                  v
+-------------------------------------------------------------------+
|                 Multi-Engine Connection & Data Engine             |
|  PostgreSQL | Oracle Thin | SQL Server | Snowflake | ETL | AI     |
+----------------+----------------+-----------------+---------------+
                 |                |                 |
                 v                v                 v
         +-------------+  +--------------+  +---------------+
         | PostgreSQL  |  |    Redis     |  |  MinIO / S3   |
         |  Metadata   |  | Session/Cache|  | Object Lake   |
         +-------------+  +--------------+  +---------------+
```

## Repository Architecture

- **`frontend/`**: Modular feature workspace (`connections`, `explorer`, `sql-editor`, `modeling`, `ai`, `administration`), layouts, routes, and shared localization/types.
- **`backend/`**: Control-plane services (`api`, `app`, `connectors`, `services`, `erd`, `etl`, `catalog`, `governance`, `workers`, `repositories`, `core`).
- **`deployments/kubernetes/` & `infrastructure/`**: Cloud-native manifests, Nginx gateway configuration, Terraform IaC, and Prometheus monitoring.
- **`security/`**: Enterprise security, compliance, data protection, and encryption policies.
