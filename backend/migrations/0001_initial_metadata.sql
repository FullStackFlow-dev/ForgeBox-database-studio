-- ForgeBox Database Studio - Portable Metadata Schema (v0001)
-- Compatible with both SQLite (local dev) and PostgreSQL (production).
-- Strict rules: no SERIAL/BIGSERIAL, no JSONB, no ILIKE, no NOW(), no engine casts.

CREATE TABLE IF NOT EXISTS fb_schema_migrations (
  version TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fb_app_connections (
  id TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  encrypted_password TEXT,
  encrypted_uri TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fb_app_scripts (
  id TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fb_app_notebooks (
  id TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fb_app_sql_history (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL,
  connection_name TEXT NOT NULL,
  sql_text TEXT NOT NULL,
  executed_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  row_count INTEGER NOT NULL,
  status TEXT NOT NULL,
  error_text TEXT
);

CREATE TABLE IF NOT EXISTS fb_app_audit_logs (
  id TEXT PRIMARY KEY,
  timestamp_iso TEXT NOT NULL,
  actor TEXT NOT NULL,
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  status TEXT NOT NULL,
  duration_ms INTEGER
);
