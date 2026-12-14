import React, { useEffect, useMemo, useState } from 'react';
import { Code2, Copy, KeyRound, RefreshCw } from 'lucide-react';
import type { ConnectionConfig } from '../../shared/types';
import { api, type NavigatorSchema } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface DataModelingViewProps {
  connections: ConnectionConfig[];
  darkMode: boolean;
  onOpenSql: (connectionId: string, sql: string, title?: string) => void;
}

interface NodePosition {
  x: number;
  y: number;
}

export const DataModelingView: React.FC<DataModelingViewProps> = ({
  connections,
  darkMode,
  onOpenSql,
}) => {
  const { t } = useI18n();
  const [connectionId, setConnectionId] = useState(connections[0]?.id || '');
  const [schemas, setSchemas] = useState<NavigatorSchema[]>([]);
  const [modelLevel, setModelLevel] = useState<'conceptual' | 'logical' | 'physical'>('physical');
  const [schemaPattern, setSchemaPattern] = useState<'erd' | 'star' | 'snowflake'>('erd');
  const [dialect, setDialect] = useState<'postgresql' | 'oracle' | 'sqlserver' | 'mysql'>('postgresql');
  const [positions, setPositions] = useState<Record<string, NodePosition>>({});
  const [draggingNode, setDraggingNode] = useState<{
    name: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [showDdl, setShowDdl] = useState(false);

  async function reverseEngineer(cid: string) {
    if (!cid) return;
    try {
      const res = await api.getConnectionObjects(cid);
      setSchemas(res.schemas);
      const initialPos: Record<string, NodePosition> = {};
      const allTables = res.schemas.flatMap((s) => s.tables);
      allTables.forEach((t, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        initialPos[t.name] = { x: 40 + col * 290, y: 40 + row * 240 };
      });
      setPositions(initialPos);
    } catch {
      setSchemas([]);
    }
  }

  useEffect(() => {
    if (connectionId) reverseEngineer(connectionId);
  }, [connectionId]);

  useEffect(() => {
    if (!draggingNode) return;
    const onMove = (e: PointerEvent) => {
      setPositions((prev) => ({
        ...prev,
        [draggingNode.name]: {
          x: Math.max(16, e.clientX - draggingNode.offsetX),
          y: Math.max(16, e.clientY - draggingNode.offsetY),
        },
      }));
    };
    const onUp = () => setDraggingNode(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingNode]);

  const tables = useMemo(() => schemas.flatMap((s) => s.tables), [schemas]);

  const relations = useMemo(() => {
    const links: Array<{ fromTable: string; fromCol: string; toTable: string; toCol: string }> = [];
    for (const t of tables) {
      for (const col of t.columns) {
        if (col.foreignKey) {
          links.push({
            fromTable: t.name,
            fromCol: col.name,
            toTable: col.foreignKey.table,
            toCol: col.foreignKey.column,
          });
        }
      }
    }
    return links;
  }, [tables]);

  const forwardDdl = useMemo(() => {
    return tables
      .map((t) => {
        const cols = t.columns.map((c) => {
          let typeStr = c.typeName;
          if (dialect === 'oracle') {
            typeStr = typeStr.replace(/INTEGER|SERIAL/i, 'NUMBER(10)').replace(/VARCHAR/i, 'VARCHAR2');
          } else if (dialect === 'sqlserver') {
            typeStr = typeStr.replace(/SERIAL/i, 'INT IDENTITY(1,1)').replace(/BOOLEAN/i, 'BIT');
          } else if (dialect === 'mysql') {
            typeStr = typeStr.replace(/SERIAL/i, 'INT AUTO_INCREMENT').replace(/NUMBER/i, 'DECIMAL');
          }
          return `  ${c.name} ${typeStr}${c.required ? ' NOT NULL' : ''}`;
        });
        const pks = t.columns.filter((c) => c.primaryKey).map((c) => c.name);
        if (pks.length > 0) cols.push(`  CONSTRAINT PK_${t.name} PRIMARY KEY (${pks.join(', ')})`);
        for (const c of t.columns) {
          if (c.foreignKey) {
            cols.push(
              `  CONSTRAINT FK_${t.name}_${c.name} FOREIGN KEY (${c.name}) REFERENCES ${t.schema}.${c.foreignKey.table}(${c.foreignKey.column})`,
            );
          }
        }
        return `CREATE TABLE ${t.schema}.${t.name} (\n${cols.join(',\n')}\n);`;
      })
      .join('\n\n');
  }, [tables, dialect]);

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b text-xs ${borderCls} ${
          darkMode ? 'bg-slate-900' : 'bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-sm mr-2">{t('mod.modeling.title')}</span>
          <select
            value={connectionId}
            onChange={(e) => setConnectionId(e.target.value)}
            className={`px-2.5 py-1.5 rounded border text-xs outline-none ${
              darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
            }`}
          >
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <button
            onClick={() => reverseEngineer(connectionId)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border font-medium cursor-pointer ${borderCls} hover:bg-slate-500/10`}
          >
            <RefreshCw className="w-3.5 h-3.5 text-sky-600" />
            {t('mod.modeling.reverse')}
          </button>

          <div className={`flex items-center gap-0.5 p-0.5 rounded-lg border ${borderCls} ${darkMode ? 'bg-slate-950' : 'bg-slate-100'}`}>
            {(['conceptual', 'logical', 'physical'] as const).map((lvl) => (
              <button
                key={lvl}
                onClick={() => setModelLevel(lvl)}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  modelLevel === lvl
                    ? darkMode
                      ? 'bg-slate-800 text-sky-400 font-medium'
                      : 'bg-white text-slate-900 font-medium shadow-2xs'
                    : 'text-slate-500'
                }`}
              >
                {t(`mod.modeling.${lvl}`)}
              </button>
            ))}
          </div>

          <div className={`flex items-center gap-0.5 p-0.5 rounded-lg border ${borderCls} ${darkMode ? 'bg-slate-950' : 'bg-slate-100'}`}>
            {([
              { id: 'erd', label: 'ERD' },
              { id: 'star', label: 'Star Schema' },
              { id: 'snowflake', label: 'Snowflake' },
            ] as const).map((p) => (
              <button
                key={p.id}
                onClick={() => setSchemaPattern(p.id)}
                className={`px-2 py-1 rounded-md cursor-pointer ${
                  schemaPattern === p.id
                    ? darkMode
                      ? 'bg-slate-800 text-sky-400 font-medium'
                      : 'bg-white text-slate-900 font-medium shadow-2xs'
                    : 'text-slate-500'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={dialect}
            onChange={(e) => setDialect(e.target.value as typeof dialect)}
            className={`px-2 py-1.5 rounded border text-xs ${
              darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'
            }`}
          >
            <option value="postgresql">PostgreSQL DDL</option>
            <option value="oracle">Oracle DDL</option>
            <option value="sqlserver">SQL Server DDL</option>
            <option value="mysql">MySQL DDL</option>
          </select>
          <button
            onClick={() => setShowDdl((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-700 text-white font-medium cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5" />
            {showDdl ? t('mod.modeling.view_diagram') : t('mod.modeling.forward_ddl')}
          </button>
        </div>
      </div>

      {/* Canvas or DDL */}
      {showDdl ? (
        <div className="flex-1 overflow-auto cb-scrollbar p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs text-slate-500">
              {dialect.toUpperCase()} ({tables.length} · {relations.length} FK)
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => navigator.clipboard?.writeText(forwardDdl)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs cursor-pointer ${borderCls}`}
              >
                <Copy className="w-3.5 h-3.5" />
                {t('mod.modeling.copy_ddl')}
              </button>
              <button
                onClick={() => onOpenSql(connectionId, forwardDdl, 'forward_model.sql')}
                className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium cursor-pointer"
              >
                {t('mod.modeling.open_sql')}
              </button>
            </div>
          </div>
          <pre
            className={`p-4 rounded-lg border font-mono text-xs overflow-auto ${borderCls} ${
              darkMode ? 'bg-slate-900 text-slate-100' : 'bg-slate-50 text-slate-800'
            }`}
          >
            {forwardDdl}
          </pre>
        </div>
      ) : (
        <div
          className={`flex-1 relative overflow-auto cb-scrollbar ${
            darkMode ? 'bg-slate-950' : 'bg-slate-50'
          }`}
          style={{
            backgroundImage: darkMode
              ? 'radial-gradient(rgba(148,163,184,0.14) 1px, transparent 1px)'
              : 'radial-gradient(rgba(100,116,139,0.18) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        >
          {/* Relationship SVG Overlay */}
          <svg className="absolute inset-0 w-[1400px] h-[900px] pointer-events-none">
            {relations.map((rel, idx) => {
              const from = positions[rel.fromTable];
              const to = positions[rel.toTable];
              if (!from || !to) return null;
              const x1 = from.x + 120;
              const y1 = from.y + 40;
              const x2 = to.x + 120;
              const y2 = to.y + 40;
              const midX = (x1 + x2) / 2;
              return (
                <g key={idx}>
                  <path
                    d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={darkMode ? '#38bdf8' : '#0284c7'}
                    strokeWidth={1.75}
                    strokeDasharray={schemaPattern === 'star' ? '4 3' : undefined}
                  />
                  <circle cx={x1} cy={y1} r={3.5} fill="#0284c7" />
                  <circle cx={x2} cy={y2} r={3.5} fill="#10b981" />
                </g>
              );
            })}
          </svg>

          {/* Draggable Entity Cards */}
          <div className="relative w-[1400px] h-[900px]">
            {tables.map((tbl, idx) => {
              const pos = positions[tbl.name] || { x: 40 + idx * 280, y: 40 };
              const isFact = tbl.columns.some((c) => c.foreignKey);
              return (
                <div
                  key={`${tbl.schema}.${tbl.name}`}
                  style={{ left: pos.x, top: pos.y }}
                  className={`absolute w-60 rounded-lg border shadow-sm overflow-hidden select-none ${borderCls} ${
                    darkMode ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
                  }`}
                >
                  <div
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setDraggingNode({
                        name: tbl.name,
                        offsetX: e.clientX - pos.x,
                        offsetY: e.clientY - pos.y,
                      });
                    }}
                    className={`px-3 py-2 border-b flex items-center justify-between cursor-grab active:cursor-grabbing ${borderCls} ${
                      darkMode ? 'bg-slate-800' : 'bg-slate-100'
                    }`}
                  >
                    <span className="font-semibold text-xs truncate">
                      {tbl.schema}.{tbl.name}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {schemaPattern !== 'erd' ? (isFact ? 'FACT' : 'DIM') : `${tbl.rowCount}r`}
                    </span>
                  </div>
                  {modelLevel !== 'conceptual' && (
                    <div className="p-2 space-y-1 text-[11px]">
                      {tbl.columns.map((c) => (
                        <div key={c.name} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 min-w-0">
                            {c.primaryKey && <KeyRound className="w-3 h-3 text-amber-500 shrink-0" />}
                            <span className="font-mono truncate">
                              {c.name}
                              {c.foreignKey ? ' (FK)' : ''}
                            </span>
                          </div>
                          {modelLevel === 'physical' && (
                            <span className="text-[10px] text-slate-400 shrink-0">{c.typeName}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
