import net from 'node:net';
import tls from 'node:tls';
import {
  isBlockedHost,
  parseConnectionUri,
  type ParsedConnectionUri,
} from '../../frontend/shared/connectionUriParser';
import { testOracleThinConnection } from './oracleConnector';

export interface UriTestInput {
  connectionString?: string;
  driverId?: string;
  host?: string;
  port?: string | number;
  databaseName?: string;
  serviceName?: string;
  instanceName?: string;
  user?: string;
  password?: string;
  sslMode?: string;
  tlsEnabled?: boolean;
  mode?: string;
}

export interface UriTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  engine?: string;
  driverId?: string;
  scheme?: string;
  maskedUri?: string;
  missingDriver?: boolean;
  warnings?: string[];
  mode?: string;
}

const DEFAULT_TIMEOUT_MS = 2500;

const OPTIONAL_SDK_HINTS: Record<string, { packageName: string; label: string }> = {
  'postgresql:postgres-jdbc': { packageName: 'pg', label: 'PostgreSQL' },
  'mysql:mysql8': { packageName: 'mysql2', label: 'MySQL' },
  'mysql:mariaDB': { packageName: 'mysql2', label: 'MariaDB' },
  'sqlserver:microsoft': { packageName: 'mssql', label: 'SQL Server' },
  'oracle:oracle_thin': { packageName: 'oracledb', label: 'Oracle' },
  'mongodb:mongo_jdbc': { packageName: 'mongodb', label: 'MongoDB' },
  'nosql:redis': { packageName: 'redis', label: 'Redis' },
  'nosql:valkey': { packageName: 'redis', label: 'Valkey' },
  'nosql:neo4j': { packageName: 'neo4j-driver', label: 'Neo4j' },
  'nosql:cassandra': { packageName: 'cassandra-driver', label: 'Cassandra' },
  'nosql:scylladb': { packageName: 'cassandra-driver', label: 'ScyllaDB' },
  'nosql:elasticsearch': { packageName: '@elastic/elasticsearch', label: 'Elasticsearch' },
  'nosql:opensearch': { packageName: '@opensearch-project/opensearch', label: 'OpenSearch' },
  'nosql:couchbase': { packageName: 'couchbase', label: 'Couchbase' },
  'cloud:aws_dynamodb': { packageName: '@aws-sdk/client-dynamodb', label: 'Amazon DynamoDB' },
  'clickhouse:clickhouse_jdbc': { packageName: '@clickhouse/client', label: 'ClickHouse' },
  'snowflake:snowflake_jdbc': { packageName: 'snowflake-sdk', label: 'Snowflake' },
  'platform:bigquery': { packageName: '@google-cloud/bigquery', label: 'BigQuery' },
  'platform:redshift': { packageName: 'pg', label: 'Amazon Redshift' },
  'duckdb:duckdb_jdbc': { packageName: 'duckdb', label: 'DuckDB' },
  'sqlite:sqlite_jdbc': { packageName: 'better-sqlite3', label: 'SQLite' },
  'nosql:cosmosdb': { packageName: '@azure/cosmos', label: 'Azure Cosmos DB' },
};

async function tcpProbe(host: string, port: number, useTls: boolean, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const started = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve({ ok, latencyMs: Date.now() - started, error });
    };

    const socket = useTls
      ? tls.connect({ host, port, rejectUnauthorized: true, servername: host })
      : net.createConnection({ host, port });

    socket.setTimeout(timeoutMs);
    socket.once('secureConnect', () => finish(true));
    if (!useTls) {
      socket.once('connect', () => finish(true));
    }
    socket.once('timeout', () => finish(false, `Timeout (${timeoutMs} ms)`));
    socket.once('error', (err) => finish(false, err.message));
  });
}

