/**
 * Multi-engine Connection String / DSN / URI Parser, Detector, Validator & Redactor.
 *
 * Pure TypeScript (zero Node/browser-only APIs) so it can be safely shared across
 * React frontend components, Express backend routes, and unit tests.
 *
 * Supports:
 * - RDBMS / Cloud DWH: postgresql, postgres, mysql, mariadb, mssql/sqlserver
 *   (URI, JDBC, ODBC), oracle (URI, JDBC thin, EZCONNECT), sqlite, snowflake,
 *   bigquery, redshift, clickhouse, db2, vertica, teradata, duckdb
 * - NoSQL / Search / KV / Graph: mongodb, mongodb+srv, redis, rediss, valkey,
 *   elasticsearch, opensearch, cassandra, scylladb, couchbase, dynamodb,
 *   neo4j, neo4j+s, bolt, cosmosdb
 */

export type ConnectionSslMode = 'disable' | 'require' | 'verify-ca' | 'verify-full';

export interface ParsedConnectionUri {
  ok: boolean;
  driverId?: string;
  connectorId?: string;
  engineLabel?: string;
  scheme?: string;
  format?: 'uri' | 'jdbc' | 'odbc' | 'ezconnect';
  isSrv?: boolean;
  isNoSql?: boolean;
  host?: string;
  hosts?: string[];
  port?: string;
  databaseName?: string;
  serviceName?: string;
  instanceName?: string;
  user?: string;
  /** Extracted password kept strictly for local form sync or encrypted server storage; NEVER return over GET APIs. */
  password?: string;
  hasPassword: boolean;
  sslMode: ConnectionSslMode;
  tlsEnabled: boolean;
  options: Record<string, string>;
  maskedUri: string;
  warnings: string[];
  error?: string;
}

export interface ConnectionFieldsForUri {
  driverId: string;
  host?: string;
  port?: string;
  databaseName?: string;
  serviceName?: string;
  instanceName?: string;
  user?: string;
  password?: string;
  sslMode?: ConnectionSslMode;
  tlsEnabled?: boolean;
}

interface SchemeRule {
  driverId: string;
  connectorId: string;
  engineLabel: string;
  defaultPort: string;
  defaultDb: string;
  defaultTls: boolean;
  isNoSql: boolean;
  isSrv?: boolean;
  embedded?: boolean;
}

