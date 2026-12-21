import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { store } from '../backend/core/store.ts';
import {
  buildMockPythonFallbackOutputs,
  createNotebookDocument,
  detectCellExecutionKind,
  enforceSqlPolicy,
  exportAsIpynb,
  NOTEBOOK_MAX_BYTES,
  parseIpynbPayload,
  sqlResultToNotebookOutputs,
} from '../backend/services/notebooksEngine.ts';
import { createNotebooksRouter } from '../backend/api/notebooksRouter.ts';
import { pythonKernelManager } from '../backend/services/pythonKernelManager.ts';
import type { RbacPolicy, SQLExecuteInfo, UserProfile } from '../frontend/shared/types.ts';

test('Notebook creation starts empty with nbformat 4.5 metadata (zero pre-filled code)', () => {
  const nb = createNotebookDocument({ title: 'Blank Analysis' });
  assert.equal(nb.nbformat, 4);
  assert.equal(nb.nbformat_minor, 5);
  assert.equal(nb.title, 'Blank Analysis');
  assert.deepEqual(nb.cells, []);
});

test('nbformat 4.5 export/import roundtrip preserves cells and rejects invalid versions/sizes', () => {
  const original = createNotebookDocument({
    title: 'Quarterly Audit',
    connectionId: 'cb-pg-analytics',
    cells: [
      { id: 'c1', cell_type: 'markdown', source: ['# Audit'] },
      {
        id: 'c2',
        cell_type: 'code',
        source: ['SELECT 1 AS ok;'],
        metadata: { language: 'sql' },
        execution_count: 1,
        outputs: [
          {
            output_type: 'display_data',
            data: { 'image/png': 'invalid!!!not-base64', 'text/plain': ['ok'] },
          },
        ],
      },
    ],
  });

  const exported = exportAsIpynb(original);
  assert.equal(exported.nbformat, 4);
  const reimported = parseIpynbPayload(exported, 'Imported Audit');
  assert.equal(reimported.cells.length, 2);
  assert.equal(reimported.cells[0].cell_type, 'markdown');
  assert.equal(reimported.cells[1].metadata.language, 'sql');
  // Invalid base64 image must be stripped by sanitizer
  const disp = reimported.cells[1].outputs[0];
  assert.equal(disp.output_type, 'display_data');
  if (disp.output_type === 'display_data') {
    assert.equal(disp.data['image/png'], undefined);
  }

  assert.throws(
    () => parseIpynbPayload({ nbformat: 3, cells: [] }),
    /Unsupported nbformat version/,
  );

  // > 2 MB notebook (e.g., ~3 MB) + array-form SVG output must now succeed
  const largeNb = parseIpynbPayload({
    nbformat: 4,
    cells: [
      {
        cell_type: 'code',
        source: ['SELECT 1;'],
        outputs: [
          {
            output_type: 'display_data',
            data: {
              'image/svg+xml': ['<svg>', '<rect/>', '</svg>'],
              'text/plain': ['x'.repeat(1_500_000)],
            },
          },
          {
            output_type: 'display_data',
            data: { 'text/plain': ['y'.repeat(1_500_000)] },
          },
        ],
      },
    ],
  });
  assert.equal(largeNb.cells.length, 1);
  const firstOut = largeNb.cells[0].outputs[0];
  assert.equal(firstOut.output_type, 'display_data');
  if (firstOut.output_type === 'display_data') {
    assert.equal(firstOut.data['image/svg+xml'], '<svg><rect/></svg>');
  }

  assert.throws(
    () =>
      parseIpynbPayload({
        nbformat: 4,
        cells: [{ cell_type: 'markdown', source: ['x'.repeat(NOTEBOOK_MAX_BYTES + 1)] }],
      }),
    /exceeds|max length/i,
  );
});

