import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type MetadataDialect = 'sqlite' | 'postgresql';

export interface PortableMigrationFile {
  version: string;
  filename: string;
  sql: string;
  checksum: string;
  statements: string[];
}

export interface MigrationRunResult {
  dialect: MetadataDialect;
  applied: string[];
  skipped: string[];
  latestVersion: string | null;
}

export interface MetadataDbExecutor {
  dialect: MetadataDialect;
  exec: (sql: string) => void;
  query: (sql: string, params?: unknown[]) => Array<Record<string, unknown>>;
  run: (sql: string, params?: unknown[]) => void;
}

const DEFAULT_MIGRATIONS_DIR = path.resolve(process.cwd(), 'backend', 'migrations');

// Guardrails catching engine-specific syntax inside shared migrations.
const FORBIDDEN_PORTABLE_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'SERIAL/BIGSERIAL', regex: /\b(BIG)?SERIAL\b/i },
  { name: 'JSONB', regex: /\bJSONB\b/i },
  { name: 'ILIKE', regex: /\bILIKE\b/i },
  { name: 'NOW()', regex: /\bNOW\s*\(\s*\)/i },
  { name: 'PostgreSQL type cast (::)', regex: /::\s*[a-z_]+/i },
  { name: 'SQLite AUTOINCREMENT', regex: /\bAUTOINCREMENT\b/i },
];

export function assertPortableMigrationSql(sql: string, filename: string): void {
  const withoutComments = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  for (const rule of FORBIDDEN_PORTABLE_PATTERNS) {
    if (rule.regex.test(withoutComments)) {
      throw new Error(
        `Non-portable SQL construct (${rule.name}) detected in migration "${filename}". Use portable SQL compatible with SQLite and PostgreSQL.`,
      );
    }
  }
}

export function splitSqlStatements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((stmt) => stmt.trim())
    .filter(Boolean);
}

/**
 * Normalizes `?` positional placeholders to `$1, $2, ...` for PostgreSQL
 * while leaving `?` intact for SQLite.
 */
export function normalizePlaceholders(sql: string, dialect: MetadataDialect): string {
  if (dialect === 'sqlite') return sql;
  let index = 0;
  let inSingle = false;
  let out = '';
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingle = !inSingle;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingle) {
      index += 1;
      out += `$${index}`;
    } else {
      out += ch;
    }
  }
  return out;
}

export function loadPortableMigrations(
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): PortableMigrationFile[] {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }
  const files = fs
    .readdirSync(migrationsDir)
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort((a, b) => a.localeCompare(b));

  return files.map((filename) => {
    const fullPath = path.join(migrationsDir, filename);
    const sql = fs.readFileSync(fullPath, 'utf8');
    assertPortableMigrationSql(sql, filename);
    const checksum = crypto.createHash('sha256').update(sql).digest('hex').slice(0, 16);
    const version = filename.replace(/\.sql$/, '');
    return {
      version,
      filename,
      sql,
      checksum,
      statements: splitSqlStatements(sql),
    };
  });
}

export function runPortableMigrations(
  executor: MetadataDbExecutor,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): MigrationRunResult {
  const migrations = loadPortableMigrations(migrationsDir);

  // Bootstrap version tracking table with portable DDL.
  executor.exec(`
    CREATE TABLE IF NOT EXISTS fb_schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `);

  const appliedRows = executor.query('SELECT version, checksum FROM fb_schema_migrations');
  const existing = new Map<string, string>();
  for (const row of appliedRows) {
    existing.set(String(row.version), String(row.checksum));
  }

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const migration of migrations) {
    const prevChecksum = existing.get(migration.version);
    if (prevChecksum) {
      if (prevChecksum !== migration.checksum) {
        throw new Error(
          `Migration checksum mismatch for "${migration.version}" (expected ${prevChecksum}, got ${migration.checksum}). Never edit an already-applied migration.`,
        );
      }
      skipped.push(migration.version);
      continue;
    }

    for (const stmt of migration.statements) {
      executor.exec(stmt);
    }

    const insertSql = normalizePlaceholders(
      'INSERT INTO fb_schema_migrations (version, checksum, applied_at) VALUES (?, ?, ?)',
      executor.dialect,
    );
    executor.run(insertSql, [migration.version, migration.checksum, new Date().toISOString()]);
    applied.push(migration.version);
  }

  const latestVersion =
    migrations.length > 0 ? migrations[migrations.length - 1].version : null;

  return {
    dialect: executor.dialect,
    applied,
    skipped,
    latestVersion,
  };
}

/**
 * Portable upsert query builder (standard ON CONFLICT supported by SQLite 3.24+ and PostgreSQL 9.5+).
 */
export function buildPortableUpsert(
  table: string,
  columns: string[],
  conflictColumn: string,
  dialect: MetadataDialect,
): string {
  const placeholders = columns.map(() => '?').join(', ');
  const updates = columns
    .filter((c) => c !== conflictColumn)
    .map((c) => `${c} = excluded.${c}`)
    .join(', ');
  const raw = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${conflictColumn}) DO UPDATE SET ${updates}`;
  return normalizePlaceholders(raw, dialect);
}
