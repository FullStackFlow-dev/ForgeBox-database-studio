import type {
  ColumnDefinition,
  ConnectionConfig,
  DataQualityReport,
  EtlDagTask,
  EtlPipeline,
  EtlRunLogEntry,
  EtlTransformStep,
  ExplainPlanNode,
  LakehouseSnapshot,
  TableData,
} from '../../frontend/shared/types.ts';
import { executeSqlScript } from './sqlEngine.ts';
import { pushDatasetToMirah, type StoredMirahTarget } from '../connectors/mirahConnector.ts';
import { recordLakehouseSnapshot } from './lakehouseEngine.ts';

export type ImportFormat = 'csv' | 'json' | 'xml' | 'excel';

function inferColumnType(values: unknown[]): {
  typeName: string;
  dataKind: ColumnDefinition['dataKind'];
} {
  const nonEmpty = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
  if (nonEmpty.length === 0) {
    return { typeName: 'VARCHAR(255)', dataKind: 'STRING' };
  }
  const allBool = nonEmpty.every((v) =>
    ['true', 'false', '0', '1'].includes(String(v).toLowerCase()),
  );
  if (allBool && nonEmpty.some((v) => ['true', 'false'].includes(String(v).toLowerCase()))) {
    return { typeName: 'BOOLEAN', dataKind: 'BOOLEAN' };
  }
  const allInt = nonEmpty.every((v) => /^-?\d+$/.test(String(v).trim()));
  if (allInt) return { typeName: 'INTEGER', dataKind: 'NUMERIC' };
  const allFloat = nonEmpty.every((v) => /^-?\d+(\.\d+)?$/.test(String(v).trim()));
  if (allFloat) return { typeName: 'DECIMAL(12,2)', dataKind: 'NUMERIC' };
  const allDate = nonEmpty.every((v) => /^\d{4}-\d{2}-\d{2}/.test(String(v).trim()));
  if (allDate) return { typeName: 'DATE', dataKind: 'DATETIME' };
  return { typeName: 'VARCHAR(255)', dataKind: 'STRING' };
}

function coerceByKind(val: unknown, kind: ColumnDefinition['dataKind']): unknown {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (s === '') return null;
  if (kind === 'NUMERIC') {
    const n = Number(s);
    return Number.isNaN(n) ? s : n;
  }
  if (kind === 'BOOLEAN') {
    return s.toLowerCase() === 'true' || s === '1';
  }
  return typeof val === 'string' ? val : s;
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export function parseImportPayload(
  format: ImportFormat,
  rawText: string,
): { headers: string[]; rawRows: Record<string, unknown>[]; inferredColumns: ColumnDefinition[] } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Import content is empty');
  }

  let headers: string[] = [];
  let rawRows: Record<string, unknown>[] = [];

  if (format === 'json') {
    const parsed = JSON.parse(trimmed);
    const arr: Record<string, unknown>[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.rows)
        ? parsed.rows
        : Array.isArray(parsed?.data)
          ? parsed.data
          : [];
    if (arr.length === 0) {
      throw new Error('JSON must be a non-empty array of objects (or { rows: [...] })');
    }
    const colSet = new Set<string>();
    arr.forEach((obj) => {
      if (obj && typeof obj === 'object') {
        Object.keys(obj).forEach((k) => colSet.add(k));
      }
    });
    headers = Array.from(colSet);
    rawRows = arr;
  } else if (format === 'xml') {
    const rowMatches = Array.from(trimmed.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi));
    const records = rowMatches.length > 0
      ? rowMatches
      : Array.from(trimmed.matchAll(/<record\b[^>]*>([\s\S]*?)<\/record>/gi));
    if (records.length === 0) {
      throw new Error('XML must contain <row>...</row> or <record>...</record> elements');
    }
    const colSet = new Set<string>();
    for (const m of records) {
      const obj: Record<string, unknown> = {};
      for (const field of m[1].matchAll(/<([a-zA-Z0-9_]+)>([\s\S]*?)<\/\1>/g)) {
        colSet.add(field[1]);
        obj[field[1]] = field[2].trim();
      }
      rawRows.push(obj);
    }
    headers = Array.from(colSet);
  } else {
    // csv or excel (tab/semicolon/comma delimited)
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      throw new Error('Tabular import requires a header row and at least one data row');
    }
    const first = lines[0];
    const delimiter =
      format === 'excel' && first.includes('\t')
        ? '\t'
        : first.includes(';') && !first.includes(',')
          ? ';'
          : ',';
    headers = parseDelimitedLine(first, delimiter).map((h, i) => h || `col_${i + 1}`);
    for (let i = 1; i < lines.length; i++) {
      const vals = parseDelimitedLine(lines[i], delimiter);
      const obj: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        obj[h] = vals[idx] ?? null;
      });
      rawRows.push(obj);
    }
  }

  const inferredColumns: ColumnDefinition[] = headers.map((h, idx) => {
    const vals = rawRows.map((r) => r[h]);
    const { typeName, dataKind } = inferColumnType(vals);
    return {
      name: h,
      typeName,
      dataKind,
      required: vals.every((v) => v !== null && v !== undefined && String(v).trim() !== ''),
      primaryKey: idx === 0 && /^(id|.*_id)$/i.test(h),
    };
  });

  const typedRows = rawRows.map((r) => {
    const out: Record<string, unknown> = {};
    for (const col of inferredColumns) {
      out[col.name] = coerceByKind(r[col.name], col.dataKind);
    }
    return out;
  });

  return { headers, rawRows: typedRows, inferredColumns };
}

