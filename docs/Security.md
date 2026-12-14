# Security Architecture Overview

ForgeBox Enterprise Platform follows a defense-in-depth security model covering identity, transport encryption, secret isolation, and compliance auditing.

## Key Security Pillars

- **Role-Based Access Control (RBAC)**: Granular team segregation (`admin`, `user`, `data_engineer`, `analyst`) enforced on administrative and configuration APIs.
- **Hardened Runtime**: Non-root container execution (`UID 10001`), strict security headers via Nginx, and isolated internal Docker/Kubernetes networks.
- **Secret Hygiene**: Zero hardcoded credentials in source code or Kubernetes templates; integration-ready for Vault, AWS KMS, Azure Key Vault, and GCP Secret Manager.
- **Policy Documentation**:
  - [Enterprise Security Policy](../security/security-policy.md)
  - [Compliance Alignment](../security/compliance.md)
  - [Data Protection Policy](../security/data-protection.md)
  - [Encryption & Key Management](../security/encryption-policy.md)
