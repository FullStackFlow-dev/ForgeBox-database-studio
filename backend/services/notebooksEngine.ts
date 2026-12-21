import type {
  NotebookCellData,
  NotebookCellLanguage,
  NotebookDocument,
  NotebookErrorOutput,
  NotebookKernelMode,
  NotebookKernelSession,
  NotebookOutput,
  NotebookSummary,
  RbacPolicy,
  SQLExecuteInfo,
} from '../../frontend/shared/types.ts';

const NOTEBOOK_MAX_MB_ENV = Math.min(100, Math.max(2, Number(process.env.NOTEBOOK_MAX_MB || 25) || 25));
export const NOTEBOOK_MAX_BYTES = NOTEBOOK_MAX_MB_ENV * 1024 * 1024; // default 25 MB
export const NOTEBOOK_MAX_CELLS = 1_000;
export const NOTEBOOK_MAX_SOURCE_CHARS = 2_000_000;
export const NOTEBOOK_MAX_MEDIA_CHARS = 5_000_000;
export const NOTEBOOK_DEFAULT_TIMEOUT_MS = Number(process.env.NOTEBOOK_TIMEOUT_MS || 15_000);
export const NOTEBOOK_DEFAULT_MAX_ROWS = Number(process.env.NOTEBOOK_MAX_ROWS || 500);
export const NOTEBOOK_DEFAULT_MAX_OUTPUT_BYTES = Number(
  process.env.NOTEBOOK_MAX_OUTPUT_BYTES || 256_000,
);

export function getNotebookKernelMode(): NotebookKernelMode {
  const raw = String(process.env.NOTEBOOK_KERNEL_MODE || '').trim().toLowerCase();
  if (raw === 'mock_sql') return 'mock_sql';
  if (raw === 'jupyter_gateway') return 'jupyter_gateway';
  if (raw === 'local_python') return 'local_python';
  if (String(process.env.JUPYTER_GATEWAY_URL || '').trim()) return 'jupyter_gateway';
  return 'local_python';
}

export function getGatewayUrl(): string | null {
  const raw = String(process.env.JUPYTER_GATEWAY_URL || '').trim().replace(/\/$/, '');
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin + parsed.pathname.replace(/\/$/, '');
  } catch {
    return null;
  }
}

export function getNotebookLimits() {
  return {
    timeoutMs: Math.min(60_000, Math.max(1_000, NOTEBOOK_DEFAULT_TIMEOUT_MS || 15_000)),
    maxRows: Math.min(10_000, Math.max(10, NOTEBOOK_DEFAULT_MAX_ROWS || 500)),
    maxOutputBytes: Math.min(1_048_576, Math.max(8_192, NOTEBOOK_DEFAULT_MAX_OUTPUT_BYTES || 256_000)),
  };
}

export function normalizeSourceToLines(source: unknown): string[] {
  if (Array.isArray(source)) {
    const joined = source.map((s) => String(s ?? '')).join('');
    if (joined.length > NOTEBOOK_MAX_SOURCE_CHARS) {
      throw new Error(`Cell source exceeds max length (${NOTEBOOK_MAX_SOURCE_CHARS} chars)`);
    }
    return joined === '' ? [] : joined.match(/[^\n]*\n|[^\n]+$/g) || [];
  }
  const str = String(source ?? '');
  if (str.length > NOTEBOOK_MAX_SOURCE_CHARS) {
    throw new Error(`Cell source exceeds max length (${NOTEBOOK_MAX_SOURCE_CHARS} chars)`);
  }
  return str === '' ? [] : str.match(/[^\n]*\n|[^\n]+$/g) || [];
}

export function sourceLinesToString(source: string[] | string): string {
  return Array.isArray(source) ? source.join('') : String(source ?? '');
}

