import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConnectionUriFromFields,
  getConnectionUriSyntaxExample,
  isBlockedHost,
  parseConnectionUri,
  redactUri,
} from '../frontend/shared/connectionUriParser.ts';
import { decryptSecret, encryptSecret } from '../backend/core/secretVault.ts';

test('parses RDBMS and Cloud DWH connection URIs accurately', () => {
  const pg = parseConnectionUri('postgresql://alice:s3cr3t!@pg.internal:5433/analytics?sslmode=require');
  assert.equal(pg.ok, true);
  assert.equal(pg.driverId, 'postgresql:postgres-jdbc');
  assert.equal(pg.host, 'pg.internal');
  assert.equal(pg.port, '5433');
  assert.equal(pg.databaseName, 'analytics');
  assert.equal(pg.user, 'alice');
  assert.equal(pg.password, 's3cr3t!');
  assert.equal(pg.hasPassword, true);
  assert.equal(pg.sslMode, 'require');
  assert.equal(pg.tlsEnabled, true);
  assert.equal(pg.maskedUri.includes('s3cr3t!'), false);
  assert.equal(pg.maskedUri.includes('***'), true);

  const pgShort = parseConnectionUri('postgres://bob:pw@db.local/core');
  assert.equal(pgShort.ok, true);
  assert.equal(pgShort.driverId, 'postgresql:postgres-jdbc');
  assert.equal(pgShort.port, '5432');

  const mysql = parseConnectionUri('mysql://root:pass@mysql.internal:3306/shop?ssl-mode=REQUIRED');
  assert.equal(mysql.ok, true);
  assert.equal(mysql.driverId, 'mysql:mysql8');
  assert.equal(mysql.tlsEnabled, true);

  const mariadb = parseConnectionUri('mariadb://app:pass@maria.internal:3306/erp');
  assert.equal(mariadb.ok, true);
  assert.equal(mariadb.driverId, 'mysql:mariaDB');

  const mssql = parseConnectionUri('sqlserver://sa:pass@mssql.internal:1433/master?encrypt=true');
  assert.equal(mssql.ok, true);
  assert.equal(mssql.driverId, 'sqlserver:microsoft');
  assert.equal(mssql.tlsEnabled, true);

  const mssqlJdbc = parseConnectionUri('jdbc:sqlserver://mssql.internal:1433;databaseName=sales;user=sa;password=hidden;encrypt=true');
  assert.equal(mssqlJdbc.ok, true);
  assert.equal(mssqlJdbc.driverId, 'sqlserver:microsoft');
  assert.equal(mssqlJdbc.databaseName, 'sales');
  assert.equal(mssqlJdbc.maskedUri.includes('hidden'), false);

  const odbc = parseConnectionUri('Driver={ODBC Driver 18 for SQL Server};Server=sql.internal,1433;Database=finance;Uid=sa;Pwd=mysecret;Encrypt=yes');
  assert.equal(odbc.ok, true);
  assert.equal(odbc.driverId, 'sqlserver:microsoft');
  assert.equal(odbc.databaseName, 'finance');
  assert.equal(odbc.maskedUri.includes('mysecret'), false);

  const oracle = parseConnectionUri('oracle://system:oraPass@ora.internal:1521/ORCLPDB1');
  assert.equal(oracle.ok, true);
  assert.equal(oracle.driverId, 'oracle:oracle_thin');
  assert.equal(oracle.serviceName, 'ORCLPDB1');

  const oraJdbc = parseConnectionUri('jdbc:oracle:thin:system/oraPass@//ora.internal:1521/ORCLPDB1');
  assert.equal(oraJdbc.ok, true);
  assert.equal(oraJdbc.driverId, 'oracle:oracle_thin');
  assert.equal(oraJdbc.serviceName, 'ORCLPDB1');
  assert.equal(oraJdbc.maskedUri.includes('oraPass'), false);

  const oraEz = parseConnectionUri('hr/secret@ora.internal:1521/XEPDB1');
  assert.equal(oraEz.ok, true);
  assert.equal(oraEz.driverId, 'oracle:oracle_thin');
  assert.equal(oraEz.serviceName, 'XEPDB1');
  assert.equal(oraEz.maskedUri.includes('secret'), false);

  const sqlite = parseConnectionUri('sqlite:///data/workspace.db');
  assert.equal(sqlite.ok, true);
  assert.equal(sqlite.driverId, 'sqlite:sqlite_jdbc');

  const duckdb = parseConnectionUri('duckdb:///:memory:');
  assert.equal(duckdb.ok, true);
  assert.equal(duckdb.driverId, 'duckdb:duckdb_jdbc');

  const snowflake = parseConnectionUri('snowflake://eng:pw@acct.snowflakecomputing.com/ANALYTICS_DB?warehouse=WH_S');
  assert.equal(snowflake.ok, true);
  assert.equal(snowflake.driverId, 'snowflake:snowflake_jdbc');

  const bigquery = parseConnectionUri('bigquery://my-gcp-project/analytics_ds');
  assert.equal(bigquery.ok, true);
  assert.equal(bigquery.driverId, 'platform:bigquery');

  const redshift = parseConnectionUri('redshift://admin:pw@cluster.region.redshift.amazonaws.com:5439/dev?sslmode=require');
  assert.equal(redshift.ok, true);
  assert.equal(redshift.driverId, 'platform:redshift');

  const clickhouse = parseConnectionUri('clickhouse://default:pw@ch.internal:8123/default');
  assert.equal(clickhouse.ok, true);
  assert.equal(clickhouse.driverId, 'clickhouse:clickhouse_jdbc');

  const db2 = parseConnectionUri('db2://db2inst1:pw@db2.internal:50000/BLUDB');
  assert.equal(db2.ok, true);
  assert.equal(db2.driverId, 'ibm:db2_jdbc');

  const vertica = parseConnectionUri('vertica://dbadmin:pw@v.internal:5433/VMart');
  assert.equal(vertica.ok, true);
  assert.equal(vertica.driverId, 'platform:vertica');

  const teradata = parseConnectionUri('teradata://dbc:pw@td.internal:1025/DBC');
  assert.equal(teradata.ok, true);
  assert.equal(teradata.driverId, 'platform:teradata');
});