export function buildExplainPlan(
  tables: Map<string, TableData>,
  defaultSchema: string,
  sql: string,
): ExplainPlanNode[] {
  const cleaned = sql.replace(/--.*$/gm, '').trim();
  const nodes: ExplainPlanNode[] = [];
  const tableMatches = Array.from(
    cleaned.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+([a-zA-Z0-9_."`]+)/gi),
  );

  let stepId = 1;
  let totalCost = 0;

  for (const m of tableMatches) {
    const ref = m[1].replace(/["`]/g, '');
    const key = ref.includes('.')
      ? ref.toLowerCase()
      : `${defaultSchema.toLowerCase()}.${ref.toLowerCase()}`;
    const tbl = tables.get(key);
    const rowCount = tbl?.rows.length ?? 100;
    const hasFilter = /\bWHERE\b/i.test(cleaned);
    const usesPk = hasFilter && tbl?.columns.some((c) => c.primaryKey && cleaned.includes(c.name));
    const cost = usesPk ? 4.2 : Math.round((rowCount * 1.4 + 12) * 10) / 10;
    totalCost += cost;
    nodes.push({
      id: `step-${stepId++}`,
      operation: usesPk ? 'Index Scan' : 'Seq Scan',
      objectName: tbl ? `${tbl.schema}.${tbl.name}` : ref,
      cost,
      estimatedRows: usesPk ? 1 : rowCount,
      width: (tbl?.columns.length ?? 4) * 16,
      detail: usesPk
        ? 'Primary key lookup predicate detected'
        : hasFilter
          ? 'Filter applied after sequential scan'
          : 'Full table scan (consider adding WHERE or LIMIT)',
    });
  }

  if (/\bJOIN\b/i.test(cleaned)) {
    totalCost += 18.5;
    nodes.push({
      id: `step-${stepId++}`,
      operation: 'Hash Join',
      objectName: 'Join Buffer',
      cost: Math.round(totalCost * 10) / 10,
      estimatedRows: Math.max(1, nodes[0]?.estimatedRows ?? 10),
      width: 96,
      detail: 'Equi-join resolved using in-memory hash table',
    });
  }

  if (/\bGROUP\s+BY\b/i.test(cleaned)) {
    totalCost += 9.4;
    nodes.push({
      id: `step-${stepId++}`,
      operation: 'HashAggregate',
      objectName: 'Grouping Keys',
      cost: Math.round(totalCost * 10) / 10,
      estimatedRows: Math.max(1, Math.ceil((nodes[0]?.estimatedRows ?? 10) / 2)),
      width: 64,
      detail: 'In-memory group aggregation pass',
    });
  }

  if (/\bORDER\s+BY\b/i.test(cleaned)) {
    totalCost += 6.2;
    nodes.push({
      id: `step-${stepId++}`,
      operation: 'Sort',
      objectName: 'Result Cursor',
      cost: Math.round(totalCost * 10) / 10,
      estimatedRows: nodes[nodes.length - 1]?.estimatedRows ?? 10,
      width: 64,
      detail: 'Quicksort in memory on ORDER BY expression',
    });
  }

  if (nodes.length === 0) {
    nodes.push({
      id: 'step-1',
      operation: 'Result',
      objectName: 'Scalar / Expression',
      cost: 0.01,
      estimatedRows: 1,
      width: 32,
      detail: 'Constant or metadata command evaluation',
    });
  }

  return nodes;
}

export function applyPrepTransforms(
  columns: ColumnDefinition[],
  rows: Record<string, unknown>[],
  transforms: EtlTransformStep[],
): {
  columns: ColumnDefinition[];
  rows: Record<string, unknown>[];
  qualityBefore: number;
  qualityAfter: number;
} {
  const scoreDataset = (cols: ColumnDefinition[], data: Record<string, unknown>[]) => {
    if (data.length === 0 || cols.length === 0) return 100;
    let nonNull = 0;
    const total = data.length * cols.length;
    const serialized = new Set<string>();
    for (const r of data) {
      serialized.add(JSON.stringify(r));
      for (const c of cols) {
        const v = r[c.name];
        if (v !== null && v !== undefined && String(v).trim() !== '') nonNull++;
      }
    }
    const completeness = nonNull / total;
    const uniqueness = serialized.size / data.length;
    return Math.round((completeness * 0.65 + uniqueness * 0.35) * 100);
  };

  const qualityBefore = scoreDataset(columns, rows);
  let outCols = [...columns];
  let outRows = rows.map((r) => ({ ...r }));

  for (const step of transforms) {
    if (step.kind === 'trim') {
      outRows = outRows.map((r) => {
        const next: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(r)) {
          next[k] = typeof v === 'string' ? v.trim() : v;
        }
        return next;
      });
    } else if (step.kind === 'deduplicate') {
      const seen = new Set<string>();
      outRows = outRows.filter((r) => {
        const key = JSON.stringify(r);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    } else if (step.kind === 'drop_nulls') {
      outRows = outRows.filter((r) =>
        outCols.every((c) => r[c.name] !== null && r[c.name] !== undefined && String(r[c.name]).trim() !== ''),
      );
    } else if (step.kind === 'uppercase_col' && step.column) {
      const col = step.column;
      outRows = outRows.map((r) => ({
        ...r,
        [col]: typeof r[col] === 'string' ? (r[col] as string).toUpperCase() : r[col],
      }));
    } else if (step.kind === 'filter_not_empty' && step.column) {
      const col = step.column;
      outRows = outRows.filter((r) => r[col] !== null && r[col] !== undefined && String(r[col]).trim() !== '');
    } else if (step.kind === 'add_timestamp') {
      if (!outCols.some((c) => c.name === 'PROCESSED_AT')) {
        outCols.push({
          name: 'PROCESSED_AT',
          typeName: 'TIMESTAMP',
          dataKind: 'DATETIME',
          required: true,
        });
      }
      const now = new Date().toISOString();
      outRows = outRows.map((r) => ({ ...r, PROCESSED_AT: now }));
    }
  }

  const qualityAfter = scoreDataset(outCols, outRows);
  return { columns: outCols, rows: outRows, qualityBefore, qualityAfter };
}

export function computeDataQualityReports(
  connectionId: string,
  tables: Map<string, TableData>,
): DataQualityReport[] {
  const reports: DataQualityReport[] = [];
  for (const tbl of tables.values()) {
    const rowCount = tbl.rows.length;
    const totalCells = Math.max(1, rowCount * tbl.columns.length);
    let filledCells = 0;
    const rowSignatures = new Set<string>();
    const pkCol = tbl.columns.find((c) => c.primaryKey);
    const pkSeen = new Set<string>();
    let duplicatePks = 0;
    let typeIssues = 0;

    for (const r of tbl.rows) {
      rowSignatures.add(JSON.stringify(r));
      if (pkCol) {
        const pkVal = String(r[pkCol.name] ?? '');
        if (pkSeen.has(pkVal)) duplicatePks++;
        pkSeen.add(pkVal);
      }
      for (const c of tbl.columns) {
        const v = r[c.name];
        if (v !== null && v !== undefined && String(v).trim() !== '') {
          filledCells++;
          if (c.dataKind === 'NUMERIC' && Number.isNaN(Number(v))) typeIssues++;
        }
      }
    }

    const completenessScore = rowCount === 0 ? 100 : Math.round((filledCells / totalCells) * 100);
    const uniquenessScore =
      rowCount === 0 ? 100 : Math.round((rowSignatures.size / rowCount) * 100);
    const consistencyScore = Math.max(0, 100 - typeIssues * 10 - duplicatePks * 15);
    const overallScore = Math.round(
      completenessScore * 0.4 + uniquenessScore * 0.3 + consistencyScore * 0.3,
    );

    const issues: string[] = [];
    if (completenessScore < 100) issues.push(`${totalCells - filledCells} nullable/empty cell(s)`);
    if (duplicatePks > 0) issues.push(`${duplicatePks} duplicate primary key(s)`);
    if (typeIssues > 0) issues.push(`${typeIssues} numeric format mismatch(es)`);
    if (issues.length === 0) issues.push('All quality checks passed');

    reports.push({
      connectionId,
      schema: tbl.schema,
      tableName: tbl.name,
      rowCount,
      completenessScore,
      uniquenessScore,
      consistencyScore,
      freshnessStatus: 'Fresh (< 1h)',
      overallScore,
      issues,
    });
  }
  return reports;
}

function orderDagTasks(tasks: EtlDagTask[]): EtlDagTask[] {
  const remaining = new Map(tasks.map((t) => [t.id, t]));
  const ordered: EtlDagTask[] = [];
  const resolved = new Set<string>();
  let guard = tasks.length * 2 + 4;

  while (remaining.size > 0 && guard-- > 0) {
    let progressed = false;
    for (const [id, task] of remaining.entries()) {
      const depsReady = (task.dependsOn || []).every((dep) => resolved.has(dep) || !remaining.has(dep));
      if (depsReady) {
        ordered.push(task);
        resolved.add(id);
        remaining.delete(id);
        progressed = true;
      }
    }
    if (!progressed) {
      // Break any cycle deterministically
      for (const task of remaining.values()) ordered.push(task);
      break;
    }
  }
  return ordered;
}

export async function runEtlPipeline(
  pipeline: EtlPipeline,
  sourceConn: ConnectionConfig,
  sourceTables: Map<string, TableData>,
  allTablesByConn: Map<string, Map<string, TableData>>,
  allConnections: Map<string, ConnectionConfig>,
  restTargets: Map<string, StoredMirahTarget>,
  snapshotsMap?: Map<string, LakehouseSnapshot[]>,
): Promise<{
  ok: boolean;
  rowsProcessed: number;
  message: string;
  structuredLogs: EtlRunLogEntry[];
  schemaEvolutionPreview: NonNullable<EtlPipeline['schemaEvolutionPreview']>;
}> {
  const logs: EtlRunLogEntry[] = [];
  const pushLog = (taskId: string, level: EtlRunLogEntry['level'], message: string) => {
    logs.push({ timestamp: new Date().toISOString(), taskId, level, message });
  };

  const dagTasks =
    pipeline.tasks && pipeline.tasks.length > 0
      ? orderDagTasks(pipeline.tasks)
      : [
          {
            id: 'extract-main',
            name: 'Extract Primary Dataset',
            sql: pipeline.sourceSql,
            dependsOn: [],
            retries: pipeline.maxRetries ?? 1,
            timeoutSec: 30,
          },
        ];

  let lastResultSet: NonNullable<ReturnType<typeof executeSqlScript>['results'][number]['resultSet']> | undefined;

  for (const task of dagTasks) {
    const taskStart = performance.now();
    task.status = 'RUNNING';
    let substitutedSql = task.sql || pipeline.sourceSql;
    if (task.params) {
      for (const [k, v] of Object.entries(task.params)) {
        substitutedSql = substitutedSql.replaceAll(`{{${k}}}`, v);
      }
    }
    const maxAttempts = Math.max(1, (task.retries ?? 0) + 1);
    let exec = executeSqlScript(sourceTables, sourceConn.defaultSchema, substitutedSql, 2000);
    let attempt = 1;
    while (exec.error && attempt < maxAttempts) {
      pushLog(task.id, 'WARN', `Attempt ${attempt} failed (${exec.error}); retrying...`);
      attempt++;
      exec = executeSqlScript(sourceTables, sourceConn.defaultSchema, substitutedSql, 2000);
    }

    task.lastDurationMs = Math.max(1, Math.round(performance.now() - taskStart));
    if (exec.error) {
      task.status = 'ERROR';
      pushLog(task.id, 'ERROR', `Task "${task.name}" failed: ${exec.error}`);
      pipeline.structuredLogs = logs;
      return {
        ok: false,
        rowsProcessed: 0,
        message: exec.error,
        structuredLogs: logs,
        schemaEvolutionPreview: [],
      };
    }

    task.status = 'SUCCESS';
    const taskRs = exec.results.find((r) => r.resultSet)?.resultSet;
    if (taskRs) lastResultSet = taskRs;
    pushLog(
      task.id,
      'INFO',
      `Task "${task.name}" succeeded in ${task.lastDurationMs} ms (${taskRs?.totalRows ?? 0} row(s))`,
    );
  }

  if (!lastResultSet) {
    pushLog('pipeline', 'ERROR', 'Source DAG returned no result set');
    pipeline.structuredLogs = logs;
    return {
      ok: false,
      rowsProcessed: 0,
      message: 'Source query returned no result set',
      structuredLogs: logs,
      schemaEvolutionPreview: [],
    };
  }

  const cols: ColumnDefinition[] = lastResultSet.columns.map((c) => ({
    name: c.name,
    typeName: c.typeName,
    dataKind: c.dataKind,
    required: c.required,
    primaryKey: c.primaryKey,
  }));
  const rowObjs: Record<string, unknown>[] = lastResultSet.rows.map((r) => {
    const obj: Record<string, unknown> = {};
    lastResultSet!.columns.forEach((c, idx) => {
      obj[c.name] = r[idx];
    });
    return obj;
  });

  const transformed = applyPrepTransforms(cols, rowObjs, pipeline.transforms);
  pushLog(
    'transform',
    'INFO',
    `Applied ${pipeline.transforms.length} transformation(s): quality ${transformed.qualityBefore}% → ${transformed.qualityAfter}%`,
  );

  let schemaEvolutionPreview: NonNullable<EtlPipeline['schemaEvolutionPreview']> = transformed.columns.map(
    (c) => ({ column: c.name, change: 'UNCHANGED', typeName: c.typeName }),
  );

  if (
    pipeline.destinationType === 'SQL_TABLE' ||
    pipeline.destinationType === 'DELTA_LAKE' ||
    pipeline.destinationType === 'APACHE_ICEBERG'
  ) {
    const destConnId = pipeline.destinationConnectionId || sourceConn.id;
    const destConn = allConnections.get(destConnId) || sourceConn;
    let destMap = allTablesByConn.get(destConn.id);
    if (!destMap) {
      destMap = new Map<string, TableData>();
      allTablesByConn.set(destConn.id, destMap);
    }
    const cleanTarget = pipeline.destinationTarget.trim() || 'ETL_OUTPUT';
    const [schemaPart, namePart] = cleanTarget.includes('.')
      ? cleanTarget.split('.', 2)
      : [destConn.defaultSchema, cleanTarget];
    const key = `${schemaPart}.${namePart}`.toLowerCase();
    const existingTable = destMap.get(key);

    if (existingTable) {
      const existingCols = new Map(existingTable.columns.map((c) => [c.name.toLowerCase(), c]));
      schemaEvolutionPreview = transformed.columns.map((c) => {
        const prev = existingCols.get(c.name.toLowerCase());
        if (!prev) return { column: c.name, change: 'ADDED', typeName: c.typeName };
        if (prev.typeName !== c.typeName) return { column: c.name, change: 'MODIFIED', typeName: c.typeName };
        return { column: c.name, change: 'UNCHANGED', typeName: c.typeName };
      });
    } else {
      schemaEvolutionPreview = transformed.columns.map((c) => ({
        column: c.name,
        change: 'ADDED',
        typeName: c.typeName,
      }));
    }

    const format =
      pipeline.destinationType === 'DELTA_LAKE'
        ? 'DELTA_LAKE'
        : pipeline.destinationType === 'APACHE_ICEBERG'
          ? 'APACHE_ICEBERG'
          : existingTable?.format ?? 'STANDARD';

    const newTable: TableData = {
      name: namePart,
      schema: schemaPart,
      type: 'TABLE',
      format,
      version: (existingTable?.version ?? 0) + 1,
      description: `Populated by ETL DAG "${pipeline.name}" (${format})`,
      columns: transformed.columns,
      rows: transformed.rows,
    };
    destMap.set(key, newTable);

    if (snapshotsMap) {
      recordLakehouseSnapshot(
        snapshotsMap,
        destConn.id,
        newTable,
        existingTable ? 'MERGE' : 'WRITE',
        `ETL DAG "${pipeline.name}" committed ${transformed.rows.length} row(s)`,
      );
    }
    pushLog(
      'load',
      'INFO',
      `Committed ${transformed.rows.length} row(s) to ${schemaPart}.${namePart} [${format} v${newTable.version}]`,
    );
    pipeline.structuredLogs = logs;
    pipeline.schemaEvolutionPreview = schemaEvolutionPreview;

    return {
      ok: true,
      rowsProcessed: transformed.rows.length,
      message: `Loaded ${transformed.rows.length} row(s) into ${schemaPart}.${namePart} (${format} v${newTable.version}, Quality ${transformed.qualityBefore}% → ${transformed.qualityAfter}%)`,
      structuredLogs: logs,
      schemaEvolutionPreview,
    };
  }

  if (pipeline.destinationType === 'REST_API') {
    const targetUrl = pipeline.destinationTarget.trim();
    const existingTarget = Array.from(restTargets.values()).find(
      (t) => t.endpointUrl === targetUrl || t.id === targetUrl,
    );
    const target: StoredMirahTarget = existingTarget || {
      id: `etl-rest-${Date.now()}`,
      name: pipeline.name,
      endpointUrl: targetUrl,
      method: 'POST',
      sourceKey: pipeline.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
      payloadFormat: 'wrapped',
      createdAt: new Date().toISOString(),
    };
    const res = await pushDatasetToMirah(target, {
      connectionName: sourceConn.name,
      sourceQuery: pipeline.sourceSql,
      tableName: lastResultSet.tableName,
      columns: transformed.columns.map((c, pos) => ({
        position: pos,
        name: c.name,
        label: c.name,
        dataKind: c.dataKind,
        typeName: c.typeName,
        required: c.required,
        readOnly: false,
      })),
      rows: transformed.rows.map((row) => transformed.columns.map((c) => row[c.name])),
    });
    pushLog(
      'load',
      res.ok ? 'INFO' : 'ERROR',
      res.ok
        ? `Streamed ${transformed.rows.length} row(s) to ${target.endpointUrl}`
        : `REST HTTP ${res.httpStatus}: ${res.responsePreview}`,
    );
    pipeline.structuredLogs = logs;
    pipeline.schemaEvolutionPreview = schemaEvolutionPreview;
    return {
      ok: res.ok,
      rowsProcessed: transformed.rows.length,
      message: res.ok
        ? `Streamed ${transformed.rows.length} row(s) to ${target.endpointUrl} (HTTP ${res.httpStatus})`
        : `REST destination returned HTTP ${res.httpStatus || 'ERR'}: ${res.responsePreview}`,
      structuredLogs: logs,
      schemaEvolutionPreview,
    };
  }

  pushLog(
    'load',
    'INFO',
    `Staged ${transformed.rows.length} row(s) as Parquet/Iceberg batch to ${pipeline.destinationType} (${pipeline.destinationTarget})`,
  );
  pipeline.structuredLogs = logs;
  pipeline.schemaEvolutionPreview = schemaEvolutionPreview;
  return {
    ok: true,
    rowsProcessed: transformed.rows.length,
    message: `Staged ${transformed.rows.length} row(s) as Parquet/JSON batch to ${pipeline.destinationType} (${pipeline.destinationTarget})`,
    structuredLogs: logs,
    schemaEvolutionPreview,
  };
}