function sanitizeOutput(raw: unknown): NotebookOutput | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const kind = String(obj.output_type || '');
  if (kind === 'stream') {
    const name = obj.name === 'stderr' ? 'stderr' : 'stdout';
    const text = normalizeSourceToLines(obj.text ?? '');
    return { output_type: 'stream', name, text };
  }
  if (kind === 'error') {
    return {
      output_type: 'error',
      ename: String(obj.ename || 'Error').slice(0, 120),
      evalue: String(obj.evalue || '').slice(0, 2_000),
      traceback: Array.isArray(obj.traceback)
        ? obj.traceback.slice(0, 100).map((l) => String(l))
        : [],
      ...(typeof obj.line === 'number' ? { line: obj.line } : {}),
      ...(typeof obj.engine === 'string' ? { engine: obj.engine.slice(0, 64) } : {}),
      ...(typeof obj.hint === 'string' ? { hint: obj.hint.slice(0, 500) } : {}),
    };
  }
  if (kind === 'display_data' || kind === 'execute_result') {
    const dataIn = (obj.data && typeof obj.data === 'object'
      ? obj.data
      : {}) as Record<string, unknown>;
    const safeData: Record<string, unknown> = {};
    if (dataIn['text/plain'] !== undefined) {
      safeData['text/plain'] = normalizeSourceToLines(dataIn['text/plain']);
    }
    if (dataIn['text/markdown'] !== undefined) {
      safeData['text/markdown'] = normalizeSourceToLines(dataIn['text/markdown']);
    }
    if (dataIn['application/json'] !== undefined) {
      safeData['application/json'] = dataIn['application/json'];
    }
    if (typeof dataIn['image/png'] === 'string' && /^[A-Za-z0-9+/=\r\n]+$/.test(dataIn['image/png']) && dataIn['image/png'].length <= NOTEBOOK_MAX_MEDIA_CHARS) {
      safeData['image/png'] = dataIn['image/png'];
    }
    if (typeof dataIn['image/jpeg'] === 'string' && /^[A-Za-z0-9+/=\r\n]+$/.test(dataIn['image/jpeg']) && dataIn['image/jpeg'].length <= NOTEBOOK_MAX_MEDIA_CHARS) {
      safeData['image/jpeg'] = dataIn['image/jpeg'];
    }
    const rawSvg = Array.isArray(dataIn['image/svg+xml'])
      ? dataIn['image/svg+xml'].map((s) => String(s ?? '')).join('')
      : dataIn['image/svg+xml'];
    if (typeof rawSvg === 'string' && rawSvg.length <= NOTEBOOK_MAX_MEDIA_CHARS) {
      safeData['image/svg+xml'] = rawSvg;
    }
    if (
      dataIn['application/vnd.forgebox.table+json'] &&
      typeof dataIn['application/vnd.forgebox.table+json'] === 'object'
    ) {
      safeData['application/vnd.forgebox.table+json'] =
        dataIn['application/vnd.forgebox.table+json'];
    }
    return {
      output_type: kind,
      execution_count:
        typeof obj.execution_count === 'number' ? obj.execution_count : null,
      data: safeData,
      metadata:
        obj.metadata && typeof obj.metadata === 'object'
          ? (obj.metadata as Record<string, unknown>)
          : {},
    };
  }
  return null;
}

const VALID_CELL_LANGUAGES = new Set<NotebookCellLanguage>([
  'sql',
  'python',
  'json',
  'shell',
  'magic',
]);

export function isHashCommentOnly(source: string): boolean {
  const nonEmpty = source
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter((ln) => ln.length > 0);
  return nonEmpty.length > 0 && nonEmpty.every((ln) => ln.startsWith('#'));
}

export function isColabFormHeader(source: string): boolean {
  return /^[ \t]*#[ \t]*@(?:title|param|markdown)\b/im.test(source);
}

