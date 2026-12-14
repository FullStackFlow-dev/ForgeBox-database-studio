# ForgeBox Enterprise Security Policy

## Scope & Governance

This Security Policy defines mandatory security controls across **ForgeBox Enterprise Platform**, including the web studio, control plane APIs, database connection engine, ETL pipelines, and AI SQL Assistant.

## Supported Versions

| Version | Security Support | Release Channel |
| :--- | :--- | :--- |
| `26.3.x` | Active (Critical & High SLA) | Enterprise LTS |
| `26.2.x` | Maintenance Only | Legacy |

## Core Security Controls

1. **Zero Secret Exposure**: Database passwords, JWT signing keys, cloud IAM tokens, and AI provider keys are never stored in source control or exposed to browser clients.
2. **Least Privilege & Non-Root Runtime**: Production containers execute as unprivileged user `forgebox` (`UID 10001`) with hardened read-only mounts where applicable.
3. **Authentication & RBAC**: Role-Based Access Control enforces segregation between `admin`, `data_engineer`, `analyst`, and `viewer` teams.
4. **Parameterized & Audited Execution**: All administrative actions, connection changes, SQL executions, and ETL runs produce immutable audit log entries.

## Vulnerability Reporting

Security advisories and coordinated disclosures must be submitted to the ForgeBox Security Operations team via `security@forgebox.io` using encrypted PGP communication. Critical vulnerabilities are triaged within 4 hours.
