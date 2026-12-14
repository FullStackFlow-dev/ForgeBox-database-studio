# Enterprise Compliance & Regulatory Alignment

ForgeBox Enterprise Platform is engineered to support enterprise compliance frameworks across regulated financial, telecom, public sector, and multi-cloud environments.

## Compliance Matrix

| Framework | Control Alignment | Platform Capabilities |
| :--- | :--- | :--- |
| **SOC 2 Type II** | Security, Availability, Confidentiality | RBAC enforcement, centralized audit logs, healthchecks, encrypted transport |
| **ISO/IEC 27001** | Information Security Management | Secret isolation, least-privilege IAM, hardened container baselines |
| **GDPR / Data Privacy** | Data minimization & PII classification | Automated PII detection in Data Catalog, sensitivity tagging, data quality audits |
| **PCI-DSS / Financial** | Access logging & segmentation | Isolated Kubernetes namespaces, TLS ingress, session auditing |

## Audit Trail Coverage

- Connection creation, modification, deletion, and toggle state transitions
- SQL execution metadata (actor, target data source, latency, status — excluding raw sensitive payloads)
- ETL pipeline execution & destination write tracking
- User/Team provisioning and marketplace extension lifecycle events
