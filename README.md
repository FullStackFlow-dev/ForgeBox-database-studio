<div align="center">
  <img src="frontend/assets/forgebox-logo.svg" alt="ForgeBox Enterprise Platform Logo" width="96" height="96" />

  <h1>ForgeBox Enterprise Platform</h1>
  <h3>Unified Data &amp; Database Engineering Platform</h3>
  <p><strong>Design, Connect, Manage, Govern and Optimize Data Across Multi-Cloud Environments.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Version-26.3.0-0F172A?style=for-the-badge" alt="Version 26.3.0" />
    <img src="https://img.shields.io/badge/Docker-Production%20Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Production Ready" />
    <img src="https://img.shields.io/badge/License-Enterprise%20Commercial-1D4ED8?style=for-the-badge" alt="Enterprise License" />
    <img src="https://img.shields.io/badge/Quality-TypeScript%20Strict%20%7C%20CI%20Verified-059669?style=for-the-badge" alt="Quality Gate" />
  </p>
</div>

---

## Product Overview

**ForgeBox Enterprise Platform** is a unified, enterprise-grade data and database engineering control plane engineered for modern multi-cloud organizations. It consolidates database administration, visual data modeling, high-productivity SQL development, ETL orchestration, governance, and AI-assisted optimization into a single hardened workspace.

Designed specifically for mission-critical teams:

- **Data Engineers** — Build, test, and orchestrate cross-engine SQL and ETL pipelines across relational stores and cloud lakehouses.
- **Database Engineers (DBAs)** — Administer instances, inspect schemas, analyze execution plans, and enforce SSL/TLS connection security.
- **Data Architects** — Design normalized ERD, Star Schema, and Snowflake Schema models with automated multi-dialect DDL generation.
- **Cloud Engineers** — Standardize connectivity and observability across AWS, Azure, Google Cloud, and Oracle Cloud Infrastructure.
- **Data Analysts** — Query curated datasets, profile data quality, and explore business glossary metadata without friction.
- **Platform Teams** — Deploy, scale, and govern workspaces via Docker, Kubernetes, RBAC, and centralized audit trails.

---

## Core Capabilities

### Database Management
Unified, agentless and driver-backed administration across enterprise relational and analytical engines:
- **PostgreSQL** &middot; **Oracle** (including Agentless Thin TCP) &middot; **SQL Server** &middot; **MySQL** &middot; **MariaDB** &middot; **SQLite**
- Multi-profile connection hubs (`Production`, `Staging`, `Development`, `Analytics`), SSL/TLS modes, object explorer (`Server → Instance → Database → Schema`), and live inline data editing.

### Data Modeling
- **Entity-Relationship Diagrams (ERD)** with interactive entity inspection and foreign-key mapping
- **Star Schema** & **Snowflake Schema** dimensional warehouse modeling
- **Automated DDL Synthesis** tailored to target database dialects

### SQL Workspace
- **Monaco-Grade Syntax IDE** with real-time keyword highlighting, schema-aware autocomplete, and multi-statement execution
- **Query Execution & Grid Engine** with resizable editor/result split panes, CSV/JSON export, and inline row mutations
- **Performance Analysis** with execution plan cost trees, latency telemetry, and query history favorites

### AI Assistant
- **SQL Generation** from natural language grounded in live catalog metadata
- **Query Optimization** with index recommendations and predicate tuning
- **Schema Design** generating normalized multi-dialect DDL structures

### Cloud Connectivity
Native multi-cloud integration and enterprise connector ecosystem:
- **AWS** (RDS, Aurora, Redshift, DynamoDB, S3, Glue, Athena)
- **Microsoft Azure** (Azure SQL, Azure PostgreSQL, Synapse Analytics, Data Factory, Blob Storage)
- **Google Cloud Platform (GCP)** (Cloud SQL, BigQuery, Dataflow, Dataproc, Cloud Storage)
- **Oracle Cloud Infrastructure (OCI)** (Oracle Database, Autonomous DB, Object Storage)

---

## Product Architecture

ForgeBox Enterprise Platform separates presentation, control-plane APIs, multi-engine connectivity, and stateful persistence for deterministic performance and enterprise isolation:

