import express from 'express';
import { store } from '../core/store.ts';
import { persistDevNotebook, removeDevNotebook } from '../core/devSqlite.ts';
import {
  NOTEBOOK_MAX_CELLS,
  buildGatewayPythonUnavailableError,
  buildMockPythonFallbackOutputs,
  buildNonSqlGuardError,
  createNotebookDocument,
  detectCellExecutionKind,
  detectColabUsage,
  dispatchJupyterGatewayAction,
  enforceSqlPolicy,
  executeJsonValidation,
  exportAsIpynb,
  getGatewayUrl,
  getNotebookKernelMode,
  getNotebookLimits,
  normalizeCell,
  parseIpynbPayload,
  probeJupyterGateway,
  sourceLinesToString,
  sqlResultToNotebookOutputs,
  summarizeNotebook,
} from '../services/notebooksEngine.ts';
import { pythonKernelManager } from '../services/pythonKernelManager.ts';
import { isBlockedHost, parseConnectionUri, redactUri } from '../../frontend/shared/connectionUriParser.ts';
import type {
  NotebookCellData,
  NotebookCellLanguage,
  NotebookKernelSession,
  RbacPolicy,
  SQLExecuteInfo,
  SQLQueryResult,
  UserProfile,
} from '../../frontend/shared/types.ts';

export interface NotebooksRouterDeps {
  getSessionUser: (req: express.Request) => UserProfile;
  getEffectivePolicy: (user: UserProfile) => RbacPolicy;
  runConnectionSql: (connectionId: string, sql: string, limit?: number) => Promise<SQLExecuteInfo>;
  applyDynamicColumnMasking: (results: SQLQueryResult[], canUnmaskPii: boolean) => string[];
}

