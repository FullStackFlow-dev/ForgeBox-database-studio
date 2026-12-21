import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  closeDevSqlite,
  hydrateStoreFromDevSqlite,
  initDevSqlite,
  persistDevConnection,
  persistDevNotebook,
  persistDevScript,
  removeDevConnection,
  removeDevNotebook,
  removeDevScript,
  resolveStorageStatus,
  shouldUseSqliteFallback,
} from '../backend/core/devSqlite.ts';
import {
  assertPortableMigrationSql,
  buildPortableUpsert,
  normalizePlaceholders,
  runPortableMigrations,
} from '../backend/core/metadataDb.ts';
import { encryptSecret } from '../backend/core/secretVault.ts';

test('normalizes positional placeholders and rejects non-portable SQL in migrations', () => {
  assert.equal(
    normalizePlaceholders('SELECT * FROM t WHERE a = ? AND b = ? AND c = \'?\'', 'postgresql'),
    'SELECT * FROM t WHERE a = $1 AND b = $2 AND c = \'?\'',
  );
  assert.equal(
    normalizePlaceholders('SELECT * FROM t WHERE a = ?', 'sqlite'),
    'SELECT * FROM t WHERE a = ?',
  );
  assert.equal(
    buildPortableUpsert('fb_app_scripts', ['id', 'payload_json', 'updated_at'], 'id', 'postgresql'),
    'INSERT INTO fb_app_scripts (id, payload_json, updated_at) VALUES ($1, $2, $3) ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at',
  );
  assert.throws(() => assertPortableMigrationSql('CREATE TABLE x (id SERIAL PRIMARY KEY);', 'bad.sql'));
  assert.throws(() => assertPortableMigrationSql('CREATE TABLE x (d JSONB);', 'bad.sql'));
  assert.throws(() => assertPortableMigrationSql('SELECT * FROM x WHERE a ILIKE ?;', 'bad.sql'));
  assert.throws(() => assertPortableMigrationSql('CREATE TABLE x (t TEXT DEFAULT NOW());', 'bad.sql'));
  assert.throws(() => assertPortableMigrationSql("SELECT '[]'::json;", 'bad.sql'));
});

test('selects persistent when DATABASE_URL or POSTGRES_URL is set', () => {
  const withDb = resolveStorageStatus({ DATABASE_URL: 'postgresql://user:pass@host:5432/db' });
  assert.equal(withDb.storage_mode, 'persistent');
  assert.equal(shouldUseSqliteFallback({ POSTGRES_URL: 'postgres://user:pass@host:5432/db' }), false);
});

test('refuses silent SQLite fallback in production or Vercel serverless', () => {
  assert.equal(shouldUseSqliteFallback({ NODE_ENV: 'production' }), false);
  assert.equal(shouldUseSqliteFallback({ NODE_ENV: 'development', VERCEL: '1' }), false);
  assert.equal(shouldUseSqliteFallback({ ALLOW_SQLITE_FALLBACK: 'true', VERCEL_ENV: 'preview' }), false);
  assert.equal(shouldUseSqliteFallback({ ALLOW_SQLITE_FALLBACK: 'true', NODE_ENV: 'production' }), false);

  const prodStatus = resolveStorageStatus({ NODE_ENV: 'production' });
  assert.equal(prodStatus.storage_mode, 'ephemeral');
  const vercelStatus = resolveStorageStatus({ VERCEL: '1', NODE_ENV: 'development' });
  assert.equal(vercelStatus.storage_mode, 'ephemeral');
});

test('allows SQLite fallback strictly in dev / explicit ALLOW_SQLITE_FALLBACK outside prod/Vercel', () => {
  assert.equal(shouldUseSqliteFallback({ NODE_ENV: 'development' }), true);
  assert.equal(shouldUseSqliteFallback({ APP_ENV: 'dev' }), true);
  assert.equal(shouldUseSqliteFallback({ ALLOW_SQLITE_FALLBACK: 'true' }), true);
  assert.equal(shouldUseSqliteFallback({}), false);
});

test('initializes local SQLite dev DB via versioned migrations, persists & hydrates records, and deletes cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-sqlite-test-'));
  const sqliteFile = path.join(tmpDir, 'forgebox-dev.sqlite');
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'development',
    SQLITE_DEV_PATH: sqliteFile,
  };

  try {
    const status = await initDevSqlite(env);
    assert.equal(status.storage_mode, 'sqlite_local');
    assert.equal(status.sqlite, 'connected');
    assert.equal(status.migrations_version, '0002_metadata_indexes');
    assert.equal(fs.existsSync(sqliteFile), true);

    const encPwd = encryptSecret('test-only-placeholder');
    const conn = {
      id: 'conn-sqlite-1',
      name: 'Dev SQLite Conn',
      driverId: 'postgresql:postgres-jdbc',
      host: 'localhost',
      port: '5432',
      databaseName: 'dev_db',
      user: 'dev_user',
      hasPassword: true,
      connected: true,
      readOnly: false,
      defaultSchema: 'public',
      createdAt: new Date().toISOString(),
    };
    const script = {
      id: 'scr-sqlite-1',
      name: 'Dev Script',
      connectionId: conn.id,
      content: 'SELECT 1;',
      updatedAt: new Date().toISOString(),
    };
    const notebook = {
      id: 'nb-sqlite-1',
      title: 'Dev Notebook',
      nbformat: 4 as const,
      nbformat_minor: 5 as const,
      metadata: {
        kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' },
        language_info: { name: 'python', version: '3.12' },
        forgebox: { connectionId: conn.id },
      },
      cells: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    persistDevConnection(conn, encPwd);
    persistDevScript(script);
    persistDevNotebook(notebook);

    const hydrated = {
      connections: new Map(),
      encryptedPasswords: new Map(),
      encryptedConnectionStrings: new Map(),
      scripts: new Map(),
      notebooks: new Map(),
    };
    const counts = hydrateStoreFromDevSqlite(hydrated);
    assert.deepEqual(counts, { connections: 1, scripts: 1, notebooks: 1 });
    assert.equal(hydrated.encryptedPasswords.get(conn.id), encPwd);

    // Re-running migrations on the same executor must skip already-applied versions.
    const { DatabaseSync } = await import('node:sqlite');
    type SqlVal = import('node:sqlite').SQLInputValue;
    const checkDb = new DatabaseSync(sqliteFile);
    const secondRun = runPortableMigrations({
      dialect: 'sqlite',
      exec: (s) => checkDb.exec(s),
      query: (s, p = []) =>
        checkDb.prepare(s).all(...(p as SqlVal[])) as Array<Record<string, unknown>>,
      run: (s, p = []) => {
        checkDb.prepare(s).run(...(p as SqlVal[]));
      },
    });
    checkDb.close();
    assert.deepEqual(secondRun.applied, []);
    assert.equal(secondRun.skipped.length, 2);

    removeDevConnection(conn.id);
    removeDevScript(script.id);
    removeDevNotebook(notebook.id);

    const emptyCheck = {
      connections: new Map(),
      encryptedPasswords: new Map(),
      encryptedConnectionStrings: new Map(),
      scripts: new Map(),
      notebooks: new Map(),
    };
    assert.deepEqual(hydrateStoreFromDevSqlite(emptyCheck), {
      connections: 0,
      scripts: 0,
      notebooks: 0,
    });
  } finally {
    closeDevSqlite();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
