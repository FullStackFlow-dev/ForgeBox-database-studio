import fs from 'node:fs';
import path from 'node:path';
import type {
  ConnectionConfig,
  NotebookDocument,
  SavedScript,
  StorageMode,
} from '../../frontend/shared/types.ts';
import {
  buildPortableUpsert,
  normalizePlaceholders,
  runPortableMigrations,
  type MetadataDbExecutor,
} from './metadataDb.ts';

export interface ResolvedStorageStatus {
  storage_mode: StorageMode;
  postgres: string;
  sqlite?: string;
  sqlite_path?: string;
  migrations_version?: string | null;
}

const DEFAULT_SQLITE_REL_PATH = path.join('.data', 'forgebox-dev.sqlite');

function isTruthy(value: string | undefined): boolean {
  return ['1', 'true', 'yes'].includes(String(value || '').trim().toLowerCase());
}

export function getPostgresUrlFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRES_PRISMA_URL || '').trim();
}

export function isProductionOrServerlessEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = String(env.NODE_ENV || '').trim().toLowerCase();
  const appEnv = String(env.APP_ENV || '').trim().toLowerCase();
  const isVercel = Boolean(
    env.VERCEL || env.VERCEL_ENV || env.AWS_LAMBDA_FUNCTION_NAME || isTruthy(env.SERVERLESS),
  );
  const isProd = nodeEnv === 'production' || appEnv === 'production' || appEnv === 'prod';
  return isVercel || isProd;
}

export function shouldUseSqliteFallback(env: NodeJS.ProcessEnv = process.env): boolean {
  if (getPostgresUrlFromEnv(env)) return false;
  if (isProductionOrServerlessEnv(env)) return false;
  const nodeEnv = String(env.NODE_ENV || '').trim().toLowerCase();
  const appEnv = String(env.APP_ENV || '').trim().toLowerCase();
  return (
    nodeEnv === 'development' ||
    appEnv === 'dev' ||
    appEnv === 'development' ||
    isTruthy(env.ALLOW_SQLITE_FALLBACK)
  );
}

export function getDevSqlitePath(env: NodeJS.ProcessEnv = process.env): string {
  const override = String(env.SQLITE_DEV_PATH || '').trim();
  return override || DEFAULT_SQLITE_REL_PATH;
}

interface SqliteStatementLike {
  run: (...params: unknown[]) => unknown;
  all: (...params: unknown[]) => Array<Record<string, unknown>>;
}

interface SqliteDatabaseLike {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatementLike;
  close?: () => void;
}

let activeDb: SqliteDatabaseLike | null = null;
let activeExecutor: MetadataDbExecutor | null = null;
let activeDbPath: string | null = null;
let activeMigrationsVersion: string | null = null;
let activeError: string | null = null;

function createSqliteExecutor(db: SqliteDatabaseLike): MetadataDbExecutor {
  return {
    dialect: 'sqlite',
    exec: (sql: string) => db.exec(sql),
    query: (sql: string, params: unknown[] = []) =>
      db.prepare(normalizePlaceholders(sql, 'sqlite')).all(...params),
    run: (sql: string, params: unknown[] = []) => {
      db.prepare(normalizePlaceholders(sql, 'sqlite')).run(...params);
    },
  };
}

export async function initDevSqlite(
  env: NodeJS.ProcessEnv = process.env,
): Promise<ResolvedStorageStatus> {
  if (getPostgresUrlFromEnv(env)) {
    return { storage_mode: 'persistent', postgres: 'configured_external' };
  }

  if (!shouldUseSqliteFallback(env)) {
    return { storage_mode: 'ephemeral', postgres: 'unconfigured' };
  }

  const targetRel = getDevSqlitePath(env);
  const absPath = path.resolve(targetRel);

  if (activeDb && activeExecutor && activeDbPath === absPath) {
    return {
      storage_mode: 'sqlite_local',
      postgres: 'unconfigured',
      sqlite: 'connected',
      sqlite_path: targetRel,
      migrations_version: activeMigrationsVersion,
    };
  }

  try {
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    const sqliteMod = (await import('node:sqlite')) as {
      DatabaseSync: new (filePath: string) => SqliteDatabaseLike;
    };
    const db = new sqliteMod.DatabaseSync(absPath);
    db.exec('PRAGMA journal_mode = WAL;');
    const executor = createSqliteExecutor(db);
    // Apply versioned portable migrations (no ad-hoc inline CREATE TABLE).
    const migrationRes = runPortableMigrations(executor);

    activeDb = db;
    activeExecutor = executor;
    activeDbPath = absPath;
    activeMigrationsVersion = migrationRes.latestVersion;
    activeError = null;
    return {
      storage_mode: 'sqlite_local',
      postgres: 'unconfigured',
      sqlite: 'connected',
      sqlite_path: targetRel,
      migrations_version: activeMigrationsVersion,
    };
  } catch (err) {
    activeDb = null;
    activeExecutor = null;
    activeDbPath = null;
    activeMigrationsVersion = null;
    activeError = err instanceof Error ? err.message : String(err);
    return {
      storage_mode: 'ephemeral',
      postgres: 'unconfigured',
      sqlite: `error: ${activeError}`,
    };
  }
}

