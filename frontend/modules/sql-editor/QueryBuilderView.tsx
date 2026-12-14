import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Play, Plus, Trash2 } from 'lucide-react';
import type { ConnectionConfig } from '../../shared/types';
import { api, type NavigatorSchema } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface QueryBuilderViewProps {
  connections: ConnectionConfig[];
  darkMode: boolean;
  onRunInWorkspace: (connectionId: string, sql: string, title?: string) => void;
}

interface FilterRule {
  id: string;
  column: string;
  operator: '=' | '!=' | '>' | '<' | 'LIKE';
  value: string;
}

export const QueryBuilderView: React.FC<QueryBuilderViewProps> = ({
  connections,
  darkMode,
  onRunInWorkspace,
}) => {
  const { t } = useI18n();
  const [connectionId, setConnectionId] = useState(connections[0]?.id || '');
  const [schemas, setSchemas] = useState<NavigatorSchema[]>([]);
  const [dialect, setDialect] = useState<'postgresql' | 'oracle' | 'sqlserver' | 'mysql'>('postgresql');
  const [primaryTable, setPrimaryTable] = useState('');
  const [joinTable, setJoinTable] = useState('');
  const [joinType, setJoinType] = useState<'INNER JOIN' | 'LEFT JOIN' | 'RIGHT JOIN'>('INNER JOIN');
  const [joinLeftCol, setJoinLeftCol] = useState('');
  const [joinRightCol, setJoinRightCol] = useState('');
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [aggFunc, setAggFunc] = useState<'NONE' | 'COUNT' | 'SUM' | 'AVG' | 'MAX'>('NONE');
  const [aggColumn, setAggColumn] = useState('');
  const [groupByCol, setGroupByCol] = useState('');
  const [filters, setFilters] = useState<FilterRule[]>([]);
  const [limitRows, setLimitRows] = useState(100);

  useEffect(() => {
    if (!connectionId) return;
    api
      .getConnectionObjects(connectionId)
      .then((res) => {
        setSchemas(res.schemas);
        const first = res.schemas[0]?.tables[0];
        if (first) {
          const full = `${first.schema}.${first.name}`;
          setPrimaryTable(full);
          setSelectedColumns(first.columns.slice(0, 4).map((c) => `t1.${c.name}`));
        }
      })
      .catch(() => setSchemas([]));
  }, [connectionId]);

  const allTables = useMemo(
    () => schemas.flatMap((s) => s.tables.map((t) => ({ ...t, fullName: `${t.schema}.${t.name}` }))),
    [schemas],
  );

  const primaryObj = allTables.find((t) => t.fullName === primaryTable);
  const joinObj = allTables.find((t) => t.fullName === joinTable);

  const generatedSql = useMemo(() => {
    if (!primaryObj) return '-- Select a table to generate SQL';
    const selectParts: string[] = [];
    if (aggFunc !== 'NONE' && aggColumn) {
      if (groupByCol) selectParts.push(groupByCol);
      selectParts.push(`${aggFunc}(${aggColumn}) AS AGG_VALUE`);
    } else if (selectedColumns.length > 0) {
      selectParts.push(...selectedColumns);
    } else {
      selectParts.push('*');
    }

    const lines: string[] = [];
    const topClause = dialect === 'sqlserver' ? `TOP ${limitRows} ` : '';
    lines.push(`SELECT ${topClause}${selectParts.join(', ')}`);
    lines.push(`FROM ${primaryObj.fullName} t1`);

    if (joinObj && joinLeftCol && joinRightCol) {
      lines.push(`${joinType} ${joinObj.fullName} t2 ON t1.${joinLeftCol} = t2.${joinRightCol}`);
    }

    const validFilters = filters.filter((f) => f.column && f.value.trim());
    if (validFilters.length > 0) {
      const conds = validFilters.map((f) => {
        const isNum = /^\d+(\.\d+)?$/.test(f.value.trim());
        const valExpr =
          f.operator === 'LIKE'
            ? `'%${f.value.trim()}%'`
            : isNum
              ? f.value.trim()
              : `'${f.value.trim().replace(/'/g, "''")}'`;
        return `${f.column} ${f.operator} ${valExpr}`;
      });
      lines.push(`WHERE ${conds.join(' AND ')}`);
    }

    if (aggFunc !== 'NONE' && groupByCol) {
      lines.push(`GROUP BY ${groupByCol}`);
    }

    if (dialect === 'oracle') {
      lines.push(`FETCH FIRST ${limitRows} ROWS ONLY;`);
    } else if (dialect === 'sqlserver') {
      lines[lines.length - 1] += ';';
    } else {
      lines.push(`LIMIT ${limitRows};`);
    }

    return lines.join('\n');
  }, [
    primaryObj,
    joinObj,
    joinType,
    joinLeftCol,
    joinRightCol,
    selectedColumns,
    aggFunc,
    aggColumn,
    groupByCol,
    filters,
    limitRows,
    dialect,
  ]);

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const inputCls = `px-2.5 py-1.5 rounded border text-xs outline-none ${
    darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-300'
  }`;

  const availableColumnOptions = [
    ...(primaryObj?.columns.map((c) => `t1.${c.name}`) ?? []),
    ...(joinObj?.columns.map((c) => `t2.${c.name}`) ?? []),
  ];

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('mod.qb.title')}</h1>
          <p className="text-xs text-slate-500">
            {t('mod.qb.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={dialect}
            onChange={(e) => setDialect(e.target.value as typeof dialect)}
            className={inputCls}
          >
            <option value="postgresql">PostgreSQL</option>
            <option value="oracle">Oracle SQL</option>
            <option value="sqlserver">SQL Server (T-SQL)</option>
            <option value="mysql">MySQL</option>
          </select>
          <button
            onClick={() => onRunInWorkspace(connectionId, generatedSql, 'query_builder.sql')}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {t('mod.qb.run')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        {/* Source & Join Configuration */}
        <div className={`p-4 rounded-lg border space-y-4 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('mod.qb.connection')}</span>
              <select
                value={connectionId}
                onChange={(e) => setConnectionId(e.target.value)}
                className={`w-full ${inputCls}`}
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('mod.qb.primary_table')}</span>
              <select
                value={primaryTable}
                onChange={(e) => {
                  const full = e.target.value;
                  setPrimaryTable(full);
                  const found = allTables.find((t) => t.fullName === full);
                  setSelectedColumns(found ? found.columns.slice(0, 4).map((c) => `t1.${c.name}`) : []);
                }}
                className={`w-full ${inputCls}`}
              >
                {allTables.map((t) => (
                  <option key={t.fullName} value={t.fullName}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Visual Join */}
          <div className={`pt-3 border-t space-y-2 ${borderCls}`}>
            <span className="font-semibold text-slate-500">{t('mod.qb.visual_join')}</span>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={joinType}
                onChange={(e) => setJoinType(e.target.value as typeof joinType)}
                className={inputCls}
              >
                <option value="INNER JOIN">INNER JOIN</option>
                <option value="LEFT JOIN">LEFT JOIN</option>
                <option value="RIGHT JOIN">RIGHT JOIN</option>
              </select>
              <select
                value={joinTable}
                onChange={(e) => setJoinTable(e.target.value)}
                className={inputCls}
              >
                <option value="">{t('mod.qb.no_join')}</option>
                {allTables
                  .filter((t) => t.fullName !== primaryTable)
                  .map((t) => (
                    <option key={t.fullName} value={t.fullName}>
                      {t.fullName} (t2)
                    </option>
                  ))}
              </select>
              {joinObj && (
                <>
                  <select
                    value={joinLeftCol}
                    onChange={(e) => setJoinLeftCol(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">t1 column...</option>
                    {primaryObj?.columns.map((c) => (
                      <option key={c.name} value={c.name}>
                        t1.{c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={joinRightCol}
                    onChange={(e) => setJoinRightCol(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">t2 column...</option>
                    {joinObj.columns.map((c) => (
                      <option key={c.name} value={c.name}>
                        t2.{c.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          </div>

          {/* Columns */}
          <div className={`pt-3 border-t space-y-2 ${borderCls}`}>
            <span className="font-semibold text-slate-500">{t('mod.qb.projected')}</span>
            <div className="flex flex-wrap gap-1.5">
              {availableColumnOptions.map((col) => {
                const active = selectedColumns.includes(col);
                return (
                  <button
                    key={col}
                    type="button"
                    onClick={() =>
                      setSelectedColumns((prev) =>
                        active ? prev.filter((x) => x !== col) : [...prev, col],
                      )
                    }
                    className={`px-2 py-1 rounded border font-mono text-[11px] cursor-pointer ${
                      active
                        ? 'border-sky-600 bg-sky-500/15 text-sky-600 dark:text-sky-400 font-semibold'
                        : `${borderCls} text-slate-500`
                    }`}
                  >
                    {col}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Filters, Aggregation & Live SQL */}
        <div className={`p-4 rounded-lg border space-y-4 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
          {/* Filters */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-500">{t('mod.qb.filters')}</span>
              <button
                type="button"
                onClick={() =>
                  setFilters((prev) => [
                    ...prev,
                    {
                      id: `f-${Date.now()}`,
                      column: availableColumnOptions[0] || '',
                      operator: '=',
                      value: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-sky-600/30 text-sky-600 dark:text-sky-400 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> {t('mod.qb.add_filter')}
              </button>
            </div>
            {filters.map((f) => (
              <div key={f.id} className="flex items-center gap-2">
                <select
                  value={f.column}
                  onChange={(e) =>
                    setFilters((prev) =>
                      prev.map((x) => (x.id === f.id ? { ...x, column: e.target.value } : x)),
                    )
                  }
                  className={`flex-1 ${inputCls}`}
                >
                  {availableColumnOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={f.operator}
                  onChange={(e) =>
                    setFilters((prev) =>
                      prev.map((x) =>
                        x.id === f.id
                          ? { ...x, operator: e.target.value as FilterRule['operator'] }
                          : x,
                      ),
                    )
                  }
                  className={inputCls}
                >
                  <option value="=">=</option>
                  <option value="!=">!=</option>
                  <option value=">">&gt;</option>
                  <option value="<">&lt;</option>
                  <option value="LIKE">LIKE</option>
                </select>
                <input
                  value={f.value}
                  onChange={(e) =>
                    setFilters((prev) =>
                      prev.map((x) => (x.id === f.id ? { ...x, value: e.target.value } : x)),
                    )
                  }
                  placeholder="Value..."
                  className={`w-28 ${inputCls}`}
                />
                <button
                  onClick={() => setFilters((prev) => prev.filter((x) => x.id !== f.id))}
                  className="p-1 text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Aggregation & Limit */}
          <div className={`pt-3 border-t grid grid-cols-3 gap-2 ${borderCls}`}>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('mod.qb.agg')}</span>
              <select
                value={aggFunc}
                onChange={(e) => setAggFunc(e.target.value as typeof aggFunc)}
                className={`w-full ${inputCls}`}
              >
                <option value="NONE">None</option>
                <option value="COUNT">COUNT</option>
                <option value="SUM">SUM</option>
                <option value="AVG">AVG</option>
                <option value="MAX">MAX</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('mod.qb.metric')}</span>
              <select
                value={aggColumn}
                onChange={(e) => setAggColumn(e.target.value)}
                disabled={aggFunc === 'NONE'}
                className={`w-full ${inputCls}`}
              >
                <option value="">Column...</option>
                {availableColumnOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('mod.qb.limit')}</span>
              <input
                type="number"
                value={limitRows}
                onChange={(e) => setLimitRows(Number(e.target.value) || 100)}
                className={`w-full ${inputCls} tabular-nums`}
              />
            </label>
            {aggFunc !== 'NONE' && (
              <label className="space-y-1 col-span-3">
                <span className="font-medium text-slate-500">GROUP BY</span>
                <select
                  value={groupByCol}
                  onChange={(e) => setGroupByCol(e.target.value)}
                  className={`w-full ${inputCls}`}
                >
                  <option value="">None</option>
                  {availableColumnOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {/* Generated SQL Preview */}
          <div className={`pt-3 border-t space-y-2 ${borderCls}`}>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-500">
                {dialect.toUpperCase()} SQL
              </span>
              <button
                onClick={() => navigator.clipboard?.writeText(generatedSql)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer ${borderCls}`}
              >
                <Copy className="w-3 h-3" /> {t('mod.qb.copy')}
              </button>
            </div>
            <pre
              className={`p-3 rounded-lg border font-mono text-xs overflow-auto ${borderCls} ${
                darkMode ? 'bg-slate-950 text-sky-300' : 'bg-slate-50 text-slate-800'
              }`}
            >
              {generatedSql}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