export const SCHEME_RULES: Record<string, SchemeRule> = {
  postgresql: {
    driverId: 'postgresql:postgres-jdbc',
    connectorId: 'postgresql',
    engineLabel: 'PostgreSQL',
    defaultPort: '5432',
    defaultDb: 'postgres',
    defaultTls: true,
    isNoSql: false,
  },
  postgres: {
    driverId: 'postgresql:postgres-jdbc',
    connectorId: 'postgresql',
    engineLabel: 'PostgreSQL',
    defaultPort: '5432',
    defaultDb: 'postgres',
    defaultTls: true,
    isNoSql: false,
  },
  mysql: {
    driverId: 'mysql:mysql8',
    connectorId: 'mysql',
    engineLabel: 'MySQL',
    defaultPort: '3306',
    defaultDb: 'mysql',
    defaultTls: true,
    isNoSql: false,
  },
  mysql2: {
    driverId: 'mysql:mysql8',
    connectorId: 'mysql',
    engineLabel: 'MySQL',
    defaultPort: '3306',
    defaultDb: 'mysql',
    defaultTls: true,
    isNoSql: false,
  },
  mariadb: {
    driverId: 'mysql:mariaDB',
    connectorId: 'mariadb',
    engineLabel: 'MariaDB',
    defaultPort: '3306',
    defaultDb: 'mariadb',
    defaultTls: true,
    isNoSql: false,
  },
  mssql: {
    driverId: 'sqlserver:microsoft',
    connectorId: 'sqlserver',
    engineLabel: 'SQL Server',
    defaultPort: '1433',
    defaultDb: 'master',
    defaultTls: true,
    isNoSql: false,
  },
  sqlserver: {
    driverId: 'sqlserver:microsoft',
    connectorId: 'sqlserver',
    engineLabel: 'SQL Server',
    defaultPort: '1433',
    defaultDb: 'master',
    defaultTls: true,
    isNoSql: false,
  },
  oracle: {
    driverId: 'oracle:oracle_thin',
    connectorId: 'oracle',
    engineLabel: 'Oracle',
    defaultPort: '1521',
    defaultDb: 'ORCL',
    defaultTls: false,
    isNoSql: false,
  },
  sqlite: {
    driverId: 'sqlite:sqlite_jdbc',
    connectorId: 'sqlite',
    engineLabel: 'SQLite',
    defaultPort: '',
    defaultDb: 'local.db',
    defaultTls: false,
    isNoSql: false,
    embedded: true,
  },
  snowflake: {
    driverId: 'snowflake:snowflake_jdbc',
    connectorId: 'snowflake',
    engineLabel: 'Snowflake',
    defaultPort: '443',
    defaultDb: 'ANALYTICS_DB',
    defaultTls: true,
    isNoSql: false,
  },
  bigquery: {
    driverId: 'platform:bigquery',
    connectorId: 'bigquery',
    engineLabel: 'Google BigQuery',
    defaultPort: '443',
    defaultDb: 'analytics_dataset',
    defaultTls: true,
    isNoSql: false,
  },
  redshift: {
    driverId: 'platform:redshift',
    connectorId: 'redshift',
    engineLabel: 'Amazon Redshift',
    defaultPort: '5439',
    defaultDb: 'dev',
    defaultTls: true,
    isNoSql: false,
  },
  clickhouse: {
    driverId: 'clickhouse:clickhouse_jdbc',
    connectorId: 'clickhouse',
    engineLabel: 'ClickHouse',
    defaultPort: '8123',
    defaultDb: 'default',
    defaultTls: false,
    isNoSql: false,
  },
  clickhouses: {
    driverId: 'clickhouse:clickhouse_jdbc',
    connectorId: 'clickhouse',
    engineLabel: 'ClickHouse (TLS)',
    defaultPort: '8443',
    defaultDb: 'default',
    defaultTls: true,
    isNoSql: false,
  },
  db2: {
    driverId: 'ibm:db2_jdbc',
    connectorId: 'db2',
    engineLabel: 'IBM Db2',
    defaultPort: '50000',
    defaultDb: 'BLUDB',
    defaultTls: true,
    isNoSql: false,
  },
  vertica: {
    driverId: 'platform:vertica',
    connectorId: 'vertica',
    engineLabel: 'Vertica',
    defaultPort: '5433',
    defaultDb: 'VMart',
    defaultTls: true,
    isNoSql: false,
  },
  teradata: {
    driverId: 'platform:teradata',
    connectorId: 'teradata',
    engineLabel: 'Teradata',
    defaultPort: '1025',
    defaultDb: 'DBC',
    defaultTls: true,
    isNoSql: false,
  },
  duckdb: {
    driverId: 'duckdb:duckdb_jdbc',
    connectorId: 'duckdb',
    engineLabel: 'DuckDB',
    defaultPort: '',
    defaultDb: ':memory:',
    defaultTls: false,
    isNoSql: false,
    embedded: true,
  },
  mongodb: {
    driverId: 'mongodb:mongo_jdbc',
    connectorId: 'mongodb',
    engineLabel: 'MongoDB',
    defaultPort: '27017',
    defaultDb: 'admin',
    defaultTls: false,
    isNoSql: true,
  },
  'mongodb+srv': {
    driverId: 'mongodb:mongo_jdbc',
    connectorId: 'mongodb',
    engineLabel: 'MongoDB Atlas (SRV)',
    defaultPort: '27017',
    defaultDb: 'admin',
    defaultTls: true,
    isNoSql: true,
    isSrv: true,
  },
  redis: {
    driverId: 'nosql:redis',
    connectorId: 'redis',
    engineLabel: 'Redis',
    defaultPort: '6379',
    defaultDb: '0',
    defaultTls: false,
    isNoSql: true,
  },
  rediss: {
    driverId: 'nosql:redis',
    connectorId: 'redis',
    engineLabel: 'Redis (TLS)',
    defaultPort: '6379',
    defaultDb: '0',
    defaultTls: true,
    isNoSql: true,
  },
  valkey: {
    driverId: 'nosql:valkey',
    connectorId: 'redis',
    engineLabel: 'Valkey',
    defaultPort: '6379',
    defaultDb: '0',
    defaultTls: false,
    isNoSql: true,
  },
  valkeys: {
    driverId: 'nosql:valkey',
    connectorId: 'redis',
    engineLabel: 'Valkey (TLS)',
    defaultPort: '6379',
    defaultDb: '0',
    defaultTls: true,
    isNoSql: true,
  },
  elasticsearch: {
    driverId: 'nosql:elasticsearch',
    connectorId: 'elasticsearch',
    engineLabel: 'Elasticsearch',
    defaultPort: '9200',
    defaultDb: '',
    defaultTls: false,
    isNoSql: true,
  },
  elasticsearchs: {
    driverId: 'nosql:elasticsearch',
    connectorId: 'elasticsearch',
    engineLabel: 'Elasticsearch (TLS)',
    defaultPort: '9200',
    defaultDb: '',
    defaultTls: true,
    isNoSql: true,
  },
  opensearch: {
    driverId: 'nosql:opensearch',
    connectorId: 'elasticsearch',
    engineLabel: 'OpenSearch',
    defaultPort: '9200',
    defaultDb: '',
    defaultTls: false,
    isNoSql: true,
  },
  opensearchs: {
    driverId: 'nosql:opensearch',
    connectorId: 'elasticsearch',
    engineLabel: 'OpenSearch (TLS)',
    defaultPort: '9200',
    defaultDb: '',
    defaultTls: true,
    isNoSql: true,
  },
  cassandra: {
    driverId: 'nosql:cassandra',
    connectorId: 'cassandra',
    engineLabel: 'Apache Cassandra',
    defaultPort: '9042',
    defaultDb: 'system',
    defaultTls: false,
    isNoSql: true,
  },
  scylladb: {
    driverId: 'nosql:scylladb',
    connectorId: 'cassandra',
    engineLabel: 'ScyllaDB',
    defaultPort: '9042',
    defaultDb: 'system',
    defaultTls: false,
    isNoSql: true,
  },
  couchbase: {
    driverId: 'nosql:couchbase',
    connectorId: 'couchbase',
    engineLabel: 'Couchbase',
    defaultPort: '8093',
    defaultDb: 'default',
    defaultTls: false,
    isNoSql: true,
  },
  couchbases: {
    driverId: 'nosql:couchbase',
    connectorId: 'couchbase',
    engineLabel: 'Couchbase (TLS)',
    defaultPort: '18093',
    defaultDb: 'default',
    defaultTls: true,
    isNoSql: true,
  },
  dynamodb: {
    driverId: 'cloud:aws_dynamodb',
    connectorId: 'dynamodb',
    engineLabel: 'Amazon DynamoDB',
    defaultPort: '443',
    defaultDb: 'us-east-1',
    defaultTls: true,
    isNoSql: true,
  },
  neo4j: {
    driverId: 'nosql:neo4j',
    connectorId: 'neo4j',
    engineLabel: 'Neo4j',
    defaultPort: '7687',
    defaultDb: 'neo4j',
    defaultTls: false,
    isNoSql: true,
  },
  'neo4j+s': {
    driverId: 'nosql:neo4j',
    connectorId: 'neo4j',
    engineLabel: 'Neo4j (TLS)',
    defaultPort: '7687',
    defaultDb: 'neo4j',
    defaultTls: true,
    isNoSql: true,
  },
  'neo4j+ssc': {
    driverId: 'nosql:neo4j',
    connectorId: 'neo4j',
    engineLabel: 'Neo4j (TLS Self-Signed)',
    defaultPort: '7687',
    defaultDb: 'neo4j',
    defaultTls: true,
    isNoSql: true,
  },
  bolt: {
    driverId: 'nosql:neo4j',
    connectorId: 'neo4j',
    engineLabel: 'Neo4j (Bolt)',
    defaultPort: '7687',
    defaultDb: 'neo4j',
    defaultTls: false,
    isNoSql: true,
  },
  'bolt+s': {
    driverId: 'nosql:neo4j',
    connectorId: 'neo4j',
    engineLabel: 'Neo4j (Bolt TLS)',
    defaultPort: '7687',
    defaultDb: 'neo4j',
    defaultTls: true,
    isNoSql: true,
  },
  'bolt+ssc': {
    driverId: 'nosql:neo4j',
    connectorId: 'neo4j',
    engineLabel: 'Neo4j (Bolt TLS Self-Signed)',
    defaultPort: '7687',
    defaultDb: 'neo4j',
    defaultTls: true,
    isNoSql: true,
  },
  cosmosdb: {
    driverId: 'nosql:cosmosdb',
    connectorId: 'azure_sql',
    engineLabel: 'Azure Cosmos DB',
    defaultPort: '443',
    defaultDb: 'default',
    defaultTls: true,
    isNoSql: true,
  },
};