```text
+-----------------------------------------------------------------------+
|                                Browser                                |
|         ForgeBox Studio Web UI (React + TypeScript + Tailwind)        |
+-----------------------------------+-----------------------------------+
                                    | HTTPS / TLS 1.3
                                    v
+-----------------------------------------------------------------------+
|                               Frontend                                |
|      Vite Production Bundle + Nginx Reverse Proxy / K8s Ingress       |
+-----------------------------------+-----------------------------------+
                                    | REST / JSON
                                    v
+-----------------------------------------------------------------------+
|                             Backend APIs                              |
|    FastAPI Control Plane (Python) & TypeScript Studio Runtime (3000)  |
+-----------------------------------+-----------------------------------+
                                    | Driver / Pool Layer
                                    v
+-----------------------------------------------------------------------+
|                           Connection Engine                           |
|   Oracle Thin TCP | PostgreSQL | ETL Runner | AI Copilot | Governance |
+-----------------------------------+-----------------------------------+
                                    | Encrypted Transport (SSL / TLS)
                                    v
+-----------------------------------------------------------------------+
|                     Databases & Cloud Platforms                       |
|   PostgreSQL | Oracle | SQL Server | Snowflake | AWS | Azure | GCP    |
+-----------------------------------------------------------------------+
```

See [docs/Architecture.md](docs/Architecture.md) for the full technical architecture specification.

---

## Screenshots

| Multi-Cloud Dashboard | SQL Editor & Execution Plan |
| :---: | :---: |
| ![ForgeBox Dashboard](docs/screenshots/dashboard.jpg) | ![ForgeBox SQL Editor](docs/screenshots/sql-editor.jpg) |

| ERD Designer & Auto-DDL | ETL Studio & Orchestration |
| :---: | :---: |
| ![ForgeBox ERD Designer](docs/screenshots/erd-designer.jpg) | ![ForgeBox ETL Studio](docs/screenshots/etl-studio.jpg) |

<div align="center">
  <strong>AI Assistant — SQL Generation &amp; Query Optimization</strong><br/><br/>
  <img src="docs/screenshots/ai-assistant.jpg" alt="ForgeBox AI Assistant" width="85%" />
</div>

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS |
| **Backend** | Python (FastAPI) & TypeScript Express Studio Runtime |
| **Database** | PostgreSQL 17 |
| **Cache** | Redis 7.4 |
| **Infrastructure** | Docker, Docker Compose, Kubernetes, Nginx, MinIO, Prometheus |

---

## Enterprise Features

- **RBAC (Role-Based Access Control)**: Fine-grained team permissions (`admin`, `user`, `data_engineer`, `analyst`) across server configuration, connections, and governance actions.
- **Audit Logs**: Structured, immutable activity tracking covering connections, SQL executions, data imports, ETL pipeline runs, and administrative updates.
- **Observability**: Real-time cluster health telemetry, average query latency tracking, active connection monitoring, and Prometheus scrape endpoints (`/api/health`, `/api/v1/health`).
- **Multi-Cloud Ready**: Standardized deployment profiles (`.env.development`, `.env.staging`, `.env.production`) and Terraform/Kubernetes templates across AWS, Azure, GCP, and OCI.
- **AI Assistant**: Server-side AI engineering copilot isolated from raw customer data rows and PII.

---

## Deployment

### Docker (Multi-Stage Production Image)

```bash
docker build -t forgebox-enterprise:26.3.0 .
docker run -d --name forgebox-enterprise -p 3000:3000 --env-file .env.production forgebox-enterprise:26.3.0
```

### Docker Compose (Full Enterprise Stack)

Provisions `frontend`, `backend`, `postgres`, `redis`, `minio`, and `nginx` on an isolated bridge network with health checks and persistent volumes:

```bash
docker compose --env-file .env.production up -d --build
```

### Kubernetes

Production manifests including StatefulSets, Deployments, ConfigMaps, Secrets templates, and TLS Ingress are located under [`deployments/kubernetes/`](deployments/kubernetes/):

```bash
kubectl apply -f deployments/kubernetes/
```

---

## Documentation

Complete engineering and operations documentation is maintained in [`docs/`](docs/) and [`security/`](security/):

- [Architecture Specification](docs/Architecture.md)
- [Installation Guide](docs/Installation.md)
- [Deployment Guide (Docker & Kubernetes)](docs/Deployment.md)
- [Development Guide](docs/Development.md)
- [API Reference](docs/API.md)
- [Security & Compliance Overview](docs/Security.md) &middot; [Security Policy](security/security-policy.md) &middot; [Compliance](security/compliance.md) &middot; [Encryption Policy](security/encryption-policy.md)
- [Engineering Contribution Standards](docs/Contributing.md)
- [Product Roadmap](docs/Roadmap.md)

---

## Roadmap

| Release | Key Capabilities |
| :--- | :--- |
| **Version 1** | Database Explorer &middot; SQL Workspace &middot; ERD Studio |
| **Version 2** | ETL Studio &middot; Automated Job Scheduling |
| **Version 3** | Enterprise Data Catalog &middot; End-to-End Data Lineage |
| **Version 4** | Governance &amp; Quality Suite &middot; Enterprise Connector Marketplace |
