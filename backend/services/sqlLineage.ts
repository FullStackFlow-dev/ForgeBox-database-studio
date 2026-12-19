import type {
  EtlPipeline,
  LineageEdge,
  LineageGraphResponse,
  LineageNode,
  TableData,
} from '../../frontend/shared/types.ts';

export interface ParsedSqlDependency {
  sourceTables: string[];
  targetTable?: string;
  columnMappings: Array<{
    sourceColumn: string;
    targetColumn: string;
    expression?: string;
  }>;
}

function cleanIdentifier(raw: string): string {
  return raw.replace(/["`[\]]/g, '').trim();
}

function splitTopLevelCommas(str: string): string[] {
  const res: string[] = [];
  let cur = '';
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (c === ',' && depth === 0) {
        res.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += c;
  }
  if (cur.trim()) res.push(cur.trim());
  return res;
}

/**
 * Deterministic SQL AST/token dependency extractor for SELECT, INSERT INTO ... SELECT,
 * CREATE TABLE AS SELECT, and ETL pipeline scripts.
 */
export function parseSqlLineage(sql: string, fallbackTarget?: string): ParsedSqlDependency {
  const cleaned = sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let targetTable = fallbackTarget ? cleanIdentifier(fallbackTarget) : undefined;
  const ctasMatch = cleaned.match(/^CREATE\s+(?:OR\s+REPLACE\s+)?TABLE\s+([^\s(]+)\s+AS\s+([\s\S]+)$/i);
  const insertSelectMatch = cleaned.match(/^INSERT\s+INTO\s+([^\s(]+)(?:\s*\([^)]+\))?\s+(SELECT[\s\S]+)$/i);
  let selectQuery = cleaned;
  if (ctasMatch) {
    targetTable = cleanIdentifier(ctasMatch[1]);
    selectQuery = ctasMatch[2];
  } else if (insertSelectMatch) {
    targetTable = cleanIdentifier(insertSelectMatch[1]);
    selectQuery = insertSelectMatch[2];
  }

  // Extract aliases and FROM / JOIN tables
  const aliasToTable = new Map<string, string>();
  const sourceTables: string[] = [];
  const tablePattern = /\b(?:FROM|JOIN)\s+([a-zA-Z0-9_."`[\]]+)(?:\s+(?:AS\s+)?([a-zA-Z0-9_"]+))?/gi;
  const sqlStopWords = new Set([
    'WHERE', 'GROUP', 'ORDER', 'LIMIT', 'OFFSET', 'ON', 'INNER', 'LEFT', 'RIGHT',
    'FULL', 'CROSS', 'JOIN', 'HAVING', 'UNION', 'SET', 'VALUES',
  ]);

  for (const m of selectQuery.matchAll(tablePattern)) {
    const tbl = cleanIdentifier(m[1]);
    if (!tbl || tbl.startsWith('(')) continue;
    if (!sourceTables.includes(tbl)) sourceTables.push(tbl);
    const shortName = tbl.includes('.') ? tbl.split('.').pop()! : tbl;
    aliasToTable.set(shortName.toLowerCase(), tbl);
    aliasToTable.set(tbl.toLowerCase(), tbl);
    if (m[2]) {
      const alias = cleanIdentifier(m[2]);
      if (alias && !sqlStopWords.has(alias.toUpperCase())) {
        aliasToTable.set(alias.toLowerCase(), tbl);
      }
    }
  }

  // Extract SELECT column projections & expressions
  const columnMappings: ParsedSqlDependency['columnMappings'] = [];
  const selectBodyMatch = selectQuery.match(/\bSELECT\s+(?:DISTINCT\s+)?([\s\S]+?)\s+\bFROM\b/i);
  if (selectBodyMatch) {
    const items = splitTopLevelCommas(selectBodyMatch[1]);
    for (const item of items) {
      if (item === '*') {
        columnMappings.push({
          sourceColumn: '*',
          targetColumn: '*',
          expression: 'ALL_COLUMNS',
        });
        continue;
      }
      const asMatch = item.match(/^([\s\S]+?)\s+AS\s+([^\s]+)$/i);
      const expr = (asMatch ? asMatch[1] : item).trim();
      const rawTarget = asMatch
        ? cleanIdentifier(asMatch[2])
        : cleanIdentifier(expr.includes('.') ? expr.split('.').pop()! : expr);

      // Find referenced column identifiers in expression
      const colRefs = expr.match(/\b(?:[a-zA-Z_][a-zA-Z0-9_]*\.)?[a-zA-Z_][a-zA-Z0-9_]*\b/g) || [];
      const nonFuncRefs = colRefs.filter(
        (tok) =>
          !/^(COUNT|SUM|AVG|MIN|MAX|COALESCE|ROUND|UPPER|LOWER|TRIM|CASE|WHEN|THEN|ELSE|END|AND|OR|AS|DISTINCT|CAST)$/i.test(
            tok,
          ),
      );
      const primaryRef = nonFuncRefs[0] || expr;
      let resolvedSource = primaryRef;
      if (primaryRef.includes('.')) {
        const [prefix, colName] = primaryRef.split('.', 2);
        const resolvedTbl = aliasToTable.get(prefix.toLowerCase());
        resolvedSource = resolvedTbl ? `${resolvedTbl}.${colName}` : primaryRef;
      } else if (sourceTables.length === 1) {
        resolvedSource = `${sourceTables[0]}.${primaryRef}`;
      }

      columnMappings.push({
        sourceColumn: resolvedSource,
        targetColumn: rawTarget,
        expression: expr !== primaryRef ? expr : undefined,
      });
    }
  }

  return {
    sourceTables,
    targetTable,
    columnMappings,
  };
}

export function buildLineageGraph(
  pipelines: EtlPipeline[],
  savedScripts: Array<{ name: string; content: string }>,
  connectionNames: Map<string, string>,
  tablesByConn: Map<string, Map<string, TableData>>,
): LineageGraphResponse {
  const nodeMap = new Map<string, LineageNode>();
  const edges: LineageEdge[] = [];

  const ensureTableNode = (
    name: string,
    kind: LineageNode['kind'],
    connName?: string,
  ): LineageNode => {
    const normId = name.toLowerCase();
    const existing = nodeMap.get(normId);
    if (existing) {
      if (kind === 'TARGET_TABLE' && existing.kind === 'SOURCE_TABLE') {
        existing.kind = 'TRANSFORM';
      }
      return existing;
    }
    const [schemaPart, tablePart] = name.includes('.') ? name.split('.', 2) : [undefined, name];
    let matchedCols: string[] | undefined;
    for (const tblMap of tablesByConn.values()) {
      for (const tbl of tblMap.values()) {
        if (
          tbl.name.toLowerCase() === (tablePart || name).toLowerCase() &&
          (!schemaPart || tbl.schema.toLowerCase() === schemaPart.toLowerCase())
        ) {
          matchedCols = tbl.columns.map((c) => c.name);
          break;
        }
      }
    }
    const node: LineageNode = {
      id: normId,
      label: name,
      kind,
      schema: schemaPart,
      connectionName: connName,
      columns: matchedCols,
    };
    nodeMap.set(normId, node);
    return node;
  };

  for (const pipe of pipelines) {
    const srcConnName = connectionNames.get(pipe.sourceConnectionId) || pipe.sourceConnectionId;
    const dstConnName = pipe.destinationConnectionId
      ? connectionNames.get(pipe.destinationConnectionId) || pipe.destinationConnectionId
      : pipe.destinationType;

    const taskSqls = pipe.tasks && pipe.tasks.length > 0
      ? pipe.tasks.map((t) => ({ name: `${pipe.name} / ${t.name}`, sql: t.sql }))
      : [{ name: pipe.name, sql: pipe.sourceSql }];

    const targetIdName = pipe.destinationTarget;
    const targetNode = ensureTableNode(targetIdName, 'TARGET_TABLE', dstConnName);

    for (const task of taskSqls) {
      const parsed = parseSqlLineage(task.sql, targetIdName);
      for (const srcTbl of parsed.sourceTables) {
        const srcNode = ensureTableNode(srcTbl, 'SOURCE_TABLE', srcConnName);
        edges.push({
          id: `edge-${pipe.id}-${srcNode.id}-${targetNode.id}-${edges.length}`,
          from: srcNode.id,
          to: targetNode.id,
          columnMappings: parsed.columnMappings.filter(
            (m) =>
              m.sourceColumn === '*' ||
              m.sourceColumn.toLowerCase().startsWith(`${srcTbl.toLowerCase()}.`) ||
              parsed.sourceTables.length === 1,
          ),
          sourceName: task.name,
        });
      }
    }
  }

  for (const sc of savedScripts) {
    const parsed = parseSqlLineage(sc.content);
    if (parsed.targetTable && parsed.sourceTables.length > 0) {
      const tgt = ensureTableNode(parsed.targetTable, 'TARGET_TABLE');
      for (const srcTbl of parsed.sourceTables) {
        const src = ensureTableNode(srcTbl, 'SOURCE_TABLE');
        edges.push({
          id: `edge-script-${sc.name}-${edges.length}`,
          from: src.id,
          to: tgt.id,
          columnMappings: parsed.columnMappings,
          sourceName: `Script: ${sc.name}`,
        });
      }
    }
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges,
  };
}

/**
 * Deterministic SQL Anti-pattern detector (runs locally without requiring LLM).
 */
export function detectSqlAntipatternsLocal(sql: string): Array<{
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  rule: string;
  message: string;
  recommendation: string;
}> {
  const findings: Array<{
    severity: 'CRITICAL' | 'WARNING' | 'INFO';
    rule: string;
    message: string;
    recommendation: string;
  }> = [];

  if (/SELECT\s+\*/i.test(sql)) {
    findings.push({
      severity: 'WARNING',
      rule: 'AVOID_SELECT_STAR',
      message: 'SELECT * fetches all columns, increasing I/O, network scan bytes, and schema fragility.',
      recommendation: 'Project explicit column names needed downstream (e.g. SELECT id, email, plan).',
    });
  }
  if (/\b(DELETE\s+FROM|UPDATE)\b(?![\s\S]*\bWHERE\b)/i.test(sql)) {
    findings.push({
      severity: 'CRITICAL',
      rule: 'UNBOUNDED_MUTATION',
      message: 'UPDATE or DELETE statement detected without a WHERE predicate.',
      recommendation: 'Add a selective WHERE filter or test inside a transaction / Time Travel snapshot first.',
    });
  }
  if (/\bFROM\s+[a-zA-Z0-9_."`]+\s*,\s*[a-zA-Z0-9_."`]+/i.test(sql) && !/\bWHERE\b/i.test(sql)) {
    findings.push({
      severity: 'CRITICAL',
      rule: 'IMPLICIT_CARTESIAN_JOIN',
      message: 'Comma-separated FROM tables without a join predicate create an O(N×M) Cartesian product.',
      recommendation: 'Use explicit INNER JOIN / LEFT JOIN ... ON key1 = key2 syntax.',
    });
  }
  if (/\bWHERE\s+(?:LOWER|UPPER|TRIM|SUBSTRING|COALESCE)\s*\(/i.test(sql)) {
    findings.push({
      severity: 'WARNING',
      rule: 'NON_SARGABLE_PREDICATE',
      message: 'Function wrapped around column in WHERE clause prevents B-Tree / Zone Map index pruning.',
      recommendation: 'Use ILIKE, expression indexes, or normalize values on ingestion.',
    });
  }
  if (/\bSELECT\b/i.test(sql) && !/\bLIMIT\b/i.test(sql) && !/\bCOUNT\s*\(/i.test(sql)) {
    findings.push({
      severity: 'INFO',
      rule: 'MISSING_LIMIT',
      message: 'Interactive SELECT query has no LIMIT clause; bounded by Warehouse maxRows quota.',
      recommendation: 'Add LIMIT for exploratory previews to reduce warehouse compute credits.',
    });
  }
  if (findings.length === 0) {
    findings.push({
      severity: 'INFO',
      rule: 'CLEAN_QUERY',
      message: 'No major SQL anti-patterns detected by static analyzer.',
      recommendation: 'Query conforms to ForgeBox Warehouse best practices.',
    });
  }
  return findings;
}

/**
 * Clean SQL Formatter for the SQL Editor toolbar.
 */
export function formatSqlText(sql: string): string {
  const majorClauses = [
    'SELECT',
    'FROM',
    'INNER JOIN',
    'LEFT JOIN',
    'RIGHT JOIN',
    'FULL JOIN',
    'JOIN',
    'WHERE',
    'GROUP BY',
    'HAVING',
    'ORDER BY',
    'LIMIT',
    'OFFSET',
    'UNION ALL',
    'UNION',
    'INSERT INTO',
    'VALUES',
    'UPDATE',
    'SET',
    'DELETE FROM',
  ];

  let out = sql.replace(/\r\n/g, '\n').trim();
  if (!out) return '';
  out = out.replace(/[ \t]+/g, ' ');
  for (const kw of majorClauses) {
    const re = new RegExp(`\\s+(${kw.replace(/\s+/g, '\\s+')})\\b`, 'gi');
    out = out.replace(re, `\n${kw}`);
  }
  out = out
    .replace(/\b(AND|OR)\b/gi, (m) => m.toUpperCase())
    .replace(/\b(select|from|where|join|on|group by|order by|having|limit|offset|as|distinct|desc|asc)\b/gi, (m) =>
      m.toUpperCase(),
    );
  return out
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}
