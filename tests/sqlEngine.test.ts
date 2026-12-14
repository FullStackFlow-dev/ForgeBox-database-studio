import test from 'node:test';
import assert from 'node:assert/strict';
import { executeSqlScript, generateTableDDL } from '../backend/services/sqlEngine.ts';
import { store } from '../backend/core/store.ts';

test('SQL engine executes SELECT queries against seeded PostgreSQL analytics catalog', () => {
  const tables = store.connectionTables.get('cb-pg-analytics');
  assert.ok(tables, 'Seeded PostgreSQL connection tables should exist');

  const result = executeSqlScript(
    tables,
    'public',
    'SELECT id, email, plan FROM public.users ORDER BY id ASC LIMIT 2;',
    100,
  );

  assert.equal(result.error, undefined);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].resultSet?.rows.length, 2);
});

test('DDL generator produces valid CREATE TABLE output', () => {
  const tables = store.connectionTables.get('cb-pg-analytics');
  const usersTable = tables?.get('public.users');
  assert.ok(usersTable, 'public.users table should exist');

  const ddl = generateTableDDL(usersTable);
  assert.match(ddl, /CREATE TABLE/i);
  assert.match(ddl, /email/i);
});
