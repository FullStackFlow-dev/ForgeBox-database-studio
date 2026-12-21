import express from 'express';
import http from 'node:http';
import { createServer as createViteServer } from 'vite';
import path from 'node:path';
import { store, DRIVERS } from './backend/core/store.ts';
import { executeSqlScript, generateTableDDL } from './backend/services/sqlEngine.ts';
import {
  executeOracleQuery,
  fetchOracleSchemas,
} from './backend/connectors/oracleConnector.ts';
import { testConnectionUriInput } from './backend/connectors/uriConnectionTester.ts';
import { decryptSecret, encryptSecret } from './backend/core/secretVault.ts';
import {
  hydrateStoreFromDevSqlite,
  initDevSqlite,
  persistDevConnection,
  persistDevScript,
  removeDevConnection,
  removeDevScript,
  resolveStorageStatus,
} from './backend/core/devSqlite.ts';
import { isBlockedHost, parseConnectionUri, redactUri } from './frontend/shared/connectionUriParser.ts';
import { pushDatasetToMirah, type StoredMirahTarget } from './backend/connectors/mirahConnector.ts';
import {
  applyPrepTransforms,
  buildExplainPlan,
  computeDataQualityReports,
  parseImportPayload,
  runEtlPipeline,
  type ImportFormat,
} from './backend/services/dataOps.ts';
import {
  cloneLakehouseTable,
  detectPiiColumn,
  evaluateQualityRule,
  getSnapshotsForTable,
  profileDataset,
} from './backend/services/lakehouseEngine.ts';
import { buildLineageGraph } from './backend/services/sqlLineage.ts';
import { runSqlAiAssist, type AiTaskKind } from './backend/ai/aiAssistant.ts';
import { createNotebooksRouter } from './backend/api/notebooksRouter.ts';
import type {
  AuthMode,
  ConnectionConfig,
  DataCatalogEntry,
  DataQualityRule,
  EtlPipeline,
  GlossaryTerm,
  MirahSyncJob,
  RbacPolicy,
  SQLQueryResult,
  TableData,
  UserProfile,
} from './frontend/shared/types.ts';

const PORT = Number(process.env.PORT || process.env.APP_PORT || 8080);
const isProduction = process.env.NODE_ENV === 'production';

function getAuthMode(): AuthMode {
  const raw = (process.env.AUTH_MODE || 'none').toLowerCase();
  if (raw === 'local' || raw === 'oidc') return raw;
  return 'none';
}

