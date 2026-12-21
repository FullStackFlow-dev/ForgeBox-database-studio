import type {
  AiTaskKind,
  ApiHealthResponse,
  AuthSessionState,
  ColumnDefinition,
  ComputeWarehouse,
  ConnectionConfig,
  ConnectionTestResponse,
  StorageMode,
  DataCatalogEntry,
  DataQualityReport,
  DataQualityRule,
  DatabasePrincipal,
  DatabaseRoutineObject,
  DatasetProfileResponse,
  DriverInfo,
  EtlPipeline,
  EtlTransformStep,
  ExplainPlanNode,
  GlossaryTerm,
  LakehouseSnapshot,
  LineageGraphResponse,
  MarketplaceExtension,
  MirahPushLog,
  MirahSyncJob,
  MirahTargetConfig,
  MonitoringSnapshot,
  NotebookCellData,
  NotebookCellLanguage,
  NotebookCellType,
  NotebookDocument,
  NotebookKernelMode,
  NotebookKernelSession,
  NotebookKernelsResponse,
  NotebookOutput,
  NotebookSecretSummary,
  NotebookSummary,
  PythonPackageInfo,
  ExecuteNotebookCellResponse,
  QualityRunHistoryItem,
  RbacPolicy,
  SavedScript,
  ServerConfiguration,
  SQLExecuteInfo,
  SqlHistoryEntry,
  SQLResultColumn,
  TableDetailsResponse,
  TableFormat,
  TeamInfo,
  UserProfile,
} from '../../shared/types';

const SESSION_KEY = 'fb_session_token';
const ROLE_PREVIEW_KEY = 'fb_active_role';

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

export function getStoredRolePreview(): string {
  return localStorage.getItem(ROLE_PREVIEW_KEY) || 'admin';
}

export function setStoredRolePreview(role: string) {
  localStorage.setItem(ROLE_PREVIEW_KEY, role);
}

const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function isPersistenceUnavailableError(err: unknown): boolean {
  if (err instanceof ApiError && err.status === 503) return true;
  if (err instanceof Error) {
    return /DATABASE_URL|POSTGRES_URL|storage_mode=ephemeral/i.test(err.message);
  }
  return false;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredSessionToken();
  const previewRole = getStoredRolePreview();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { 'x-forgebox-token': token } : {}),
    ...(previewRole ? { 'x-forgebox-role': previewRole } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };

  const targetUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
  const res = await fetch(targetUrl, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data.error || data.detail || data.message || `Request failed (${res.status})`,
      res.status,
    );
  }
  return data as T;
}

export interface NavigatorSchema {
  name: string;
  tables: {
    name: string;
    schema: string;
    type: 'TABLE' | 'VIEW' | 'MATERIALIZED_VIEW';
    format?: TableFormat;
    version?: number;
    description?: string;
    rowCount: number;
    columns: ColumnDefinition[];
  }[];
}

