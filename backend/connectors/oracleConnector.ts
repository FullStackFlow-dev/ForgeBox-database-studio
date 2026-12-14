import oracledb from 'oracledb';
import type {
  ColumnDefinition,
  ConnectionConfig,
  SQLExecuteInfo,
  SQLResultColumn,
} from '../../frontend/shared/types.ts';

function buildConnectString(conn: ConnectionConfig): string {
  const host = conn.host || 'localhost';
  const port = conn.port || '1521';
  const service = conn.serviceName || conn.databaseName || 'ORCL';
  return `${host}:${port}/${service}`;
}

function mapOracleType(oracleType?: string): ColumnDefinition['dataKind'] {
  const u = (oracleType || '').toUpperCase();
  if (/(NUMBER|INT|FLOAT|BINARY_DOUBLE|BINARY_FLOAT|DECIMAL)/.test(u)) return 'NUMERIC';
  if (/(DATE|TIMESTAMP)/.test(u)) return 'DATETIME';
  if (/(BOOL)/.test(u)) return 'BOOLEAN';
  return 'STRING';
}

export async function testOracleThinConnection(
  conn: Pick<ConnectionConfig, 'host' | 'port' | 'databaseName' | 'serviceName' | 'user'>,
  password: string,
): Promise<{ ok: boolean; latencyMs: number; serverVersion: string; message: string }> {
  const start = performance.now();
  const connectString = `${conn.host || 'localhost'}:${conn.port || '1521'}/${conn.serviceName || conn.databaseName || 'ORCL'}`;
  let connection: oracledb.Connection | null = null;
  try {
    connection = await oracledb.getConnection({
      user: conn.user,
      password,
      connectString,
      connectTimeout: 5,
    });
    const res = await connection.execute<[string]>(
      'SELECT BANNER FROM V$VERSION WHERE ROWNUM = 1',
      [],
      { outFormat: oracledb.OUT_FORMAT_ARRAY },
    );
    const version = res.rows?.[0]?.[0] || `Oracle Thin (${connection.oracleServerVersionString || 'Connected'})`;
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    return {
      ok: true,
      latencyMs,
      serverVersion: version,
      message: `Connected directly via Oracle Thin Mode (${connectString}) without local agent`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const msg = err instanceof Error ? err.message : String(err);
    const hint = /(ETIMEDOUT|ECONNREFUSED|ENOTFOUND|NJS-503|NJS-510|EHOSTUNREACH|EACCES)/i.test(msg)
      ? ' (Note: direct TCP port 1521 to external databases is restricted in this cloud sandbox; run this server on a host with network reachability to your Oracle DB.)'
      : '';
    return {
      ok: false,
      latencyMs,
      serverVersion: 'Oracle Thin Mode',
      message: `${msg}${hint}`,
    };
  } finally {
    if (connection) {
      await connection.close().catch(() => {});
    }
  }
}

export async function fetchOracleSchemas(conn: ConnectionConfig, password: string) {
  const connectString = buildConnectString(conn);
  let connection: oracledb.Connection | null = null;
  try {
    connection = await oracledb.getConnection({
      user: conn.user,
      password,
      connectString,
      connectTimeout: 6,
    });
    const owner = (conn.user || conn.defaultSchema || 'USER').toUpperCase();
    const res = await connection.execute<[string, string, string, string, number | null]>(
      `SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, NULLABLE, DATA_LENGTH
       FROM USER_TAB_COLUMNS
       ORDER BY TABLE_NAME, COLUMN_ID`,
      [],
      { outFormat: oracledb.OUT_FORMAT_ARRAY, maxRows: 1000 },
    );
    const tablesMap = new Map<string, ColumnDefinition[]>();
    for (const row of res.rows ?? []) {
      const [tableName, colName, dataType, nullable, dataLen] = row;
      const cols = tablesMap.get(tableName) ?? [];
      cols.push({
        name: colName,
        typeName: dataType,
        dataKind: mapOracleType(dataType),
        maxLength: dataLen ?? undefined,
        required: nullable === 'N',
      });
      tablesMap.set(tableName, cols);
    }
    return [
      {
        name: owner,
        tables: Array.from(tablesMap.entries()).map(([name, columns]) => ({
          name,
          schema: owner,
          type: 'TABLE' as const,
          rowCount: 0,
          columns,
        })),
      },
    ];
  } finally {
    if (connection) {
      await connection.close().catch(() => {});
    }
  }
}

export async function executeOracleQuery(
  conn: ConnectionConfig,
  password: string,
  sql: string,
  maxRows = 500,
): Promise<SQLExecuteInfo> {
  const start = performance.now();
  const connectString = buildConnectString(conn);
  const statements = sql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  if (statements.length === 0) {
    return { statusMessage: 'No SQL statements to execute', duration: 0, results: [] };
  }

  let connection: oracledb.Connection | null = null;
  try {
    connection = await oracledb.getConnection({
      user: conn.user,
      password,
      connectString,
      connectTimeout: 8,
    });

    const results: SQLExecuteInfo['results'] = [];
    for (let idx = 0; idx < statements.length; idx++) {
      const stmt = statements[idx];
      const execRes = await connection.execute<unknown[]>(stmt, [], {
        outFormat: oracledb.OUT_FORMAT_ARRAY,
        maxRows,
        autoCommit: true,
      });

      if (execRes.metaData && execRes.metaData.length > 0) {
        const columns: SQLResultColumn[] = execRes.metaData.map((m, pos) => ({
          position: pos,
          name: m.name,
          label: m.name,
          dataKind: mapOracleType(m.dbTypeName),
          typeName: m.dbTypeName || 'VARCHAR2',
          required: !m.nullable,
          readOnly: true,
        }));
        const rows = (execRes.rows ?? []).map((r) =>
          r.map((val) => (val instanceof Date ? val.toISOString() : val)),
        );
        results.push({
          title: `Oracle Result ${idx + 1}`,
          sourceQuery: stmt,
          resultSet: {
            id: `ora-rs-${Date.now()}-${idx}`,
            columns,
            rows,
            singleEntity: false,
            readOnly: true,
            totalRows: rows.length,
          },
        });
      } else {
        results.push({
          title: `Oracle Update ${idx + 1}`,
          sourceQuery: stmt,
          updateRowCount: execRes.rowsAffected ?? 0,
        });
      }
    }

    const duration = Math.max(1, Math.round(performance.now() - start));
    return {
      statusMessage: `Oracle Thin executed ${results.length} statement(s) in ${duration} ms`,
      duration,
      results,
    };
  } catch (err) {
    const duration = Math.max(1, Math.round(performance.now() - start));
    const msg = err instanceof Error ? err.message : String(err);
    return {
      statusMessage: msg,
      duration,
      results: [],
      error: msg,
    };
  } finally {
    if (connection) {
      await connection.close().catch(() => {});
    }
  }
}