const SENSITIVE_QUERY_KEYS = new Set([
  'password',
  'passwd',
  'pwd',
  'pass',
  'secret',
  'token',
  'access_token',
  'auth_token',
  'apikey',
  'api_key',
  'accountkey',
  'sharedaccesskey',
  'aws_secret_access_key',
  'private_key',
  'client_secret',
]);

const DANGEROUS_PARAM_KEYS = new Set([
  'allowloadlocalinfile',
  'uselocalinfile',
  'enablelocalinfile',
  'autodeserialize',
  'socketfactory',
  'queryinterceptors',
  'statementinterceptors',
  'sslfactory',
  'authenticationpluginclass',
  'loggerlevel',
  'loggerfile',
  'init',
  'attach',
  'allow_url_fopen',
  'loadextension',
  'sessionvariables',
  'exec',
  'command',
  'shell',
  'class',
  'javaclass',
  'truststorepassword',
]);

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  '169.254.170.2',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.com',
  'metadata.aws.internal',
  '100.100.100.200',
  'fd00:ec2::254',
  '0.0.0.0',
  '[::]',
]);

const FORBIDDEN_SYSTEM_PATH_RE = /^(\/etc\/|\/proc\/|\/sys\/|\/dev\/|\/root\/|C:\\Windows\\)/i;

const SYNTAX_EXAMPLES: Record<string, string> = {
  'postgresql:postgres-jdbc': 'postgresql://<user>:<password>@db.example.internal:5432/analytics_db?sslmode=require',
  'mysql:mysql8': 'mysql://<user>:<password>@db.example.internal:3306/app_db?ssl-mode=REQUIRED',
  'mysql:mariaDB': 'mariadb://<user>:<password>@db.example.internal:3306/app_db?ssl=true',
  'sqlserver:microsoft': 'sqlserver://<user>:<password>@sql.example.internal:1433/master?encrypt=true',
  'oracle:oracle_thin': 'oracle://<user>:<password>@ora.example.internal:1521/ORCLPDB1',
  'sqlite:sqlite_jdbc': 'sqlite:///data/workspace.db',
  'snowflake:snowflake_jdbc': 'snowflake://<user>:<password>@<account>.snowflakecomputing.com/ANALYTICS_DB?warehouse=COMPUTE_WH&schema=PUBLIC',
  'platform:bigquery': 'bigquery://<gcp-project-id>/<dataset_name>',
  'platform:redshift': 'redshift://<user>:<password>@cluster.example.region.redshift.amazonaws.com:5439/dev?sslmode=require',
  'clickhouse:clickhouse_jdbc': 'clickhouse://<user>:<password>@ch.example.internal:8123/default',
  'ibm:db2_jdbc': 'db2://<user>:<password>@db2.example.internal:50000/BLUDB?sslConnection=true',
  'platform:vertica': 'vertica://<user>:<password>@vertica.example.internal:5433/VMart?sslmode=require',
  'platform:teradata': 'teradata://<user>:<password>@td.example.internal:1025/DBC',
  'duckdb:duckdb_jdbc': 'duckdb:///:memory:',
  'mongodb:mongo_jdbc': 'mongodb+srv://<user>:<password>@cluster0.example.mongodb.net/app_docs?retryWrites=true&w=majority',
  'nosql:redis': 'rediss://<user>:<password>@redis.example.internal:6379/0',
  'nosql:valkey': 'valkey://<user>:<password>@valkey.example.internal:6379/0',
  'nosql:elasticsearch': 'elasticsearchs://<user>:<password>@es.example.internal:9200/logs-prod',
  'nosql:opensearch': 'opensearchs://<user>:<password>@os.example.internal:9200/logs-prod',
  'nosql:cassandra': 'cassandra://<user>:<password>@cass1.example.internal:9042/analytics_ks',
  'nosql:scylladb': 'scylladb://<user>:<password>@scylla.example.internal:9042/analytics_ks',
  'nosql:couchbase': 'couchbases://<user>:<password>@cb.example.internal:18093/travel-sample',
  'cloud:aws_dynamodb': 'dynamodb://dynamodb.eu-west-1.amazonaws.com/eu-west-1',
  'nosql:neo4j': 'neo4j+s://<user>:<password>@neo4j.example.internal:7687/neo4j',
  'nosql:cosmosdb': 'cosmosdb://account.documents.azure.com:443/app_db',
};

export function getConnectionUriSyntaxExample(driverId?: string): string {
  if (driverId && SYNTAX_EXAMPLES[driverId]) return SYNTAX_EXAMPLES[driverId];
  return 'postgresql://<user>:<password>@db.example.internal:5432/app_db?sslmode=require';
}