async function redisPingProbe(
  host: string,
  port: number,
  useTls: boolean,
  user: string,
  password: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const started = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    let buffer = '';
    const finish = (ok: boolean, message: string) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve({ ok, latencyMs: Date.now() - started, message });
    };

    const socket = useTls
      ? tls.connect({ host, port, rejectUnauthorized: true, servername: host })
      : net.createConnection({ host, port });

    const sendCommand = (parts: string[]) => {
      const encoded =
        `*${parts.length}\r\n` +
        parts.map((p) => `$${Buffer.byteLength(p, 'utf8')}\r\n${p}\r\n`).join('');
      socket.write(encoded);
    };

    let stage: 'auth' | 'ping' = password ? 'auth' : 'ping';

    const onReady = () => {
      if (password) {
        if (user) {
          sendCommand(['AUTH', user, password]);
        } else {
          sendCommand(['AUTH', password]);
        }
      } else {
        sendCommand(['PING']);
      }
    };

    socket.setTimeout(timeoutMs);
    socket.once(useTls ? 'secureConnect' : 'connect', onReady);
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lineEnd = buffer.indexOf('\r\n');
      if (lineEnd === -1) return;
      const line = buffer.slice(0, lineEnd);
      buffer = buffer.slice(lineEnd + 2);

      if (line.startsWith('-')) {
        finish(false, `Redis/Valkey rejected handshake: ${line.slice(1)}`);
        return;
      }
      if (stage === 'auth' && line.startsWith('+OK')) {
        stage = 'ping';
        sendCommand(['PING']);
        return;
      }
      if (stage === 'ping' && line.startsWith('+PONG')) {
        finish(true, `Redis/Valkey PING successful (${host}:${port}${useTls ? ', TLS' : ''}).`);
      }
    });
    socket.once('timeout', () => finish(false, `Timeout (${timeoutMs} ms) connecting to ${host}:${port}`));
    socket.once('error', (err) => finish(false, err.message));
  });
}

function buildParsedNotice(parsed: ParsedConnectionUri, prefix: string, ok: boolean, latencyMs: number, missingDriver = false): UriTestResult {
  return {
    ok,
    latencyMs,
    message: prefix,
    engine: parsed.engineLabel,
    driverId: parsed.driverId,
    scheme: parsed.scheme,
    maskedUri: parsed.maskedUri,
    missingDriver,
    warnings: parsed.warnings,
    mode: parsed.isNoSql ? 'nosql-uri' : 'rdbms-uri',
  };
}