export const api = {
  getHealth: () => apiFetch<ApiHealthResponse>('/api/health'),

  getServerConfig: () =>
    apiFetch<{
      serverConfig: ServerConfiguration;
      activeUser: UserProfile;
      drivers: DriverInfo[];
      storage_mode?: StorageMode;
      postgres?: string;
    }>('/api/server/config'),

  updateServerConfig: (patch: Partial<ServerConfiguration>) =>
    apiFetch<{ serverConfig: ServerConfiguration }>('/api/server/config', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  // Identity, AUTH_MODE & RBAC
  getAuthSession: () => apiFetch<AuthSessionState>('/api/auth/session'),

  loginSession: (payload: { userId?: string; role?: string; password?: string }) =>
    apiFetch<{ authMode: string; token: string; activeUser: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateRbacPolicy: (policy: RbacPolicy) =>
    apiFetch<{ rbacPolicies: RbacPolicy[] }>('/api/auth/rbac', {
      method: 'POST',
      body: JSON.stringify({ policy }),
    }),

  getAdminUsers: () =>
    apiFetch<{ users: UserProfile[]; teams: TeamInfo[] }>('/api/admin/users'),

  createAdminUser: (payload: { userId: string; displayName: string; teams: string[] }) =>
    apiFetch<{ user: UserProfile }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getConnections: () =>
    apiFetch<{ connections: ConnectionConfig[]; drivers: DriverInfo[] }>('/api/connections'),

  parseConnectionUri: (connectionString: string) =>
    apiFetch<{
      ok: boolean;
      driverId: string;
      connectorId: string;
      engineLabel: string;
      scheme: string;
      isNoSql: boolean;
      host: string;
      port: string;
      databaseName: string;
      serviceName?: string;
      instanceName?: string;
      user: string;
      hasPassword: boolean;
      sslMode: 'disable' | 'require' | 'verify-ca' | 'verify-full';
      tlsEnabled: boolean;
      options: Record<string, string>;
      maskedUri: string;
      warnings: string[];
      error?: string;
    }>('/api/connections/parse-uri', {
      method: 'POST',
      body: JSON.stringify({ connectionString }),
    }),

  createConnection: (payload: {
    name: string;
    driverId: string;
    connectionString?: string;
    connection_string?: string;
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
    patch: Partial<
      Pick<ConnectionConfig, 'favorite' | 'groupName' | 'profile' | 'sslMode' | 'tlsEnabled'>
    > & {
      connectionString?: string;
      connection_string?: string;
      password?: string;
      name?: string;
      host?: string;
      port?: string;
      databaseName?: string;
      serviceName?: string;
      instanceName?: string;
      user?: string;
    },
  ) =>
    apiFetch<{ connection: ConnectionConfig }>(`/api/connections/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  testConnection: (payload: {
    connectionId?: string;
    connectionString?: string;
    connection_string?: string;
    driverId?: string;
    mode?: 'in-memory' | 'oracle-thin';
    host?: string;
    port?: string;
    databaseName?: string;
    serviceName?: string;
    user?: string;
    password?: string;
    sslMode?: 'disable' | 'require' | 'verify-ca' | 'verify-full';
    tlsEnabled?: boolean;
  }) =>
    apiFetch<ConnectionTestResponse>('/api/connections/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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

  // Compute Warehouses & SQL Execution
  getComputeWarehouses: () =>
    apiFetch<{ warehouses: ComputeWarehouse[] }>('/api/compute/warehouses'),

  toggleComputeWarehouse: (id: string) =>
    apiFetch<{ warehouse: ComputeWarehouse }>(`/api/compute/warehouses/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
    }),

  executeSql: (
    connectionId: string,
    sql: string,
    limit = 500,
    options?: { warehouseId?: string; executionId?: string; connectionUri?: string; signal?: AbortSignal },
  ) =>
    apiFetch<SQLExecuteInfo>('/api/sql/execute', {
      method: 'POST',
      signal: options?.signal,
      body: JSON.stringify({
        connectionId,
        sql,
        limit,
        warehouseId: options?.warehouseId,
        executionId: options?.executionId,
        ...(options?.connectionUri ? { connectionUri: options.connectionUri } : {}),
      }),
    }),

  cancelSql: (executionId: string) =>
    apiFetch<{ cancelled: boolean; executionId: string }>('/api/sql/cancel', {
      method: 'POST',
      body: JSON.stringify({ executionId }),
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

  // ETL Studio (DAG Workflows & Lakehouse Time Travel / Clone)
  getEtlPipelines: () => apiFetch<{ pipelines: EtlPipeline[] }>('/api/etl/pipelines'),

  saveEtlPipeline: (pipeline: Omit<EtlPipeline, 'id'> & { id?: string }) =>
    apiFetch<{ pipeline: EtlPipeline }>('/api/etl/pipelines', {
      method: 'POST',
      body: JSON.stringify(pipeline),
    }),

  runEtlPipeline: (id: string) =>
    apiFetch<{
      pipeline: EtlPipeline;
      outcome: {
        ok: boolean;
        rowsProcessed: number;
        message: string;
        structuredLogs?: EtlPipeline['structuredLogs'];
        schemaEvolutionPreview?: EtlPipeline['schemaEvolutionPreview'];
      };
    }>(`/api/etl/pipelines/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    }),

  deleteEtlPipeline: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/etl/pipelines/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getLakehouseTables: () =>
    apiFetch<{
      tables: Array<{
        connectionId: string;
        connectionName: string;
        schema: string;
        tableName: string;
        format: TableFormat;
        version: number;
        rowCount: number;
        snapshotCount: number;
      }>;
    }>('/api/lakehouse/tables'),

  getLakehouseSnapshots: (connectionId: string, schema: string, tableName: string) =>
    apiFetch<{
      format: TableFormat;
      currentVersion: number;
      snapshots: LakehouseSnapshot[];
    }>(
      `/api/lakehouse/snapshots/${encodeURIComponent(connectionId)}/${encodeURIComponent(schema)}/${encodeURIComponent(tableName)}`,
    ),

  timeTravelPreview: (payload: {
    connectionId: string;
    schema: string;
    tableName: string;
    version: number;
  }) =>
    apiFetch<{
      version: number;
      timestamp: string;
      format: TableFormat;
      columns: ColumnDefinition[];
      rows: Record<string, unknown>[];
      summary: string;
    }>('/api/lakehouse/time-travel', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cloneLakehouseTable: (payload: {
    connectionId: string;
    sourceSchema: string;
    sourceTable: string;
    targetSchema?: string;
    targetTable: string;
    asOfVersion?: number;
    targetFormat?: TableFormat;
  }) =>
    apiFetch<{ ok: boolean }>('/api/lakehouse/clone', {
      method: 'POST',
      body: JSON.stringify(payload),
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

  // Governance, Unity Catalog Profiling, AST Lineage & Quality Rules
  getGovernanceOverview: () =>
    apiFetch<{
      catalog: DataCatalogEntry[];
      glossary: GlossaryTerm[];
      pipelines: EtlPipeline[];
    }>('/api/governance/overview'),

  getDatasetProfile: (connectionId: string, schema: string, tableName: string) =>
    apiFetch<DatasetProfileResponse>(
      `/api/governance/profile/${encodeURIComponent(connectionId)}/${encodeURIComponent(schema)}/${encodeURIComponent(tableName)}`,
    ),

  getGovernanceLineage: () => apiFetch<LineageGraphResponse>('/api/governance/lineage'),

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

  getQualityRules: () =>
    apiFetch<{ rules: DataQualityRule[]; history: QualityRunHistoryItem[] }>('/api/governance/rules'),

  saveQualityRule: (payload: Omit<DataQualityRule, 'id'> & { id?: string }) =>
    apiFetch<{ rule: DataQualityRule; runItem: QualityRunHistoryItem }>('/api/governance/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runQualityRule: (id: string) =>
    apiFetch<{ rule: DataQualityRule; runItem: QualityRunHistoryItem }>(
      `/api/governance/rules/${encodeURIComponent(id)}/run`,
      { method: 'POST' },
    ),

  deleteQualityRule: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/governance/rules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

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
    task: AiTaskKind;
    prompt: string;
    dialect?: string;
    sourceDialect?: string;
    connectionId?: string;
  }) =>
    apiFetch<{ text: string; model: string }>('/api/ai/assist', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Notebooks (Jupyter nbformat 4.x + mock_sql / jupyter_gateway)
  getNotebooks: () =>
    apiFetch<{
      notebooks: NotebookSummary[];
      kernelMode: NotebookKernelMode;
      limits: { timeoutMs: number; maxRows: number; maxOutputBytes: number };
    }>('/api/notebooks'),

  createNotebook: (payload: {
    title?: string;
    connectionId?: string;
    warehouseId?: string;
    cells?: Partial<NotebookCellData>[];
  }) =>
    apiFetch<{ notebook: NotebookDocument }>('/api/notebooks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getNotebook: (id: string) =>
    apiFetch<{ notebook: NotebookDocument }>(`/api/notebooks/${encodeURIComponent(id)}`),

  updateNotebook: (
    id: string,
    patch: {
      title?: string;
      connectionId?: string;
      warehouseId?: string;
      cells?: NotebookCellData[];
    },
  ) =>
    apiFetch<{ notebook: NotebookDocument }>(`/api/notebooks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteNotebook: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/notebooks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  importNotebook: (payload: { title?: string; content: string | Record<string, unknown> }) =>
    apiFetch<{ notebook: NotebookDocument }>('/api/notebooks/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getNotebookExportUrl: (id: string) =>
    `${API_BASE_URL}/api/notebooks/${encodeURIComponent(id)}/export`,

  executeNotebookCell: (
    notebookId: string,
    cellId: string,
    payload: {
      source: string;
      language: NotebookCellLanguage;
      cell_type?: NotebookCellType;
      connectionId?: string;
      connectionUri?: string;
      warehouseId?: string;
      limit?: number;
    },
  ) =>
    apiFetch<ExecuteNotebookCellResponse>(
      `/api/notebooks/${encodeURIComponent(notebookId)}/cells/${encodeURIComponent(cellId)}/execute`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  getNotebookKernels: (notebookId?: string) =>
    apiFetch<NotebookKernelsResponse>(
      notebookId
        ? `/api/notebooks/kernels?notebookId=${encodeURIComponent(notebookId)}`
        : '/api/notebooks/kernels',
    ),

  manageNotebookKernel: (payload: {
    action: 'start' | 'connect' | 'interrupt' | 'restart' | 'reconnect' | 'shutdown';
    notebookId?: string;
    kernelId?: string;
    name?: string;
  }) =>
    apiFetch<{
      ok: boolean;
      action?: string;
      pythonVersion?: string;
      pipAvailable?: boolean;
      kernel?: NotebookKernelSession | null;
      message?: string;
    }>('/api/notebooks/kernels', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteNotebookKernel: (kernelId?: string) =>
    apiFetch<{ deleted: boolean }>(
      kernelId
        ? `/api/notebooks/kernels/${encodeURIComponent(kernelId)}`
        : '/api/notebooks/kernels',
      { method: 'DELETE' },
    ),

  // Isolated Python Package Manager
  getNotebookPackages: () =>
    apiFetch<{
      packages: PythonPackageInfo[];
      pipAvailable: boolean;
      pythonVersion: string;
    }>('/api/notebooks/packages'),

  installNotebookPackage: (payload: { spec: string; upgrade?: boolean }) =>
    apiFetch<{
      status: 'ok' | 'error';
      outputs: NotebookOutput[];
      durationMs: number;
      packages: PythonPackageInfo[];
      error?: string;
    }>('/api/notebooks/packages/install', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uninstallNotebookPackage: (pkg: string) =>
    apiFetch<{
      status: 'ok' | 'error';
      message: string;
      packages: PythonPackageInfo[];
    }>('/api/notebooks/packages/uninstall', {
      method: 'POST',
      body: JSON.stringify({ package: pkg }),
    }),

  // Write-only Notebook Secrets (for google.colab.userdata.get)
  getNotebookSecrets: () =>
    apiFetch<{ secrets: NotebookSecretSummary[] }>('/api/notebooks/secrets'),

  saveNotebookSecret: (key: string, value: string) =>
    apiFetch<{ secret: NotebookSecretSummary; secrets: NotebookSecretSummary[] }>(
      `/api/notebooks/secrets/${encodeURIComponent(key)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ value }),
      },
    ),

  deleteNotebookSecret: (key: string) =>
    apiFetch<{ deleted: boolean; secrets: NotebookSecretSummary[] }>(
      `/api/notebooks/secrets/${encodeURIComponent(key)}`,
      { method: 'DELETE' },
    ),
};
