import type {
  ColumnDefinition,
  ConnectionConfig,
  DataCatalogEntry,
  DataQualityReport,
  DatabasePrincipal,
  DatabaseRoutineObject,
  DriverInfo,
  EtlPipeline,
  EtlTransformStep,
  ExplainPlanNode,
  GlossaryTerm,
  MarketplaceExtension,
  MirahPushLog,
  MirahSyncJob,
  MirahTargetConfig,
  MonitoringSnapshot,
  SavedScript,
  ServerConfiguration,
  SQLExecuteInfo,
  SqlHistoryEntry,
  SQLResultColumn,
  TableDetailsResponse,
  TeamInfo,
  UserProfile,
} from '../../shared/types';

const SESSION_KEY = 'cb_session_token';

export function getStoredSessionToken(): string {
  return localStorage.getItem(SESSION_KEY) || '';
}

export function setStoredSessionToken(token: string) {
  if (token) {
    localStorage.setItem(SESSION_KEY, token);
  } else {
    localStorage.removeItem(SESSION_KEY);
  }
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['x-cb-session'] = token;
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface NavigatorSchema {
  name: string;
  tables: {
    name: string;
    schema: string;
    type: 'TABLE' | 'VIEW' | 'MATERIALIZED_VIEW';
    description?: string;
    rowCount: number;
    columns: ColumnDefinition[];
  }[];
}

export const api = {
  getServerConfig: () =>
    apiFetch<{ serverConfig: ServerConfiguration; activeUser: UserProfile; drivers: DriverInfo[] }>(
      '/api/server/config',
    ),

  updateServerConfig: (patch: Partial<ServerConfiguration>) =>
    apiFetch<{ serverConfig: ServerConfiguration }>('/api/server/config', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  login: (userId: string, password: string) =>
    apiFetch<{ sessionToken: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ userId, password }),
    }),

  logout: () =>
    apiFetch<{ user: UserProfile }>('/api/auth/logout', { method: 'POST' }),

  getAdminUsers: () =>
    apiFetch<{ users: UserProfile[]; teams: TeamInfo[] }>('/api/admin/users'),

  createAdminUser: (payload: { userId: string; displayName: string; password: string; teams: string[] }) =>
    apiFetch<{ user: UserProfile }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getConnections: () =>
    apiFetch<{ connections: ConnectionConfig[]; drivers: DriverInfo[] }>('/api/connections'),

  createConnection: (payload: {
    name: string;
    driverId: string;
    mode?: 'in-memory' | 'oracle-thin';
    host: string;
    port: string;
    instanceName?: string;
    databaseName: string;
    serviceName?: string;
    user: string;
    password?: string;
    sslMode?: 'disable' | 'require' | 'verify-ca' | 'verify-full';
    tlsEnabled?: boolean;
    profile?: 'Production' | 'Staging' | 'Development' | 'Analytics';
    favorite?: boolean;
    groupName?: string;
    folder?: string;
    description?: string;
  }) =>
    apiFetch<{ connection: ConnectionConfig }>('/api/connections', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateConnection: (
    id: string,
    patch: Partial<Pick<ConnectionConfig, 'favorite' | 'groupName' | 'profile' | 'sslMode' | 'tlsEnabled'>>,
  ) =>
    apiFetch<{ connection: ConnectionConfig }>(`/api/connections/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  testConnection: (payload: {
    driverId: string;
    mode?: 'in-memory' | 'oracle-thin';
    host: string;
    port: string;
    databaseName: string;
    serviceName?: string;
    user?: string;
    password?: string;
  }) =>
    apiFetch<{ ok: boolean; latencyMs: number; serverVersion: string; message: string }>(
      '/api/connections/test',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  toggleConnection: (id: string) =>
    apiFetch<{ connection: ConnectionConfig }>(`/api/connections/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
    }),

  deleteConnection: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/connections/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getConnectionObjects: (connectionId: string) =>
    apiFetch<{
      schemas: NavigatorSchema[];
      routines?: DatabaseRoutineObject[];
      principals?: DatabasePrincipal[];
    }>(`/api/navigator/connections/${encodeURIComponent(connectionId)}/objects`),

  getTableDetails: (connectionId: string, schema: string, table: string) =>
    apiFetch<TableDetailsResponse>(
      `/api/navigator/connections/${encodeURIComponent(connectionId)}/tables/${encodeURIComponent(schema)}/${encodeURIComponent(table)}`,
    ),

  executeSql: (connectionId: string, sql: string, limit = 500) =>
    apiFetch<SQLExecuteInfo>('/api/sql/execute', {
      method: 'POST',
      body: JSON.stringify({ connectionId, sql, limit }),
    }),

  explainSql: (connectionId: string, sql: string) =>
    apiFetch<{ nodes: ExplainPlanNode[] }>('/api/sql/explain', {
      method: 'POST',
      body: JSON.stringify({ connectionId, sql }),
    }),

  getSqlHistory: () => apiFetch<{ history: SqlHistoryEntry[] }>('/api/sql/history'),

  toggleSqlFavorite: (id: string) =>
    apiFetch<{ item: SqlHistoryEntry }>(`/api/sql/history/${encodeURIComponent(id)}/favorite`, {
      method: 'POST',
    }),

  updateCell: (payload: {
    connectionId: string;
    schemaName?: string;
    tableName: string;
    rowIndex: number;
    columnName: string;
    value: unknown;
  }) =>
    apiFetch<{ ok: boolean; updatedValue: unknown }>('/api/sql/update-cell', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  addRow: (payload: {
    connectionId: string;
    schemaName?: string;
    tableName: string;
    values: Record<string, unknown>;
  }) =>
    apiFetch<{ ok: boolean; row: Record<string, unknown> }>('/api/sql/add-row', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getScripts: () => apiFetch<{ scripts: SavedScript[] }>('/api/scripts'),

  saveScript: (payload: { id?: string; name: string; connectionId?: string; content: string }) =>
    apiFetch<{ script: SavedScript }>('/api/scripts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteScript: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/scripts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Data Import & Preparation
  previewImport: (format: 'csv' | 'json' | 'xml' | 'excel', rawText: string) =>
    apiFetch<{
      headers: string[];
      inferredColumns: ColumnDefinition[];
      previewRows: Record<string, unknown>[];
      totalRows: number;
    }>('/api/data/import/preview', {
      method: 'POST',
      body: JSON.stringify({ format, rawText }),
    }),

  commitImport: (payload: {
    connectionId: string;
    tableName: string;
    format: 'csv' | 'json' | 'xml' | 'excel';
    rawText: string;
    schema?: string;
  }) =>
    apiFetch<{
      ok: boolean;
      schema: string;
      tableName: string;
      rowCount: number;
      columns: ColumnDefinition[];
    }>('/api/data/import/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  previewPrep: (payload: {
    connectionId: string;
    schema?: string;
    tableName: string;
    transforms: EtlTransformStep[];
  }) =>
    apiFetch<{
      columns: ColumnDefinition[];
      rows: Record<string, unknown>[];
      qualityBefore: number;
      qualityAfter: number;
    }>('/api/data/prep/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  commitPrep: (payload: {
    connectionId: string;
    schema?: string;
    tableName: string;
    targetTableName: string;
    transforms: EtlTransformStep[];
  }) =>
    apiFetch<{
      ok: boolean;
      tableName: string;
      qualityBefore: number;
      qualityAfter: number;
    }>('/api/data/prep/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // ETL Studio & REST Destinations
  getEtlPipelines: () => apiFetch<{ pipelines: EtlPipeline[] }>('/api/etl/pipelines'),

  saveEtlPipeline: (pipeline: Omit<EtlPipeline, 'id'> & { id?: string }) =>
    apiFetch<{ pipeline: EtlPipeline }>('/api/etl/pipelines', {
      method: 'POST',
      body: JSON.stringify(pipeline),
    }),

  runEtlPipeline: (id: string) =>
    apiFetch<{
      pipeline: EtlPipeline;
      outcome: { ok: boolean; rowsProcessed: number; message: string };
    }>(`/api/etl/pipelines/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    }),

  deleteEtlPipeline: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/etl/pipelines/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getMirahConfig: () =>
    apiFetch<{ targets: MirahTargetConfig[]; jobs: MirahSyncJob[]; logs: MirahPushLog[] }>(
      '/api/mirah/config',
    ),

  saveMirahTarget: (payload: {
    id?: string;
    name: string;
    endpointUrl: string;
    method: 'POST' | 'PUT';
    sourceKey: string;
    authHeaderName?: string;
    authToken?: string;
    payloadFormat: 'wrapped' | 'rows';
  }) =>
    apiFetch<{ target: MirahTargetConfig }>('/api/mirah/targets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  pushToMirah: (payload: {
    targetId?: string;
    connectionId?: string;
    sql?: string;
    tableName?: string;
    columns?: SQLResultColumn[];
    rows?: unknown[][];
  }) =>
    apiFetch<{ log: MirahPushLog }>('/api/mirah/push', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Governance, Catalog, Lineage & Quality
  getGovernanceOverview: () =>
    apiFetch<{
      catalog: DataCatalogEntry[];
      glossary: GlossaryTerm[];
      pipelines: EtlPipeline[];
    }>('/api/governance/overview'),

  updateCatalogEntry: (payload: {
    id: string;
    classification: DataCatalogEntry['classification'];
    owner: string;
    domain: string;
    glossaryTerm: string;
    description: string;
  }) =>
    apiFetch<{ ok: boolean }>('/api/governance/catalog', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveGlossaryTerm: (payload: Omit<GlossaryTerm, 'id'> & { id?: string }) =>
    apiFetch<{ term: GlossaryTerm }>('/api/governance/glossary', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getQualityReports: (connectionId: string) =>
    apiFetch<{ reports: DataQualityReport[] }>(
      `/api/governance/quality/${encodeURIComponent(connectionId)}`,
    ),

  // Monitoring & Marketplace
  getMonitoringSnapshot: () => apiFetch<MonitoringSnapshot>('/api/monitoring/snapshot'),

  getMarketplace: () => apiFetch<{ extensions: MarketplaceExtension[] }>('/api/marketplace'),

  toggleMarketplaceExtension: (id: string) =>
    apiFetch<{ extension: MarketplaceExtension }>(
      `/api/marketplace/${encodeURIComponent(id)}/toggle`,
      { method: 'POST' },
    ),

  // AI Assistant
  runAiAssist: (payload: {
    task: 'generate_sql' | 'optimize_sql' | 'explain_sql' | 'document_sql' | 'generate_ddl';
    prompt: string;
    dialect?: string;
    connectionId?: string;
  }) =>
    apiFetch<{ text: string; model: string }>('/api/ai/assist', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