export async function testConnectionUriInput(input: UriTestInput): Promise<UriTestResult> {
  const started = Date.now();

  if (input.connectionString && input.connectionString.trim()) {
    const parsed = parseConnectionUri(input.connectionString);
    if (!parsed.ok) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: parsed.error || 'Chaîne de connexion invalide.',
      };
    }

    if (parsed.host && isBlockedHost(parsed.host)) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `Hôte interdit pour des raisons de sécurité : ${parsed.host}`,
      };
    }

    // Embedded engines (SQLite / DuckDB)
    if (parsed.driverId === 'sqlite:sqlite_jdbc') {
      const target = parsed.databaseName || ':memory:';
      return buildParsedNotice(
        parsed,
        target === ':memory:'
          ? 'URI SQLite en mémoire validée (aucun pilote externe requis).'
          : `URI SQLite validée (${target}). Vérifiez la présence du fichier côté serveur.`,
        true,
        Date.now() - started,
        false,
      );
    }

    if (parsed.driverId === 'duckdb:duckdb_jdbc') {
      return buildParsedNotice(
        parsed,
        'URI DuckDB validée. Pilote optionnel "duckdb" non installé dans ce runtime Express.',
        true,
        Date.now() - started,
        true,
      );
    }

    // Oracle Thin real connector when password & serviceName present
    if (parsed.driverId === 'oracle:oracle_thin' && parsed.host && parsed.user && parsed.password) {
      const oraRes = await testOracleThinConnection(
        {
          host: parsed.host,
          port: parsed.port || '1521',
          databaseName: parsed.databaseName || parsed.serviceName || 'ORCLPDB1',
          serviceName: parsed.serviceName || parsed.databaseName || 'ORCLPDB1',
          user: parsed.user,
        },
        parsed.password,
      );
      return {
        ok: oraRes.ok,
        latencyMs: oraRes.latencyMs,
        message: oraRes.message,
        engine: parsed.engineLabel,
        driverId: parsed.driverId,
        scheme: parsed.scheme,
        maskedUri: parsed.maskedUri,
        warnings: parsed.warnings,
        mode: 'oracle-thin',
      };
    }

    // BigQuery (HTTPS cloud API endpoint — host stores the GCP project ID, not a TCP host)
    if (parsed.driverId === 'platform:bigquery') {
      const hint = OPTIONAL_SDK_HINTS[parsed.driverId];
      return buildParsedNotice(
        parsed,
        `URI BigQuery validée (projet ${parsed.databaseName || parsed.host || 'non défini'}). Pilote optionnel "${hint.packageName}" requis pour les requêtes distantes.`,
        true,
        Date.now() - started,
        true,
      );
    }

    const host = parsed.host || '';
    const portNum = Number(parsed.port || 0);
    const isSrv = parsed.scheme === 'mongodb+srv';

    if (isSrv) {
      return buildParsedNotice(
        parsed,
        `URI ${parsed.engineLabel} validée (${host}). Installez le pilote optionnel "mongodb" pour exécuter la résolution SRV et l'authentification.`,
        true,
        Date.now() - started,
        true,
      );
    }

    if (!host || !Number.isFinite(portNum) || portNum < 1 || portNum > 65535) {
      return buildParsedNotice(
        parsed,
        `Syntaxe ${parsed.engineLabel} validée, mais hôte ou port manquant pour le test réseau.`,
        false,
        Date.now() - started,
        false,
      );
    }

    // Redis / Valkey live RESP PING probe over raw TCP/TLS
    if (parsed.driverId === 'nosql:redis' || parsed.driverId === 'nosql:valkey') {
      const ping = await redisPingProbe(host, portNum, parsed.tlsEnabled, parsed.user || '', parsed.password || '');
      return buildParsedNotice(parsed, ping.message, ping.ok, ping.latencyMs, false);
    }

    // Standard TCP/TLS reachability check + explicit missing optional SDK hint
    const probe = await tcpProbe(host, portNum, parsed.tlsEnabled);
    const sdkHint = parsed.driverId ? OPTIONAL_SDK_HINTS[parsed.driverId] : undefined;
    if (probe.ok) {
      const driverSuffix = sdkHint
        ? ` Pilote natif optionnel "${sdkHint.packageName}" absent pour l'authentification applicative.`
        : '';
      return buildParsedNotice(
        parsed,
        `Hôte ${parsed.engineLabel} joignable (${host}:${portNum}${parsed.tlsEnabled ? ', TLS' : ''}).${driverSuffix}`,
        true,
        probe.latencyMs,
        Boolean(sdkHint),
      );
    }

    return buildParsedNotice(
      parsed,
      `URI ${parsed.engineLabel} valide mais hôte injoignable (${host}:${portNum}) : ${probe.error || 'échec réseau'}.`,
      false,
      probe.latencyMs,
      Boolean(sdkHint),
    );
  }

  // Fallback: field-based test
  const driverId = String(input.driverId || 'postgresql:postgres-jdbc');
  const host = String(input.host || '').trim();
  const port = Number(input.port || 0);

  if (host && isBlockedHost(host)) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: `Hôte interdit pour des raisons de sécurité : ${host}`,
    };
  }

  if (input.mode === 'oracle-thin' || driverId === 'oracle:oracle_thin') {
    if (host && input.user && input.password) {
      const oraRes = await testOracleThinConnection(
        {
          host,
          port: String(port || 1521),
          databaseName: input.databaseName || input.serviceName || 'ORCLPDB1',
          serviceName: input.serviceName || input.databaseName || 'ORCLPDB1',
          user: input.user,
        },
        input.password,
      );
      return {
        ok: oraRes.ok,
        latencyMs: oraRes.latencyMs,
        message: oraRes.message,
        driverId,
        mode: 'oracle-thin',
      };
    }
  }

  if (driverId === 'sqlite:sqlite_jdbc' || driverId === 'duckdb:duckdb_jdbc') {
    return {
      ok: true,
      latencyMs: Date.now() - started,
      message: `Connexion embarquée ${driverId} prête (${input.databaseName || ':memory:'}).`,
      driverId,
      mode: 'embedded',
    };
  }

  if (host && Number.isFinite(port) && port >= 1 && port <= 65535 && host !== 'localhost' && host !== 'in-memory') {
    const useTls = Boolean(input.tlsEnabled || (input.sslMode && input.sslMode !== 'disable'));
    const probe = await tcpProbe(host, port, useTls);
    const sdkHint = OPTIONAL_SDK_HINTS[driverId];
    return {
      ok: probe.ok,
      latencyMs: probe.latencyMs,
      message: probe.ok
        ? `Hôte joignable (${host}:${port}${useTls ? ', TLS' : ''}).${sdkHint ? ` Pilote "${sdkHint.packageName}" requis pour les requêtes live.` : ''}`
        : `Hôte injoignable (${host}:${port}) : ${probe.error || 'échec réseau'}.`,
      driverId,
      missingDriver: Boolean(sdkHint),
      mode: 'tcp-probe',
    };
  }

  return {
    ok: true,
    latencyMs: Math.max(4, Date.now() - started),
    message: `Paramètres validés pour ${driverId} (${host || 'in-memory'}).`,
    driverId,
    mode: 'in-memory',
  };
}