test('parses NoSQL, Search, KV, and Graph connection URIs accurately', () => {
  const mongo = parseConnectionUri('mongodb+srv://app:topSecret@cluster0.example.mongodb.net/orders?retryWrites=true&w=majority');
  assert.equal(mongo.ok, true);
  assert.equal(mongo.driverId, 'mongodb:mongo_jdbc');
  assert.equal(mongo.isNoSql, true);
  assert.equal(mongo.tlsEnabled, true);
  assert.equal(mongo.maskedUri.includes('topSecret'), false);

  const rediss = parseConnectionUri('rediss://default:rPass@cache.internal:6379/2');
  assert.equal(rediss.ok, true);
  assert.equal(rediss.driverId, 'nosql:redis');
  assert.equal(rediss.tlsEnabled, true);
  assert.equal(rediss.databaseName, '2');
  assert.equal(rediss.maskedUri.includes('rPass'), false);

  const valkey = parseConnectionUri('valkey://default:vPass@valkey.internal:6379/0');
  assert.equal(valkey.ok, true);
  assert.equal(valkey.driverId, 'nosql:valkey');
  assert.equal(valkey.isNoSql, true);

  const elastic = parseConnectionUri('elasticsearch://elastic:ePass@es.internal:9200/logs');
  assert.equal(elastic.ok, true);
  assert.equal(elastic.driverId, 'nosql:elasticsearch');

  const opensearch = parseConnectionUri('opensearch://admin:oPass@os.internal:9200/events');
  assert.equal(opensearch.ok, true);
  assert.equal(opensearch.driverId, 'nosql:opensearch');

  const cassandra = parseConnectionUri('cassandra://cass:cPass@node1.internal:9042/ks1');
  assert.equal(cassandra.ok, true);
  assert.equal(cassandra.driverId, 'nosql:cassandra');

  const scylla = parseConnectionUri('scylladb://scylla:sPass@scylla.internal:9042/ks2');
  assert.equal(scylla.ok, true);
  assert.equal(scylla.driverId, 'nosql:scylladb');

  const couchbase = parseConnectionUri('couchbase://admin:cbPass@cb.internal:8093/travel');
  assert.equal(couchbase.ok, true);
  assert.equal(couchbase.driverId, 'nosql:couchbase');

  const ddb = parseConnectionUri('dynamodb://dynamodb.eu-west-1.amazonaws.com/eu-west-1');
  assert.equal(ddb.ok, true);
  assert.equal(ddb.driverId, 'cloud:aws_dynamodb');

  const neo4j = parseConnectionUri('neo4j+s://neo4j:nPass@graph.internal:7687/neo4j');
  assert.equal(neo4j.ok, true);
  assert.equal(neo4j.driverId, 'nosql:neo4j');
  assert.equal(neo4j.tlsEnabled, true);
  assert.equal(neo4j.maskedUri.includes('nPass'), false);

  const bolt = parseConnectionUri('bolt://neo4j:bPass@graph.internal:7687/neo4j');
  assert.equal(bolt.ok, true);
  assert.equal(bolt.driverId, 'nosql:neo4j');

  const cosmos = parseConnectionUri('cosmosdb://acct.documents.azure.com:443/app_db');
  assert.equal(cosmos.ok, true);
  assert.equal(cosmos.driverId, 'nosql:cosmosdb');
  assert.equal(cosmos.isNoSql, true);
});