export function resolveStorageStatus(env: NodeJS.ProcessEnv = process.env): ResolvedStorageStatus {
  if (getPostgresUrlFromEnv(env)) {
    return { storage_mode: 'persistent', postgres: 'configured_external' };
  }
  if (!shouldUseSqliteFallback(env)) {
    return { storage_mode: 'ephemeral', postgres: 'unconfigured' };
  }
  const targetRel = getDevSqlitePath(env);
  if (activeDb && activeDbPath === path.resolve(targetRel)) {
    return {
      storage_mode: 'sqlite_local',
      postgres: 'unconfigured',
      sqlite: 'connected',
      sqlite_path: targetRel,
      migrations_version: activeMigrationsVersion,
    };
  }
  return {
    storage_mode: 'ephemeral',
    postgres: 'unconfigured',
    ...(activeError ? { sqlite: `error: ${activeError}` } : {}),
  };
}

export function closeDevSqlite(): void {
  if (activeDb?.close) {
    try {
      activeDb.close();
    } catch {
      // ignore close errors during teardown
    }
  }
  activeDb = null;
  activeExecutor = null;
  activeDbPath = null;
  activeMigrationsVersion = null;
}

export interface HydratableStore {
  connections: Map<string, ConnectionConfig>;
  encryptedPasswords: Map<string, string>;
  encryptedConnectionStrings: Map<string, string>;
  scripts: Map<string, SavedScript>;
  notebooks: Map<string, NotebookDocument>;
}

export function hydrateStoreFromDevSqlite(targetStore: HydratableStore): {
  connections: number;
  scripts: number;
  notebooks: number;
} {
  if (!activeExecutor) return { connections: 0, scripts: 0, notebooks: 0 };

  let loadedConns = 0;
  for (const row of activeExecutor.query(
    'SELECT id, payload_json, encrypted_password, encrypted_uri FROM fb_app_connections',
  )) {
    try {
      const conn = JSON.parse(String(row.payload_json)) as ConnectionConfig;
      targetStore.connections.set(conn.id, conn);
      if (row.encrypted_password) {
        targetStore.encryptedPasswords.set(conn.id, String(row.encrypted_password));
      }
      if (row.encrypted_uri) {
        targetStore.encryptedConnectionStrings.set(conn.id, String(row.encrypted_uri));
      }
      loadedConns += 1;
    } catch {
      // skip malformed dev row
    }
  }

  let loadedScripts = 0;
  for (const row of activeExecutor.query('SELECT payload_json FROM fb_app_scripts')) {
    try {
      const script = JSON.parse(String(row.payload_json)) as SavedScript;
      targetStore.scripts.set(script.id, script);
      loadedScripts += 1;
    } catch {
      // skip malformed dev row
    }
  }

  let loadedNotebooks = 0;
  for (const row of activeExecutor.query('SELECT payload_json FROM fb_app_notebooks')) {
    try {
      const nb = JSON.parse(String(row.payload_json)) as NotebookDocument;
      targetStore.notebooks.set(nb.id, nb);
      loadedNotebooks += 1;
    } catch {
      // skip malformed dev row
    }
  }

  return { connections: loadedConns, scripts: loadedScripts, notebooks: loadedNotebooks };
}

export function persistDevConnection(
  conn: ConnectionConfig,
  encryptedPassword?: string,
  encryptedUri?: string,
): void {
  if (!activeExecutor) return;
  const sql = buildPortableUpsert(
    'fb_app_connections',
    ['id', 'payload_json', 'encrypted_password', 'encrypted_uri', 'updated_at'],
    'id',
    activeExecutor.dialect,
  );
  activeExecutor.run(sql, [
    conn.id,
    JSON.stringify(conn),
    encryptedPassword ?? null,
    encryptedUri ?? null,
    new Date().toISOString(),
  ]);
}

export function removeDevConnection(id: string): void {
  if (!activeExecutor) return;
  activeExecutor.run(
    normalizePlaceholders('DELETE FROM fb_app_connections WHERE id = ?', activeExecutor.dialect),
    [id],
  );
}

export function persistDevScript(script: SavedScript): void {
  if (!activeExecutor) return;
  const sql = buildPortableUpsert(
    'fb_app_scripts',
    ['id', 'payload_json', 'updated_at'],
    'id',
    activeExecutor.dialect,
  );
  activeExecutor.run(sql, [script.id, JSON.stringify(script), new Date().toISOString()]);
}

export function removeDevScript(id: string): void {
  if (!activeExecutor) return;
  activeExecutor.run(
    normalizePlaceholders('DELETE FROM fb_app_scripts WHERE id = ?', activeExecutor.dialect),
    [id],
  );
}

export function persistDevNotebook(nb: NotebookDocument): void {
  if (!activeExecutor) return;
  const sql = buildPortableUpsert(
    'fb_app_notebooks',
    ['id', 'payload_json', 'updated_at'],
    'id',
    activeExecutor.dialect,
  );
  activeExecutor.run(sql, [nb.id, JSON.stringify(nb), new Date().toISOString()]);
}

export function removeDevNotebook(id: string): void {
  if (!activeExecutor) return;
  activeExecutor.run(
    normalizePlaceholders('DELETE FROM fb_app_notebooks WHERE id = ?', activeExecutor.dialect),
    [id],
  );
}
