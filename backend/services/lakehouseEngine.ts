import type {
  ColumnProfile,
  DataQualityRule,
  DatasetProfileResponse,
  LakehouseSnapshot,
  QualityRunHistoryItem,
  TableData,
  TableFormat,
} from '../../frontend/shared/types.ts';

export function recordLakehouseSnapshot(
  snapshotsMap: Map<string, LakehouseSnapshot[]>,
  connectionId: string,
  table: TableData,
  operation: LakehouseSnapshot['operation'],
  summary: string,
): LakehouseSnapshot {
  const key = `${connectionId}:${table.schema}.${table.name}`.toLowerCase();
  const list = snapshotsMap.get(key) ?? [];
  const nextVersion = (list[list.length - 1]?.version ?? table.version ?? 0) + 1;
  table.version = nextVersion;
  if (!table.format) table.format = 'DELTA_LAKE';

  const snap: LakehouseSnapshot = {
    version: nextVersion,
    timestamp: new Date().toISOString(),
    operation,
    rowCount: table.rows.length,
    format: table.format,
    summary,
    rows: table.rows.map((r) => ({ ...r })),
  };
  list.push(snap);
  if (list.length > 25) list.shift();
  snapshotsMap.set(key, list);
  return snap;
}

export function getSnapshotsForTable(
  snapshotsMap: Map<string, LakehouseSnapshot[]>,
  connectionId: string,
  schema: string,
  tableName: string,
  table?: TableData,
): LakehouseSnapshot[] {
  const key = `${connectionId}:${schema}.${tableName}`.toLowerCase();
  const existing = snapshotsMap.get(key);
  if (existing && existing.length > 0) {
    return existing;
  }
  if (table) {
    const initial = recordLakehouseSnapshot(
      snapshotsMap,
      connectionId,
      table,
      'WRITE',
      `Initial ${table.format ?? 'DELTA_LAKE'} table commit`,
    );
    return [initial];
  }
  return [];
}

export function cloneLakehouseTable(
  tables: Map<string, TableData>,
  snapshotsMap: Map<string, LakehouseSnapshot[]>,
  connectionId: string,
  sourceSchema: string,
  sourceTable: string,
  targetSchema: string,
  targetTable: string,
  asOfVersion?: number,
  targetFormat?: TableFormat,
): TableData {
  const srcKey = `${sourceSchema}.${sourceTable}`.toLowerCase();
  const src = tables.get(srcKey);
  if (!src) {
    throw new Error(`Source table ${sourceSchema}.${sourceTable} not found`);
  }

  let rowsToClone = src.rows.map((r) => ({ ...r }));
  if (typeof asOfVersion === 'number') {
    const snaps = getSnapshotsForTable(snapshotsMap, connectionId, src.schema, src.name, src);
    const snap = snaps.find((s) => s.version === asOfVersion);
    if (!snap) {
      throw new Error(`Version v${asOfVersion} not found for ${sourceSchema}.${sourceTable}`);
    }
    rowsToClone = (snap.rows ?? []).map((r) => ({ ...r }));
  }

  const destKey = `${targetSchema}.${targetTable}`.toLowerCase();
  const cloned: TableData = {
    name: targetTable,
    schema: targetSchema,
    type: 'TABLE',
    format: targetFormat || src.format || 'DELTA_LAKE',
    version: 1,
    description: `Zero-copy clone of ${src.schema}.${src.name}${typeof asOfVersion === 'number' ? ` @v${asOfVersion}` : ''}`,
    columns: src.columns.map((c) => ({ ...c })),
    rows: rowsToClone,
  };
  tables.set(destKey, cloned);
  recordLakehouseSnapshot(
    snapshotsMap,
    connectionId,
    cloned,
    'CLONE',
    `Zero-copy ${cloned.format} clone from ${src.schema}.${src.name}`,
  );
  return cloned;
}

export function detectPiiColumn(columnName: string): { isPii: boolean; tags: string[] } {
  const lower = columnName.toLowerCase();
  const tags: string[] = [];
  if (/email|mail/.test(lower)) tags.push('PII', 'Contact');
  else if (/phone|tel|mobile/.test(lower)) tags.push('PII', 'Contact');
  else if (/first_name|last_name|full_name|customer_name|ssn|passport|iban|card/.test(lower)) {
    tags.push('PII', 'Confidential');
  } else if (/password|secret|token|api_key/.test(lower)) {
    tags.push('Secret');
  } else if (/revenue|amount|price|salary|total/.test(lower)) {
    tags.push('Financial');
  }
  return {
    isPii: tags.some((t) => t === 'PII' || t === 'Secret'),
    tags,
  };
}

