import type {
  ColumnDefinition,
  SQLExecuteInfo,
  SQLQueryResult,
  SQLResultColumn,
  TableData,
} from '../../frontend/shared/types.ts';

function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
    }

    if (ch === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }

    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      current += ch;
      continue;
    }

    if (ch === ';' && !inSingleQuote && !inDoubleQuote) {
      const trimmed = current.trim();
      if (trimmed) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const trimmed = current.trim();
  if (trimmed) {
    statements.push(trimmed);
  }
  return statements;
}

function unquoteIdentifier(id: string): string {
  const s = id.trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith('`') && s.endsWith('`')) ||
    (s.startsWith('[') && s.endsWith(']'))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function parseTableRef(raw: string): { schema?: string; table: string } {
  const cleaned = raw.trim().split(/\s+/)[0];
  const parts = cleaned.split('.').map(unquoteIdentifier);
  if (parts.length >= 2) {
    return { schema: parts[0], table: parts[1] };
  }
  return { table: parts[0] };
}

function findTable(
  tables: Map<string, TableData>,
  rawRef: string,
  defaultSchema: string,
): TableData | undefined {
  const { schema, table } = parseTableRef(rawRef);
  const targetSchema = (schema ?? defaultSchema).toLowerCase();
  const targetTable = table.toLowerCase();

  for (const t of tables.values()) {
    if (
      t.name.toLowerCase() === targetTable &&
      (!schema || t.schema.toLowerCase() === targetSchema)
    ) {
      return t;
    }
  }
  // Fallback ignoring schema if only table matched
  for (const t of tables.values()) {
    if (t.name.toLowerCase() === targetTable) {
      return t;
    }
  }
  return undefined;
}

function parseSqlValue(token: string): unknown {
  const s = token.trim();
  if (/^null$/i.test(s)) return null;
  if (/^true$/i.test(s)) return true;
  if (/^false$/i.test(s)) return false;
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    return Number(s);
  }
  return s;
}

