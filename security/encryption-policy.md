# Encryption & Key Management Policy

## Transport Encryption (Data in Transit)

- **Edge Ingress**: All external client traffic terminates over TLS 1.3 / TLS 1.2 via Kubernetes Ingress (`cert-manager`) or hardened Nginx reverse proxy.
- **Database Drivers**: PostgreSQL, Oracle Thin, SQL Server, MySQL, MariaDB, and Snowflake connectors enforce encrypted TLS channels when configured with `sslMode=require|verify-ca|verify-full`.
- **Cache & Internal Mesh**: Production Redis connections use `rediss://` TLS endpoints within isolated cluster networks.

## Credential & Secret Management

- Password hashes use adaptive `bcryptjs` work factors.
- Runtime secrets (`DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, cloud IAM keys) are injected exclusively via environment variables backed by HashiCorp Vault, AWS KMS, Azure Key Vault, or GCP Secret Manager.
- `.env.*` repository files serve strictly as structural templates with zero live credentials.
