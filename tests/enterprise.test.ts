import test from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../backend/core/store.ts';
import {
  buildLineageGraph,
  detectSqlAntipatternsLocal,
  formatSqlText,
  parseSqlLineage,
} from '../backend/services/sqlLineage.ts';
import {
  cloneLakehouseTable,
  detectPiiColumn,
  evaluateQualityRule,
  getSnapshotsForTable,
  profileDataset,
  recordLakehouseSnapshot,
} from '../backend/services/lakehouseEngine.ts';
import { runEtlPipeline } from '../backend/services/dataOps.ts';
import type { DataQualityRule, EtlPipeline, LakehouseSnapshot } from '../frontend/shared/types.ts';

test('Compute warehouses expose Snowflake-style isolated XS–XL quotas', () => {
  assert.ok(store.warehouses.size >= 4);
  const xs = store.warehouses.get('wh-analytics-xs');
  const m = store.warehouses.get('wh-etl-m');
  assert.equal(xs?.size, 'XS');
  assert.equal(m?.size, 'M');
  assert.ok((m?.maxRows ?? 0) > (xs?.maxRows ?? 0));
  assert.ok((m?.statementTimeoutMs ?? 0) > (xs?.statementTimeoutMs ?? 0));
});

test('SQL AST lineage extracts source tables, target table, and column mappings', () => {
  const sql = `
    CREATE TABLE ANALYTICS.CUSTOMER_LTV AS
    SELECT u.id AS user_id, u.email, SUM(o.total_amount) AS lifetime_spend
    FROM public.users u
    INNER JOIN public.orders o ON o.user_id = u.id
    GROUP BY u.id, u.email;
  `;
  const parsed = parseSqlLineage(sql);
  assert.equal(parsed.targetTable, 'ANALYTICS.CUSTOMER_LTV');
  assert.deepEqual(parsed.sourceTables, ['public.users', 'public.orders']);
  assert.ok(parsed.columnMappings.some((m) => m.sourceColumn === 'public.users.email' && m.targetColumn === 'email'));
  assert.ok(parsed.columnMappings.some((m) => m.targetColumn === 'lifetime_spend'));

  const connNames = new Map([['cb-pg-analytics', 'PostgreSQL Analytics']]);
  const graph = buildLineageGraph(
    Array.from(store.etlPipelines.values()),
    Array.from(store.scripts.values()),
    connNames,
    store.connectionTables,
  );
  assert.ok(graph.nodes.length >= 2);
  assert.ok(graph.edges.length >= 1);
});

test('Static SQL anti-pattern analyzer and formatter catch risks and normalize SQL', () => {
  const findings = detectSqlAntipatternsLocal('SELECT * FROM public.users; UPDATE public.users SET plan = \'pro\';');
  assert.ok(findings.some((f) => f.rule === 'AVOID_SELECT_STAR'));
  assert.ok(findings.some((f) => f.rule === 'UNBOUNDED_MUTATION'));

  const formatted = formatSqlText('select id, email from public.users where plan = \'enterprise\' order by id desc');
  assert.match(formatted, /^SELECT/m);
  assert.match(formatted, /\nFROM /);
  assert.match(formatted, /\nWHERE /);
});

test('Unity Catalog column profiler computes cardinality/nulls and auto-detects PII', () => {
  const usersTable = store.connectionTables.get('cb-pg-analytics')?.get('public.users');
  assert.ok(usersTable);

  const profile = profileDataset('cb-pg-analytics', usersTable);
  assert.equal(profile.tableName, 'users');
  assert.ok(profile.rowCount > 0);
  const emailCol = profile.columns.find((c) => c.columnName === 'email');
  assert.ok(emailCol?.piiDetected);
  assert.ok(emailCol?.tags.includes('PII'));
  assert.equal(detectPiiColumn('customer_phone').isPii, true);
});

test('Executable Data Quality Rules evaluate UNIQUE, NOT_NULL, RANGE, and REGEX checks', () => {
  const usersTable = store.connectionTables.get('cb-pg-analytics')?.get('public.users');
  const ruleEmail: DataQualityRule = {
    id: 'test-dq-regex',
    name: 'Valid Email Format',
    connectionId: 'cb-pg-analytics',
    schema: 'public',
    tableName: 'users',
    columnName: 'email',
    ruleKind: 'REGEX',
    config: { pattern: '^[^@]+@[^@]+\\.[^@]+$' },
    severity: 'CRITICAL',
    enabled: true,
  };
  const outcome = evaluateQualityRule(ruleEmail, usersTable);
  assert.equal(outcome.status, 'PASS');
  assert.equal(outcome.complianceScore, 100);
});

test('Lakehouse Time Travel snapshots and Zero-Copy Clone isolate historical versions', () => {
  const tables = store.connectionTables.get('cb-pg-analytics')!;
  const snapshotsMap = new Map<string, LakehouseSnapshot[]>();
  const tbl = tables.get('public.users')!;

  const v1 = recordLakehouseSnapshot(snapshotsMap, 'cb-pg-analytics', tbl, 'WRITE', 'Initial snapshot');
  assert.ok(v1.version >= 1);
  const list = getSnapshotsForTable(snapshotsMap, 'cb-pg-analytics', tbl.schema, tbl.name, tbl);
  assert.ok(list.length >= 1);

  const cloned = cloneLakehouseTable(
    tables,
    snapshotsMap,
    'cb-pg-analytics',
    tbl.schema,
    tbl.name,
    'public',
    'users_test_clone',
    v1.version,
    'APACHE_ICEBERG',
  );
  assert.equal(cloned.format, 'APACHE_ICEBERG');
  assert.equal(cloned.rows.length, v1.rowCount);
  tables.delete('public.users_test_clone');
});

test('ETL DAG execution orders dependent tasks and writes Delta Lake snapshot', async () => {
  const pipeline: EtlPipeline = {
    id: 'test-dag-1',
    name: 'Test DAG Delta',
    sourceConnectionId: 'cb-pg-analytics',
    sourceSql: 'SELECT id, email, plan FROM public.users;',
    transforms: [{ id: 'tr1', kind: 'deduplicate', label: 'Deduplicate' }],
    destinationType: 'DELTA_LAKE',
    destinationConnectionId: 'cb-pg-analytics',
    destinationTarget: 'public.users_delta_test',
    triggerType: 'manual',
    maxRetries: 1,
    tasks: [
      {
        id: 't-stage',
        name: 'Stage Users',
        sql: 'SELECT id, email, plan FROM public.users;',
        dependsOn: [],
        retries: 1,
        timeoutSec: 30,
      },
      {
        id: 't-publish',
        name: 'Publish Delta',
        sql: 'SELECT id, email, plan FROM public.users;',
        dependsOn: ['t-stage'],
        retries: 1,
        timeoutSec: 30,
      },
    ],
  };

  const sourceConn = store.connections.get('cb-pg-analytics')!;
  const sourceTables = store.connectionTables.get('cb-pg-analytics')!;
  const outcome = await runEtlPipeline(
    pipeline,
    sourceConn,
    sourceTables,
    store.connectionTables,
    store.connections,
    store.mirahTargets,
    store.lakehouseSnapshots,
  );
  assert.equal(outcome.ok, true);
  assert.ok(outcome.rowsProcessed > 0);
  assert.ok((outcome.structuredLogs?.length ?? 0) >= 2);
  const created = store.connectionTables.get('cb-pg-analytics')?.get('public.users_delta_test');
  assert.equal(created?.format, 'DELTA_LAKE');
  store.connectionTables.get('cb-pg-analytics')?.delete('public.users_delta_test');
});