export function createNotebooksRouter(deps: NotebooksRouterDeps): express.Router {
  const router = express.Router();

  // ---------------------------------------------------------------------------
  // Kernel Management (/api/notebooks/kernels) — MUST precede /:id routes
  // ---------------------------------------------------------------------------

  router.get('/kernels', async (req, res) => {
    const mode = getNotebookKernelMode();
    const user = deps.getSessionUser(req);
    const notebookId = String(req.query.notebookId || '').trim();
    const gatewayConfigured = Boolean(getGatewayUrl());
    const gatewayReachable =
      mode === 'jupyter_gateway' && gatewayConfigured ? await probeJupyterGateway() : false;
    const runtime = pythonKernelManager.getRuntimeInfo();
    const localStatus =
      mode === 'local_python' && notebookId
        ? pythonKernelManager.getKernelStatus(user.userId, notebookId)
        : null;

    const kernels = Array.from(store.notebookKernels.values());
    res.json({
      mode,
      gatewayConfigured,
      gatewayReachable,
      localPythonAvailable: runtime.available,
      pipAvailable: runtime.pipBootstrapped,
      activePythonSessions: runtime.activeSessions,
      kernelStatus: localStatus,
      limits: getNotebookLimits(),
      kernels,
    });
  });

  router.post('/kernels', async (req, res) => {
    const user = deps.getSessionUser(req);
    const { action = 'start', kernelId, notebookId, name } = req.body ?? {};
    const mode = getNotebookKernelMode();
    const now = new Date().toISOString();
    const nbKey = notebookId ? String(notebookId) : '__default__';
    const normalizedAction = String(action).toLowerCase() as
      | 'start'
      | 'connect'
      | 'interrupt'
      | 'restart'
      | 'reconnect'
      | 'shutdown';

    if (normalizedAction === 'start' || normalizedAction === 'connect' || normalizedAction === 'reconnect') {
      const kernelName = String(name || 'python3').slice(0, 64);
      let id = `kern-${user.userId}-${nbKey}`;
      let state: NotebookKernelSession['state'] = 'idle';
      let message = 'Kernel ready.';
      let pythonVersion = '';
      let pipAvailable = false;

      if (mode === 'local_python') {
        try {
          if (normalizedAction === 'reconnect') {
            const r = await pythonKernelManager.restartKernel(user.userId, nbKey);
            pythonVersion = r.pythonVersion;
            pipAvailable = r.pipAvailable;
            state = r.state;
            message = `Python ${pythonVersion} kernel reconnected.`;
          } else {
            const started = await pythonKernelManager.startKernel(user.userId, nbKey);
            pythonVersion = started.pythonVersion;
            pipAvailable = started.pipAvailable;
            state = started.state;
            message = `Python ${pythonVersion} isolated kernel connected (PID ${started.pid ?? 'n/a'}).`;
          }
        } catch (err) {
          state = 'error';
          message = err instanceof Error ? err.message : 'Failed to start local Python kernel.';
        }
      } else if (mode === 'jupyter_gateway') {
        const gwRes = await dispatchJupyterGatewayAction('start', undefined, kernelName);
        if (gwRes.ok && gwRes.kernelId) {
          id = gwRes.kernelId;
          state = gwRes.state || 'idle';
          message = gwRes.message;
        } else {
          state = 'error';
          message = gwRes.message;
        }
      } else {
        message = 'mock_sql mode active (Python execution disabled).';
      }

      const session: NotebookKernelSession = {
        id,
        name: kernelName,
        notebookId: notebookId ? String(notebookId) : undefined,
        mode,
        state,
        executionCount: 0,
        lastActivity: now,
        message,
      };
      store.notebookKernels.set(id, session);
      res.status(normalizedAction === 'start' ? 201 : 200).json({
        kernel: session,
        ok: state !== 'error',
        pythonVersion,
        pipAvailable,
        message,
      });
      return;
    }

    const target =
      (kernelId && store.notebookKernels.get(String(kernelId))) ||
      (notebookId &&
        Array.from(store.notebookKernels.values()).find((k) => k.notebookId === String(notebookId))) ||
      Array.from(store.notebookKernels.values())[0];

    if (normalizedAction === 'interrupt') {
      if (notebookId) {
        const nb = store.notebooks.get(String(notebookId));
        if (nb) {
          for (const cell of nb.cells) {
            store.notebookCancelledCells.add(`${nb.id}:${cell.id}`);
          }
        }
      }
      let message = 'Interrupt signal recorded.';
      if (mode === 'local_python') {
        const hit = pythonKernelManager.interruptKernel(user.userId, nbKey);
        message = hit ? 'SIGINT sent to Python kernel.' : 'No running Python kernel to interrupt.';
      } else if (mode === 'jupyter_gateway' && target) {
        const gw = await dispatchJupyterGatewayAction('interrupt', target.id);
        message = gw.message;
      }
      if (target) {
        target.state = 'idle';
        target.lastActivity = now;
        target.message = message;
      }
      res.json({ ok: true, action: 'interrupt', kernel: target ?? null, message });
      return;
    }

    if (normalizedAction === 'restart') {
      if (notebookId) {
        const nb = store.notebooks.get(String(notebookId));
        if (nb) {
          for (const cell of nb.cells) {
            if (cell.cell_type === 'code') {
              cell.execution_count = null;
            }
          }
          nb.updatedAt = now;
        }
      }
      let message = 'Kernel restarted and execution counters reset.';
      let pythonVersion = '';
      if (mode === 'local_python') {
        const r = await pythonKernelManager.restartKernel(user.userId, nbKey);
        pythonVersion = r.pythonVersion;
        message = `Python ${pythonVersion} kernel restarted (fresh state).`;
      } else if (mode === 'jupyter_gateway' && target) {
        const gw = await dispatchJupyterGatewayAction('restart', target.id);
        message = gw.message;
      }
      if (target) {
        target.executionCount = 0;
        target.state = 'idle';
        target.lastActivity = now;
        target.message = message;
      }
      res.json({ ok: true, action: 'restart', pythonVersion, kernel: target ?? null, message });
      return;
    }

    if (normalizedAction === 'shutdown') {
      if (mode === 'local_python') {
        await pythonKernelManager.shutdownKernel(user.userId, nbKey);
      } else if (mode === 'jupyter_gateway' && target) {
        await dispatchJupyterGatewayAction('delete', target.id);
      }
      if (target) {
        store.notebookKernels.delete(target.id);
      }
      res.json({ ok: true, action: 'shutdown', message: 'Kernel session closed.' });
      return;
    }

    res.status(400).json({ error: `Unsupported kernel action "${normalizedAction}"` });
  });

  router.delete('/kernels', async (req, res) => {
    const user = deps.getSessionUser(req);
    const id = String(req.query.kernelId || req.body?.kernelId || '').trim();
    const notebookId = String(req.query.notebookId || req.body?.notebookId || '').trim();
    const mode = getNotebookKernelMode();
    if (mode === 'local_python' && notebookId) {
      await pythonKernelManager.shutdownKernel(user.userId, notebookId);
    }
    if (id) {
      if (mode === 'jupyter_gateway') {
        await dispatchJupyterGatewayAction('delete', id);
      }
      store.notebookKernels.delete(id);
      res.json({ deleted: true, kernelId: id });
      return;
    }
    for (const kId of Array.from(store.notebookKernels.keys())) {
      if (mode === 'jupyter_gateway') {
        await dispatchJupyterGatewayAction('delete', kId);
      }
      store.notebookKernels.delete(kId);
    }
    res.json({ deleted: true });
  });

  router.delete('/kernels/:kernelId', async (req, res) => {
    const id = req.params.kernelId;
    if (getNotebookKernelMode() === 'jupyter_gateway') {
      await dispatchJupyterGatewayAction('delete', id);
    }
    store.notebookKernels.delete(id);
    res.json({ deleted: true, kernelId: id });
  });

  // ---------------------------------------------------------------------------
  // Isolated Python Package Manager (/api/notebooks/packages)
  // ---------------------------------------------------------------------------

  router.get('/packages', async (_req, res) => {
    try {
      const result = await pythonKernelManager.listPackages();
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list Python packages',
        packages: [],
        pipAvailable: false,
      });
    }
  });

  router.post('/packages/install', async (req, res) => {
    const user = deps.getSessionUser(req);
    const { spec, upgrade = true } = req.body ?? {};
    const raw = String(spec || '').trim();
    if (!raw) {
      res.status(400).json({ error: 'Package specification is required (e.g. google-genai>=1.0.0).' });
      return;
    }
    const specs = raw.split(/\s+/).filter(Boolean);
    const args = upgrade ? ['--upgrade', ...specs] : specs;
    try {
      const installRes = await pythonKernelManager.installPackages(args);
      store.recordAudit({
        actor: user.userId,
        role: user.teams[0],
        category: 'NOTEBOOK',
        action: `pip install ${specs.join(' ')}`,
        target: 'isolated-python-env',
        status: installRes.status === 'ok' ? 'SUCCESS' : 'ERROR',
        durationMs: installRes.durationMs,
      });
      res.status(installRes.status === 'ok' ? 200 : 400).json(installRes);
    } catch (err) {
      res.status(500).json({
        status: 'error',
        error: err instanceof Error ? err.message : 'Package installation failed',
        outputs: [],
      });
    }
  });

  router.post('/packages/uninstall', async (req, res) => {
    const user = deps.getSessionUser(req);
    const pkgName = String(req.body?.package || '').trim();
    if (!pkgName) {
      res.status(400).json({ error: 'Package name is required.' });
      return;
    }
    try {
      const unRes = await pythonKernelManager.uninstallPackage(pkgName);
      store.recordAudit({
        actor: user.userId,
        role: user.teams[0],
        category: 'NOTEBOOK',
        action: `pip uninstall ${pkgName}`,
        target: 'isolated-python-env',
        status: unRes.status === 'ok' ? 'SUCCESS' : 'ERROR',
      });
      res.status(unRes.status === 'ok' ? 200 : 400).json(unRes);
    } catch (err) {
      res.status(500).json({
        status: 'error',
        message: err instanceof Error ? err.message : 'Package uninstall failed',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Secure Notebook Secrets (/api/notebooks/secrets) — for google.colab.userdata
  // Values are write-only from the UI, NEVER returned in GET responses, NEVER logged.
  // ---------------------------------------------------------------------------

  router.get('/secrets', (req, res) => {
    const user = deps.getSessionUser(req);
    res.json({ secrets: pythonKernelManager.listSecrets(user.userId) });
  });

  router.put('/secrets/:key', (req, res) => {
    const user = deps.getSessionUser(req);
    const key = String(req.params.key || '').trim();
    const value = typeof req.body?.value === 'string' ? req.body.value : '';
    try {
      const saved = pythonKernelManager.setSecret(user.userId, key, value);
      store.recordAudit({
        actor: user.userId,
        role: user.teams[0],
        category: 'NOTEBOOK',
        action: `Updated notebook secret "${saved.key}"`,
        target: 'colab-userdata-vault',
        status: 'SUCCESS',
      });
      res.json({ secret: saved, secrets: pythonKernelManager.listSecrets(user.userId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid secret payload' });
    }
  });

  router.delete('/secrets/:key', (req, res) => {
    const user = deps.getSessionUser(req);
    const key = String(req.params.key || '').trim();
    const deleted = pythonKernelManager.deleteSecret(user.userId, key);
    if (deleted) {
      store.recordAudit({
        actor: user.userId,
        role: user.teams[0],
        category: 'NOTEBOOK',
        action: `Deleted notebook secret "${key}"`,
        target: 'colab-userdata-vault',
        status: 'SUCCESS',
      });
    }
    res.json({ deleted, secrets: pythonKernelManager.listSecrets(user.userId) });
  });

  // ---------------------------------------------------------------------------
  // Import (.ipynb nbformat 4.x) — MUST precede /:id routes
  // ---------------------------------------------------------------------------

  router.post('/import', (req, res) => {
    try {
      const { notebook, content, title } = req.body ?? {};
      const raw = notebook ?? content;
      if (!raw) {
        res.status(400).json({ error: 'Expected .ipynb JSON in "notebook" or "content" field.' });
        return;
      }
      const created = parseIpynbPayload(raw, title ? String(title) : undefined);
      store.notebooks.set(created.id, created);
      persistDevNotebook(created);
      store.recordAudit({
        actor: deps.getSessionUser(req).userId,
        category: 'NOTEBOOK',
        action: `Imported .ipynb notebook (${created.cells.length} cells)`,
        target: created.title,
        status: 'SUCCESS',
      });
      res.status(201).json({ notebook: created });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid .ipynb file payload',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Notebooks CRUD
  // ---------------------------------------------------------------------------

  router.get('/', (_req, res) => {
    const notebooks = Array.from(store.notebooks.values())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(summarizeNotebook);
    res.json({
      notebooks,
      kernelMode: getNotebookKernelMode(),
      limits: getNotebookLimits(),
    });
  });

  router.post('/', (req, res) => {
    try {
      const { title, connectionId, warehouseId, cells, metadata } = req.body ?? {};
      const nb = createNotebookDocument({
        title: String(title || 'Untitled Notebook'),
        connectionId: connectionId ? String(connectionId) : undefined,
        warehouseId: warehouseId ? String(warehouseId) : undefined,
        cells: Array.isArray(cells) ? cells : [],
        metadata: metadata && typeof metadata === 'object' ? metadata : undefined,
      });
      store.notebooks.set(nb.id, nb);
      persistDevNotebook(nb);
      store.recordAudit({
        actor: deps.getSessionUser(req).userId,
        category: 'NOTEBOOK',
        action: 'Created notebook',
        target: nb.title,
        status: 'SUCCESS',
      });
      res.status(201).json({ notebook: nb });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid notebook payload' });
    }
  });

  router.get('/:id', (req, res) => {
    const nb = store.notebooks.get(req.params.id);
    if (!nb) {
      res.status(404).json({ error: 'Notebook not found' });
      return;
    }
    res.json({ notebook: nb });
  });

  function updateNotebookHandler(req: express.Request, res: express.Response) {
    const nb = store.notebooks.get(String(req.params.id));
    if (!nb) {
      res.status(404).json({ error: 'Notebook not found' });
      return;
    }
    try {
      const body = req.body ?? {};
      if (typeof body.title === 'string' && body.title.trim()) {
        nb.title = body.title.trim().slice(0, 160);
      }
      if (body.connectionId !== undefined) {
        nb.connectionId = body.connectionId ? String(body.connectionId) : undefined;
        nb.metadata.forgebox = { ...(nb.metadata.forgebox ?? {}), connectionId: nb.connectionId };
      }
      if (body.warehouseId !== undefined) {
        nb.warehouseId = body.warehouseId ? String(body.warehouseId) : undefined;
        nb.metadata.forgebox = { ...(nb.metadata.forgebox ?? {}), warehouseId: nb.warehouseId };
      }
      if (Array.isArray(body.cells)) {
        if (body.cells.length > NOTEBOOK_MAX_CELLS) {
          res.status(400).json({ error: `Notebook exceeds maximum cell count (${NOTEBOOK_MAX_CELLS})` });
          return;
        }
        nb.cells = body.cells.map((c: unknown, idx: number) => normalizeCell(c, idx));
      }
      nb.updatedAt = new Date().toISOString();
      persistDevNotebook(nb);
      res.json({ notebook: nb });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update notebook' });
    }
  }

  router.put('/:id', updateNotebookHandler);
  router.patch('/:id', updateNotebookHandler);

  router.delete('/:id', (req, res) => {
    const nb = store.notebooks.get(req.params.id);
    if (!nb) {
      res.status(404).json({ error: 'Notebook not found' });
      return;
    }
    store.notebooks.delete(req.params.id);
    removeDevNotebook(req.params.id);
    store.recordAudit({
      actor: deps.getSessionUser(req).userId,
      category: 'NOTEBOOK',
      action: 'Deleted notebook',
      target: nb.title,
      status: 'SUCCESS',
    });
    res.json({ deleted: true });
  });

  router.get('/:id/export', (req, res) => {
    const nb = store.notebooks.get(req.params.id);
    if (!nb) {
      res.status(404).json({ error: 'Notebook not found' });
      return;
    }
    const safeName = nb.title.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'notebook';
    res.setHeader('Content-Type', 'application/x-ipynb+json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.ipynb"`);
    res.json(exportAsIpynb(nb));
  });

  // ---------------------------------------------------------------------------
  // Cell Execution (/api/notebooks/:id/cells/:cell_id/execute)
  // ---------------------------------------------------------------------------

  router.post('/:id/cells/:cell_id/execute', async (req, res) => {
    const nb = store.notebooks.get(req.params.id);
    if (!nb) {
      res.status(404).json({ error: 'Notebook not found' });
      return;
    }

    const cellId = req.params.cell_id;
    let cell: NotebookCellData | undefined = nb.cells.find((c) => c.id === cellId);
    if (!cell) {
      // Allow creating/executing transient cell if caller sends source + cell_id
      if (typeof req.body?.source === 'string' || Array.isArray(req.body?.source)) {
        cell = normalizeCell(
          {
            id: cellId,
            cell_type: 'code',
            source: req.body.source,
            metadata: { language: req.body.language === 'python' ? 'python' : 'sql' },
          },
          nb.cells.length,
        );
        nb.cells.push(cell);
      } else {
        res.status(404).json({ error: 'Cell not found in notebook' });
        return;
      }
    }

    const body = req.body ?? {};
    if (body.cell_type === 'code' && cell.cell_type !== 'code') {
      cell.cell_type = 'code';
      cell.outputs = Array.isArray(cell.outputs) ? cell.outputs : [];
      cell.metadata = cell.metadata && typeof cell.metadata === 'object' ? cell.metadata : {};
    }

    if (cell.cell_type !== 'code') {
      res.status(400).json({ error: 'Only code cells can be executed' });
      return;
    }

    if (body.source !== undefined) {
      cell.source = normalizeCell({ ...cell, source: body.source }, 0).source;
    }
    const validLangs = new Set<NotebookCellLanguage>(['sql', 'python', 'json', 'shell', 'magic']);
    const bodyLang = typeof body.language === 'string' ? body.language.toLowerCase() : '';
    const cellLang = typeof cell.metadata.language === 'string' ? cell.metadata.language.toLowerCase() : '';
    const declaredLanguage: NotebookCellLanguage = validLangs.has(bodyLang as NotebookCellLanguage)
      ? (bodyLang as NotebookCellLanguage)
      : validLangs.has(cellLang as NotebookCellLanguage)
        ? (cellLang as NotebookCellLanguage)
        : 'sql';
    cell.metadata.language = declaredLanguage;

    const effectiveConnectionId = String(body.connectionId || nb.connectionId || '');
    const effectiveWarehouseId = String(body.warehouseId || nb.warehouseId || 'wh-analytics-xs');
    const sourceText = sourceLinesToString(cell.source);
    const mode = getNotebookKernelMode();
    const limits = getNotebookLimits();

    // Monotonic execution counter across notebook
    const maxExec = nb.cells.reduce((m, c) => Math.max(m, c.execution_count ?? 0), 0);
    const nextExecCount = maxExec + 1;
    const cancelKey = `${nb.id}:${cell.id}`;
    store.notebookCancelledCells.delete(cancelKey);

    const started = performance.now();
    const user = deps.getSessionUser(req);
    const policy = deps.getEffectivePolicy(user);

    // Optional ad-hoc URI from body or %%sql <uri> header (stripped before SQL execution, always masked in audit)
    let inlineUri = String(body.connectionUri ?? body.connection_uri ?? '').trim();
    let effectiveSource = sourceText;
    const magicUriMatch = sourceText.match(/^\s*%{1,2}sql\s+(\S+)(?:\r?\n|$)/i);
    if (magicUriMatch && (magicUriMatch[1].includes('://') || /^jdbc:/i.test(magicUriMatch[1]))) {
      inlineUri = magicUriMatch[1];
      effectiveSource = sourceText.slice(magicUriMatch[0].length);
    }

    let validatedUriInfo: { maskedUri: string; driverId: string; engineLabel: string } | null = null;
    if (inlineUri) {
      const parsedUri = parseConnectionUri(inlineUri);
      if (!parsedUri.ok || (parsedUri.host && isBlockedHost(parsedUri.host))) {
        const errMsg = !parsedUri.ok
          ? parsedUri.error || 'Invalid connection URI'
          : `Host "${parsedUri.host}" is blocked for security reasons.`;
        const durationMs = Math.max(1, Math.round(performance.now() - started));
        const errOutputs: NotebookCellData['outputs'] = [
          {
            output_type: 'error',
            ename: 'ConnectionUriError',
            evalue: errMsg,
            traceback: [`ConnectionUriError: ${errMsg}`],
            engine: 'uri-guard',
          },
        ];
        cell.execution_count = nextExecCount;
        cell.outputs = errOutputs;
        cell.metadata.lastDurationMs = durationMs;
        cell.metadata.lastExecutedAt = new Date().toISOString();
        nb.updatedAt = cell.metadata.lastExecutedAt;
        res.json({
          notebookId: nb.id,
          cellId: cell.id,
          execution_count: nextExecCount,
          status: 'error',
          durationMs,
          kernelMode: mode,
          outputs: errOutputs,
          maskedColumns: [],
          cell,
        });
        return;
      }
      validatedUriInfo = {
        maskedUri: parsedUri.maskedUri || '',
        driverId: parsedUri.driverId || '',
        engineLabel: parsedUri.engineLabel || '',
      };
    }

    const parsed = detectCellExecutionKind(effectiveSource, declaredLanguage);

    if (!parsed.code.trim()) {
      cell.execution_count = nextExecCount;
      cell.outputs = [];
      cell.metadata.lastDurationMs = 0;
      cell.metadata.lastExecutedAt = new Date().toISOString();
      nb.updatedAt = cell.metadata.lastExecutedAt;
      res.json({
        notebookId: nb.id,
        cellId: cell.id,
        execution_count: nextExecCount,
        status: 'ok',
        durationMs: 0,
        kernelMode: mode,
        outputs: [],
        maskedColumns: [],
        cell,
      });
      return;
    }

    // Track/update notebook kernel session
    let kernel = Array.from(store.notebookKernels.values()).find((k) => k.notebookId === nb.id);
    if (!kernel) {
      kernel = {
        id: `kern-${nb.id}`,
        name: mode === 'jupyter_gateway' ? 'python3' : 'forgebox-sql',
        notebookId: nb.id,
        mode,
        state: 'busy',
        executionCount: nextExecCount - 1,
        lastActivity: new Date().toISOString(),
      };
      store.notebookKernels.set(kernel.id, kernel);
    } else {
      kernel.state = 'busy';
      kernel.lastActivity = new Date().toISOString();
    }

    try {
      let outputs = [] as NotebookCellData['outputs'];
      let status: 'ok' | 'error' | 'cancelled' = 'ok';
      let maskedColumns: string[] = [];

      if (parsed.kind === 'sql') {
        const conn =
          store.connections.get(effectiveConnectionId) ||
          (validatedUriInfo ? Array.from(store.connections.values())[0] : undefined);
        if (!conn) {
          status = 'error';
          outputs = [
            {
              output_type: 'error',
              ename: 'ConnectionRequiredError',
              evalue: 'Select a valid ForgeBox database connection before running SQL cells.',
              traceback: [
                'ConnectionRequiredError: No active database connection selected for this notebook.',
              ],
            },
          ];
        } else {
          const authCheck = enforceSqlPolicy(
            policy,
            user.teams[0] || 'viewer',
            conn.id,
            conn.name,
            parsed.code,
          );
          if (!authCheck.allowed) {
            status = 'error';
            outputs = [
              {
                output_type: 'error',
                ename: 'PermissionError',
                evalue: authCheck.reason,
                traceback: [`PermissionError: ${authCheck.reason}`],
              },
            ];
          } else {
            const wh = store.warehouses.get(effectiveWarehouseId);
            const effectiveMaxRows = Math.min(
              limits.maxRows,
              wh?.maxRows ?? limits.maxRows,
            );
            const effectiveTimeoutMs = Math.min(
              limits.timeoutMs,
              wh?.statementTimeoutMs ?? limits.timeoutMs,
            );

            let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
            const sqlExec = await Promise.race([
              deps.runConnectionSql(conn.id, parsed.code, effectiveMaxRows),
              new Promise<never>((_resolve, reject) => {
                timeoutHandle = setTimeout(() => {
                  reject(new Error(`Execution timed out after ${effectiveTimeoutMs} ms`));
                }, effectiveTimeoutMs);
              }),
            ]).finally(() => {
              if (timeoutHandle) clearTimeout(timeoutHandle);
            });

            if (store.notebookCancelledCells.has(cancelKey)) {
              store.notebookCancelledCells.delete(cancelKey);
              sqlExec.cancelled = true;
            }

            maskedColumns = deps.applyDynamicColumnMasking(sqlExec.results, policy.canUnmaskPii);
            const formatted = sqlResultToNotebookOutputs(
              sqlExec,
              nextExecCount,
              effectiveMaxRows,
              limits.maxOutputBytes,
              maskedColumns,
            );
            outputs = formatted.outputs;
            status = formatted.status;
          }
        }
      } else if (parsed.kind === 'json') {
        const jsonRes = executeJsonValidation(parsed.code, nextExecCount);
        outputs = jsonRes.outputs;
        status = jsonRes.status;
        cell.metadata.lastEngine = 'json-validator';
      } else if (
        mode === 'local_python' &&
        (parsed.kind === 'python' ||
          (parsed.kind === 'magic' && parsed.magicName === 'pip'))
      ) {
        const pyExec = await pythonKernelManager.execute(
          user.userId,
          nb.id,
          parsed.code,
          limits.timeoutMs,
        );
        outputs = pyExec.outputs;
        status = pyExec.status;
        cell.metadata.lastEngine = pyExec.pythonVersion
          ? `python-${pyExec.pythonVersion}`
          : 'local-python';
      } else if (parsed.kind === 'magic' || parsed.kind === 'shell') {
        outputs = [buildNonSqlGuardError(parsed.kind, parsed.code)];
        status = 'error';
        cell.metadata.lastEngine = parsed.kind === 'shell' ? 'shell-guard' : 'magic-guard';
      } else {
        // Python 3 cell execution when local_python is not active
        const colab = detectColabUsage(parsed.code);
        if (colab.detected && mode === 'mock_sql') {
          outputs = buildMockPythonFallbackOutputs(parsed.code);
          status = 'error';
        } else if (mode === 'mock_sql') {
          outputs = buildMockPythonFallbackOutputs(parsed.code);
          status = outputs.some((o) => o.output_type === 'error') ? 'error' : 'ok';
        } else {
          const reachable = await probeJupyterGateway();
          if (!reachable) {
            outputs = [
              buildGatewayPythonUnavailableError(
                'Jupyter Kernel Gateway is unreachable. Verify JUPYTER_GATEWAY_URL and token.',
              ),
            ];
            status = 'error';
          } else {
            outputs = [
              buildGatewayPythonUnavailableError(
                'Gateway reachable, but Python WebSocket channel execution requires the FastAPI backend (port 8000 / docker compose --profile notebooks). SQL magics (%%sql) work directly.',
              ),
            ];
            status = 'error';
          }
        }
      }

      const durationMs = Math.max(1, Math.round(performance.now() - started));
      const nowIso = new Date().toISOString();
      cell.execution_count = nextExecCount;
      cell.outputs = outputs;
      cell.metadata.lastDurationMs = durationMs;
      cell.metadata.lastExecutedAt = nowIso;
      if (!cell.metadata.lastEngine && parsed.kind === 'sql') {
        cell.metadata.lastEngine = 'sql-engine';
      }
      nb.updatedAt = nowIso;
      kernel.executionCount = nextExecCount;
      kernel.state = 'idle';
      kernel.lastActivity = nowIso;

      store.recordAudit({
        actor: user.userId,
        role: user.teams[0],
        category: 'NOTEBOOK',
        action: `Executed ${parsed.kind.toUpperCase()} cell [${nextExecCount}] in "${nb.title}"`,
        target: validatedUriInfo
          ? `URI ${redactUri(validatedUriInfo.maskedUri)}`
          : effectiveConnectionId || mode,
        maskedColumns: maskedColumns.length > 0 ? maskedColumns : undefined,
        status: status === 'error' ? 'ERROR' : 'SUCCESS',
        durationMs,
      });

      res.json({
        notebookId: nb.id,
        cellId: cell.id,
        execution_count: nextExecCount,
        status,
        durationMs,
        kernelMode: mode,
        outputs,
        maskedColumns,
        cell,
      });
    } catch (err) {
      const durationMs = Math.max(1, Math.round(performance.now() - started));
      const message = err instanceof Error ? err.message : 'Notebook cell execution failed';
      const errOutputs: NotebookCellData['outputs'] = [
        {
          output_type: 'error',
          ename: /timed out/i.test(message) ? 'TimeoutError' : 'ExecutionError',
          evalue: message,
          traceback: [message],
        },
      ];
      cell.execution_count = nextExecCount;
      cell.outputs = errOutputs;
      cell.metadata.lastDurationMs = durationMs;
      cell.metadata.lastExecutedAt = new Date().toISOString();
      kernel.state = 'idle';
      kernel.lastActivity = cell.metadata.lastExecutedAt;
      res.json({
        notebookId: nb.id,
        cellId: cell.id,
        execution_count: nextExecCount,
        status: 'error',
        durationMs,
        kernelMode: mode,
        outputs: errOutputs,
        maskedColumns: [],
        cell,
      });
    }
  });

  return router;
}