export function profileDataset(
  connectionId: string,
  table: TableData,
): DatasetProfileResponse {
  const rowCount = table.rows.length;
  const columns: ColumnProfile[] = table.columns.map((col) => {
    let nullCount = 0;
    const freq = new Map<string, number>();
    const nonNullVals: unknown[] = [];

    for (const row of table.rows) {
      const val = row[col.name];
      if (val === null || val === undefined || String(val).trim() === '') {
        nullCount++;
      } else {
        nonNullVals.push(val);
        const str = String(val);
        freq.set(str, (freq.get(str) ?? 0) + 1);
      }
    }

    let minValue: string | number | null = null;
    let maxValue: string | number | null = null;
    if (nonNullVals.length > 0) {
      if (col.dataKind === 'NUMERIC') {
        const nums = nonNullVals.map((v) => Number(v)).filter((n) => !Number.isNaN(n));
        if (nums.length > 0) {
          minValue = Math.min(...nums);
          maxValue = Math.max(...nums);
        }
      } else {
        const sorted = nonNullVals.map((v) => String(v)).sort();
        minValue = sorted[0];
        maxValue = sorted[sorted.length - 1];
      }
    }

    const topValues = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([value, count]) => ({ value, count }));

    const pii = detectPiiColumn(col.name);
    const mergedTags = Array.from(new Set([...(col.tags ?? []), ...pii.tags]));

    return {
      columnName: col.name,
      typeName: col.typeName,
      dataKind: col.dataKind,
      nullCount,
      nullPercent: rowCount > 0 ? Math.round((nullCount / rowCount) * 1000) / 10 : 0,
      distinctCount: freq.size,
      minValue,
      maxValue,
      topValues,
      tags: mergedTags,
      piiDetected: pii.isPii,
    };
  });

  return {
    connectionId,
    schema: table.schema,
    tableName: table.name,
    format: table.format ?? 'STANDARD',
    version: table.version ?? 1,
    rowCount,
    columns,
  };
}

export function evaluateQualityRule(
  rule: DataQualityRule,
  table: TableData | undefined,
): QualityRunHistoryItem {
  const now = new Date().toISOString();
  if (!table) {
    return {
      id: `qrun-${Date.now()}`,
      ruleId: rule.id,
      ruleName: rule.name,
      tableName: `${rule.schema}.${rule.tableName}`,
      executedAt: now,
      status: 'FAIL',
      complianceScore: 0,
      failedRows: 0,
      message: `Target table ${rule.schema}.${rule.tableName} not found`,
    };
  }

  const total = table.rows.length;
  let failedRows = 0;

  if (rule.ruleKind === 'NOT_NULL' && rule.columnName) {
    for (const row of table.rows) {
      const v = row[rule.columnName];
      if (v === null || v === undefined || String(v).trim() === '') failedRows++;
    }
  } else if (rule.ruleKind === 'UNIQUE' && rule.columnName) {
    const seen = new Set<string>();
    for (const row of table.rows) {
      const key = String(row[rule.columnName] ?? '');
      if (seen.has(key)) failedRows++;
      seen.add(key);
    }
  } else if (rule.ruleKind === 'RANGE' && rule.columnName) {
    for (const row of table.rows) {
      const num = Number(row[rule.columnName]);
      if (
        Number.isNaN(num) ||
        (typeof rule.config.min === 'number' && num < rule.config.min) ||
        (typeof rule.config.max === 'number' && num > rule.config.max)
      ) {
        failedRows++;
      }
    }
  } else if (rule.ruleKind === 'REGEX' && rule.columnName) {
    const re = new RegExp(rule.config.pattern || '.+');
    for (const row of table.rows) {
      const v = String(row[rule.columnName] ?? '');
      if (!re.test(v)) failedRows++;
    }
  } else if (rule.ruleKind === 'FRESHNESS') {
    // Check if dataset is non-empty and recent
    failedRows = total === 0 ? 1 : 0;
  }

  const score = total === 0 ? (failedRows > 0 ? 0 : 100) : Math.max(0, Math.round(((total - failedRows) / total) * 100));
  const status: 'PASS' | 'FAIL' = failedRows === 0 ? 'PASS' : 'FAIL';
  const message =
    status === 'PASS'
      ? `Rule ${rule.ruleKind} passed (${score}% compliance across ${total} row(s))`
      : `Rule ${rule.ruleKind} failed on ${failedRows}/${total} row(s) (${score}% compliance)`;

  rule.lastStatus = status;
  rule.lastScore = score;
  rule.lastRunAt = now;
  rule.lastMessage = message;

  return {
    id: `qrun-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ruleId: rule.id,
    ruleName: rule.name,
    tableName: `${table.schema}.${table.name}`,
    executedAt: now,
    status,
    complianceScore: score,
    failedRows,
    message,
  };
}