export function isBlockedHost(rawHost: string): boolean {
  const cleaned = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!cleaned) return false;
  if (BLOCKED_METADATA_HOSTS.has(cleaned)) return true;
  if (/^169\.254\./.test(cleaned)) return true;
  if (/^metadata\./.test(cleaned) && cleaned.includes('internal')) return true;
  return false;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function redactUri(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  // ODBC style: Pwd=...; Password=...;
  let masked = trimmed.replace(
    /((?:^|;)\s*(?:pwd|password|pass|secret|token|accountkey|sharedaccesskey)\s*=\s*)([^;]*)/gi,
    '$1***',
  );

  // EZCONNECT user/password@host:port/service
  if (!masked.includes('://') && !/^jdbc:/i.test(masked) && /^[^/\s@]+\/[^@\s]+@/.test(masked)) {
    masked = masked.replace(/^([^/\s@]+)\/[^@\s]+@/, '$1:***@');
  }

  // Standard URI user:password@host (handles @ inside password by matching last @ before path/query/end)
  masked = masked.replace(/^([a-z][a-z0-9+.:-]*:\/\/(?:@\/\/)?)([^/?#\s]+)@/i, (_m, prefix: string, userInfo: string) => {
    const colonIdx = userInfo.indexOf(':');
    if (colonIdx === -1) return `${prefix}${userInfo}@`;
    return `${prefix}${userInfo.slice(0, colonIdx)}:***@`;
  });

  // Oracle JDBC thin user/pass@//host
  masked = masked.replace(/^(jdbc:oracle:thin:)([^/@\s]+)\/([^@\s]+)@/i, '$1$2/***@');

  // Query string or semicolon sensitive params
  masked = masked.replace(
    /([?&;](?:password|passwd|pwd|pass|secret|token|access_token|auth_token|apikey|api_key|accountkey|sharedaccesskey|client_secret|aws_secret_access_key)=)([^&;#]*)/gi,
    '$1***',
  );

  return masked;
}

function sanitizeOptions(
  rawOptions: Record<string, string>,
  warnings: string[],
): { ok: boolean; error?: string; safe: Record<string, string> } {
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawOptions)) {
    const keyLower = k.trim().toLowerCase();
    if (!keyLower) continue;
    if (DANGEROUS_PARAM_KEYS.has(keyLower)) {
      return {
        ok: false,
        error: `Dangerous connection parameter "${k}" is forbidden for security reasons.`,
        safe: {},
      };
    }
    if (SENSITIVE_QUERY_KEYS.has(keyLower)) {
      safe[k] = '***';
      warnings.push(`Sensitive parameter "${k}" masked.`);
      continue;
    }
    // Block control chars / newline injection in option values
    if (/[\r\n\0]/.test(v)) {
      return {
        ok: false,
        error: `Invalid control characters detected in parameter "${k}".`,
        safe: {},
      };
    }
    safe[k] = v;
  }
  return { ok: true, safe };
}

function inferSslFromOptions(
  defaultTls: boolean,
  options: Record<string, string>,
): { sslMode: ConnectionSslMode; tlsEnabled: boolean } {
  const lowerEntries = new Map<string, string>();
  for (const [k, v] of Object.entries(options)) {
    lowerEntries.set(k.toLowerCase(), String(v).toLowerCase());
  }

  const sslModeParam = lowerEntries.get('sslmode') || lowerEntries.get('ssl-mode');
  if (sslModeParam) {
    if (sslModeParam === 'disable' || sslModeParam === 'false' || sslModeParam === 'off') {
      return { sslMode: 'disable', tlsEnabled: false };
    }
    if (sslModeParam === 'verify-full' || sslModeParam === 'verify_identity') {
      return { sslMode: 'verify-full', tlsEnabled: true };
    }
    if (sslModeParam === 'verify-ca' || sslModeParam === 'verify_ca') {
      return { sslMode: 'verify-ca', tlsEnabled: true };
    }
    return { sslMode: 'require', tlsEnabled: true };
  }

  const boolSsl =
    lowerEntries.get('tls') ??
    lowerEntries.get('ssl') ??
    lowerEntries.get('usessl') ??
    lowerEntries.get('encrypt') ??
    lowerEntries.get('sslconnection');
  if (boolSsl !== undefined) {
    if (['true', '1', 'yes', 'required', 'strict'].includes(boolSsl)) {
      return { sslMode: 'require', tlsEnabled: true };
    }
    if (['false', '0', 'no', 'disable', 'off'].includes(boolSsl)) {
      return { sslMode: 'disable', tlsEnabled: false };
    }
  }

  return {
    sslMode: defaultTls ? 'require' : 'disable',
    tlsEnabled: defaultTls,
  };
}

function parseQueryPairs(queryStr: string): Record<string, string> {
  const opts: Record<string, string> = {};
  if (!queryStr) return opts;
  const cleaned = queryStr.replace(/^[?&;]+/, '');
  if (!cleaned) return opts;
  for (const part of cleaned.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) {
      opts[safeDecode(part)] = 'true';
    } else {
      const k = safeDecode(part.slice(0, eqIdx));
      const v = safeDecode(part.slice(eqIdx + 1));
      opts[k] = v;
    }
  }
  return opts;
}

function parseSemicolonPairs(segment: string): Record<string, string> {
  const opts: Record<string, string> = {};
  for (const part of segment.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    const v = trimmed.slice(eqIdx + 1).trim();
    if (k) opts[k] = v;
  }
  return opts;
}

function splitHostPort(hostPort: string, defaultPort: string): { host: string; port: string } {
  const hp = hostPort.trim();
  if (!hp) return { host: '', port: defaultPort };
  // IPv6 bracket notation [::1]:5432
  if (hp.startsWith('[')) {
    const closeIdx = hp.indexOf(']');
    if (closeIdx > 0) {
      const host = hp.slice(0, closeIdx + 1);
      const rest = hp.slice(closeIdx + 1);
      const port = rest.startsWith(':') ? rest.slice(1) : defaultPort;
      return { host, port };
    }
  }
  const colonIdx = hp.lastIndexOf(':');
  if (colonIdx > 0 && /^\d+$/.test(hp.slice(colonIdx + 1))) {
    return { host: hp.slice(0, colonIdx), port: hp.slice(colonIdx + 1) };
  }
  return { host: hp, port: defaultPort };
}

function validatePort(port: string): string | undefined {
  if (!port) return undefined;
  const num = Number(port);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    return `Invalid port "${port}". Expected an integer between 1 and 65535.`;
  }
  return undefined;
}