test('Magic detection routes %sql and %%sql to SQL engine while keeping Python intact', () => {
  const lineSql = detectCellExecutionKind('%sql SELECT * FROM users;', 'python');
  assert.equal(lineSql.kind, 'sql');
  assert.equal(lineSql.usedMagic, true);
  assert.equal(lineSql.code, 'SELECT * FROM users;');

  const blockSql = detectCellExecutionKind('%%sql\nSELECT id FROM orders\nLIMIT 5;', 'python');
  assert.equal(blockSql.kind, 'sql');
  assert.equal(blockSql.usedMagic, true);
  assert.equal(blockSql.code, 'SELECT id FROM orders\nLIMIT 5;');

  const py = detectCellExecutionKind('print("hello")', 'python');
  assert.equal(py.kind, 'python');
  assert.equal(py.usedMagic, false);
});

test('RBAC policy denies write/DDL SQL and unpermitted connections for viewer role', () => {
  const viewerPolicy: RbacPolicy = {
    role: 'viewer',
    allowedConnections: ['cb-pg-analytics'],
    allowedSchemas: ['public'],
    canUnmaskPii: false,
    canExecuteWrite: false,
    canManageAdmin: false,
  };
  const writeDenied = enforceSqlPolicy(
    viewerPolicy,
    'viewer',
    'cb-pg-analytics',
    'PostgreSQL Analytics',
    'DELETE FROM public.users;',
  );
  assert.equal(writeDenied.allowed, false);

  const connDenied = enforceSqlPolicy(
    viewerPolicy,
    'viewer',
    'cb-oracle-hr',
    'Oracle HR',
    'SELECT 1;',
  );
  assert.equal(connDenied.allowed, false);

  const readOk = enforceSqlPolicy(
    viewerPolicy,
    'viewer',
    'cb-pg-analytics',
    'PostgreSQL Analytics',
    'SELECT id FROM public.users;',
  );
  assert.equal(readOk.allowed, true);
});

test('SQL result conversion enforces maxRows truncation and preserves PII maskedColumns', () => {
  const rows = Array.from({ length: 12 }, (_, i) => [i + 1, `u***@example.com`]);
  const execInfo: SQLExecuteInfo = {
    duration: 4,
    statusMessage: 'OK',
    results: [
      {
        title: 'Result 1',
        sourceQuery: 'SELECT id, email FROM public.users;',
        resultSet: {
          id: 'rs-1',
          columns: [
            { position: 0, name: 'id', label: 'id', dataKind: 'NUMERIC', typeName: 'INT', required: true, readOnly: true },
            { position: 1, name: 'email', label: 'email', dataKind: 'STRING', typeName: 'TEXT', required: true, readOnly: true, masked: true },
          ],
          rows,
          singleEntity: true,
          readOnly: true,
          totalRows: 12,
        },
      },
    ],
  };

  const converted = sqlResultToNotebookOutputs(execInfo, 3, 5, 256_000, ['email']);
  assert.equal(converted.status, 'ok');
  const out = converted.outputs[0];
  assert.equal(out.output_type, 'execute_result');
  if (out.output_type === 'execute_result') {
    const tbl = out.data['application/vnd.forgebox.table+json'];
    assert.ok(tbl);
    assert.equal(tbl.rows.length, 5);
    assert.equal(tbl.truncated, true);
    assert.deepEqual(tbl.maskedColumns, ['email']);
  }

  const pyFallback = buildMockPythonFallbackOutputs('print("hello")');
  assert.equal(pyFallback[0].output_type, 'error');
  if (pyFallback[0].output_type === 'error') {
    assert.equal(pyFallback[0].ename, 'PythonKernelUnavailableError');
  }
});