function getSessionUser(req: express.Request): UserProfile {
  const authMode = getAuthMode();
  const token = String(req.headers['x-forgebox-token'] || req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (token && store.sessions.has(token)) {
    return store.sessions.get(token)!;
  }

  // In frictionless demo/dev mode (AUTH_MODE=none), allow switching preview role via header
  if (authMode === 'none') {
    const requestedRole = String(req.headers['x-forgebox-role'] || '').trim().toLowerCase();
    if (requestedRole) {
      const matched = Array.from(store.users.values()).find((u) => u.teams.includes(requestedRole));
      if (matched) return matched;
    }
    return store.users.get('forgebox-admin')!;
  }

  // In AUTH_MODE=local or oidc without a valid session token, fallback to least-privilege viewer
  return {
    userId: 'unauthenticated-viewer',
    displayName: 'Guest (Sign-in Required)',
    isAnonymous: true,
    teams: ['viewer'],
    enabled: true,
  };
}

function getEffectivePolicy(user: UserProfile): RbacPolicy {
  for (const roleName of ['admin', 'data-engineer', 'analyst', 'viewer']) {
    if (user.teams.includes(roleName)) {
      const pol = store.rbacPolicies.find((p) => p.role === roleName);
      if (pol) return pol;
    }
  }
  return store.rbacPolicies[store.rbacPolicies.length - 1];
}

function maskCellValue(colName: string, val: unknown): unknown {
  if (val === null || val === undefined) return val;
  const s = String(val);
  if (/email|mail/i.test(colName) && s.includes('@')) {
    const [local, domain] = s.split('@');
    return `${local.slice(0, 1)}***@${domain}`;
  }
  return '***MASKED***';
}

function applyDynamicColumnMasking(results: SQLQueryResult[], canUnmaskPii: boolean): string[] {
  if (canUnmaskPii) return [];
  const maskedSet = new Set<string>();
  for (const res of results) {
    if (!res.resultSet) continue;
    const maskedIndices: number[] = [];
    res.resultSet.columns.forEach((col, idx) => {
      if (detectPiiColumn(col.name).isPii) {
        col.masked = true;
        col.readOnly = true;
        maskedIndices.push(idx);
        maskedSet.add(col.name);
      }
    });
    if (maskedIndices.length > 0) {
      res.resultSet.rows = res.resultSet.rows.map((row) =>
        row.map((cell, idx) =>
          maskedIndices.includes(idx) ? maskCellValue(res.resultSet!.columns[idx].name, cell) : cell,
        ),
      );
    }
  }
  return Array.from(maskedSet);
}

function getConnectionPassword(connId: string): string {
  const encrypted = store.encryptedPasswords.get(connId);
  if (encrypted) {
    try {
      return decryptSecret(encrypted);
    } catch {
      // fall through
    }
  }
  return store.connectionPasswords.get(connId) || '';
}

function getConnectionUriDecrypted(connId: string): string {
  const encrypted = store.encryptedConnectionStrings.get(connId);
  if (!encrypted) return '';
  try {
    return decryptSecret(encrypted);
  } catch {
    return '';
  }
}

function sanitizeConnectionResponse(conn: ConnectionConfig): ConnectionConfig {
  const safeMasked = conn.maskedConnectionString ? redactUri(conn.maskedConnectionString) : undefined;
  return {
    id: conn.id,
    name: conn.name,
    driverId: conn.driverId,
    mode: conn.mode,
    host: conn.host,
    port: conn.port,
    instanceName: conn.instanceName,
    databaseName: conn.databaseName,
    serviceName: conn.serviceName,
    user: conn.user,
    hasPassword: Boolean(
      conn.hasPassword ||
        store.encryptedPasswords.has(conn.id) ||
        store.connectionPasswords.has(conn.id),
    ),
    hasConnectionString: Boolean(
      conn.hasConnectionString || store.encryptedConnectionStrings.has(conn.id),
    ),
    maskedConnectionString: safeMasked,
    connectionUriScheme: conn.connectionUriScheme,
    isNoSql: conn.isNoSql,
    connected: conn.connected,
    readOnly: conn.readOnly,
    sslMode: conn.sslMode,
    tlsEnabled: conn.tlsEnabled,
    profile: conn.profile,
    favorite: conn.favorite,
    groupName: conn.groupName,
    folder: conn.folder,
    description: conn.description,
    defaultSchema: conn.defaultSchema,
    createdAt: conn.createdAt,
  };
}

function getTablesForConnection(connectionId: string): Map<string, TableData> | null {
  const conn = store.connections.get(connectionId);
  if (!conn) return null;
  if (!store.connectionTables.has(connectionId)) {
    // Initialize a starter table for newly created custom connections
    const starter = new Map<string, TableData>();
    starter.set(`${conn.defaultSchema.toLowerCase()}.sample_items`, {
      name: 'sample_items',
      schema: conn.defaultSchema,
      type: 'TABLE',
      description: `Default table for ${conn.name}`,
      columns: [
        { name: 'id', typeName: 'INTEGER', dataKind: 'NUMERIC', required: true, primaryKey: true, autoGenerated: true },
        { name: 'name', typeName: 'VARCHAR(100)', dataKind: 'STRING', required: true },
        { name: 'status', typeName: 'VARCHAR(32)', dataKind: 'STRING', required: true },
      ],
      rows: [
        { id: 1, name: 'Initial Record', status: 'active' },
        { id: 2, name: 'Connection Health Check', status: 'ok' },
      ],
    });
    store.connectionTables.set(connectionId, starter);
  }
  return store.connectionTables.get(connectionId)!;
}

async function startServer() {
  const storageInit = await initDevSqlite();
  if (storageInit.storage_mode === 'sqlite_local') {
    hydrateStoreFromDevSqlite(store);
  }

  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Health & Server Config
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'forgebox-studio',
      version: store.serverConfig.version,
      ...resolveStorageStatus(),
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'forgebox-studio',
      version: store.serverConfig.version,
      ...resolveStorageStatus(),
    });
  });

  app.get('/api/server/config', (req, res) => {
    const storage = resolveStorageStatus();
    res.json({
      serverConfig: { ...store.serverConfig, authMode: getAuthMode() },
      activeUser: getSessionUser(req),
      drivers: DRIVERS,
      ...storage,
    });
  });

  // Configurable Identity, RBAC & Session Switching (AUTH_MODE=none|local|oidc)
  app.get('/api/auth/session', (req, res) => {
    const authMode = getAuthMode();
    const activeUser = getSessionUser(req);
    const availableRoles = Array.from(store.users.values()).map((u) => ({
      userId: u.userId,
      displayName: u.displayName,
      role: u.teams[0] || 'viewer',
      teams: u.teams,
    }));
    res.json({
      authMode,
      activeUser,
      availableRoles,
      rbacPolicies: store.rbacPolicies,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const authMode = getAuthMode();
    const { userId, role } = req.body ?? {};
    const targetUser =
      (userId && store.users.get(String(userId))) ||
      (role && Array.from(store.users.values()).find((u) => u.teams.includes(String(role)))) ||
      store.users.get('forgebox-admin')!;
    const token = `fb-sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    store.sessions.set(token, { ...targetUser, lastLogin: new Date().toISOString() });
    store.recordAudit({
      actor: targetUser.userId,
      role: targetUser.teams[0],
      category: 'ADMIN',
      action: `Authenticated session (AUTH_MODE=${authMode})`,
      target: 'Auth Broker',
      status: 'SUCCESS',
    });
    res.json({ authMode, token, activeUser: targetUser });
  });

  app.post('/api/auth/rbac', (req, res) => {
    const user = getSessionUser(req);
    if (!getEffectivePolicy(user).canManageAdmin) {
      res.status(403).json({ error: 'Admin permission required to update RBAC policies' });
      return;
    }
    const { policy } = req.body ?? {};
    if (!policy?.role) {
      res.status(400).json({ error: 'policy.role is required' });
      return;
    }
    const idx = store.rbacPolicies.findIndex((p) => p.role === policy.role);
    if (idx >= 0) store.rbacPolicies[idx] = { ...store.rbacPolicies[idx], ...policy };
    else store.rbacPolicies.push(policy);
    res.json({ rbacPolicies: store.rbacPolicies });
  });

  app.patch('/api/server/config', (req, res) => {
    const user = getSessionUser(req);
    if (!user.teams.includes('admin')) {
      res.status(403).json({ error: 'Administrative permissions required to update server configuration' });
      return;
    }
    const patch = req.body ?? {};
    store.serverConfig = {
      ...store.serverConfig,
      ...(typeof patch.serverName === 'string' ? { serverName: patch.serverName } : {}),
      ...(typeof patch.anonymousAccessEnabled === 'boolean'
        ? { anonymousAccessEnabled: patch.anonymousAccessEnabled }
        : {}),
      ...(typeof patch.supportsCustomConnections === 'boolean'
        ? { supportsCustomConnections: patch.supportsCustomConnections }
        : {}),
      ...(typeof patch.resourceManagerEnabled === 'boolean'
        ? { resourceManagerEnabled: patch.resourceManagerEnabled }
        : {}),
      ...(typeof patch.sqlResultSetRowsLimit === 'number'
        ? { sqlResultSetRowsLimit: patch.sqlResultSetRowsLimit }
        : {}),
      ...(patch.theme === 'light' || patch.theme === 'dark' || patch.theme === 'system'
        ? { theme: patch.theme }
        : {}),
      ...(patch.authProviders && typeof patch.authProviders === 'object'
        ? {
            authProviders: {
              rbac: Boolean(patch.authProviders.rbac ?? store.serverConfig.authProviders?.rbac),
              ldap: Boolean(patch.authProviders.ldap ?? store.serverConfig.authProviders?.ldap),
              oauth2: Boolean(patch.authProviders.oauth2 ?? store.serverConfig.authProviders?.oauth2),
              azureAd: Boolean(patch.authProviders.azureAd ?? store.serverConfig.authProviders?.azureAd),
              googleWorkspace: Boolean(
                patch.authProviders.googleWorkspace ?? store.serverConfig.authProviders?.googleWorkspace,
              ),
            },
          }
        : {}),
    };
    res.json({ serverConfig: store.serverConfig });
  });

  // Admin: Users & Teams (passwordless workspace directory)
  app.get('/api/admin/users', (req, res) => {
    const user = getSessionUser(req);
    if (!user.teams.includes('admin')) {
      res.status(403).json({ error: 'Admin role required' });
      return;
    }
    const list: UserProfile[] = Array.from(store.users.values());
    res.json({ users: list, teams: store.teams });
  });

  app.post('/api/admin/users', (req, res) => {
    const user = getSessionUser(req);
    if (!user.teams.includes('admin')) {
      res.status(403).json({ error: 'Admin role required' });
      return;
    }
    const { userId, displayName, teams } = req.body ?? {};
    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }
    if (store.users.has(userId)) {
      res.status(409).json({ error: `User "${userId}" already exists` });
      return;
    }
    const created: UserProfile = {
      userId: String(userId),
      displayName: String(displayName || userId),
      isAnonymous: false,
      teams: Array.isArray(teams) && teams.length > 0 ? teams.map(String) : ['user'],
      enabled: true,
    };
    store.users.set(created.userId, created);
    res.status(201).json({ user: created });
  });

  // Connections
  app.get('/api/connections', (_req, res) => {
    res.json({
      connections: Array.from(store.connections.values()).map(sanitizeConnectionResponse),
      drivers: DRIVERS,
    });
  });

  app.post('/api/connections/parse-uri', (req, res) => {
    const rawUri = String(req.body?.connectionString ?? req.body?.connection_string ?? '').trim();
    if (!rawUri) {
      res.status(400).json({ ok: false, error: 'connectionString is required' });
      return;
    }
    const parsed = parseConnectionUri(rawUri);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error || 'Invalid connection string' });
      return;
    }
    res.json({
      ok: true,
      driverId: parsed.driverId,
      connectorId: parsed.connectorId,
      engineLabel: parsed.engineLabel,
      scheme: parsed.scheme,
      isNoSql: parsed.isNoSql,
      host: parsed.host,
      port: parsed.port,
      databaseName: parsed.databaseName,
      serviceName: parsed.serviceName,
      instanceName: parsed.instanceName,
      user: parsed.user,
      hasPassword: parsed.hasPassword,
      sslMode: parsed.sslMode,
      tlsEnabled: parsed.tlsEnabled,
      options: parsed.options,
      maskedUri: parsed.maskedUri,
      warnings: parsed.warnings,
    });
  });

  app.post('/api/connections', (req, res) => {
    const actor = getSessionUser(req).userId;
    const body = req.body ?? {};
    const rawUri = String(body.connectionString ?? body.connection_string ?? '').trim();
    let parsedUri: ReturnType<typeof parseConnectionUri> | null = null;
    if (rawUri) {
      parsedUri = parseConnectionUri(rawUri);
      if (!parsedUri.ok) {
        res.status(400).json({ error: parsedUri.error || 'Invalid connection string' });
        return;
      }
      if (parsedUri.host && isBlockedHost(parsedUri.host)) {
        res.status(400).json({ error: `Host "${parsedUri.host}" is blocked for security reasons.` });
        return;
      }
    }

    const effectiveDriverId = String(body.driverId || parsedUri?.driverId || '').trim();
    const driver = DRIVERS.find((d) => d.id === effectiveDriverId);
    const effectiveName = String(
      body.name || (parsedUri ? `${parsedUri.engineLabel} (${parsedUri.databaseName || parsedUri.host || 'URI'})` : ''),
    ).trim();
    if (!effectiveName || !driver) {
      res.status(400).json({ error: 'Connection name and valid driverId (or valid connectionString) are required' });
      return;
    }

    const effectiveHost = String(
      body.host || parsedUri?.host || (driver.embedded ? 'localhost' : 'db.internal'),
    ).trim();
    if (effectiveHost && isBlockedHost(effectiveHost)) {
      res.status(400).json({ error: `Host "${effectiveHost}" is blocked for security reasons.` });
      return;
    }

    const effectivePassword =
      typeof body.password === 'string' && body.password.length > 0
        ? body.password
        : parsedUri?.password || '';

    const id = `cb-conn-${Date.now()}`;
    const isOracleThin = driver.id === 'oracle:oracle_thin' && body.mode === 'oracle-thin';
    const effectiveUser = String(body.user || parsedUri?.user || driver.defaultUser || 'sa');
    const defaultSchema = driver.id.startsWith('h2') || driver.id.startsWith('sqlite') || driver.id.startsWith('duckdb')
      ? 'PUBLIC'
      : isOracleThin
        ? effectiveUser.toUpperCase()
        : 'public';
    const conn: ConnectionConfig = {
      id,
      name: effectiveName,
      driverId: driver.id,
      mode: isOracleThin ? 'oracle-thin' : 'in-memory',
      host: effectiveHost,
      port: String(body.port || parsedUri?.port || driver.defaultPort || ''),
      instanceName: body.instanceName
        ? String(body.instanceName)
        : parsedUri?.instanceName || undefined,
      databaseName: String(body.databaseName || parsedUri?.databaseName || driver.defaultDatabase || 'default'),
      serviceName: body.serviceName
        ? String(body.serviceName)
        : parsedUri?.serviceName || undefined,
      user: effectiveUser,
      hasPassword: Boolean(effectivePassword || parsedUri?.hasPassword),
      hasConnectionString: Boolean(parsedUri),
      maskedConnectionString: parsedUri?.maskedUri,
      connectionUriScheme: parsedUri?.scheme,
      isNoSql: Boolean(parsedUri?.isNoSql ?? driver.category === 'NoSQL'),
      connected: true,
      readOnly: isOracleThin,
      sslMode: body.sslMode || parsedUri?.sslMode || (driver.supportsSsl ? 'require' : 'disable'),
      tlsEnabled: Boolean(body.tlsEnabled ?? parsedUri?.tlsEnabled ?? driver.supportsSsl),
      profile: body.profile || 'Development',
      favorite: Boolean(body.favorite),
      groupName: body.groupName ? String(body.groupName) : body.folder ? String(body.folder) : driver.category,
      folder: body.folder ? String(body.folder) : body.groupName ? String(body.groupName) : driver.category,
      description: body.description ? String(body.description) : undefined,
      defaultSchema,
      createdAt: new Date().toISOString(),
    };
    store.connections.set(id, conn);
    if (effectivePassword) {
      store.encryptedPasswords.set(id, encryptSecret(effectivePassword));
    }
    if (rawUri && parsedUri) {
      store.encryptedConnectionStrings.set(id, encryptSecret(rawUri));
    }
    persistDevConnection(
      conn,
      store.encryptedPasswords.get(id),
      store.encryptedConnectionStrings.get(id),
    );
    if (!isOracleThin) {
      getTablesForConnection(id);
    }
    store.recordAudit({
      actor,
      category: 'CONNECTION',
      action: parsedUri
        ? `Created ${driver.name} connection via URI (${parsedUri.scheme}://)`
        : `Created ${driver.name} connection`,
      target: conn.name,
      status: 'SUCCESS',
    });
    res.status(201).json({ connection: sanitizeConnectionResponse(conn) });
  });

  app.patch('/api/connections/:id', (req, res) => {
    const conn = store.connections.get(req.params.id);
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const patch = req.body ?? {};
    const rawUri = String(patch.connectionString ?? patch.connection_string ?? '').trim();
    if (rawUri) {
      const parsed = parseConnectionUri(rawUri);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error || 'Invalid connection string' });
        return;
      }
      if (parsed.host && isBlockedHost(parsed.host)) {
        res.status(400).json({ error: `Host "${parsed.host}" is blocked for security reasons.` });
        return;
      }
      conn.driverId = parsed.driverId || conn.driverId;
      conn.host = parsed.host || conn.host;
      conn.port = parsed.port || conn.port;
      conn.databaseName = parsed.databaseName || conn.databaseName;
      conn.serviceName = parsed.serviceName || conn.serviceName;
      conn.instanceName = parsed.instanceName || conn.instanceName;
      if (parsed.user) conn.user = parsed.user;
      conn.sslMode = parsed.sslMode;
      conn.tlsEnabled = parsed.tlsEnabled;
      conn.hasConnectionString = true;
      conn.maskedConnectionString = parsed.maskedUri;
      conn.connectionUriScheme = parsed.scheme;
      conn.isNoSql = parsed.isNoSql;
      store.encryptedConnectionStrings.set(conn.id, encryptSecret(rawUri));
      if (parsed.password) {
        store.encryptedPasswords.set(conn.id, encryptSecret(parsed.password));
        conn.hasPassword = true;
      }
    }
    if (typeof patch.password === 'string' && patch.password.length > 0) {
      store.encryptedPasswords.set(conn.id, encryptSecret(patch.password));
      store.connectionPasswords.delete(conn.id);
      conn.hasPassword = true;
    }
    if (typeof patch.name === 'string' && patch.name.trim()) conn.name = patch.name.trim();
    if (typeof patch.host === 'string' && patch.host.trim()) {
      if (isBlockedHost(patch.host)) {
        res.status(400).json({ error: `Host "${patch.host}" is blocked for security reasons.` });
        return;
      }
      conn.host = patch.host.trim();
    }
    if (typeof patch.port === 'string') conn.port = patch.port;
    if (typeof patch.databaseName === 'string') conn.databaseName = patch.databaseName;
    if (typeof patch.serviceName === 'string') conn.serviceName = patch.serviceName;
    if (typeof patch.instanceName === 'string') conn.instanceName = patch.instanceName;
    if (typeof patch.user === 'string') conn.user = patch.user;
    if (typeof patch.favorite === 'boolean') conn.favorite = patch.favorite;
    if (typeof patch.groupName === 'string') conn.groupName = patch.groupName;
    if (typeof patch.profile === 'string') conn.profile = patch.profile;
    if (typeof patch.sslMode === 'string') conn.sslMode = patch.sslMode;
    if (typeof patch.tlsEnabled === 'boolean') conn.tlsEnabled = patch.tlsEnabled;
    persistDevConnection(
      conn,
      store.encryptedPasswords.get(conn.id),
      store.encryptedConnectionStrings.get(conn.id),
    );
    res.json({ connection: sanitizeConnectionResponse(conn) });
  });

  app.post('/api/connections/test', async (req, res) => {
    const body = req.body ?? {};
    let connectionString = String(body.connectionString ?? body.connection_string ?? '').trim();
    let password = typeof body.password === 'string' ? body.password : '';
    let driverId = body.driverId ? String(body.driverId) : undefined;
    let host = body.host ? String(body.host) : undefined;
    let port = body.port !== undefined ? String(body.port) : undefined;
    let databaseName = body.databaseName ? String(body.databaseName) : undefined;
    let serviceName = body.serviceName ? String(body.serviceName) : undefined;
    let user = body.user ? String(body.user) : undefined;
    let mode = body.mode ? String(body.mode) : undefined;
    let sslMode = body.sslMode ? String(body.sslMode) : undefined;
    let tlsEnabled = typeof body.tlsEnabled === 'boolean' ? body.tlsEnabled : undefined;

    if (body.connectionId) {
      const saved = store.connections.get(String(body.connectionId));
      if (!saved) {
        res.status(404).json({ ok: false, latencyMs: 0, message: 'Connection not found' });
        return;
      }
      if (!connectionString) connectionString = getConnectionUriDecrypted(saved.id);
      if (!password) password = getConnectionPassword(saved.id);
      driverId = driverId || saved.driverId;
      host = host || saved.host;
      port = port || saved.port;
      databaseName = databaseName || saved.databaseName;
      serviceName = serviceName || saved.serviceName;
      user = user || saved.user;
      mode = mode || saved.mode;
      sslMode = sslMode || saved.sslMode;
      if (tlsEnabled === undefined) tlsEnabled = saved.tlsEnabled;
    }

    const result = await testConnectionUriInput({
      connectionString: connectionString || undefined,
      driverId,
      mode,
      host,
      port,
      databaseName,
      serviceName,
      user,
      password,
      sslMode,
      tlsEnabled,
    });
    res.json(result);
  });

  app.post('/api/connections/:id/toggle', (req, res) => {
    const conn = store.connections.get(req.params.id);
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    conn.connected = !conn.connected;
    persistDevConnection(
      conn,
      store.encryptedPasswords.get(conn.id),
      store.encryptedConnectionStrings.get(conn.id),
    );
    store.recordAudit({
      actor: getSessionUser(req).userId,
      category: 'CONNECTION',
      action: conn.connected ? 'Connected data source' : 'Disconnected data source',
      target: conn.name,
      status: 'SUCCESS',
    });
    res.json({ connection: sanitizeConnectionResponse(conn) });
  });

  app.delete('/api/connections/:id', (req, res) => {
    const conn = store.connections.get(req.params.id);
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    store.connections.delete(req.params.id);
    store.connectionPasswords.delete(req.params.id);
    store.encryptedPasswords.delete(req.params.id);
    store.encryptedConnectionStrings.delete(req.params.id);
    store.connectionTables.delete(req.params.id);
    removeDevConnection(req.params.id);
    store.recordAudit({
      actor: getSessionUser(req).userId,
      category: 'CONNECTION',
      action: 'Deleted connection',
      target: conn.name,
      status: 'SUCCESS',
    });
    res.json({ deleted: true });
  });

  // Navigator metadata
  app.get('/api/navigator/connections/:id/objects', async (req, res) => {
    const conn = store.connections.get(req.params.id);
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    if (!conn.connected) {
      res.json({ schemas: [] });
      return;
    }
    if (conn.mode === 'oracle-thin') {
      try {
        const schemas = await fetchOracleSchemas(conn, getConnectionPassword(conn.id));
        res.json({ schemas });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Oracle Thin schema fetch failed',
          schemas: [],
        });
      }
      return;
    }
    const tables = getTablesForConnection(conn.id);
    const schemaMap = new Map<string, TableData[]>();
    if (tables) {
      for (const t of tables.values()) {
        const list = schemaMap.get(t.schema) ?? [];
        list.push(t);
        schemaMap.set(t.schema, list);
      }
    }
    const schemas = Array.from(schemaMap.entries()).map(([schemaName, tbls]) => ({
      name: schemaName,
      tables: tbls.map((t) => ({
        name: t.name,
        schema: t.schema,
        type: t.type,
        description: t.description,
        rowCount: t.rows.length,
        columns: t.columns,
      })),
    }));
    res.json({
      schemas,
      routines: store.connectionRoutines.get(conn.id) ?? [],
      principals: store.connectionPrincipals.get(conn.id) ?? [],
    });
  });

  app.get('/api/navigator/connections/:id/tables/:schema/:table', async (req, res) => {
    const conn = store.connections.get(req.params.id);
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    if (conn.mode === 'oracle-thin') {
      try {
        const schemas = await fetchOracleSchemas(conn, getConnectionPassword(conn.id));
        const tbl = schemas[0]?.tables.find(
          (t) => t.name.toLowerCase() === req.params.table.toLowerCase(),
        );
        if (!tbl) {
          res.status(404).json({ error: 'Oracle table not found' });
          return;
        }
        res.json({
          connectionId: conn.id,
          schema: tbl.schema,
          tableName: tbl.name,
          type: tbl.type,
          rowCount: tbl.rowCount,
          columns: tbl.columns,
          ddl: generateTableDDL({
            name: tbl.name,
            schema: tbl.schema,
            type: tbl.type,
            columns: tbl.columns,
            rows: [],
          }),
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Oracle error' });
      }
      return;
    }
    const tables = getTablesForConnection(conn.id);
    const key = `${req.params.schema}.${req.params.table}`.toLowerCase();
    const table = tables?.get(key);
    if (!table) {
      res.status(404).json({ error: 'Table not found' });
      return;
    }
    res.json({
      connectionId: conn.id,
      schema: table.schema,
      tableName: table.name,
      type: table.type,
      rowCount: table.rows.length,
      columns: table.columns,
      ddl: generateTableDDL(table),
    });
  });

  // Compute Warehouses (Snowflake-style isolated compute profiles)
  app.get('/api/compute/warehouses', (_req, res) => {
    res.json({ warehouses: Array.from(store.warehouses.values()) });
  });

  app.post('/api/compute/warehouses/:id/toggle', (req, res) => {
    const wh = store.warehouses.get(req.params.id);
    if (!wh) {
      res.status(404).json({ error: 'Compute warehouse not found' });
      return;
    }
    wh.status = wh.status === 'RUNNING' ? 'SUSPENDED' : 'RUNNING';
    res.json({ warehouse: wh });
  });

  // SQL Execution, Cancellation & Grid Editing
  async function runConnectionSql(connectionId: string, sql: string, limit?: number) {
    const conn = store.connections.get(connectionId);
    if (!conn) throw new Error('Connection not found');
    if (!conn.connected) conn.connected = true;
    const maxRows = Math.min(Number(limit || 500), store.serverConfig.sqlResultSetRowsLimit);
    if (conn.mode === 'oracle-thin') {
      return executeOracleQuery(conn, getConnectionPassword(conn.id), sql, maxRows);
    }
    const tables = getTablesForConnection(conn.id)!;
    return executeSqlScript(tables, conn.defaultSchema, sql, maxRows);
  }

  app.post('/api/sql/cancel', (req, res) => {
    const { executionId } = req.body ?? {};
    const id = String(executionId || '');
    const exec = store.activeExecutions.get(id);
    if (exec) {
      exec.cancelled = true;
      res.json({ cancelled: true, executionId: id });
      return;
    }
    res.json({ cancelled: false, executionId: id });
  });

  app.post('/api/sql/execute', async (req, res) => {
    const { connectionId, sql, limit, warehouseId, executionId } = req.body ?? {};
    const rawAdhocUri = String(req.body?.connectionUri ?? req.body?.connection_uri ?? '').trim();
    const user = getSessionUser(req);
    const policy = getEffectivePolicy(user);

    let conn = store.connections.get(String(connectionId || ''));
    let adhocParsed: ReturnType<typeof parseConnectionUri> | null = null;
    if (rawAdhocUri) {
      adhocParsed = parseConnectionUri(rawAdhocUri);
      if (!adhocParsed.ok) {
        res.status(400).json({ error: adhocParsed.error || 'Invalid ad-hoc connection URI' });
        return;
      }
      if (adhocParsed.host && isBlockedHost(adhocParsed.host)) {
        res.status(400).json({ error: `Host "${adhocParsed.host}" is blocked for security reasons.` });
        return;
      }
    }

    if (!conn && !adhocParsed) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    if (!conn && adhocParsed) {
      // Ephemeral in-memory fallback scope for quick validated URI inspection (never persisted)
      const fallbackConn = Array.from(store.connections.values())[0];
      if (!fallbackConn) {
        res.status(400).json({ error: 'No workspace engine available for ad-hoc URI execution' });
        return;
      }
      conn = fallbackConn;
    }
    const activeConn = conn!;

    if (
      !policy.allowedConnections.includes('*') &&
      !policy.allowedConnections.includes(activeConn.id)
    ) {
      res.status(403).json({
        error: `RBAC denied: role "${user.teams[0]}" cannot access connection "${activeConn.name}"`,
      });
      return;
    }

    const queryText = String(sql || '');
    if (
      !policy.canExecuteWrite &&
      /\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|TRUNCATE)\b/i.test(queryText)
    ) {
      res.status(403).json({
        error: `RBAC denied: role "${user.teams[0]}" is read-only and cannot execute write/DDL SQL`,
      });
      return;
    }

    const warehouse =
      (warehouseId && store.warehouses.get(String(warehouseId))) ||
      store.warehouses.get('wh-analytics-xs')!;
    if (warehouse.status === 'SUSPENDED') {
      warehouse.status = 'RUNNING'; // Auto-resume on query arrival
    }

    const execId = String(executionId || `exec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const execTracker = { cancelled: false, warehouseId: warehouse.id, startedAt: Date.now() };
    store.activeExecutions.set(execId, execTracker);
    warehouse.runningQueries += 1;

    try {
      const effectiveLimit = Math.min(Number(limit || warehouse.maxRows), warehouse.maxRows);
      const result = await runConnectionSql(activeConn.id, queryText, effectiveLimit);
      const maskedColumns = applyDynamicColumnMasking(result.results, policy.canUnmaskPii);
      const tables = getTablesForConnection(activeConn.id) ?? new Map();
      const explainNodes = buildExplainPlan(tables, activeConn.defaultSchema, queryText);
      const totalRows = result.results.reduce(
        (sum, r) => sum + (r.resultSet?.totalRows ?? r.updateRowCount ?? 0),
        0,
      );
      const bytesScanned = Math.max(
        256,
        totalRows * 144 + queryText.length * 4,
      );

      const wasCancelled = execTracker.cancelled;
      const status: 'SUCCESS' | 'ERROR' | 'CANCELLED' = wasCancelled
        ? 'CANCELLED'
        : result.error
          ? 'ERROR'
          : 'SUCCESS';

      const targetLabel = adhocParsed ? `URI ${adhocParsed.maskedUri}` : activeConn.name;
      store.sqlHistory.unshift({
        id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        connectionId: activeConn.id,
        connectionName: targetLabel,
        sql: queryText,
        executedAt: new Date().toISOString(),
        durationMs: result.duration,
        rowCount: totalRows,
        bytesScanned,
        status,
        warehouseId: warehouse.id,
        warehouseName: `${warehouse.name} (${warehouse.size})`,
        explainNodes,
        favorite: false,
        error: wasCancelled ? 'Query cancelled by user' : result.error,
      });
      if (store.sqlHistory.length > 80) store.sqlHistory.length = 80;

      store.recordAudit({
        actor: user.userId,
        role: user.teams[0],
        category: 'QUERY',
        action: queryText.replace(/\s+/g, ' ').slice(0, 72),
        target: targetLabel,
        source: warehouse.name,
        maskedColumns: maskedColumns.length > 0 ? maskedColumns : undefined,
        status: status === 'SUCCESS' ? 'SUCCESS' : 'ERROR',
        durationMs: result.duration,
      });

      res.json({
        ...result,
        executionId: execId,
        cancelled: wasCancelled,
        warehouseId: warehouse.id,
        warehouseName: `${warehouse.name} (${warehouse.size})`,
        bytesScanned,
        maskedColumns,
        explainNodes,
      });
    } finally {
      warehouse.runningQueries = Math.max(0, warehouse.runningQueries - 1);
      store.activeExecutions.delete(execId);
    }
  });

  app.post('/api/sql/explain', (req, res) => {
    const { connectionId, sql } = req.body ?? {};
    const conn = store.connections.get(String(connectionId));
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const tables = getTablesForConnection(conn.id) ?? new Map();
    const nodes = buildExplainPlan(tables, conn.defaultSchema, String(sql || ''));
    res.json({ nodes });
  });

  app.get('/api/sql/history', (_req, res) => {
    res.json({ history: store.sqlHistory });
  });

  app.post('/api/sql/history/:id/favorite', (req, res) => {
    const item = store.sqlHistory.find((h) => h.id === req.params.id);
    if (item) item.favorite = !item.favorite;
    res.json({ item });
  });

  app.post('/api/sql/update-cell', (req, res) => {
    const { connectionId, schemaName, tableName, rowIndex, columnName, value } = req.body ?? {};
    const conn = store.connections.get(String(connectionId));
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const tables = getTablesForConnection(conn.id);
    const key = `${schemaName || conn.defaultSchema}.${tableName}`.toLowerCase();
    const table = tables?.get(key);
    if (!table) {
      res.status(404).json({ error: 'Target table not found' });
      return;
    }
    const row = table.rows[Number(rowIndex)];
    if (!row) {
      res.status(400).json({ error: 'Row index out of bounds' });
      return;
    }
    const colDef = table.columns.find((c) => c.name === columnName);
    let coerced: unknown = value;
    if (value === null || value === 'NULL') {
      coerced = null;
    } else if (colDef?.dataKind === 'NUMERIC' && value !== '') {
      const n = Number(value);
      coerced = Number.isNaN(n) ? value : n;
    } else if (colDef?.dataKind === 'BOOLEAN') {
      coerced = value === true || String(value).toLowerCase() === 'true';
    }
    row[columnName] = coerced;
    res.json({ ok: true, updatedValue: coerced });
  });

  app.post('/api/sql/add-row', (req, res) => {
    const { connectionId, schemaName, tableName, values } = req.body ?? {};
    const conn = store.connections.get(String(connectionId));
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const tables = getTablesForConnection(conn.id);
    const key = `${schemaName || conn.defaultSchema}.${tableName}`.toLowerCase();
    const table = tables?.get(key);
    if (!table) {
      res.status(404).json({ error: 'Target table not found' });
      return;
    }
    const newRow: Record<string, unknown> = {};
    for (const col of table.columns) {
      if (values && col.name in values && values[col.name] !== '') {
        newRow[col.name] = col.dataKind === 'NUMERIC' ? Number(values[col.name]) : values[col.name];
      } else if (col.autoGenerated) {
        const maxId = table.rows.reduce((m, r) => Math.max(m, Number(r[col.name] ?? 0)), 0);
        newRow[col.name] = maxId + 1;
      } else {
        newRow[col.name] = col.defaultValue ?? null;
      }
    }
    table.rows.push(newRow);
    res.status(201).json({ ok: true, row: newRow });
  });

  // Saved SQL Scripts (Resource Manager)
  app.get('/api/scripts', (_req, res) => {
    res.json({ scripts: Array.from(store.scripts.values()) });
  });

  app.post('/api/scripts', (req, res) => {
    const { id, name, connectionId, content } = req.body ?? {};
    if (!name) {
      res.status(400).json({ error: 'Script name is required' });
      return;
    }
    const scriptId = id || `script-${Date.now()}`;
    const saved = {
      id: String(scriptId),
      name: String(name),
      connectionId: connectionId ? String(connectionId) : undefined,
      content: String(content ?? ''),
      updatedAt: new Date().toISOString(),
    };
    store.scripts.set(saved.id, saved);
    persistDevScript(saved);
    res.json({ script: saved });
  });

  app.delete('/api/scripts/:id', (req, res) => {
    store.scripts.delete(req.params.id);
    removeDevScript(req.params.id);
    res.json({ deleted: true });
  });

  // MIRAH-BI (miratics.app/sources) Integration Endpoints
  function sanitizeTarget(t: StoredMirahTarget) {
    const { authToken, ...pub } = t;
    return { ...pub, hasAuthToken: Boolean(authToken) };
  }

  async function executeMirahSyncOnce(job: MirahSyncJob) {
    const target = store.mirahTargets.get(job.targetId);
    const conn = store.connections.get(job.connectionId);
    if (!target || !conn) return;

    const execInfo = await runConnectionSql(conn.id, job.sql, 1000);
    const rs = execInfo.results.find((r) => r.resultSet)?.resultSet;
    if (!rs) {
      job.lastRunAt = new Date().toISOString();
      job.lastStatus = 0;
      job.lastMessage = execInfo.error || 'No result set returned by SQL query';
      return;
    }
    const log = await pushDatasetToMirah(target, {
      connectionName: conn.name,
      sourceQuery: job.sql,
      tableName: rs.tableName,
      columns: rs.columns,
      rows: rs.rows,
    });
    store.mirahPushLogs.unshift(log);
    if (store.mirahPushLogs.length > 50) store.mirahPushLogs.length = 50;
    job.lastRunAt = log.timestamp;
    job.lastStatus = log.httpStatus;
    job.lastMessage = log.responsePreview;
  }

  app.get('/api/mirah/config', (_req, res) => {
    res.json({
      targets: Array.from(store.mirahTargets.values()).map(sanitizeTarget),
      jobs: Array.from(store.mirahSyncJobs.values()),
      logs: store.mirahPushLogs,
    });
  });

  app.post('/api/mirah/targets', (req, res) => {
    const { id, name, endpointUrl, method, sourceKey, authHeaderName, authToken, payloadFormat } =
      req.body ?? {};
    if (!name || !endpointUrl) {
      res.status(400).json({ error: 'Target name and endpointUrl are required' });
      return;
    }
    const existing = id ? store.mirahTargets.get(String(id)) : undefined;
    const targetId = existing?.id || `mirah-${Date.now()}`;
    const saved: StoredMirahTarget = {
      id: targetId,
      name: String(name),
      endpointUrl: String(endpointUrl).trim(),
      method: method === 'PUT' ? 'PUT' : 'POST',
      sourceKey: String(sourceKey || 'oracle_live_source'),
      authHeaderName: authHeaderName ? String(authHeaderName) : 'Authorization',
      authToken:
        typeof authToken === 'string' && authToken.trim().length > 0
          ? authToken.trim()
          : existing?.authToken,
      payloadFormat: payloadFormat === 'rows' ? 'rows' : 'wrapped',
      createdAt: existing?.createdAt || new Date().toISOString(),
    };
    store.mirahTargets.set(targetId, saved);
    res.json({ target: sanitizeTarget(saved) });
  });

  app.delete('/api/mirah/targets/:id', (req, res) => {
    store.mirahTargets.delete(req.params.id);
    res.json({ deleted: true });
  });

  app.post('/api/mirah/push', async (req, res) => {
    const { targetId, connectionId, sql, tableName, columns, rows } = req.body ?? {};
    const target = store.mirahTargets.get(String(targetId || 'mirah-default'));
    if (!target) {
      res.status(404).json({ error: 'MIRAH-BI target configuration not found' });
      return;
    }
    const conn = store.connections.get(String(connectionId || ''));
    let pushColumns = columns;
    let pushRows = rows;
    let pushTableName = tableName;

    // If SQL is provided without pre-fetched rows, execute it live on the server
    if ((!Array.isArray(pushRows) || !Array.isArray(pushColumns)) && sql && conn) {
      const execInfo = await runConnectionSql(conn.id, String(sql), 1000);
      if (execInfo.error) {
        res.status(400).json({ error: execInfo.error });
        return;
      }
      const rs = execInfo.results.find((r) => r.resultSet)?.resultSet;
      if (!rs) {
        res.status(400).json({ error: 'Query returned no rows to push' });
        return;
      }
      pushColumns = rs.columns;
      pushRows = rs.rows;
      pushTableName = rs.tableName;
    }

    const log = await pushDatasetToMirah(target, {
      connectionName: conn?.name || 'ForgeBox SQL',
      sourceQuery: sql ? String(sql) : undefined,
      tableName: pushTableName,
      columns: Array.isArray(pushColumns) ? pushColumns : [],
      rows: Array.isArray(pushRows) ? pushRows : [],
    });
    store.mirahPushLogs.unshift(log);
    if (store.mirahPushLogs.length > 50) store.mirahPushLogs.length = 50;
    res.json({ log });
  });

  app.post('/api/mirah/sync/start', async (req, res) => {
    const { targetId, connectionId, sql, intervalSeconds } = req.body ?? {};
    if (!targetId || !connectionId || !sql) {
      res.status(400).json({ error: 'targetId, connectionId, and sql are required' });
      return;
    }
    const secs = Math.max(5, Math.min(3600, Number(intervalSeconds || 30)));
    const jobId = `sync-${Date.now()}`;
    const job: MirahSyncJob = {
      id: jobId,
      targetId: String(targetId),
      connectionId: String(connectionId),
      sql: String(sql),
      intervalSeconds: secs,
      running: true,
    };
    store.mirahSyncJobs.set(jobId, job);
    await executeMirahSyncOnce(job);
    const timer = setInterval(() => {
      executeMirahSyncOnce(job).catch(() => {});
    }, secs * 1000);
    store.mirahSyncTimers.set(jobId, timer);
    res.json({ job });
  });

  app.post('/api/mirah/sync/:id/stop', (req, res) => {
    const job = store.mirahSyncJobs.get(req.params.id);
    const timer = store.mirahSyncTimers.get(req.params.id);
    if (timer) {
      clearInterval(timer);
      store.mirahSyncTimers.delete(req.params.id);
    }
    if (job) {
      job.running = false;
    }
    res.json({ job });
  });

  // Data Import (CSV / Excel / JSON / XML)
  app.post('/api/data/import/preview', (req, res) => {
    try {
      const { format, rawText } = req.body ?? {};
      const parsed = parseImportPayload((format || 'csv') as ImportFormat, String(rawText || ''));
      res.json({
        headers: parsed.headers,
        inferredColumns: parsed.inferredColumns,
        previewRows: parsed.rawRows.slice(0, 25),
        totalRows: parsed.rawRows.length,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Parse failed' });
    }
  });

  app.post('/api/data/import/commit', (req, res) => {
    try {
      const { connectionId, tableName, format, rawText, schema } = req.body ?? {};
      const conn = store.connections.get(String(connectionId));
      if (!conn) {
        res.status(404).json({ error: 'Connection not found' });
        return;
      }
      const cleanName = String(tableName || '').trim();
      if (!cleanName) {
        res.status(400).json({ error: 'Target table name is required' });
        return;
      }
      const parsed = parseImportPayload((format || 'csv') as ImportFormat, String(rawText || ''));
      const targetSchema = String(schema || conn.defaultSchema);
      const map = getTablesForConnection(conn.id)!;
      const key = `${targetSchema}.${cleanName}`.toLowerCase();
      map.set(key, {
        name: cleanName,
        schema: targetSchema,
        type: 'TABLE',
        description: `Imported via ${String(format || 'csv').toUpperCase()} Data Import`,
        columns: parsed.inferredColumns,
        rows: parsed.rawRows,
      });
      store.recordAudit({
        actor: getSessionUser(req).userId,
        category: 'IMPORT',
        action: `Imported ${parsed.rawRows.length} rows (${String(format || 'csv').toUpperCase()})`,
        target: `${targetSchema}.${cleanName}`,
        status: 'SUCCESS',
      });
      res.status(201).json({
        ok: true,
        schema: targetSchema,
        tableName: cleanName,
        rowCount: parsed.rawRows.length,
        columns: parsed.inferredColumns,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Import failed' });
    }
  });

  // Data Preparation
  app.post('/api/data/prep/preview', (req, res) => {
    const { connectionId, schema, tableName, transforms } = req.body ?? {};
    const conn = store.connections.get(String(connectionId));
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const tables = getTablesForConnection(conn.id);
    const tbl = tables?.get(`${schema || conn.defaultSchema}.${tableName}`.toLowerCase());
    if (!tbl) {
      res.status(404).json({ error: 'Source table not found' });
      return;
    }
    const result = applyPrepTransforms(tbl.columns, tbl.rows, Array.isArray(transforms) ? transforms : []);
    res.json(result);
  });

  app.post('/api/data/prep/commit', (req, res) => {
    const { connectionId, schema, tableName, targetTableName, transforms } = req.body ?? {};
    const conn = store.connections.get(String(connectionId));
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const tables = getTablesForConnection(conn.id)!;
    const tbl = tables.get(`${schema || conn.defaultSchema}.${tableName}`.toLowerCase());
    if (!tbl) {
      res.status(404).json({ error: 'Source table not found' });
      return;
    }
    const result = applyPrepTransforms(tbl.columns, tbl.rows, Array.isArray(transforms) ? transforms : []);
    const outName = String(targetTableName || `${tbl.name}_PREPARED`).trim();
    tables.set(`${tbl.schema}.${outName}`.toLowerCase(), {
      name: outName,
      schema: tbl.schema,
      type: 'TABLE',
      description: `Prepared dataset derived from ${tbl.name}`,
      columns: result.columns,
      rows: result.rows,
    });
    store.recordAudit({
      actor: getSessionUser(req).userId,
      category: 'MODIFICATION',
      action: `Prepared dataset (${result.qualityBefore}% → ${result.qualityAfter}%)`,
      target: `${tbl.schema}.${outName}`,
      status: 'SUCCESS',
    });
    res.json({ ok: true, tableName: outName, ...result });
  });

  // ETL Studio (DAG Workflows + Delta/Iceberg Materialization)
  app.get('/api/etl/pipelines', (_req, res) => {
    res.json({ pipelines: Array.from(store.etlPipelines.values()) });
  });

  app.post('/api/etl/pipelines', (req, res) => {
    const p = req.body ?? {};
    if (!p.name || !p.sourceConnectionId || !p.sourceSql || !p.destinationTarget) {
      res.status(400).json({ error: 'Pipeline name, source, SQL, and destination are required' });
      return;
    }
    const id = p.id || `etl-${Date.now()}`;
    const saved: EtlPipeline = {
      id: String(id),
      name: String(p.name),
      sourceConnectionId: String(p.sourceConnectionId),
      sourceSql: String(p.sourceSql),
      transforms: Array.isArray(p.transforms) ? p.transforms : [],
      destinationType: p.destinationType || 'SQL_TABLE',
      destinationConnectionId: p.destinationConnectionId ? String(p.destinationConnectionId) : undefined,
      destinationTarget: String(p.destinationTarget),
      triggerType: p.triggerType === 'cron' ? 'cron' : 'manual',
      scheduleCron: p.scheduleCron ? String(p.scheduleCron) : '0 */6 * * *',
      maxRetries: typeof p.maxRetries === 'number' ? p.maxRetries : 1,
      tasks: Array.isArray(p.tasks) ? p.tasks : undefined,
    };
    store.etlPipelines.set(saved.id, saved);
    res.json({ pipeline: saved });
  });

  app.post('/api/etl/pipelines/:id/run', async (req, res) => {
    const pipeline = store.etlPipelines.get(req.params.id);
    if (!pipeline) {
      res.status(404).json({ error: 'Pipeline not found' });
      return;
    }
    const sourceConn = store.connections.get(pipeline.sourceConnectionId);
    if (!sourceConn) {
      res.status(404).json({ error: 'Source connection not found' });
      return;
    }
    const start = performance.now();
    const sourceTables = getTablesForConnection(sourceConn.id)!;
    const outcome = await runEtlPipeline(
      pipeline,
      sourceConn,
      sourceTables,
      store.connectionTables,
      store.connections,
      store.mirahTargets,
      store.lakehouseSnapshots,
    );
    const durationMs = Math.max(1, Math.round(performance.now() - start));
    pipeline.lastRunAt = new Date().toISOString();
    pipeline.lastStatus = outcome.ok ? 'SUCCESS' : 'ERROR';
    pipeline.lastRowsProcessed = outcome.rowsProcessed;
    pipeline.lastMessage = outcome.message;
    pipeline.structuredLogs = outcome.structuredLogs;
    pipeline.schemaEvolutionPreview = outcome.schemaEvolutionPreview;
    store.recordAudit({
      actor: getSessionUser(req).userId,
      role: getSessionUser(req).teams[0],
      category: 'ETL',
      action: `ETL DAG Run: ${pipeline.name}`,
      target: pipeline.destinationTarget,
      status: outcome.ok ? 'SUCCESS' : 'ERROR',
      durationMs,
    });
    res.json({ pipeline, outcome });
  });

  app.delete('/api/etl/pipelines/:id', (req, res) => {
    store.etlPipelines.delete(req.params.id);
    res.json({ deleted: true });
  });

  // Lakehouse Open Table Formats (Delta Lake & Apache Iceberg Time Travel + Zero-Copy Clone)
  app.get('/api/lakehouse/tables', (_req, res) => {
    const tables: Array<{
      connectionId: string;
      connectionName: string;
      schema: string;
      tableName: string;
      format: string;
      version: number;
      rowCount: number;
      snapshotCount: number;
    }> = [];
    for (const conn of store.connections.values()) {
      const tblMap = getTablesForConnection(conn.id);
      if (!tblMap) continue;
      for (const tbl of tblMap.values()) {
        const snaps = getSnapshotsForTable(
          store.lakehouseSnapshots,
          conn.id,
          tbl.schema,
          tbl.name,
          tbl,
        );
        tables.push({
          connectionId: conn.id,
          connectionName: conn.name,
          schema: tbl.schema,
          tableName: tbl.name,
          format: tbl.format ?? 'STANDARD',
          version: tbl.version ?? snaps.length,
          rowCount: tbl.rows.length,
          snapshotCount: snaps.length,
        });
      }
    }
    res.json({ tables });
  });

  app.get('/api/lakehouse/snapshots/:connectionId/:schema/:table', (req, res) => {
    const conn = store.connections.get(req.params.connectionId);
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const tables = getTablesForConnection(conn.id);
    const tbl = tables?.get(`${req.params.schema}.${req.params.table}`.toLowerCase());
    if (!tbl) {
      res.status(404).json({ error: 'Table not found' });
      return;
    }
    const snapshots = getSnapshotsForTable(
      store.lakehouseSnapshots,
      conn.id,
      tbl.schema,
      tbl.name,
      tbl,
    );
    res.json({
      format: tbl.format ?? 'DELTA_LAKE',
      currentVersion: tbl.version ?? snapshots.length,
      snapshots,
    });
  });

  app.post('/api/lakehouse/time-travel', (req, res) => {
    const { connectionId, schema, tableName, version } = req.body ?? {};
    const conn = store.connections.get(String(connectionId));
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const tables = getTablesForConnection(conn.id);
    const tbl = tables?.get(`${schema}.${tableName}`.toLowerCase());
    if (!tbl) {
      res.status(404).json({ error: 'Table not found' });
      return;
    }
    const snaps = getSnapshotsForTable(store.lakehouseSnapshots, conn.id, tbl.schema, tbl.name, tbl);
    const snap = snaps.find((s) => s.version === Number(version));
    if (!snap) {
      res.status(404).json({ error: `Snapshot v${version} not found` });
      return;
    }
    res.json({
      version: snap.version,
      timestamp: snap.timestamp,
      format: snap.format,
      columns: tbl.columns,
      rows: snap.rows ?? [],
      summary: snap.summary,
    });
  });

  app.post('/api/lakehouse/clone', (req, res) => {
    try {
      const {
        connectionId,
        sourceSchema,
        sourceTable,
        targetSchema,
        targetTable,
        asOfVersion,
        targetFormat,
      } = req.body ?? {};
      const conn = store.connections.get(String(connectionId));
      if (!conn) {
        res.status(404).json({ error: 'Connection not found' });
        return;
      }
      const tables = getTablesForConnection(conn.id)!;
      const cloned = cloneLakehouseTable(
        tables,
        store.lakehouseSnapshots,
        conn.id,
        String(sourceSchema || conn.defaultSchema),
        String(sourceTable),
        String(targetSchema || sourceSchema || conn.defaultSchema),
        String(targetTable),
        typeof asOfVersion === 'number' ? asOfVersion : undefined,
        targetFormat,
      );
      store.recordAudit({
        actor: getSessionUser(req).userId,
        role: getSessionUser(req).teams[0],
        category: 'LAKEHOUSE',
        action: `Zero-copy CLONE ${sourceSchema}.${sourceTable} → ${cloned.schema}.${cloned.name}`,
        target: `${cloned.schema}.${cloned.name}`,
        status: 'SUCCESS',
      });
      res.status(201).json({ ok: true, table: cloned });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Clone failed' });
    }
  });

  // Enterprise Governance, Unity Catalog Profiling, AST Lineage & Data Quality Rules
  app.get('/api/governance/overview', (_req, res) => {
    const catalog: DataCatalogEntry[] = [];
    for (const conn of store.connections.values()) {
      const tblMap = getTablesForConnection(conn.id);
      if (!tblMap) continue;
      for (const tbl of tblMap.values()) {
        const id = `${conn.id}:${tbl.schema}.${tbl.name}`;
        const ov = store.catalogOverrides.get(id);
        const colTags = Array.from(
          new Set(tbl.columns.flatMap((c) => detectPiiColumn(c.name).tags)),
        );
        const hasPiiCol = tbl.columns.some((c) => detectPiiColumn(c.name).isPii);
        catalog.push({
          id,
          connectionId: conn.id,
          connectionName: conn.name,
          schema: tbl.schema,
          tableName: tbl.name,
          format: tbl.format ?? 'STANDARD',
          classification: ov?.classification || (hasPiiCol ? 'Restricted (PII)' : 'Internal'),
          owner: ov?.owner || 'Data Engineering',
          domain: ov?.domain || (tbl.schema === 'ERP' ? 'Finance & ERP' : 'Core Operations'),
          glossaryTerm: ov?.glossaryTerm || (hasPiiCol ? 'Customer PII' : 'Operational Ledger'),
          description: ov?.description || tbl.description || `${tbl.schema}.${tbl.name} dataset`,
          tags: colTags,
          columnsSummary: tbl.columns.map((c) => c.name),
          rowCount: tbl.rows.length,
          columnCount: tbl.columns.length,
        });
      }
    }
    res.json({
      catalog,
      glossary: Array.from(store.glossaryTerms.values()),
      pipelines: Array.from(store.etlPipelines.values()),
    });
  });

  app.get('/api/governance/profile/:connectionId/:schema/:table', (req, res) => {
    const conn = store.connections.get(req.params.connectionId);
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const tables = getTablesForConnection(conn.id);
    const tbl = tables?.get(`${req.params.schema}.${req.params.table}`.toLowerCase());
    if (!tbl) {
      res.status(404).json({ error: 'Table not found' });
      return;
    }
    res.json(profileDataset(conn.id, tbl));
  });

  app.get('/api/governance/lineage', (_req, res) => {
    const connNames = new Map(Array.from(store.connections.values()).map((c) => [c.id, c.name]));
    const graph = buildLineageGraph(
      Array.from(store.etlPipelines.values()),
      Array.from(store.scripts.values()),
      connNames,
      store.connectionTables,
    );
    res.json(graph);
  });

  app.post('/api/governance/catalog', (req, res) => {
    const { id, classification, owner, domain, glossaryTerm, description } = req.body ?? {};
    if (!id) {
      res.status(400).json({ error: 'Catalog entry id is required' });
      return;
    }
    store.catalogOverrides.set(String(id), {
      classification,
      owner,
      domain,
      glossaryTerm,
      description,
    });
    res.json({ ok: true });
  });

  app.post('/api/governance/glossary', (req, res) => {
    const { id, term, domain, definition, steward, sensitivity } = req.body ?? {};
    if (!term || !definition) {
      res.status(400).json({ error: 'Glossary term and definition are required' });
      return;
    }
    const entry: GlossaryTerm = {
      id: id ? String(id) : `gl-${Date.now()}`,
      term: String(term),
      domain: String(domain || 'General'),
      definition: String(definition),
      steward: String(steward || 'Data Governance'),
      sensitivity: sensitivity || 'Internal',
    };
    store.glossaryTerms.set(entry.id, entry);
    res.json({ term: entry });
  });

  app.get('/api/governance/quality/:connectionId', (req, res) => {
    const conn = store.connections.get(req.params.connectionId);
    if (!conn) {
      res.status(404).json({ error: 'Connection not found' });
      return;
    }
    const tables = getTablesForConnection(conn.id)!;
    const reports = computeDataQualityReports(conn.id, tables);
    res.json({ reports });
  });

  app.get('/api/governance/rules', (_req, res) => {
    res.json({
      rules: Array.from(store.qualityRules.values()),
      history: store.qualityHistory,
    });
  });

  app.post('/api/governance/rules', (req, res) => {
    const body = req.body ?? {};
    if (!body.name || !body.connectionId || !body.tableName || !body.ruleKind) {
      res.status(400).json({ error: 'name, connectionId, tableName, and ruleKind are required' });
      return;
    }
    const id = String(body.id || `dq-rule-${Date.now()}`);
    const rule: DataQualityRule = {
      id,
      name: String(body.name),
      connectionId: String(body.connectionId),
      schema: String(body.schema || 'public'),
      tableName: String(body.tableName),
      columnName: body.columnName ? String(body.columnName) : undefined,
      ruleKind: body.ruleKind,
      config: body.config || {},
      severity: body.severity === 'WARNING' ? 'WARNING' : 'CRITICAL',
      enabled: body.enabled !== false,
    };
    store.qualityRules.set(id, rule);
    const tblMap = getTablesForConnection(rule.connectionId);
    const tbl = tblMap?.get(`${rule.schema}.${rule.tableName}`.toLowerCase());
    const runItem = evaluateQualityRule(rule, tbl);
    store.qualityHistory.unshift(runItem);
    if (store.qualityHistory.length > 60) store.qualityHistory.length = 60;
    res.status(201).json({ rule, runItem });
  });

  app.post('/api/governance/rules/:id/run', (req, res) => {
    const rule = store.qualityRules.get(req.params.id);
    if (!rule) {
      res.status(404).json({ error: 'Quality rule not found' });
      return;
    }
    const tblMap = getTablesForConnection(rule.connectionId);
    const tbl = tblMap?.get(`${rule.schema}.${rule.tableName}`.toLowerCase());
    const runItem = evaluateQualityRule(rule, tbl);
    store.qualityHistory.unshift(runItem);
    if (store.qualityHistory.length > 60) store.qualityHistory.length = 60;
    store.recordAudit({
      actor: getSessionUser(req).userId,
      role: getSessionUser(req).teams[0],
      category: 'GOVERNANCE',
      action: `Quality Check (${rule.ruleKind}): ${rule.name}`,
      target: `${rule.schema}.${rule.tableName}`,
      status: runItem.status === 'PASS' ? 'SUCCESS' : 'ERROR',
    });
    res.json({ rule, runItem });
  });

  app.delete('/api/governance/rules/:id', (req, res) => {
    store.qualityRules.delete(req.params.id);
    res.json({ deleted: true });
  });

  // Monitoring & Audit Logs
  app.get('/api/monitoring/snapshot', (_req, res) => {
    const activeConnections = Array.from(store.connections.values()).filter((c) => c.connected).length;
    const totalQueries = store.sqlHistory.length;
    const avgResponseMs =
      totalQueries > 0
        ? Math.round(store.sqlHistory.reduce((s, h) => s + h.durationMs, 0) / totalQueries)
        : 12;
    const rowsProcessed =
      store.sqlHistory.reduce((s, h) => s + h.rowCount, 0) +
      Array.from(store.etlPipelines.values()).reduce((s, p) => s + (p.lastRowsProcessed ?? 0), 0);
    const etlRunsCount = Array.from(store.etlPipelines.values()).filter((p) => p.lastRunAt).length;
    res.json({
      uptimeSeconds: Math.round((Date.now() - store.startedAt) / 1000),
      activeConnections,
      totalQueries,
      avgResponseMs,
      rowsProcessed,
      etlRunsCount,
      recentLogs: store.auditLogs,
    });
  });

  // Marketplace Extensions
  app.get('/api/marketplace', (_req, res) => {
    res.json({ extensions: Array.from(store.marketplaceExtensions.values()) });
  });

  app.post('/api/marketplace/:id/toggle', (req, res) => {
    const ext = store.marketplaceExtensions.get(req.params.id);
    if (!ext) {
      res.status(404).json({ error: 'Extension not found' });
      return;
    }
    ext.installed = !ext.installed;
    store.recordAudit({
      actor: getSessionUser(req).userId,
      category: 'ADMIN',
      action: ext.installed ? `Installed extension: ${ext.name}` : `Removed extension: ${ext.name}`,
      target: ext.id,
      status: 'SUCCESS',
    });
    res.json({ extension: ext });
  });

  // Server-side Gemini AI Assistant (Data-Native Copilot)
  app.post('/api/ai/assist', async (req, res) => {
    try {
      const { task, prompt, dialect, sourceDialect, connectionId } = req.body ?? {};
      if (!prompt || !task) {
        res.status(400).json({ error: 'task and prompt are required' });
        return;
      }
      let schemaSummary = '';
      let explainSummary = '';
      if (connectionId && store.connections.has(String(connectionId))) {
        const conn = store.connections.get(String(connectionId))!;
        const tables = getTablesForConnection(conn.id);
        if (tables) {
          schemaSummary = Array.from(tables.values())
            .map(
              (t) =>
                `${t.schema}.${t.name} (${t.columns
                  .map((c) => `${c.name}: ${c.typeName}${c.primaryKey ? ' PK' : ''}`)
                  .join(', ')})`,
            )
            .join('\n');
          if (task === 'analyze_explain_plan' || task === 'optimize_sql') {
            const nodes = buildExplainPlan(tables, conn.defaultSchema, String(prompt));
            explainSummary = nodes
              .map((n) => `${n.id}: ${n.operation} on ${n.objectName} (cost=${n.cost}, rows=${n.estimatedRows}) - ${n.detail}`)
              .join('\n');
          }
        }
      }
      const result = await runSqlAiAssist({
        task: task as AiTaskKind,
        prompt: String(prompt),
        dialect: dialect ? String(dialect) : undefined,
        sourceDialect: sourceDialect ? String(sourceDialect) : undefined,
        schemaSummary,
        explainSummary,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI request failed';
      const status = /GEMINI_API_KEY/i.test(message) ? 400 : 502;
      res.status(status).json({ error: message });
    }
  });

  // Integrated Jupyter Notebooks (nbformat 4.x + mock_sql / jupyter_gateway)
  app.use(
    '/api/notebooks',
    createNotebooksRouter({
      getSessionUser,
      getEffectivePolicy,
      runConnectionSql,
      applyDynamicColumnMasking,
    }),
  );

  const httpServer = http.createServer(app);

  // Vite dev middleware or static production assets
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('{*path}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `ForgeBox Enterprise server listening on http://0.0.0.0:${PORT} (storage_mode=${storageInit.storage_mode})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start ForgeBox Enterprise server:', err);
  process.exit(1);
});
