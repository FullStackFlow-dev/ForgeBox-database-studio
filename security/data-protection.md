# Data Protection & Classification Policy

## Data Classification Tiers

ForgeBox Enterprise enforces four standardized sensitivity levels across the Data Catalog and Governance Suite:

1. **Public**: Non-sensitive reference datasets cleared for broad internal/external distribution.
2. **Internal**: Operational datasets restricted to authenticated workspace members.
3. **Confidential**: Financial ledgers, ERP figures, and proprietary business metrics.
4. **Restricted (PII)**: Personally Identifiable Information (emails, full names, phone numbers, identifiers) automatically flagged by schema inspection.

## Data Handling Guarantees

- **In-Transit Protection**: Connections to PostgreSQL, Oracle, SQL Server, MySQL, Snowflake, and Cloud Platforms default to TLS/SSL verification (`verify-full` / `require`).
- **Session Isolation**: Query result sets and temporary exports are scoped strictly to authenticated session contexts.
- **AI Prompt Hygiene**: Schema metadata shared with the AI SQL Assistant excludes raw row data and PII values by design.