export function detectLanguageFromSource(
  source: string,
  notebookDefault: NotebookCellLanguage = 'sql',
): NotebookCellLanguage {
  const trimmed = source.trimStart();
  if (!trimmed) return notebookDefault;

  // SQL magics take top priority
  if (/^%%sql(?:[ \t]+[^\n]*)?\r?\n/i.test(trimmed) || /^%sql[ \t]+/i.test(trimmed)) {
    return 'sql';
  }
  // Shell magics / bang commands (except !pip which is handled as magic/package command)
  if (/^%%(?:bash|sh)\b/i.test(trimmed) || /^!(?!pip3?\b)\S+/i.test(trimmed)) {
    return 'shell';
  }
  // Pip / notebook magics (%pip, !pip, %load_ext, %env, %%writefile, %matplotlib, etc.)
  if (
    /^(?:%pip3?|!pip3?)\s+/im.test(trimmed) ||
    /^pip3?\s+install\b/im.test(trimmed) ||
    /^%%(?:capture|time|timeit|writefile|html|javascript|latex|markdown)\b/im.test(trimmed) ||
    /^%(?!sql\b)[a-zA-Z_][a-zA-Z0-9_]*\b/m.test(trimmed)
  ) {
    return 'magic';
  }
  // Google Colab form headers (#@title, #@param, #@markdown) and Python-only # comment cells
  if (isColabFormHeader(trimmed) || isHashCommentOnly(trimmed)) {
    return 'python';
  }
  // Strip leading # comment lines before checking Python vs SQL keywords
  const withoutHashComments = trimmed
    .split(/\r?\n/)
    .filter((ln) => !ln.trim().startsWith('#'))
    .join('\n')
    .trimStart();

  // Python syntax indicators
  if (
    /^\s*(?:from\s+[a-zA-Z_][\w.]*\s+import\b|import\s+[a-zA-Z_][\w.]*)/m.test(trimmed) ||
    /^\s*(?:async\s+)?def\s+[a-zA-Z_]\w*\s*\(/m.test(trimmed) ||
    /^\s*class\s+[a-zA-Z_]\w*(?:\s*\(|:)/m.test(trimmed) ||
    /^\s*@[a-zA-Z_][\w.]*/m.test(trimmed) ||
    /^\s*(?:try|except(?:\s+[\w., ()]+)?|finally|elif\b.*|else|for\s+.+\s+in\b.*|while\s+.+|with\s+.+\s+as\b.*)\s*:/m.test(withoutHashComments) ||
    /^\s*await\s+/m.test(withoutHashComments) ||
    /\b(?:print|display|Markdown|asyncio|os\.environ|os\.getenv|google\.colab|google\.genai|IPython|pandas|numpy|matplotlib)\b/.test(withoutHashComments) ||
    /^\s*if\s+__name__\s*==\s*['"]__main__['"]\s*:/m.test(trimmed) ||
    /^\s*[a-zA-Z_]\w*\s*=\s*(?:['"]|f['"]|r['"]|\{|\[|None\b|True\b|False\b|[a-zA-Z_][\w.]*\s*\()/m.test(withoutHashComments)
  ) {
    return 'python';
  }
  // Pure JSON document
  if ((withoutHashComments.startsWith('{') && withoutHashComments.endsWith('}')) || (withoutHashComments.startsWith('[') && withoutHashComments.endsWith(']'))) {
    try {
      JSON.parse(withoutHashComments);
      return 'json';
    } catch {
      // not valid JSON; continue
    }
  }
  // Clear SQL statement keywords
  if (
    /^(?:--[^\n]*\n|\s*\/\*[\s\S]*?\*\/\s*)*(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|SHOW|DESCRIBE|DESC|EXPLAIN|MERGE|GRANT|REVOKE|BEGIN|COMMIT|ROLLBACK|WITH\s+[a-zA-Z_]\w*\s+AS\s*\()/i.test(
      withoutHashComments,
    )
  ) {
    return 'sql';
  }
  // Leading Python-style # comment without SQL statement should never default to SQL
  if (trimmed.startsWith('#')) {
    return 'python';
  }
  return notebookDefault;
}

export function detectColabUsage(source: string): { detected: boolean; modules: string[]; line?: number } {
  const lines = source.split(/\r?\n/);
  const modules = new Set<string>();
  let firstLine: number | undefined;
  lines.forEach((ln, idx) => {
    const fromMatch = ln.match(/\bfrom\s+google\.colab(?:\.([\w.]+))?\s+import\s+([\w,\s*]+)/);
    if (fromMatch) {
      if (firstLine === undefined) firstLine = idx + 1;
      const prefix = fromMatch[1] ? `google.colab.${fromMatch[1]}` : 'google.colab';
      fromMatch[2].split(',').forEach((part) => {
        const clean = part.trim().split(/\s+as\s+/i)[0];
        if (clean) modules.add(`${prefix}.${clean}`);
      });
    }
    const impMatch = ln.match(/\bimport\s+google\.colab(?:\.([\w.]+))?/);
    if (impMatch) {
      if (firstLine === undefined) firstLine = idx + 1;
      modules.add(impMatch[1] ? `google.colab.${impMatch[1]}` : 'google.colab');
    }
  });
  return { detected: modules.size > 0, modules: Array.from(modules), line: firstLine };
}

export function extractPipPackages(source: string): { isPip: boolean; command: string; packages: string[]; line?: number } {
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i].trim();
    const match = ln.match(/^(?:%|!)?pip3?\s+install\s+(.+)$/i);
    if (match) {
      const args = match[1].match(/'[^']*'|"[^"]*"|\S+/g) || [];
      const packages = args.filter((a) => !a.startsWith('-')).map((a) => a.replace(/^['"]|['"]$/g, ''));
      return { isPip: true, command: ln, packages, line: i + 1 };
    }
  }
  return { isPip: false, command: '', packages: [] };
}

export function normalizeCell(
  raw: unknown,
  index: number,
  notebookDefaultLanguage: NotebookCellLanguage = 'sql',
): NotebookCellData {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const cellType = obj.cell_type === 'markdown' ? 'markdown' : 'code';
  const meta =
    obj.metadata && typeof obj.metadata === 'object'
      ? ({ ...(obj.metadata as Record<string, unknown>) } as NotebookCellData['metadata'])
      : {};
  const srcText = sourceLinesToString(
    Array.isArray(obj.source) ? obj.source.map(String) : String(obj.source ?? ''),
  );

  if (cellType === 'code') {
    const explicitLang = typeof meta.language === 'string' ? meta.language.toLowerCase() : '';
    if (VALID_CELL_LANGUAGES.has(explicitLang as NotebookCellLanguage)) {
      meta.language = explicitLang as NotebookCellLanguage;
    } else {
      meta.language = detectLanguageFromSource(srcText, notebookDefaultLanguage);
    }
  }

  const rawOutputs = Array.isArray(obj.outputs) ? obj.outputs : [];
  const outputs = rawOutputs
    .slice(0, 100)
    .map(sanitizeOutput)
    .filter((o): o is NotebookOutput => o !== null);

  return {
    id: String(obj.id || `cell-${Date.now()}-${index}`).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64),
    cell_type: cellType,
    source: normalizeSourceToLines(obj.source ?? ''),
    execution_count:
      cellType === 'code' && typeof obj.execution_count === 'number'
        ? obj.execution_count
        : null,
    outputs: cellType === 'code' ? outputs : [],
    metadata: meta,
  };
}

export function createNotebookDocument(params: {
  id?: string;
  title: string;
  connectionId?: string;
  warehouseId?: string;
  cells?: unknown[];
  metadata?: Record<string, unknown>;
}): NotebookDocument {
  const now = new Date().toISOString();
  const title = String(params.title || 'Untitled Notebook').trim().slice(0, 160) || 'Untitled Notebook';
  const rawCells = Array.isArray(params.cells) ? params.cells : [];
  if (rawCells.length > NOTEBOOK_MAX_CELLS) {
    throw new Error(`Notebook exceeds maximum cell count (${NOTEBOOK_MAX_CELLS})`);
  }

  const mode = getNotebookKernelMode();
  const inputMeta = (params.metadata && typeof params.metadata === 'object'
    ? params.metadata
    : {}) as Record<string, unknown>;

  const ks = inputMeta.kernelspec as Record<string, unknown> | undefined;
  const li = inputMeta.language_info as Record<string, unknown> | undefined;
  const rawNbLang = String(ks?.language || li?.name || '').toLowerCase();
  const notebookDefaultLang: NotebookCellLanguage = rawNbLang.includes('python') ? 'python' : 'sql';

  return {
    id: String(params.id || `nb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 64),
    title,
    connectionId: params.connectionId ? String(params.connectionId) : undefined,
    warehouseId: params.warehouseId ? String(params.warehouseId) : undefined,
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: (inputMeta.kernelspec as NotebookDocument['metadata']['kernelspec']) || {
        name: 'forgebox-sql-python',
        display_name: mode === 'jupyter_gateway' ? 'Python 3 + SQL (Jupyter Gateway)' : 'SQL + Python (mock_sql)',
        language: 'python',
      },
      language_info: (inputMeta.language_info as NotebookDocument['metadata']['language_info']) || {
        name: 'python',
        version: '3.12',
      },
      forgebox: {
        ...(inputMeta.forgebox && typeof inputMeta.forgebox === 'object'
          ? (inputMeta.forgebox as Record<string, unknown>)
          : {}),
        connectionId: params.connectionId,
        warehouseId: params.warehouseId,
        kernelMode: mode,
      },
    },
    cells: rawCells.map((c, idx) => normalizeCell(c, idx, notebookDefaultLang)),
    createdAt: now,
    updatedAt: now,
  };
}

export function summarizeNotebook(nb: NotebookDocument): NotebookSummary {
  return {
    id: nb.id,
    title: nb.title,
    connectionId: nb.connectionId,
    warehouseId: nb.warehouseId,
    cellCount: nb.cells.length,
    kernelName: nb.metadata?.kernelspec?.display_name || 'ForgeBox Kernel',
    createdAt: nb.createdAt,
    updatedAt: nb.updatedAt,
  };
}

export function parseIpynbPayload(rawPayload: unknown, fallbackTitle?: string): NotebookDocument {
  const obj =
    typeof rawPayload === 'string'
      ? (JSON.parse(rawPayload) as Record<string, unknown>)
      : (rawPayload as Record<string, unknown>);

  if (!obj || typeof obj !== 'object') {
    throw new Error('Invalid .ipynb payload: expected JSON object');
  }
  const serializedSize = JSON.stringify(obj).length;
  if (serializedSize > NOTEBOOK_MAX_BYTES) {
    throw new Error(
      `Notebook file exceeds ${Math.round(NOTEBOOK_MAX_BYTES / (1024 * 1024))} MB limit`,
    );
  }
  if (obj.nbformat !== undefined && Number(obj.nbformat) !== 4) {
    throw new Error(`Unsupported nbformat version (${String(obj.nbformat)}). Expected nbformat 4.x.`);
  }
  if (!Array.isArray(obj.cells)) {
    throw new Error('Invalid .ipynb payload: "cells" must be an array');
  }

  const meta = (obj.metadata && typeof obj.metadata === 'object'
    ? obj.metadata
    : {}) as Record<string, unknown>;
  const fbMeta = (meta.forgebox && typeof meta.forgebox === 'object'
    ? meta.forgebox
    : {}) as Record<string, unknown>;

  const title =
    String(fallbackTitle || fbMeta.title || obj.title || 'Imported Notebook')
      .replace(/\.ipynb$/i, '')
      .trim() || 'Imported Notebook';

  return createNotebookDocument({
    title,
    connectionId: typeof fbMeta.connectionId === 'string' ? fbMeta.connectionId : undefined,
    warehouseId: typeof fbMeta.warehouseId === 'string' ? fbMeta.warehouseId : undefined,
    metadata: meta,
    cells: obj.cells,
  });
}

export function exportAsIpynb(nb: NotebookDocument) {
  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      ...nb.metadata,
      forgebox: {
        ...(nb.metadata.forgebox ?? {}),
        id: nb.id,
        title: nb.title,
        connectionId: nb.connectionId,
        warehouseId: nb.warehouseId,
      },
    },
    cells: nb.cells.map((c) => ({
      id: c.id,
      cell_type: c.cell_type,
      source: c.source,
      metadata: c.metadata,
      ...(c.cell_type === 'code'
        ? {
            execution_count: c.execution_count,
            outputs: c.outputs,
          }
        : {}),
    })),
  };
}

export interface ParsedMagic {
  kind: 'sql' | 'python' | 'json' | 'shell' | 'magic';
  code: string;
  usedMagic: boolean;
  magicName?: string;
}

export function detectCellExecutionKind(
  source: string,
  declaredLanguage: NotebookCellLanguage = 'sql',
): ParsedMagic {
  const trimmed = source.trimStart();
  const blockSql = trimmed.match(/^%%sql(?:[ \t]+[^\n]*)?\r?\n([\s\S]*)$/i);
  if (blockSql) {
    return { kind: 'sql', code: blockSql[1].trim(), usedMagic: true, magicName: '%%sql' };
  }
  const lineSql = trimmed.match(/^%sql[ \t]+([\s\S]+)$/i);
  if (lineSql) {
    return { kind: 'sql', code: lineSql[1].trim(), usedMagic: true, magicName: '%sql' };
  }

  // Pip / notebook magics must never fall through to SQL
  const pip = extractPipPackages(trimmed);
  if (pip.isPip) {
    return { kind: 'magic', code: trimmed, usedMagic: true, magicName: 'pip' };
  }
  const blockMagic = trimmed.match(/^(%%[a-zA-Z_][a-zA-Z0-9_]*)\b/);
  if (blockMagic) {
    const mName = blockMagic[1].toLowerCase();
    if (mName === '%%bash' || mName === '%%sh') {
      return { kind: 'shell', code: trimmed, usedMagic: true, magicName: mName };
    }
    return { kind: 'magic', code: trimmed, usedMagic: true, magicName: mName };
  }
  const lineMagic = trimmed.match(/^(%[a-zA-Z_][a-zA-Z0-9_]*)\b/);
  if (lineMagic) {
    return { kind: 'magic', code: trimmed, usedMagic: true, magicName: lineMagic[1].toLowerCase() };
  }
  if (/^!\S+/.test(trimmed)) {
    return { kind: 'shell', code: trimmed, usedMagic: true, magicName: '!' };
  }

  if (declaredLanguage === 'json' || declaredLanguage === 'shell' || declaredLanguage === 'magic') {
    return { kind: declaredLanguage, code: source, usedMagic: false };
  }

  // Safety net: never send obvious Python imports/definitions to the SQL engine even if selector was left on SQL
  const detected = detectLanguageFromSource(trimmed, declaredLanguage);
  if (declaredLanguage === 'sql' && (detected === 'python' || detected === 'magic' || detected === 'shell')) {
    return { kind: detected, code: source, usedMagic: false };
  }

  return {
    kind: declaredLanguage === 'python' ? 'python' : 'sql',
    code: source,
    usedMagic: false,
  };
}

export function isWriteOrDdlSql(sql: string): boolean {
  return /\b(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|TRUNCATE|MERGE)\b/i.test(sql);
}

export function enforceSqlPolicy(
  policy: RbacPolicy,
  roleName: string,
  connectionId: string,
  connectionName: string,
  sql: string,
): { allowed: true } | { allowed: false; reason: string } {
  if (
    !policy.allowedConnections.includes('*') &&
    !policy.allowedConnections.includes(connectionId)
  ) {
    return {
      allowed: false,
      reason: `RBAC denied: role "${roleName}" cannot access connection "${connectionName}"`,
    };
  }
  if (!policy.canExecuteWrite && isWriteOrDdlSql(sql)) {
    return {
      allowed: false,
      reason: `RBAC denied: role "${roleName}" is read-only and cannot execute write/DDL SQL`,
    };
  }
  return { allowed: true };
}

export function sqlResultToNotebookOutputs(
  execInfo: SQLExecuteInfo,
  executionCount: number,
  maxRows: number,
  maxOutputBytes: number,
  maskedColumns: string[] = [],
): { outputs: NotebookOutput[]; status: 'ok' | 'error' | 'cancelled' } {
  if (execInfo.cancelled) {
    return {
      status: 'cancelled',
      outputs: [
        {
          output_type: 'error',
          ename: 'KeyboardInterrupt',
          evalue: 'Execution interrupted by user.',
          traceback: ['KeyboardInterrupt: SQL cell execution cancelled.'],
        },
      ],
    };
  }

  if (execInfo.error) {
    return {
      status: 'error',
      outputs: [
        {
          output_type: 'error',
          ename: 'DatabaseExecutionError',
          evalue: execInfo.error,
          traceback: [
            `DatabaseExecutionError: ${execInfo.error}`,
            `Duration: ${execInfo.duration} ms`,
          ],
        },
      ],
    };
  }

  const outputs: NotebookOutput[] = [];
  let accumulatedBytes = 0;

  for (const res of execInfo.results) {
    if (res.resultSet) {
      const truncated = res.resultSet.rows.length > maxRows;
      const slicedRows = truncated ? res.resultSet.rows.slice(0, maxRows) : res.resultSet.rows;
      const tablePayload = {
        columns: res.resultSet.columns,
        rows: slicedRows,
        totalRows: res.resultSet.totalRows,
        truncated: truncated || res.resultSet.totalRows > slicedRows.length,
        maskedColumns: maskedColumns.length > 0 ? maskedColumns : undefined,
        statement: res.sourceQuery,
      };
      const approxBytes = JSON.stringify(tablePayload).length;
      if (accumulatedBytes + approxBytes > maxOutputBytes && slicedRows.length > 25) {
        tablePayload.rows = slicedRows.slice(0, 25);
        tablePayload.truncated = true;
      }
      accumulatedBytes += Math.min(approxBytes, maxOutputBytes);

      const previewText = `${res.resultSet.totalRows} row(s) x ${res.resultSet.columns.length} column(s) (${execInfo.duration} ms)`;
      outputs.push({
        output_type: 'execute_result',
        execution_count: executionCount,
        data: {
          'text/plain': [`${previewText}\n`],
          'application/vnd.forgebox.table+json': tablePayload,
        },
        metadata: { truncated: tablePayload.truncated },
      });
    } else if (typeof res.updateRowCount === 'number') {
      outputs.push({
        output_type: 'stream',
        name: 'stdout',
        text: [`Statement executed successfully. Affected rows: ${res.updateRowCount} (${execInfo.duration} ms)\n`],
      });
    }
  }

  if (maskedColumns.length > 0) {
    outputs.push({
      output_type: 'stream',
      name: 'stderr',
      text: [`[RBAC PII Masking] Masked column(s): ${maskedColumns.join(', ')}\n`],
    });
  }

  if (outputs.length === 0) {
    outputs.push({
      output_type: 'stream',
      name: 'stdout',
      text: [`Query completed in ${execInfo.duration} ms.\n`],
    });
  }

  return { outputs, status: 'ok' };
}

export function buildMockPythonFallbackOutputs(code: string): NotebookOutput[] {
  if (isHashCommentOnly(code)) {
    const titleMatch = code.match(/^[ \t]*#[ \t]*@title[ \t]*(.*)$/im);
    const label = titleMatch?.[1]?.trim() || 'Python / Colab comment block';
    return [
      {
        output_type: 'stream',
        name: 'stdout',
        text: [
          `[Comment-only cell — no executable statements] ${label}\n`,
          'Nothing was sent to the SQL engine.\n',
        ],
      },
    ];
  }

  const colab = detectColabUsage(code);
  if (colab.detected) {
    return [
      {
        output_type: 'error',
        ename: 'ColabEnvironmentUnavailableError',
        evalue: `Google Colab module(s) detected (${colab.modules.join(', ')}), which are not available in ForgeBox.`,
        line: colab.line,
        engine: 'python-guard',
        hint: 'Replace google.colab.userdata with server-side environment variables (os.environ.get(...)).',
        traceback: [
          `ColabEnvironmentUnavailableError: Google Colab runtime is absent.`,
          `Line ${colab.line ?? 1}: Detected import(s): ${colab.modules.join(', ')}`,
          `No code was sent to the SQL engine and no execution was simulated.`,
        ],
      },
    ];
  }

  const firstLine = code.trim().split('\n')[0]?.slice(0, 80) || '';
  return [
    {
      output_type: 'error',
      ename: 'PythonKernelUnavailableError',
      evalue: 'No real Python kernel is attached in this environment (NOTEBOOK_KERNEL_MODE=mock_sql).',
      line: 1,
      engine: 'python-dispatcher',
      hint: 'Start an isolated Jupyter Kernel Gateway (docker compose --profile notebooks up -d), set NOTEBOOK_KERNEL_MODE=jupyter_gateway and JUPYTER_GATEWAY_URL, or use %%sql for database queries.',
      traceback: [
        'PythonKernelUnavailableError: Python code was correctly routed away from the SQL engine, but no Python runtime is configured.',
        'ForgeBox does not simulate Python execution results.',
        ...(firstLine ? [`Snippet (line 1): ${firstLine}`] : []),
      ],
    },
  ];
}

export function buildNonSqlGuardError(
  kind: 'magic' | 'shell',
  code: string,
): NotebookErrorOutput {
  if (kind === 'magic') {
    const pip = extractPipPackages(code);
    if (pip.isPip) {
      return {
        output_type: 'error',
        ename: 'PackageInstallUnavailableError',
        evalue: `pip command detected (${pip.packages.join(', ') || pip.command}) — package installation requires an authorized Python kernel environment.`,
        line: pip.line,
        engine: 'notebook-magic-guard',
        hint: 'Enable NOTEBOOK_KERNEL_MODE=jupyter_gateway with an isolated Python container to install or use these dependencies.',
        traceback: [
          `PackageInstallUnavailableError: "${pip.command}" was NOT sent to the SQL engine.`,
          'Package installation is disabled when no authorized Python kernel is attached (never simulated).',
        ],
      };
    }
    const magicToken = code.trimStart().match(/^(%{1,2}[a-zA-Z_][a-zA-Z0-9_]*)/)?.[1] || '%magic';
    return {
      output_type: 'error',
      ename: 'UnsupportedNotebookMagicError',
      evalue: `Jupyter magic "${magicToken}" is not supported without a connected Jupyter kernel.`,
      line: 1,
      engine: 'notebook-magic-guard',
      hint: 'Only %sql / %%sql execute directly on ForgeBox database connections. Other magics require NOTEBOOK_KERNEL_MODE=jupyter_gateway.',
      traceback: [
        `UnsupportedNotebookMagicError: Magic "${magicToken}" was intercepted and NOT sent to SQL.`,
      ],
    };
  }

  return {
    output_type: 'error',
    ename: 'ShellExecutionRestrictedError',
    evalue: 'Host shell execution is disabled in ForgeBox Studio for security.',
    line: 1,
    engine: 'shell-guard',
    hint: 'Connect an isolated Jupyter Kernel Gateway container to run shell commands inside a sandboxed workspace.',
    traceback: [
      'ShellExecutionRestrictedError: Shell command was intercepted and NOT sent to the SQL engine.',
      'Direct host OS execution is disabled.',
    ],
  };
}

export function executeJsonValidation(source: string, executionCount: number): {
  status: 'ok' | 'error';
  outputs: NotebookOutput[];
} {
  try {
    const parsed = JSON.parse(source);
    return {
      status: 'ok',
      outputs: [
        {
          output_type: 'execute_result',
          execution_count: executionCount,
          data: {
            'application/json': parsed,
            'text/plain': [JSON.stringify(parsed, null, 2)],
          },
          metadata: { engine: 'json-validator' },
        },
      ],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON';
    const posMatch = msg.match(/position\s+(\d+)/i);
    let line = 1;
    if (posMatch) {
      const pos = Number(posMatch[1]);
      line = source.slice(0, pos).split(/\r?\n/).length;
    }
    return {
      status: 'error',
      outputs: [
        {
          output_type: 'error',
          ename: 'JSONSyntaxError',
          evalue: msg,
          line,
          engine: 'json-validator',
          hint: 'Check quotes, trailing commas, and closing brackets.',
          traceback: [`JSONSyntaxError (line ${line}): ${msg}`],
        },
      ],
    };
  }
}

export async function probeJupyterGateway(): Promise<boolean> {
  const baseUrl = getGatewayUrl();
  if (!baseUrl) return false;
  const token = String(process.env.JUPYTER_GATEWAY_TOKEN || '').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${baseUrl}/api/status`, {
      method: 'GET',
      headers: token ? { Authorization: `token ${token}` } : {},
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function dispatchJupyterGatewayAction(
  action: 'start' | 'interrupt' | 'restart' | 'delete',
  kernelId?: string,
  kernelName = 'python3',
): Promise<{ ok: boolean; kernelId?: string; state?: NotebookKernelSession['state']; message: string }> {
  const baseUrl = getGatewayUrl();
  if (!baseUrl) {
    return {
      ok: false,
      state: 'disconnected',
      message: 'JUPYTER_GATEWAY_URL is not configured on the server.',
    };
  }
  const token = String(process.env.JUPYTER_GATEWAY_TOKEN || '').trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `token ${token}` } : {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    if (action === 'start') {
      const res = await fetch(`${baseUrl}/api/kernels`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: kernelName }),
        signal: controller.signal,
      });
      if (!res.ok) {
        return { ok: false, state: 'error', message: `Gateway start failed (HTTP ${res.status})` };
      }
      const data = (await res.json()) as { id?: string; execution_state?: string };
      return {
        ok: true,
        kernelId: data.id,
        state: data.execution_state === 'busy' ? 'busy' : 'idle',
        message: 'Jupyter Kernel Gateway session started.',
      };
    }

    if (!kernelId) {
      return { ok: false, state: 'error', message: 'kernelId is required for this action.' };
    }

    const safeId = encodeURIComponent(kernelId);
    if (action === 'delete') {
      const res = await fetch(`${baseUrl}/api/kernels/${safeId}`, {
        method: 'DELETE',
        headers,
        signal: controller.signal,
      });
      return {
        ok: res.ok || res.status === 404,
        state: 'disconnected',
        message: res.ok ? 'Kernel session terminated.' : `Gateway delete returned HTTP ${res.status}`,
      };
    }

    const res = await fetch(`${baseUrl}/api/kernels/${safeId}/${action}`, {
      method: 'POST',
      headers,
      signal: controller.signal,
    });
    return {
      ok: res.ok,
      kernelId,
      state: res.ok ? 'idle' : 'error',
      message: res.ok ? `Kernel ${action} acknowledged.` : `Gateway ${action} failed (HTTP ${res.status})`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gateway unreachable';
    return { ok: false, state: 'error', message: `Jupyter Gateway unreachable: ${msg}` };
  } finally {
    clearTimeout(timer);
  }
}

export function buildGatewayPythonUnavailableError(detail: string): NotebookErrorOutput {
  return {
    output_type: 'error',
    ename: 'KernelGatewayError',
    evalue: detail,
    traceback: [
      `KernelGatewayError: ${detail}`,
      'Ensure Jupyter Kernel Gateway is running and reachable via JUPYTER_GATEWAY_URL.',
      'For WebSocket channel execution (Python 3 cells), configure FastAPI with --profile notebooks.',
    ],
  };
}