function parseOdbcString(raw: string): ParsedConnectionUri {
  const warnings: string[] = [];
  const pairs = parseSemicolonPairs(raw);
  const lower = new Map<string, string>();
  for (const [k, v] of Object.entries(pairs)) {
    lower.set(k.toLowerCase(), v);
  }

  const driverVal = lower.get('driver') || '';
  const serverRaw = lower.get('server') || lower.get('data source') || lower.get('address') || '';
  const databaseName = lower.get('database') || lower.get('initial catalog') || 'master';
  const user = lower.get('uid') || lower.get('user') || lower.get('user id') || lower.get('username') || '';
  const password = lower.get('pwd') || lower.get('password') || '';

  const optCheck = sanitizeOptions(pairs, warnings);
  if (!optCheck.ok) {
    return { ok: false, hasPassword: Boolean(password), sslMode: 'disable', tlsEnabled: false, options: {}, maskedUri: redactUri(raw), warnings, error: optCheck.error };
  }

  // Detect engine from ODBC Driver={...}
  const drvLower = driverVal.toLowerCase();
  let rule = SCHEME_RULES.sqlserver;
  let scheme = 'odbc+sqlserver';
  if (drvLower.includes('postgres')) {
    rule = SCHEME_RULES.postgresql;
    scheme = 'odbc+postgresql';
  } else if (drvLower.includes('mysql')) {
    rule = SCHEME_RULES.mysql;
    scheme = 'odbc+mysql';
  } else if (drvLower.includes('mariadb')) {
    rule = SCHEME_RULES.mariadb;
    scheme = 'odbc+mariadb';
  } else if (drvLower.includes('oracle')) {
    rule = SCHEME_RULES.oracle;
    scheme = 'odbc+oracle';
  } else if (drvLower.includes('db2')) {
    rule = SCHEME_RULES.db2;
    scheme = 'odbc+db2';
  } else if (drvLower.includes('snowflake')) {
    rule = SCHEME_RULES.snowflake;
    scheme = 'odbc+snowflake';
  }

  // Parse Server=host,port or Server=host\instance,port
  let host = serverRaw.replace(/^tcp:/i, '');
  let port = rule.defaultPort;
  let instanceName: string | undefined;
  const commaIdx = host.indexOf(',');
  if (commaIdx > -1) {
    port = host.slice(commaIdx + 1).trim() || rule.defaultPort;
    host = host.slice(0, commaIdx).trim();
  }
  const slashIdx = host.indexOf('\\');
  if (slashIdx > -1) {
    instanceName = host.slice(slashIdx + 1).trim();
    host = host.slice(0, slashIdx).trim();
  }

  if (!host) {
    return {
      ok: false,
      hasPassword: Boolean(password),
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: 'ODBC connection string is missing a Server/Host value.',
    };
  }
  if (isBlockedHost(host)) {
    return {
      ok: false,
      hasPassword: Boolean(password),
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: `Blocked host "${host}": cloud metadata and link-local endpoints are prohibited.`,
    };
  }
  const portErr = validatePort(port);
  if (portErr) {
    return { ok: false, hasPassword: Boolean(password), sslMode: 'disable', tlsEnabled: false, options: {}, maskedUri: redactUri(raw), warnings, error: portErr };
  }

  const ssl = inferSslFromOptions(rule.defaultTls, pairs);
  return {
    ok: true,
    driverId: rule.driverId,
    connectorId: rule.connectorId,
    engineLabel: rule.engineLabel,
    scheme,
    format: 'odbc',
    isNoSql: rule.isNoSql,
    host,
    hosts: [host],
    port,
    databaseName,
    instanceName,
    user: user || undefined,
    password: password || undefined,
    hasPassword: Boolean(password),
    sslMode: ssl.sslMode,
    tlsEnabled: ssl.tlsEnabled,
    options: optCheck.safe,
    maskedUri: redactUri(raw),
    warnings,
  };
}