function splitTopLevelComma(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        parts.push(current.trim());
        current = '';
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function getColumnValue(row: Record<string, unknown>, colName: string): unknown {
  const clean = unquoteIdentifier(colName.includes('.') ? colName.split('.').pop()! : colName);
  if (clean in row) return row[clean];
  const lower = clean.toLowerCase();
  for (const k of Object.keys(row)) {
    if (k.toLowerCase() === lower) return row[k];
  }
  return undefined;
}

function evaluateCondition(row: Record<string, unknown>, cond: string): boolean {
  const trimmed = cond.trim();
  if (!trimmed) return true;

  // Handle OR at top level
  const orParts = splitByLogicalOp(trimmed, 'OR');
  if (orParts.length > 1) {
    return orParts.some((p) => evaluateCondition(row, p));
  }

  // Handle AND at top level
  const andParts = splitByLogicalOp(trimmed, 'AND');
  if (andParts.length > 1) {
    return andParts.every((p) => evaluateCondition(row, p));
  }

  // Strip surrounding parens
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return evaluateCondition(row, trimmed.slice(1, -1));
  }

  // IS NOT NULL / IS NULL
  const isNullMatch = trimmed.match(/^([a-zA-Z0-9_."`]+)\s+IS\s+(NOT\s+)?NULL$/i);
  if (isNullMatch) {
    const val = getColumnValue(row, isNullMatch[1]);
    return isNullMatch[2] ? val !== null && val !== undefined : val === null || val === undefined;
  }

  // IN (...)
  const inMatch = trimmed.match(/^([a-zA-Z0-9_."`]+)\s+(NOT\s+)?IN\s*\((.+)\)$/i);
  if (inMatch) {
    const val = getColumnValue(row, inMatch[1]);
    const list = splitTopLevelComma(inMatch[3]).map(parseSqlValue);
    const found = list.some((item) => String(item).toLowerCase() === String(val).toLowerCase());
    return inMatch[2] ? !found : found;
  }

  // LIKE / ILIKE
  const likeMatch = trimmed.match(/^([a-zA-Z0-9_."`]+)\s+(NOT\s+)?(I?LIKE)\s+(.+)$/i);
  if (likeMatch) {
    const val = String(getColumnValue(row, likeMatch[1]) ?? '');
    const patternRaw = String(parseSqlValue(likeMatch[4]) ?? '');
    const regexStr =
      '^' +
      patternRaw
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/%/g, '.*')
        .replace(/_/g, '.') +
      '$';
    const re = new RegExp(regexStr, 'i');
    const matched = re.test(val);
    return likeMatch[2] ? !matched : matched;
  }

  // Comparison operators
  const cmpMatch = trimmed.match(/^([a-zA-Z0-9_."`]+)\s*(=|!=|<>|<=|>=|<|>)\s*(.+)$/);
  if (cmpMatch) {
    const left = getColumnValue(row, cmpMatch[1]);
    const op = cmpMatch[2];
    const right = parseSqlValue(cmpMatch[3]);

    if (left === null || left === undefined || right === null || right === undefined) {
      if (op === '!=') return left !== right;
      if (op === '<>') return left !== right;
      return false;
    }

    const numL = typeof left === 'number' ? left : Number(left);
    const numR = typeof right === 'number' ? right : Number(right);
    const bothNumeric =
      typeof left === 'number' && typeof right === 'number' && !Number.isNaN(numL) && !Number.isNaN(numR);

    switch (op) {
      case '=':
        return bothNumeric ? numL === numR : String(left).toLowerCase() === String(right).toLowerCase();
      case '!=':
      case '<>':
        return bothNumeric ? numL !== numR : String(left).toLowerCase() !== String(right).toLowerCase();
      case '<':
        return bothNumeric ? numL < numR : String(left) < String(right);
      case '<=':
        return bothNumeric ? numL <= numR : String(left) <= String(right);
      case '>':
        return bothNumeric ? numL > numR : String(left) > String(right);
      case '>=':
        return bothNumeric ? numL >= numR : String(left) >= String(right);
    }
  }

  return true;
}

function splitByLogicalOp(expr: string, op: 'AND' | 'OR'): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let lastIdx = 0;

  const upper = expr.toUpperCase();
  const len = expr.length;
  for (let i = 0; i < len; i++) {
    const ch = expr[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0) {
        const opLen = op.length;
        if (
          upper.slice(i, i + opLen) === op &&
          (i === 0 || /\s/.test(expr[i - 1])) &&
          (i + opLen === len || /\s/.test(expr[i + opLen]))
        ) {
          parts.push(expr.slice(lastIdx, i).trim());
          i += opLen;
          lastIdx = i;
        }
      }
    }
  }
  parts.push(expr.slice(lastIdx).trim());
  return parts.filter(Boolean);
}

function inferDataKind(typeName: string): 'NUMERIC' | 'STRING' | 'DATETIME' | 'BOOLEAN' {
  const u = typeName.toUpperCase();
  if (/(INT|DECIMAL|NUMERIC|FLOAT|DOUBLE|REAL|NUMBER|BIGINT|SMALLINT|SERIAL)/.test(u)) return 'NUMERIC';
  if (/(BOOL)/.test(u)) return 'BOOLEAN';
  if (/(DATE|TIME|TIMESTAMP)/.test(u)) return 'DATETIME';
  return 'STRING';
}

function toResultColumns(cols: ColumnDefinition[], entityName?: string, readOnly = false): SQLResultColumn[] {
  return cols.map((col, idx) => ({
    position: idx,
    name: col.name,
    label: col.name,
    entityName,
    dataKind: col.dataKind,
    typeName: col.typeName,
    required: col.required,
    primaryKey: col.primaryKey,
    readOnly,
  }));
}

export function generateTableDDL(table: TableData): string {
  const colLines = table.columns.map((c) => {
    const parts = [`  "${c.name}" ${c.typeName}`];
    if (c.required) parts.push('NOT NULL');
    if (c.autoGenerated) parts.push('AUTO_INCREMENT');
    if (c.defaultValue !== undefined && c.defaultValue !== null) {
      parts.push(`DEFAULT ${typeof c.defaultValue === 'string' ? `'${c.defaultValue}'` : c.defaultValue}`);
    }
    return parts.join(' ');
  });

  const pks = table.columns.filter((c) => c.primaryKey).map((c) => `"${c.name}"`);
  if (pks.length > 0) {
    colLines.push(`  PRIMARY KEY (${pks.join(', ')})`);
  }

  return `CREATE TABLE "${table.schema}"."${table.name}" (\n${colLines.join(',\n')}\n);`;
}

export function executeSqlScript(
  tables: Map<string, TableData>,
  defaultSchema: string,
  sql: string,
  maxRows = 500,
): SQLExecuteInfo {
  const start = performance.now();
  const statements = splitSqlStatements(sql);
  if (statements.length === 0) {
    return {
      statusMessage: 'No SQL statements to execute',
      duration: 0,
      results: [],
    };
  }

  const results: SQLQueryResult[] = [];
  let resultIdx = 0;

  try {
    for (const stmt of statements) {
      resultIdx++;
      const upper = stmt.trim().toUpperCase();

      // SHOW TABLES
      if (/^SHOW\s+TABLES/i.test(upper)) {
        const rows = Array.from(tables.values()).map((t) => [
          t.schema,
          t.name,
          t.type,
          t.rows.length,
          t.description ?? '',
        ]);
        results.push({
          title: `Result ${resultIdx}`,
          sourceQuery: stmt,
          resultSet: {
            id: `rs-${Date.now()}-${resultIdx}`,
            columns: [
              { position: 0, name: 'SCHEMA', label: 'SCHEMA', dataKind: 'STRING', typeName: 'VARCHAR', required: true, readOnly: true },
              { position: 1, name: 'TABLE_NAME', label: 'TABLE_NAME', dataKind: 'STRING', typeName: 'VARCHAR', required: true, readOnly: true },
              { position: 2, name: 'TABLE_TYPE', label: 'TABLE_TYPE', dataKind: 'STRING', typeName: 'VARCHAR', required: true, readOnly: true },
              { position: 3, name: 'ROW_COUNT', label: 'ROW_COUNT', dataKind: 'NUMERIC', typeName: 'INTEGER', required: true, readOnly: true },
              { position: 4, name: 'REMARKS', label: 'REMARKS', dataKind: 'STRING', typeName: 'VARCHAR', required: false, readOnly: true },
            ],
            rows,
            singleEntity: false,
            readOnly: true,
            totalRows: rows.length,
          },
        });
        continue;
      }

      // DESCRIBE / DESC table
      const descMatch = stmt.match(/^(?:DESCRIBE|DESC)\s+([^\s;]+)/i);
      if (descMatch) {
        const table = findTable(tables, descMatch[1], defaultSchema);
        if (!table) {
          throw new Error(`Table or view not found: ${descMatch[1]}`);
        }
        const rows = table.columns.map((c) => [
          c.name,
          c.typeName,
          c.required ? 'NO' : 'YES',
          c.primaryKey ? 'PRI' : '',
          c.autoGenerated ? 'AUTO_INCREMENT' : '',
        ]);
        results.push({
          title: `${table.name} Columns`,
          sourceQuery: stmt,
          resultSet: {
            id: `rs-${Date.now()}-${resultIdx}`,
            columns: [
              { position: 0, name: 'Field', label: 'Field', dataKind: 'STRING', typeName: 'VARCHAR', required: true, readOnly: true },
              { position: 1, name: 'Type', label: 'Type', dataKind: 'STRING', typeName: 'VARCHAR', required: true, readOnly: true },
              { position: 2, name: 'Null', label: 'Null', dataKind: 'STRING', typeName: 'VARCHAR', required: true, readOnly: true },
              { position: 3, name: 'Key', label: 'Key', dataKind: 'STRING', typeName: 'VARCHAR', required: false, readOnly: true },
              { position: 4, name: 'Extra', label: 'Extra', dataKind: 'STRING', typeName: 'VARCHAR', required: false, readOnly: true },
            ],
            rows,
            singleEntity: false,
            readOnly: true,
            totalRows: rows.length,
          },
        });
        continue;
      }

      // CREATE TABLE
      const createMatch = stmt.match(
        /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)\s*\(([\s\S]+)\)$/i,
      );
      if (createMatch) {
        const ref = parseTableRef(createMatch[1]);
        const schema = ref.schema ?? defaultSchema;
        const key = `${schema}.${ref.table}`.toLowerCase();
        if (tables.has(key) && !/IF\s+NOT\s+EXISTS/i.test(stmt)) {
          throw new Error(`Table "${schema}"."${ref.table}" already exists`);
        }
        if (!tables.has(key)) {
          const defs = splitTopLevelComma(createMatch[2]);
          const cols: ColumnDefinition[] = [];
          const pkCols = new Set<string>();

          for (const def of defs) {
            const pkConstraint = def.match(/^PRIMARY\s+KEY\s*\(([^)]+)\)/i);
            if (pkConstraint) {
              pkConstraint[1].split(',').forEach((c) => pkCols.add(unquoteIdentifier(c).toLowerCase()));
              continue;
            }
            const colMatch = def.match(/^([^\s]+)\s+([a-zA-Z0-9_()]+)(.*)$/i);
            if (colMatch) {
              const name = unquoteIdentifier(colMatch[1]);
              const typeName = colMatch[2].toUpperCase();
              const rest = colMatch[3] ?? '';
              const isPk = /PRIMARY\s+KEY/i.test(rest);
              if (isPk) pkCols.add(name.toLowerCase());
              cols.push({
                name,
                typeName,
                dataKind: inferDataKind(typeName),
                required: isPk || /NOT\s+NULL/i.test(rest),
                primaryKey: isPk,
                autoGenerated: /AUTO_INCREMENT|SERIAL|IDENTITY/i.test(rest),
              });
            }
          }
          for (const col of cols) {
            if (pkCols.has(col.name.toLowerCase())) {
              col.primaryKey = true;
              col.required = true;
            }
          }
          tables.set(key, {
            name: ref.table,
            schema,
            type: 'TABLE',
            columns: cols,
            rows: [],
          });
        }
        results.push({
          title: `DDL Result ${resultIdx}`,
          sourceQuery: stmt,
          updateRowCount: 0,
        });
        continue;
      }

      // DROP TABLE
      const dropMatch = stmt.match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([^\s;]+)/i);
      if (dropMatch) {
        const existing = findTable(tables, dropMatch[1], defaultSchema);
        if (!existing && !/IF\s+EXISTS/i.test(stmt)) {
          throw new Error(`Table does not exist: ${dropMatch[1]}`);
        }
        if (existing) {
          tables.delete(`${existing.schema}.${existing.name}`.toLowerCase());
        }
        results.push({
          title: `DDL Result ${resultIdx}`,
          sourceQuery: stmt,
          updateRowCount: 0,
        });
        continue;
      }

      // INSERT INTO
      const insertMatch = stmt.match(
        /^INSERT\s+INTO\s+([^\s(]+)\s*(?:\(([^)]+)\))?\s*VALUES\s*(.+)$/is,
      );
      if (insertMatch) {
        const table = findTable(tables, insertMatch[1], defaultSchema);
        if (!table) {
          throw new Error(`Table not found: ${insertMatch[1]}`);
        }
        const colNames = insertMatch[2]
          ? splitTopLevelComma(insertMatch[2]).map(unquoteIdentifier)
          : table.columns.map((c) => c.name);

        const valueGroupsRaw = insertMatch[3].trim();
        const groups = valueGroupsRaw.match(/\([^)]*\)/g);
        if (!groups) {
          throw new Error('Invalid INSERT VALUES syntax');
        }
        let inserted = 0;
        for (const group of groups) {
          const vals = splitTopLevelComma(group.slice(1, -1)).map(parseSqlValue);
          const newRow: Record<string, unknown> = {};
          for (const col of table.columns) {
            if (col.autoGenerated) {
              const maxId = table.rows.reduce((m, r) => Math.max(m, Number(r[col.name] ?? 0)), 0);
              newRow[col.name] = maxId + 1;
            } else {
              newRow[col.name] = col.defaultValue ?? null;
            }
          }
          colNames.forEach((cName, idx) => {
            const matchedCol = table.columns.find((c) => c.name.toLowerCase() === cName.toLowerCase());
            const targetKey = matchedCol ? matchedCol.name : cName;
            if (idx < vals.length) {
              newRow[targetKey] = vals[idx];
            }
          });
          table.rows.push(newRow);
          inserted++;
        }
        results.push({
          title: `Update ${resultIdx}`,
          sourceQuery: stmt,
          updateRowCount: inserted,
        });
        continue;
      }

      // UPDATE
      const updateMatch = stmt.match(
        /^UPDATE\s+([^\s]+)\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+))?$/i,
      );
      if (updateMatch) {
        const table = findTable(tables, updateMatch[1], defaultSchema);
        if (!table) {
          throw new Error(`Table not found: ${updateMatch[1]}`);
        }
        const assignments = splitTopLevelComma(updateMatch[2]).map((a) => {
          const eqIdx = a.indexOf('=');
          if (eqIdx === -1) throw new Error(`Invalid SET clause: ${a}`);
          return {
            col: unquoteIdentifier(a.slice(0, eqIdx).trim()),
            val: parseSqlValue(a.slice(eqIdx + 1)),
          };
        });
        const whereClause = updateMatch[3];
        let updated = 0;
        for (const row of table.rows) {
          if (!whereClause || evaluateCondition(row, whereClause)) {
            for (const { col, val } of assignments) {
              const matchedCol = table.columns.find((c) => c.name.toLowerCase() === col.toLowerCase());
              row[matchedCol ? matchedCol.name : col] = val;
            }
            updated++;
          }
        }
        results.push({
          title: `Update ${resultIdx}`,
          sourceQuery: stmt,
          updateRowCount: updated,
        });
        continue;
      }

      // DELETE FROM
      const deleteMatch = stmt.match(
        /^DELETE\s+FROM\s+([^\s]+)(?:\s+WHERE\s+([\s\S]+))?$/i,
      );
      if (deleteMatch) {
        const table = findTable(tables, deleteMatch[1], defaultSchema);
        if (!table) {
          throw new Error(`Table not found: ${deleteMatch[1]}`);
        }
        const whereClause = deleteMatch[2];
        const before = table.rows.length;
        if (!whereClause) {
          table.rows = [];
        } else {
          table.rows = table.rows.filter((r) => !evaluateCondition(r, whereClause));
        }
        results.push({
          title: `Delete ${resultIdx}`,
          sourceQuery: stmt,
          updateRowCount: before - table.rows.length,
        });
        continue;
      }

      // SELECT
      const selectResult = executeSelect(tables, defaultSchema, stmt, maxRows, resultIdx);
      if (selectResult) {
        results.push(selectResult);
        continue;
      }

      throw new Error(`Unsupported or invalid SQL syntax near: "${stmt.slice(0, 48)}"`);
    }

    const duration = Math.max(1, Math.round(performance.now() - start));
    return {
      statusMessage: `Executed ${results.length} statement(s) in ${duration} ms`,
      duration,
      results,
    };
  } catch (err) {
    const duration = Math.max(1, Math.round(performance.now() - start));
    return {
      statusMessage: err instanceof Error ? err.message : 'SQL execution failed',
      duration,
      results,
      error: err instanceof Error ? err.message : 'SQL execution failed',
    };
  }
}

function executeSelect(
  tables: Map<string, TableData>,
  defaultSchema: string,
  stmt: string,
  maxRows: number,
  resultIdx: number,
): SQLQueryResult | null {
  const selectMatch = stmt.match(
    /^SELECT\s+(DISTINCT\s+)?([\s\S]+?)(?:\s+FROM\s+([\s\S]+))?$/i,
  );
  if (!selectMatch) return null;

  const isDistinct = Boolean(selectMatch[1]);
  const selectListRaw = selectMatch[2].trim();
  const restAfterFrom = selectMatch[3];

  // SELECT without FROM (e.g., SELECT 1, SELECT CURRENT_TIMESTAMP)
  if (!restAfterFrom) {
    const items = splitTopLevelComma(selectListRaw);
    const cols: SQLResultColumn[] = [];
    const rowVals: unknown[] = [];
    items.forEach((item, idx) => {
      const aliasMatch = item.match(/^([\s\S]+?)\s+AS\s+([^\s]+)$/i);
      const expr = (aliasMatch ? aliasMatch[1] : item).trim();
      const alias = aliasMatch ? unquoteIdentifier(aliasMatch[2]) : expr;
      let val: unknown = expr;
      if (/^CURRENT_TIMESTAMP|NOW\(\)$/i.test(expr)) val = new Date().toISOString();
      else if (/^VERSION\(\)$/i.test(expr)) val = 'CloudBeaver In-Memory SQL Engine 26.3.0';
      else val = parseSqlValue(expr);

      cols.push({
        position: idx,
        name: alias,
        label: alias,
        dataKind: typeof val === 'number' ? 'NUMERIC' : 'STRING',
        typeName: typeof val === 'number' ? 'INTEGER' : 'VARCHAR',
        required: false,
        readOnly: true,
      });
      rowVals.push(val);
    });
    return {
      title: `Result ${resultIdx}`,
      sourceQuery: stmt,
      resultSet: {
        id: `rs-${Date.now()}-${resultIdx}`,
        columns: cols,
        rows: [rowVals],
        singleEntity: false,
        readOnly: true,
        totalRows: 1,
      },
    };
  }

  // Parse FROM ... [JOIN ...] [WHERE ...] [GROUP BY ...] [ORDER BY ...] [LIMIT ...] [OFFSET ...]
  let remainder = restAfterFrom;
  let offset = 0;
  let limit = maxRows;

  const offsetMatch = remainder.match(/\s+OFFSET\s+(\d+)\s*$/i);
  if (offsetMatch) {
    offset = parseInt(offsetMatch[1], 10);
    remainder = remainder.slice(0, offsetMatch.index).trim();
  }

  const limitMatch = remainder.match(/\s+LIMIT\s+(\d+)(?:\s*,\s*(\d+))?\s*$/i);
  if (limitMatch) {
    if (limitMatch[2]) {
      offset = parseInt(limitMatch[1], 10);
      limit = parseInt(limitMatch[2], 10);
    } else {
      limit = parseInt(limitMatch[1], 10);
    }
    remainder = remainder.slice(0, limitMatch.index).trim();
  }

  let orderByRaw = '';
  const orderMatch = remainder.match(/\s+ORDER\s+BY\s+([\s\S]+)$/i);
  if (orderMatch) {
    orderByRaw = orderMatch[1].trim();
    remainder = remainder.slice(0, orderMatch.index).trim();
  }

  let groupByRaw = '';
  const groupMatch = remainder.match(/\s+GROUP\s+BY\s+([\s\S]+)$/i);
  if (groupMatch) {
    groupByRaw = groupMatch[1].trim();
    remainder = remainder.slice(0, groupMatch.index).trim();
  }

  let whereRaw = '';
  const whereMatch = remainder.match(/\s+WHERE\s+([\s\S]+)$/i);
  if (whereMatch) {
    whereRaw = whereMatch[1].trim();
    remainder = remainder.slice(0, whereMatch.index).trim();
  }

  // Check for JOIN
  const joinRegex = /\s+(?:INNER\s+|LEFT\s+|RIGHT\s+)?JOIN\s+([^\s]+)(?:\s+(?:AS\s+)?([^\s]+))?\s+ON\s+([^\s]+)\s*=\s*([^\s]+)/gi;
  const joinMatches = Array.from(remainder.matchAll(joinRegex));
  const baseFromRaw = joinMatches.length > 0 ? remainder.slice(0, joinMatches[0].index).trim() : remainder.trim();

  const baseParts = baseFromRaw.split(/\s+(?:AS\s+)?/i);
  const baseTableRef = baseParts[0];
  const baseAlias = baseParts[1] ? unquoteIdentifier(baseParts[1]) : undefined;
  const baseTable = findTable(tables, baseTableRef, defaultSchema);
  if (!baseTable) {
    throw new Error(`Table or view does not exist: ${baseTableRef}`);
  }

  const isSingleEntity = joinMatches.length === 0 && !groupByRaw && selectListRaw === '*';

  // Build working rows
  let workingRows: Record<string, unknown>[] = baseTable.rows.map((r) => {
    const out: Record<string, unknown> = { ...r };
    const prefix = baseAlias ?? baseTable.name;
    for (const [k, v] of Object.entries(r)) {
      out[`${prefix}.${k}`] = v;
      out[`${baseTable.name}.${k}`] = v;
    }
    return out;
  });

  // Apply JOINs
  const joinedColumns: ColumnDefinition[] = [...baseTable.columns];
  for (const jm of joinMatches) {
    const joinTable = findTable(tables, jm[1], defaultSchema);
    if (!joinTable) {
      throw new Error(`Joined table does not exist: ${jm[1]}`);
    }
    const joinAlias = jm[2] ? unquoteIdentifier(jm[2]) : joinTable.name;
    const isLeftJoin = /LEFT\s+JOIN/i.test(jm[0]);
    const leftKey = jm[3].trim();
    const rightKey = jm[4].trim();

    const nextRows: Record<string, unknown>[] = [];
    for (const lRow of workingRows) {
      let matchedAny = false;
      const lVal = getColumnValue(lRow, leftKey.startsWith(joinAlias + '.') ? rightKey : leftKey);
      for (const rRow of joinTable.rows) {
        const rCandidateKey = leftKey.startsWith(joinAlias + '.') ? leftKey : rightKey;
        const rVal = getColumnValue(rRow, rCandidateKey);
        if (lVal !== undefined && rVal !== undefined && String(lVal) === String(rVal)) {
          matchedAny = true;
          const merged: Record<string, unknown> = { ...lRow };
          for (const [k, v] of Object.entries(rRow)) {
            if (!(k in merged)) merged[k] = v;
            merged[`${joinAlias}.${k}`] = v;
            merged[`${joinTable.name}.${k}`] = v;
          }
          nextRows.push(merged);
        }
      }
      if (!matchedAny && isLeftJoin) {
        nextRows.push({ ...lRow });
      }
    }
    workingRows = nextRows;
    for (const c of joinTable.columns) {
      if (!joinedColumns.some((jc) => jc.name === c.name)) {
        joinedColumns.push(c);
      }
    }
  }

  // Apply WHERE
  if (whereRaw) {
    workingRows = workingRows.filter((row) => evaluateCondition(row, whereRaw));
  }

  // Check if aggregates exist in SELECT list or GROUP BY
  const selectItems = splitTopLevelComma(selectListRaw);
  const hasAggregate =
    Boolean(groupByRaw) ||
    selectItems.some((item) => /\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(item));

  let resultColumns: SQLResultColumn[] = [];
  let projectedRows: Record<string, unknown>[] = [];

  if (hasAggregate) {
    const groupCols = groupByRaw ? splitTopLevelComma(groupByRaw).map((g) => g.trim()) : [];
    const groups = new Map<string, Record<string, unknown>[]>();
    for (const row of workingRows) {
      const key =
        groupCols.length > 0
          ? groupCols.map((g) => String(getColumnValue(row, g) ?? 'NULL')).join('|::|')
          : '__ALL__';
      const arr = groups.get(key) ?? [];
      arr.push(row);
      groups.set(key, arr);
    }
    if (groups.size === 0 && groupCols.length === 0) {
      groups.set('__ALL__', []);
    }

    const parsedSelects = selectItems.map((rawItem, idx) => {
      const aliasMatch = rawItem.match(/^([\s\S]+?)\s+AS\s+([^\s]+)$/i);
      const expr = (aliasMatch ? aliasMatch[1] : rawItem).trim();
      const alias = aliasMatch ? unquoteIdentifier(aliasMatch[2]) : expr;
      return { expr, alias, idx };
    });

    resultColumns = parsedSelects.map((s) => {
      const isAggNum = /^(COUNT|SUM|AVG)\s*\(/i.test(s.expr);
      const matchedCol = joinedColumns.find(
        (c) => c.name.toLowerCase() === unquoteIdentifier(s.expr.split('.').pop()!).toLowerCase(),
      );
      return {
        position: s.idx,
        name: s.alias,
        label: s.alias,
        dataKind: isAggNum ? 'NUMERIC' : matchedCol?.dataKind ?? 'STRING',
        typeName: isAggNum ? 'NUMERIC' : matchedCol?.typeName ?? 'VARCHAR',
        required: false,
        readOnly: true,
      };
    });

    for (const groupRows of groups.values()) {
      const outObj: Record<string, unknown> = {};
      for (const s of parsedSelects) {
        const aggMatch = s.expr.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*([^)]+)\s*\)$/i);
        if (aggMatch) {
          const fn = aggMatch[1].toUpperCase();
          const arg = aggMatch[2].trim();
          if (fn === 'COUNT') {
            if (arg === '*') {
              outObj[s.alias] = groupRows.length;
            } else {
              outObj[s.alias] = groupRows.filter((r) => {
                const v = getColumnValue(r, arg);
                return v !== null && v !== undefined;
              }).length;
            }
          } else {
            const vals = groupRows
              .map((r) => getColumnValue(r, arg))
              .filter((v) => v !== null && v !== undefined);
            if (vals.length === 0) {
              outObj[s.alias] = null;
            } else if (fn === 'SUM') {
              outObj[s.alias] = Number(vals.reduce((acc: number, v) => acc + Number(v), 0).toFixed(2));
            } else if (fn === 'AVG') {
              const sum = vals.reduce((acc: number, v) => acc + Number(v), 0);
              outObj[s.alias] = Number((sum / vals.length).toFixed(2));
            } else if (fn === 'MIN') {
              outObj[s.alias] = vals.reduce((a, b) => (Number(a) < Number(b) || String(a) < String(b) ? a : b));
            } else if (fn === 'MAX') {
              outObj[s.alias] = vals.reduce((a, b) => (Number(a) > Number(b) || String(a) > String(b) ? a : b));
            }
          }
        } else {
          outObj[s.alias] = groupRows[0] ? getColumnValue(groupRows[0], s.expr) ?? null : null;
        }
      }
      projectedRows.push(outObj);
    }
  } else if (selectListRaw === '*') {
    resultColumns = toResultColumns(
      isSingleEntity ? baseTable.columns : joinedColumns,
      isSingleEntity ? baseTable.name : undefined,
      !isSingleEntity,
    );
    projectedRows = workingRows.map((row) => {
      const obj: Record<string, unknown> = {};
      for (const col of resultColumns) {
        obj[col.name] = getColumnValue(row, col.name) ?? null;
      }
      return obj;
    });
  } else {
    const parsedSelects = selectItems.map((rawItem, idx) => {
      const aliasMatch = rawItem.match(/^([\s\S]+?)\s+AS\s+([^\s]+)$/i);
      const expr = (aliasMatch ? aliasMatch[1] : rawItem).trim();
      const alias = aliasMatch ? unquoteIdentifier(aliasMatch[2]) : unquoteIdentifier(expr.split('.').pop()!);
      return { expr, alias, idx };
    });

    resultColumns = parsedSelects.map((s) => {
      const matchedCol = joinedColumns.find(
        (c) => c.name.toLowerCase() === unquoteIdentifier(s.expr.split('.').pop()!).toLowerCase(),
      );
      return {
        position: s.idx,
        name: s.alias,
        label: s.alias,
        entityName: isSingleEntity ? baseTable.name : undefined,
        dataKind: matchedCol?.dataKind ?? 'STRING',
        typeName: matchedCol?.typeName ?? 'VARCHAR',
        required: matchedCol?.required ?? false,
        primaryKey: matchedCol?.primaryKey,
        readOnly: !isSingleEntity,
      };
    });

    projectedRows = workingRows.map((row) => {
      const obj: Record<string, unknown> = {};
      for (const s of parsedSelects) {
        const val = getColumnValue(row, s.expr);
        obj[s.alias] = val !== undefined ? val : parseSqlValue(s.expr);
      }
      return obj;
    });
  }

  // DISTINCT
  if (isDistinct) {
    const seen = new Set<string>();
    projectedRows = projectedRows.filter((row) => {
      const key = JSON.stringify(resultColumns.map((c) => row[c.name]));
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // ORDER BY
  if (orderByRaw) {
    const orderTerms = splitTopLevelComma(orderByRaw).map((term) => {
      const parts = term.trim().split(/\s+/);
      const dir = parts[1]?.toUpperCase() === 'DESC' ? -1 : 1;
      const col = unquoteIdentifier(parts[0].split('.').pop()!);
      return { col, dir };
    });
    projectedRows.sort((a, b) => {
      for (const { col, dir } of orderTerms) {
        const va = getColumnValue(a, col);
        const vb = getColumnValue(b, col);
        if (va === vb) continue;
        if (va === null || va === undefined) return -1 * dir;
        if (vb === null || vb === undefined) return 1 * dir;
        if (typeof va === 'number' && typeof vb === 'number') {
          return (va - vb) * dir;
        }
        return String(va).localeCompare(String(vb)) * dir;
      }
      return 0;
    });
  }

  const totalRows = projectedRows.length;
  const sliced = projectedRows.slice(offset, offset + limit);
  const matrixRows = sliced.map((r) => resultColumns.map((c) => r[c.name] ?? null));

  return {
    title: isSingleEntity ? baseTable.name : `Result ${resultIdx}`,
    sourceQuery: stmt,
    resultSet: {
      id: `rs-${Date.now()}-${resultIdx}`,
      tableName: isSingleEntity ? baseTable.name : undefined,
      schemaName: isSingleEntity ? baseTable.schema : undefined,
      columns: resultColumns,
      rows: matrixRows,
      singleEntity: isSingleEntity,
      readOnly: !isSingleEntity,
      totalRows,
    },
  };
}
