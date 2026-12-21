-- ForgeBox Database Studio - Portable Indexes (v0002)
-- Compatible with both SQLite (local dev) and PostgreSQL (production).

CREATE INDEX IF NOT EXISTS idx_fb_app_connections_updated_at
  ON fb_app_connections (updated_at);

CREATE INDEX IF NOT EXISTS idx_fb_app_scripts_updated_at
  ON fb_app_scripts (updated_at);

CREATE INDEX IF NOT EXISTS idx_fb_app_notebooks_updated_at
  ON fb_app_notebooks (updated_at);

CREATE INDEX IF NOT EXISTS idx_fb_app_sql_history_executed_at
  ON fb_app_sql_history (executed_at);

CREATE INDEX IF NOT EXISTS idx_fb_app_audit_logs_timestamp_iso
  ON fb_app_audit_logs (timestamp_iso);