test('redacts secrets and blocks unsafe schemes, metadata hosts, dangerous options, and path traversal', () => {
  assert.equal(redactUri('postgresql://user:p@ssword@host:5432/db?token=abc123').includes('abc123'), false);
  assert.equal(redactUri('postgresql://user:supersecret@host:5432/db').includes('supersecret'), false);

  assert.equal(isBlockedHost('169.254.169.254'), true);
  assert.equal(isBlockedHost('metadata.google.internal'), true);
  assert.equal(isBlockedHost('metadata.azure.com'), true);
  assert.equal(isBlockedHost('db.company.internal'), false);

  const ssrf = parseConnectionUri('postgresql://user:pw@169.254.169.254:5432/db');
  assert.equal(ssrf.ok, false);

  const badScheme = parseConnectionUri('ftp://files.internal/db.sql');
  assert.equal(badScheme.ok, false);

  const jsScheme = parseConnectionUri('javascript:alert(1)');
  assert.equal(jsScheme.ok, false);

  const dangerousMySql = parseConnectionUri('mysql://u:p@db.internal:3306/app?allowLoadLocalInfile=true');
  assert.equal(dangerousMySql.ok, false);

  const dangerousPg = parseConnectionUri('postgresql://u:p@db.internal:5432/app?sslfactory=evil.Factory');
  assert.equal(dangerousPg.ok, false);

  const traversal = parseConnectionUri('sqlite:///../../etc/passwd');
  assert.equal(traversal.ok, false);
});

test('supports bidirectional URI generation and syntax examples without real credentials', () => {
  const built = buildConnectionUriFromFields({
    driverId: 'postgresql:postgres-jdbc',
    host: 'db.example.internal',
    port: '5432',
    databaseName: 'analytics',
    user: 'analyst',
    password: 'demo-value',
    sslMode: 'require',
    tlsEnabled: true,
  });
  const parsed = parseConnectionUri(built);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.host, 'db.example.internal');
  assert.equal(parsed.databaseName, 'analytics');
  assert.equal(parsed.user, 'analyst');

  const example = getConnectionUriSyntaxExample('postgresql:postgres-jdbc');
  assert.equal(example.includes('<password>'), true);
});

test('encrypts and decrypts secrets using AES-256-GCM vault', () => {
  const raw = 'postgresql://svc:UltraSecret#42@db.internal:5432/prod?sslmode=require';
  const encrypted = encryptSecret(raw);
  assert.equal(encrypted.startsWith('v1:'), true);
  assert.equal(encrypted.includes('UltraSecret'), false);
  assert.equal(decryptSecret(encrypted), raw);
});