test('Notebooks Express router supports CRUD, SQL execution, Python mock_sql fallback, and cleanup', async () => {
  const app = express();
  app.use(express.json());
  const mockAdmin: UserProfile = {
    userId: 'test-admin',
    displayName: 'Test Admin',
    isAnonymous: false,
    teams: ['admin'],
    enabled: true,
  };
  const adminPolicy: RbacPolicy = {
    role: 'admin',
    allowedConnections: ['*'],
    allowedSchemas: ['*'],
    canUnmaskPii: true,
    canExecuteWrite: true,
    canManageAdmin: true,
  };

  app.use(
    '/api/notebooks',
    createNotebooksRouter({
      getSessionUser: () => mockAdmin,
      getEffectivePolicy: () => adminPolicy,
      runConnectionSql: async (_connId, sql) => ({
        duration: 2,
        statusMessage: 'OK',
        results: [
          {
            title: 'Result 1',
            sourceQuery: sql,
            resultSet: {
              id: 'rs-test',
              columns: [{ position: 0, name: 'ok', label: 'ok', dataKind: 'NUMERIC', typeName: 'INT', required: true, readOnly: true }],
              rows: [[1]],
              singleEntity: false,
              readOnly: true,
              totalRows: 1,
            },
          },
        ],
      }),
      applyDynamicColumnMasking: () => [],
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl =
    typeof address === 'object' && address
      ? `http://127.0.0.1:${address.port}`
      : 'http://127.0.0.1:0';

  const prevMode = process.env.NOTEBOOK_KERNEL_MODE;
  process.env.NOTEBOOK_KERNEL_MODE = 'mock_sql';
  try {
    const kernelsRes = await fetch(`${baseUrl}/api/notebooks/kernels`);
    assert.equal(kernelsRes.status, 200);
    const kernelsJson = await kernelsRes.json();
    assert.equal(kernelsJson.mode, 'mock_sql');

    const firstConnId = Array.from(store.connections.keys())[0];
    const createRes = await fetch(`${baseUrl}/api/notebooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Integration NB', connectionId: firstConnId }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).notebook;
    assert.equal(created.cells.length, 0);

    const execSqlRes = await fetch(`${baseUrl}/api/notebooks/${created.id}/cells/c-sql/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'SELECT 1 AS ok;', language: 'sql', connectionId: firstConnId }),
    });
    assert.equal(execSqlRes.status, 200);
    const execSqlJson = await execSqlRes.json();
    assert.equal(execSqlJson.status, 'ok');
    assert.equal(execSqlJson.outputs[0].output_type, 'execute_result');

    const execPyRes = await fetch(`${baseUrl}/api/notebooks/${created.id}/cells/c-py/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'print(123)', language: 'python' }),
    });
    assert.equal(execPyRes.status, 200);
    const execPyJson = await execPyRes.json();
    assert.equal(execPyJson.status, 'error');
    assert.equal(execPyJson.outputs[0].output_type, 'error');
    assert.equal(execPyJson.outputs[0].ename, 'PythonKernelUnavailableError');

    const exportRes = await fetch(`${baseUrl}/api/notebooks/${created.id}/export`);
    assert.equal(exportRes.status, 200);
    const exported = await exportRes.json();
    assert.equal(exported.nbformat, 4);

    // Regression test: markdown cell rejected without cell_type='code', promoted when switched in UI
    const mdNotebookRes = await fetch(`${baseUrl}/api/notebooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'MD Switch NB',
        connectionId: firstConnId,
        cells: [{ id: 'c-md', cell_type: 'markdown', source: ['# heading'] }],
      }),
    });
    assert.equal(mdNotebookRes.status, 201);
    const mdNb = (await mdNotebookRes.json()).notebook;

    const mdRejectRes = await fetch(`${baseUrl}/api/notebooks/${mdNb.id}/cells/c-md/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'SELECT 1;', language: 'sql', connectionId: firstConnId }),
    });
    assert.equal(mdRejectRes.status, 400);

    const mdPromotedRes = await fetch(`${baseUrl}/api/notebooks/${mdNb.id}/cells/c-md/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'SELECT 1 AS ok;',
        language: 'sql',
        cell_type: 'code',
        connectionId: firstConnId,
      }),
    });
    assert.equal(mdPromotedRes.status, 200);
    const mdPromotedJson = await mdPromotedRes.json();
    assert.equal(mdPromotedJson.status, 'ok');
    assert.equal(mdPromotedJson.cell.cell_type, 'code');

    await fetch(`${baseUrl}/api/notebooks/${mdNb.id}`, { method: 'DELETE' });

    const delRes = await fetch(`${baseUrl}/api/notebooks/${created.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  } finally {
    if (prevMode === undefined) delete process.env.NOTEBOOK_KERNEL_MODE;
    else process.env.NOTEBOOK_KERNEL_MODE = prevMode;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Python, %pip, Google Colab, shell, and JSON are NEVER sent to the SQL engine', async () => {
  // 1. Real Colab-style .ipynb without per-cell metadata.language
  const imported = parseIpynbPayload(
    {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: { kernelspec: { language: 'python', name: 'python3' } },
      cells: [
        { cell_type: 'code', source: ["%pip install -U -q 'google-genai>=3.2.0'"] },
        { cell_type: 'code', source: ['from google.colab import userdata\nimport os\nos.environ["K"]="1"'] },
        { cell_type: 'code', source: ['from google import genai\nfrom google.genai import types'] },
        { cell_type: 'code', source: ['import array\nimport asyncio\nimport contextlib'] },
      ],
    },
    'Colab Import',
  );
  assert.equal(imported.cells[0].metadata.language, 'magic');
  assert.equal(imported.cells[1].metadata.language, 'python');
  assert.equal(imported.cells[2].metadata.language, 'python');
  assert.equal(imported.cells[3].metadata.language, 'python');

  // 2. Verify SQL runner is NEVER invoked even if caller mistakenly sends language='sql'
  let sqlCalled = 0;
  const app = express();
  app.use(express.json());
  const mockAdmin: UserProfile = {
    userId: 'guard-admin',
    displayName: 'Guard Admin',
    isAnonymous: false,
    teams: ['admin'],
    enabled: true,
  };
  const adminPolicy: RbacPolicy = {
    role: 'admin',
    allowedConnections: ['*'],
    allowedSchemas: ['*'],
    canUnmaskPii: true,
    canExecuteWrite: true,
    canManageAdmin: true,
  };

  app.use(
    '/api/notebooks',
    createNotebooksRouter({
      getSessionUser: () => mockAdmin,
      getEffectivePolicy: () => adminPolicy,
      runConnectionSql: async () => {
        sqlCalled += 1;
        throw new Error('DatabaseExecutionError: MUST NOT BE CALLED');
      },
      applyDynamicColumnMasking: () => [],
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl =
    typeof address === 'object' && address
      ? `http://127.0.0.1:${address.port}`
      : 'http://127.0.0.1:0';

  const prevMode = process.env.NOTEBOOK_KERNEL_MODE;
  process.env.NOTEBOOK_KERNEL_MODE = 'mock_sql';
  try {
    const createRes = await fetch(`${baseUrl}/api/notebooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Guard NB' }),
    });
    const nb = (await createRes.json()).notebook;

    const cases = [
      { code: "%pip install -U -q 'google-genai>=3.2.0'", expectedEname: 'PackageInstallUnavailableError' },
      { code: 'from google.colab import userdata\nimport os', expectedEname: 'ColabEnvironmentUnavailableError' },
      { code: 'from google import genai\nfrom google.genai import types', expectedEname: 'PythonKernelUnavailableError' },
      { code: 'import array\nimport asyncio\nimport contextlib', expectedEname: 'PythonKernelUnavailableError' },
      { code: '!ls -la', expectedEname: 'ShellExecutionRestrictedError' },
      { code: '#@title Configure Client\nclient = genai.Client(api_key="x")', expectedEname: 'PythonKernelUnavailableError' },
    ];

    for (let i = 0; i < cases.length; i += 1) {
      const c = cases[i];
      const res = await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/guard-${i}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: c.code, language: 'sql', cell_type: 'code' }),
      });
      const json = await res.json();
      assert.equal(json.status, 'error', `Expected error for: ${c.code}`);
      assert.equal(json.outputs[0].output_type, 'error');
      assert.equal(json.outputs[0].ename, c.expectedEname);
    }

    // Comment-only Colab #@title license header must NEVER be sent to SQL engine
    const licenseRes = await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/guard-license/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: '#@title Licensed under the Apache License, Version 2.0 (the "License");\n# you may not use this file except in compliance with the License.',
        language: 'sql',
        cell_type: 'code',
      }),
    });
    const licenseJson = await licenseRes.json();
    assert.equal(licenseJson.status, 'ok');
    assert.equal(licenseJson.outputs[0].output_type, 'stream');
    assert.equal(licenseJson.outputs[0].name, 'stdout');

    // Valid JSON validates locally with status 'ok'
    const jsonOkRes = await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/guard-json-ok/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: '{"ok": true, "count": 3}', language: 'json', cell_type: 'code' }),
    });
    const jsonOk = await jsonOkRes.json();
    assert.equal(jsonOk.status, 'ok');
    assert.equal(jsonOk.outputs[0].data['application/json'].count, 3);

    // Malformed JSON returns JSONSyntaxError
    const jsonBadRes = await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/guard-json-bad/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: '{"ok": true,}', language: 'json', cell_type: 'code' }),
    });
    const jsonBad = await jsonBadRes.json();
    assert.equal(jsonBad.status, 'error');
    assert.equal(jsonBad.outputs[0].ename, 'JSONSyntaxError');

    assert.equal(sqlCalled, 0, 'SQL engine must NEVER be called for non-SQL payloads');

    await fetch(`${baseUrl}/api/notebooks/${nb.id}`, { method: 'DELETE' });
  } finally {
    if (prevMode === undefined) delete process.env.NOTEBOOK_KERNEL_MODE;
    else process.env.NOTEBOOK_KERNEL_MODE = prevMode;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Real Python 3 kernel executes tests 1-6 without mocks', async () => {
  const prevMode = process.env.NOTEBOOK_KERNEL_MODE;
  delete process.env.NOTEBOOK_KERNEL_MODE;
  let sqlCalled = 0;

  const app = express();
  app.use(express.json());
  const mockUser: UserProfile = {
    userId: 'real-py-user',
    displayName: 'Real Py User',
    isAnonymous: false,
    teams: ['admin'],
    enabled: true,
  };
  const adminPolicy: RbacPolicy = {
    role: 'admin',
    allowedConnections: ['*'],
    allowedSchemas: ['*'],
    canUnmaskPii: true,
    canExecuteWrite: true,
    canManageAdmin: true,
  };

  app.use(
    '/api/notebooks',
    createNotebooksRouter({
      getSessionUser: () => mockUser,
      getEffectivePolicy: () => adminPolicy,
      runConnectionSql: async () => {
        sqlCalled += 1;
        throw new Error('SQL engine must NOT be called for Python cells');
      },
      applyDynamicColumnMasking: () => [],
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl =
    typeof address === 'object' && address
      ? `http://127.0.0.1:${address.port}`
      : 'http://127.0.0.1:0';

  const getStdout = (outputs: Array<{ output_type: string; name?: string; text?: string[] }>) =>
    outputs
      .filter((o) => o.output_type === 'stream' && o.name === 'stdout')
      .map((o) => (Array.isArray(o.text) ? o.text.join('') : String(o.text || '')))
      .join('');

  try {
    // Verify default kernel mode is now local_python
    const statusRes = await fetch(`${baseUrl}/api/notebooks/kernels`);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.mode, 'local_python');
    assert.equal(statusJson.localPythonAvailable, true);

    const createRes = await fetch(`${baseUrl}/api/notebooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Real Python Integration' }),
    });
    assert.equal(createRes.status, 201);
    const nb = (await createRes.json()).notebook;

    // Test 1: print("ForgeBox Python OK")
    const t1 = await (
      await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/t1/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'print("ForgeBox Python OK")', language: 'python', cell_type: 'code' }),
      })
    ).json();
    assert.equal(t1.status, 'ok');
    assert.match(getStdout(t1.outputs), /ForgeBox Python OK/);
    assert.match(String(t1.cell.metadata.lastEngine || ''), /^python-3\./);

    // Test 2: stdlib imports
    const t2 = await (
      await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/t2/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'import array\nimport asyncio\nimport contextlib\nprint("Imports Python OK")',
          language: 'python',
          cell_type: 'code',
        }),
      })
    ).json();
    assert.equal(t2.status, 'ok');
    assert.match(getStdout(t2.outputs), /Imports Python OK/);

    // Test 3: real %pip execution in isolated env (must NEVER return guard error)
    const t3 = await (
      await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/t3/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: '%pip install -U -q "google-genai>=3.2.0"',
          language: 'magic',
          cell_type: 'code',
        }),
      })
    ).json();
    if (t3.status === 'error') {
      const ename = t3.outputs[0]?.ename || '';
      assert.notEqual(ename, 'PackageInstallUnavailableError');
      assert.notEqual(ename, 'DatabaseExecutionError');
      // Log honest real PyPI result (e.g. version mismatch if >=3.2.0 is not published)
      console.log('TEST3_REAL_PIP_ERROR:', ename, t3.outputs[0]?.evalue);
    } else {
      console.log('TEST3_REAL_PIP_OK');
    }

    // Test 4: Verify google.genai import matches real install state (never simulated)
    const t4 = await (
      await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/t4/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'from google import genai\nfrom google.genai import types\nprint("Google GenAI OK")',
          language: 'python',
          cell_type: 'code',
        }),
      })
    ).json();
    if (t3.status === 'ok') {
      assert.equal(t4.status, 'ok');
      assert.match(getStdout(t4.outputs), /Google GenAI OK/);
    } else {
      console.log('TEST4_BEFORE_COMPAT_INSTALL:', t4.outputs[0]?.ename);
    }

    // Test 5: Colab compatibility — write-only secret, redaction, and ColabAPIUnavailableError
    const secretVal = 'fb_secret_test_value_987654';
    const saveSec = await (
      await fetch(`${baseUrl}/api/notebooks/secrets/DEMO_COLAB_KEY`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: secretVal }),
      })
    ).json();
    assert.equal(saveSec.secret.key, 'DEMO_COLAB_KEY');
    assert.equal(JSON.stringify(saveSec).includes(secretVal), false, 'Raw secret must never be returned');

    const getSec = await (await fetch(`${baseUrl}/api/notebooks/secrets`)).json();
    assert.equal(JSON.stringify(getSec).includes(secretVal), false, 'GET /secrets must never expose raw value');

    const t5Secret = await (
      await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/t5-secret/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'from google.colab import userdata\nv = userdata.get("DEMO_COLAB_KEY")\nprint("len:", len(v), "val:", v)',
          language: 'python',
          cell_type: 'code',
        }),
      })
    ).json();
    assert.equal(t5Secret.status, 'ok');
    const secOut = getStdout(t5Secret.outputs);
    assert.match(secOut, new RegExp(`len: ${secretVal.length}`));
    assert.equal(secOut.includes(secretVal), false, 'Secret value must be redacted from stdout');

    const t5Drive = await (
      await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/t5-drive/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'from google.colab import drive\ndrive.mount("/content/drive")',
          language: 'python',
          cell_type: 'code',
        }),
      })
    ).json();
    assert.equal(t5Drive.status, 'error');
    assert.equal(t5Drive.outputs[0]?.ename, 'ColabAPIUnavailableError');

    await fetch(`${baseUrl}/api/notebooks/secrets/DEMO_COLAB_KEY`, { method: 'DELETE' });

    // Test 6: Session state persistence + reset on kernel restart
    const t6a = await (
      await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/t6a/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'forgebox_counter = 41', language: 'python', cell_type: 'code' }),
      })
    ).json();
    assert.equal(t6a.status, 'ok');

    const t6b = await (
      await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/t6b/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'print(forgebox_counter + 1)', language: 'python', cell_type: 'code' }),
      })
    ).json();
    assert.equal(t6b.status, 'ok');
    assert.match(getStdout(t6b.outputs), /\b42\b/);

    const restartRes = await (
      await fetch(`${baseUrl}/api/notebooks/kernels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restart', notebookId: nb.id }),
      })
    ).json();
    assert.equal(restartRes.ok, true);

    const t6c = await (
      await fetch(`${baseUrl}/api/notebooks/${nb.id}/cells/t6c/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'print(forgebox_counter)', language: 'python', cell_type: 'code' }),
      })
    ).json();
    assert.equal(t6c.status, 'error');
    assert.equal(t6c.outputs[0]?.ename, 'NameError');

    // SQL engine must NEVER have been invoked for any Python/Colab/magic cell
    assert.equal(sqlCalled, 0);

    await fetch(`${baseUrl}/api/notebooks/${nb.id}`, { method: 'DELETE' });
  } finally {
    await pythonKernelManager.shutdownAll();
    if (prevMode === undefined) delete process.env.NOTEBOOK_KERNEL_MODE;
    else process.env.NOTEBOOK_KERNEL_MODE = prevMode;
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