function parseOracleSpecial(raw: string, format: 'jdbc' | 'ezconnect'): ParsedConnectionUri {
  const warnings: string[] = [];
  const rule = SCHEME_RULES.oracle;
  let body = raw.trim();
  let user = '';
  let password = '';
  let host = '';
  let port = '1521';
  let serviceName = 'ORCL';
  let rawOptions: Record<string, string> = {};

  if (format === 'jdbc') {
    body = body.replace(/^jdbc:oracle:thin:/i, '');
    const atIdx = body.indexOf('@');
    if (atIdx > -1) {
      const credPart = body.slice(0, atIdx);
      if (credPart.includes('/')) {
        const sep = credPart.indexOf('/');
        user = credPart.slice(0, sep);
        password = credPart.slice(sep + 1);
      } else if (credPart) {
        user = credPart;
      }
      body = body.slice(atIdx + 1);
    }
    body = body.replace(/^\/\//, '');
  } else {
    // EZCONNECT: optional user/pass@host:port/service
    const atIdx = body.indexOf('@');
    if (atIdx > -1) {
      const credPart = body.slice(0, atIdx);
      const sep = credPart.indexOf('/');
      if (sep > -1) {
        user = credPart.slice(0, sep);
        password = credPart.slice(sep + 1);
      } else {
        user = credPart;
      }
      body = body.slice(atIdx + 1);
    }
  }

  const qIdx = body.indexOf('?');
  if (qIdx > -1) {
    rawOptions = parseQueryPairs(body.slice(qIdx + 1));
    body = body.slice(0, qIdx);
  }

  // Handle host:port/service OR host:port:sid OR host/service
  const slashIdx = body.indexOf('/');
  if (slashIdx > -1) {
    const hp = splitHostPort(body.slice(0, slashIdx), '1521');
    host = hp.host;
    port = hp.port;
    serviceName = body.slice(slashIdx + 1).trim() || 'ORCL';
  } else {
    const parts = body.split(':');
    if (parts.length === 3) {
      host = parts[0].trim();
      port = parts[1].trim();
      serviceName = parts[2].trim();
    } else if (parts.length === 2) {
      host = parts[0].trim();
      if (/^\d+$/.test(parts[1].trim())) {
        port = parts[1].trim();
      } else {
        serviceName = parts[1].trim();
      }
    } else {
      host = body.trim();
    }
  }

  if (!host || /\s/.test(host)) {
    return {
      ok: false,
      hasPassword: Boolean(password),
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: 'Invalid Oracle connection string: missing or malformed host.',
    };
  }
  if (isBlockedHost(host)) {
    return {
      ok: false,
      hasPassword: Boolean(password),
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: `Blocked host "${host}": cloud metadata and link-local endpoints are prohibited.`,
    };
  }
  const portErr = validatePort(port);
  if (portErr) {
    return { ok: false, hasPassword: Boolean(password), sslMode: 'disable', tlsEnabled: false, options: {}, maskedUri: redactUri(raw), warnings, error: portErr };
  }

  const optCheck = sanitizeOptions(rawOptions, warnings);
  if (!optCheck.ok) {
    return { ok: false, hasPassword: Boolean(password), sslMode: 'disable', tlsEnabled: false, options: {}, maskedUri: redactUri(raw), warnings, error: optCheck.error };
  }

  const ssl = inferSslFromOptions(rule.defaultTls, rawOptions);
  return {
    ok: true,
    driverId: rule.driverId,
    connectorId: rule.connectorId,
    engineLabel: rule.engineLabel,
    scheme: format === 'jdbc' ? 'jdbc:oracle:thin' : 'oracle',
    format,
    isNoSql: false,
    host,
    hosts: [host],
    port,
    databaseName: serviceName,
    serviceName,
    user: user || undefined,
    password: password || undefined,
    hasPassword: Boolean(password),
    sslMode: ssl.sslMode,
    tlsEnabled: ssl.tlsEnabled,
    options: optCheck.safe,
    maskedUri: redactUri(raw),
    warnings,
  };
}

function parseSqlServerJdbc(raw: string): ParsedConnectionUri {
  const warnings: string[] = [];
  const rule = SCHEME_RULES.sqlserver;
  const body = raw.replace(/^jdbc:sqlserver:\/\//i, '');
  const semiIdx = body.indexOf(';');
  const hostPart = semiIdx > -1 ? body.slice(0, semiIdx) : body;
  const paramPart = semiIdx > -1 ? body.slice(semiIdx + 1) : '';
  const pairs = parseSemicolonPairs(paramPart);
  const lower = new Map<string, string>();
  for (const [k, v] of Object.entries(pairs)) lower.set(k.toLowerCase(), v);

  let instanceName: string | undefined;
  let cleanedHostPart = hostPart;
  const bsIdx = cleanedHostPart.indexOf('\\');
  if (bsIdx > -1) {
    instanceName = cleanedHostPart.slice(bsIdx + 1);
    cleanedHostPart = cleanedHostPart.slice(0, bsIdx);
  }
  const { host, port } = splitHostPort(cleanedHostPart, '1433');
  const password = lower.get('password') || '';
  const user = lower.get('user') || lower.get('username') || '';
  const databaseName = lower.get('databasename') || lower.get('database') || 'master';

  if (!host) {
    return {
      ok: false,
      hasPassword: Boolean(password),
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: 'Invalid JDBC SQL Server string: missing host.',
    };
  }
  if (isBlockedHost(host)) {
    return {
      ok: false,
      hasPassword: Boolean(password),
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: `Blocked host "${host}": cloud metadata and link-local endpoints are prohibited.`,
    };
  }
  const portErr = validatePort(port);
  if (portErr) {
    return { ok: false, hasPassword: Boolean(password), sslMode: 'disable', tlsEnabled: false, options: {}, maskedUri: redactUri(raw), warnings, error: portErr };
  }
  const optCheck = sanitizeOptions(pairs, warnings);
  if (!optCheck.ok) {
    return { ok: false, hasPassword: Boolean(password), sslMode: 'disable', tlsEnabled: false, options: {}, maskedUri: redactUri(raw), warnings, error: optCheck.error };
  }
  const ssl = inferSslFromOptions(rule.defaultTls, pairs);

  return {
    ok: true,
    driverId: rule.driverId,
    connectorId: rule.connectorId,
    engineLabel: rule.engineLabel,
    scheme: 'jdbc:sqlserver',
    format: 'jdbc',
    isNoSql: false,
    host,
    hosts: [host],
    port,
    databaseName,
    instanceName,
    user: user || undefined,
    password: password || undefined,
    hasPassword: Boolean(password),
    sslMode: ssl.sslMode,
    tlsEnabled: ssl.tlsEnabled,
    options: optCheck.safe,
    maskedUri: redactUri(raw),
    warnings,
  };
}

export function parseConnectionUri(rawInput: string): ParsedConnectionUri {
  const raw = String(rawInput || '').trim();
  if (!raw) {
    return {
      ok: false,
      hasPassword: false,
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: '',
      warnings: [],
      error: 'Connection string is empty.',
    };
  }
  if (/[\r\n\0]/.test(raw)) {
    return {
      ok: false,
      hasPassword: false,
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings: [],
      error: 'Connection string contains invalid control characters.',
    };
  }

  // 1. ODBC key=value format (e.g. Driver={ODBC Driver 18 for SQL Server};Server=...;)
  if (/^(driver|server|dsn)\s*=/i.test(raw) && raw.includes(';')) {
    return parseOdbcString(raw);
  }

  // 2. JDBC formats
  if (/^jdbc:oracle:thin:/i.test(raw)) {
    return parseOracleSpecial(raw, 'jdbc');
  }
  if (/^jdbc:sqlserver:\/\//i.test(raw)) {
    return parseSqlServerJdbc(raw);
  }
  if (/^jdbc:sqlite:/i.test(raw)) {
    const filePath = raw.replace(/^jdbc:sqlite:/i, '').trim() || 'local.db';
    if (filePath.includes('..') || FORBIDDEN_SYSTEM_PATH_RE.test(filePath)) {
      return {
        ok: false,
        hasPassword: false,
        sslMode: 'disable',
        tlsEnabled: false,
        options: {},
        maskedUri: redactUri(raw),
        warnings: [],
        error: 'SQLite path traversal or system directory access is prohibited.',
      };
    }
    return {
      ok: true,
      driverId: 'sqlite:sqlite_jdbc',
      connectorId: 'sqlite',
      engineLabel: 'SQLite',
      scheme: 'jdbc:sqlite',
      format: 'jdbc',
      isNoSql: false,
      host: 'localhost',
      hosts: ['localhost'],
      port: '',
      databaseName: filePath,
      hasPassword: false,
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings: [],
    };
  }

  // Normalize generic jdbc:<engine>:// to <engine>://
  const isJdbcWrapped = /^jdbc:/i.test(raw);
  const normalizedRaw = isJdbcWrapped ? raw.replace(/^jdbc:/i, '') : raw;

  // 3. Oracle EZCONNECT without scheme: [user/pass@]host:port/service
  if (!normalizedRaw.includes('://')) {
    if (/^(?:[^/\s@]+\/[^@\s]+@)?[a-zA-Z0-9.-]+(?::\d{2,5})?\/[a-zA-Z0-9_.-]+(?:\?.*)?$/.test(normalizedRaw)) {
      return parseOracleSpecial(normalizedRaw, 'ezconnect');
    }
    return {
      ok: false,
      hasPassword: false,
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings: [],
      error: 'Unsupported or malformed connection string. Expected scheme://host:port/database, JDBC, ODBC, or Oracle EZCONNECT format.',
    };
  }

  // 4. Standard URI: scheme://[userinfo@]authority[/path][?query][#fragment]
  const schemeMatch = normalizedRaw.match(/^([a-z][a-z0-9+.-]*):\/\/([\s\S]*)$/i);
  if (!schemeMatch) {
    return {
      ok: false,
      hasPassword: false,
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings: [],
      error: 'Malformed URI syntax.',
    };
  }

  const fullScheme = schemeMatch[1].toLowerCase();
  const baseScheme = fullScheme.split('+')[0];
  // Handle explicit compound schemes like mongodb+srv, neo4j+s, neo4j+ssc, bolt+s, bolt+ssc
  const rule = SCHEME_RULES[fullScheme] || SCHEME_RULES[baseScheme];
  if (!rule) {
    return {
      ok: false,
      scheme: fullScheme,
      hasPassword: false,
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings: [],
      error: `Unsupported URI scheme "${fullScheme}://". Allowed engines: PostgreSQL, MySQL, MariaDB, SQL Server, Oracle, SQLite, Snowflake, BigQuery, Redshift, ClickHouse, Db2, Vertica, Teradata, DuckDB, MongoDB, Redis/Valkey, Elasticsearch/OpenSearch, Cassandra/ScyllaDB, Couchbase, DynamoDB, Neo4j/Bolt, CosmosDB.`,
    };
  }

  const warnings: string[] = [];
  let rest = schemeMatch[2];

  // Strip fragment
  const hashIdx = rest.indexOf('#');
  if (hashIdx > -1) rest = rest.slice(0, hashIdx);

  // Extract query params
  let queryStr = '';
  const qIdx = rest.indexOf('?');
  if (qIdx > -1) {
    queryStr = rest.slice(qIdx + 1);
    rest = rest.slice(0, qIdx);
  }
  const rawOptions = parseQueryPairs(queryStr);
  const optCheck = sanitizeOptions(rawOptions, warnings);
  if (!optCheck.ok) {
    return {
      ok: false,
      scheme: fullScheme,
      hasPassword: false,
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: optCheck.error,
    };
  }

  // Embedded file DBs (sqlite:///, duckdb:///)
  if (rule.embedded) {
    const filePath = rest.startsWith('/') ? rest.slice(1) : rest;
    const dbName = filePath || rule.defaultDb;
    if (dbName !== ':memory:' && (dbName.includes('..') || FORBIDDEN_SYSTEM_PATH_RE.test(dbName))) {
      return {
        ok: false,
        scheme: fullScheme,
        hasPassword: false,
        sslMode: 'disable',
        tlsEnabled: false,
        options: {},
        maskedUri: redactUri(raw),
        warnings,
        error: `${rule.engineLabel} path traversal or system directory access is prohibited.`,
      };
    }
    return {
      ok: true,
      driverId: rule.driverId,
      connectorId: rule.connectorId,
      engineLabel: rule.engineLabel,
      scheme: isJdbcWrapped ? `jdbc:${fullScheme}` : fullScheme,
      format: isJdbcWrapped ? 'jdbc' : 'uri',
      isNoSql: false,
      host: 'localhost',
      hosts: ['localhost'],
      port: '',
      databaseName: dbName,
      hasPassword: false,
      sslMode: 'disable',
      tlsEnabled: false,
      options: optCheck.safe,
      maskedUri: redactUri(raw),
      warnings,
    };
  }

  // Split authority / path
  const slashIdx = rest.indexOf('/');
  const authority = slashIdx > -1 ? rest.slice(0, slashIdx) : rest;
  const pathRaw = slashIdx > -1 ? safeDecode(rest.slice(slashIdx + 1)) : '';

  if (!authority) {
    return {
      ok: false,
      scheme: fullScheme,
      hasPassword: false,
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: `Missing host/authority in "${fullScheme}://" connection string.`,
    };
  }

  // Parse userinfo (lastIndexOf('@') handles literal '@' in unencoded passwords)
  let user = '';
  let password = '';
  let hostListStr = authority;
  const atIdx = authority.lastIndexOf('@');
  if (atIdx > -1) {
    const userInfo = authority.slice(0, atIdx);
    hostListStr = authority.slice(atIdx + 1);
    const colonIdx = userInfo.indexOf(':');
    if (colonIdx > -1) {
      user = safeDecode(userInfo.slice(0, colonIdx));
      password = safeDecode(userInfo.slice(colonIdx + 1));
    } else {
      user = safeDecode(userInfo);
    }
  }

  // Parse single or comma-separated hosts (MongoDB replicaSet, Cassandra seeds, etc.)
  const rawHostEntries = hostListStr.split(',').map((h) => h.trim()).filter(Boolean);
  if (rawHostEntries.length === 0) {
    return {
      ok: false,
      scheme: fullScheme,
      hasPassword: Boolean(password),
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: `Missing hostname in "${fullScheme}://" connection string.`,
    };
  }

  const primary = splitHostPort(rawHostEntries[0], rule.isSrv ? '' : rule.defaultPort);
  if (!primary.host || /\s/.test(primary.host)) {
    return {
      ok: false,
      scheme: fullScheme,
      hasPassword: Boolean(password),
      sslMode: 'disable',
      tlsEnabled: false,
      options: {},
      maskedUri: redactUri(raw),
      warnings,
      error: `Invalid hostname "${primary.host}" in connection string.`,
    };
  }

  const allHosts: string[] = [];
  for (const entry of rawHostEntries) {
    const parsed = splitHostPort(entry, rule.isSrv ? '' : rule.defaultPort);
    if (isBlockedHost(parsed.host)) {
      return {
        ok: false,
        scheme: fullScheme,
        hasPassword: Boolean(password),
        sslMode: 'disable',
        tlsEnabled: false,
        options: {},
        maskedUri: redactUri(raw),
        warnings,
        error: `Blocked host "${parsed.host}": cloud metadata and link-local endpoints are prohibited.`,
      };
    }
    if (parsed.port) {
      const portErr = validatePort(parsed.port);
      if (portErr) {
        return {
          ok: false,
          scheme: fullScheme,
          hasPassword: Boolean(password),
          sslMode: 'disable',
          tlsEnabled: false,
          options: {},
          maskedUri: redactUri(raw),
          warnings,
          error: portErr,
        };
      }
    }
    allHosts.push(parsed.host);
  }

  if (rule.isSrv && primary.port) {
    warnings.push('mongodb+srv:// URIs resolve ports via DNS SRV; explicit port may be rejected by MongoDB drivers.');
  }

  const ssl = inferSslFromOptions(rule.defaultTls, rawOptions);

  // Extract database/service/bucket/keyspace cleanly
  let databaseName = pathRaw || rawOptions.database || rawOptions.db || rawOptions.keyspace || rawOptions.bucket || rule.defaultDb;
  let serviceName: string | undefined;
  let instanceName: string | undefined;

  if (fullScheme === 'oracle' || baseScheme === 'oracle') {
    serviceName = pathRaw || rawOptions.service_name || rawOptions.serviceName || rawOptions.sid || 'ORCL';
    databaseName = serviceName;
  } else if (baseScheme === 'bigquery') {
    // bigquery://project/dataset
    databaseName = pathRaw ? `${primary.host}/${pathRaw}` : primary.host;
  } else if (baseScheme === 'snowflake') {
    instanceName = rawOptions.warehouse || undefined;
    if (pathRaw.includes('/')) {
      databaseName = pathRaw.split('/')[0];
    }
  } else if (rawOptions.authSource && rule.isNoSql && !pathRaw) {
    databaseName = rawOptions.authSource;
  }

  // Handle driver-specific password query params (rare)
  if (!password && (rawOptions.password || rawOptions.pwd || rawOptions.pass)) {
    password = rawOptions.password || rawOptions.pwd || rawOptions.pass;
  }

  const isDriverVariant = fullScheme.includes('+') && !['mongodb+srv', 'neo4j+s', 'neo4j+ssc', 'bolt+s', 'bolt+ssc'].includes(fullScheme);
  if (isDriverVariant) {
    warnings.push(`Normalized SQLAlchemy dialect scheme "${fullScheme}" to "${baseScheme}".`);
  }

  if (baseScheme === 'mysql' && !ssl.tlsEnabled) {
    warnings.push('TLS is disabled on this MySQL connection string; consider adding ?ssl-mode=REQUIRED.');
  }

  return {
    ok: true,
    driverId: rule.driverId,
    connectorId: rule.connectorId,
    engineLabel: rule.engineLabel,
    scheme: isJdbcWrapped ? `jdbc:${fullScheme}` : fullScheme,
    format: isJdbcWrapped ? 'jdbc' : 'uri',
    isSrv: Boolean(rule.isSrv),
    isNoSql: rule.isNoSql,
    host: primary.host,
    hosts: allHosts,
    port: primary.port || (rule.isSrv ? '' : rule.defaultPort),
    databaseName,
    serviceName,
    instanceName,
    user: user || undefined,
    password: password || undefined,
    hasPassword: Boolean(password),
    sslMode: ssl.sslMode,
    tlsEnabled: ssl.tlsEnabled,
    options: optCheck.safe,
    maskedUri: redactUri(raw),
    warnings,
  };
}

/**
 * Build a normalized URI string from structured form fields (bidirectional sync).
 * Does NOT invent credentials; includes password only when explicitly provided.
 */
export function buildConnectionUriFromFields(fields: ConnectionFieldsForUri): string {
  const id = (fields.driverId || '').toLowerCase();
  const host = (fields.host || '').trim() || 'db.example.internal';
  const port = (fields.port || '').trim();
  const db = (fields.serviceName || fields.databaseName || '').trim();
  const user = (fields.user || '').trim();
  const password = fields.password || '';

  let scheme = 'postgresql';
  let embedded = false;
  if (id.includes('sqlite')) {
    scheme = 'sqlite';
    embedded = true;
  } else if (id.includes('duckdb')) {
    scheme = 'duckdb';
    embedded = true;
  } else if (id.includes('mariadb')) {
    scheme = 'mariadb';
  } else if (id.includes('mysql')) {
    scheme = 'mysql';
  } else if (id.includes('sqlserver') || id.includes('azure_sql') || id.includes('synapse')) {
    scheme = 'sqlserver';
  } else if (id.includes('oracle') || id.includes('oci')) {
    scheme = 'oracle';
  } else if (id.includes('snowflake')) {
    scheme = 'snowflake';
  } else if (id.includes('bigquery')) {
    scheme = 'bigquery';
  } else if (id.includes('redshift')) {
    scheme = 'redshift';
  } else if (id.includes('clickhouse')) {
    scheme = fields.tlsEnabled ? 'clickhouses' : 'clickhouse';
  } else if (id.includes('db2')) {
    scheme = 'db2';
  } else if (id.includes('vertica')) {
    scheme = 'vertica';
  } else if (id.includes('teradata')) {
    scheme = 'teradata';
  } else if (id.includes('mongo')) {
    scheme = 'mongodb';
  } else if (id.includes('valkey')) {
    scheme = fields.tlsEnabled ? 'valkeys' : 'valkey';
  } else if (id.includes('redis')) {
    scheme = fields.tlsEnabled ? 'rediss' : 'redis';
  } else if (id.includes('opensearch')) {
    scheme = fields.tlsEnabled ? 'opensearchs' : 'opensearch';
  } else if (id.includes('elastic')) {
    scheme = fields.tlsEnabled ? 'elasticsearchs' : 'elasticsearch';
  } else if (id.includes('scylla')) {
    scheme = 'scylladb';
  } else if (id.includes('cassandra')) {
    scheme = 'cassandra';
  } else if (id.includes('couchbase')) {
    scheme = fields.tlsEnabled ? 'couchbases' : 'couchbase';
  } else if (id.includes('dynamodb')) {
    scheme = 'dynamodb';
  } else if (id.includes('neo4j')) {
    scheme = fields.tlsEnabled ? 'neo4j+s' : 'neo4j';
  } else if (id.includes('cosmosdb')) {
    scheme = 'cosmosdb';
  }

  if (embedded) {
    return `${scheme}:///${db || (scheme === 'duckdb' ? ':memory:' : 'workspace.db')}`;
  }

  let auth = '';
  if (user) {
    auth = password
      ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}@`
      : `${encodeURIComponent(user)}@`;
  }

  const hostPort = port ? `${host}:${port}` : host;
  const pathPart = db ? `/${db}` : '';
  const queryParts: string[] = [];
  if (['postgresql', 'redshift', 'vertica'].includes(scheme) && fields.sslMode && fields.sslMode !== 'disable') {
    queryParts.push(`sslmode=${fields.sslMode}`);
  } else if (scheme === 'mysql' && fields.tlsEnabled) {
    queryParts.push('ssl-mode=REQUIRED');
  } else if (scheme === 'sqlserver' && fields.tlsEnabled) {
    queryParts.push('encrypt=true');
  }
  const query = queryParts.length ? `?${queryParts.join('&')}` : '';
  return `${scheme}://${auth}${hostPort}${pathPart}${query}`;
}
