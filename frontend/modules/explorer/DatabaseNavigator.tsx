import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Columns3,
  Cpu,
  Database,
  Eye,
  FileCode2,
  FolderOpen,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Server,
  Shield,
  Table2,
  Trash2,
  Unplug,
} from 'lucide-react';
import type {
  ConnectionConfig,
  DatabasePrincipal,
  DatabaseRoutineObject,
  DriverInfo,
  SavedScript,
} from '../../shared/types';
import { resolveConnectorForDriver } from '../../shared/connectorRegistry';
import { ConnectorLogo } from '../connections/ConnectorLogo';
import { useI18n } from '../../shared/i18n';
import { api, type NavigatorSchema } from '../../services/api/client';

interface DatabaseNavigatorProps {
  connections: ConnectionConfig[];
  drivers: DriverInfo[];
  scripts: SavedScript[];
  darkMode: boolean;
  width?: number;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onSelectTable: (connectionId: string, schema: string, tableName: string) => void;
  onOpenSqlEditor: (connectionId: string, initialSql?: string, title?: string) => void;
  onNewConnection: () => void;
  onToggleConnection: (id: string) => Promise<void>;
  onDeleteConnection: (id: string) => Promise<void>;
  onDeleteScript: (id: string) => Promise<void>;
  refreshSignal: number;
}

export const DatabaseNavigator: React.FC<DatabaseNavigatorProps> = ({
  connections,
  drivers,
  scripts,
  darkMode,
  width = 280,
  collapsed = false,
  onToggleCollapse,
  onSelectTable,
  onOpenSqlEditor,
  onNewConnection,
  onToggleConnection,
  onDeleteConnection,
  onDeleteScript,
  refreshSignal,
}) => {
  const { t } = useI18n();
  const [sidebarTab, setSidebarTab] = useState<'navigator' | 'scripts'>('navigator');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedConns, setExpandedConns] = useState<Record<string, boolean>>({});
  const [expandedSchemas, setExpandedSchemas] = useState<Record<string, boolean>>({});
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [schemasByConn, setSchemasByConn] = useState<Record<string, NavigatorSchema[]>>({});
  const [routinesByConn, setRoutinesByConn] = useState<Record<string, DatabaseRoutineObject[]>>({});
  const [principalsByConn, setPrincipalsByConn] = useState<Record<string, DatabasePrincipal[]>>({});

  async function loadObjects(connId: string) {
    try {
      const res = await api.getConnectionObjects(connId);
      setSchemasByConn((prev) => ({ ...prev, [connId]: res.schemas }));
      setRoutinesByConn((prev) => ({ ...prev, [connId]: res.routines ?? [] }));
      setPrincipalsByConn((prev) => ({ ...prev, [connId]: res.principals ?? [] }));
      if (res.schemas[0]) {
        setExpandedSchemas((prev) => ({
          ...prev,
          [`${connId}:${res.schemas[0].name}`]: true,
        }));
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (connections.length > 0) {
      const first = connections[0];
      if (expandedConns[first.id] === undefined) {
        setExpandedConns((prev) => ({ ...prev, [first.id]: true }));
        if (first.connected) {
          loadObjects(first.id);
        }
      }
    }
  }, [connections]);

  useEffect(() => {
    Object.keys(expandedConns).forEach((cid) => {
      if (expandedConns[cid]) {
        loadObjects(cid);
      }
    });
  }, [refreshSignal]);

  function toggleConnExpand(conn: ConnectionConfig) {
    const next = !expandedConns[conn.id];
    setExpandedConns((prev) => ({ ...prev, [conn.id]: next }));
    if (next && conn.connected) {
      loadObjects(conn.id);
    }
  }

  const normalizedSearch = useMemo(() => searchQuery.trim().toLowerCase(), [searchQuery]);
  const borderCls = darkMode ? 'border-slate-700' : 'border-slate-200';

  if (collapsed) {
    return (
      <aside
        className={`w-10 shrink-0 flex flex-col items-center py-2 gap-2 border-r select-none ${borderCls} ${
          darkMode ? 'bg-slate-900 text-slate-300' : 'bg-white text-slate-700'
        }`}
      >
        {onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            className="p-1.5 rounded-md hover:bg-slate-500/15 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
            title={t('panel.expand_explorer')}
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}
        <button
          onClick={() => {
            setSidebarTab('navigator');
            onToggleCollapse?.();
          }}
          className="p-1.5 rounded-md hover:bg-slate-500/15 text-sky-600 dark:text-sky-400 cursor-pointer"
          title={t('explorer.tab.explorer')}
        >
          <Database className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            setSidebarTab('scripts');
            onToggleCollapse?.();
          }}
          className="p-1.5 rounded-md hover:bg-slate-500/15 text-slate-500 cursor-pointer"
          title={`${t('explorer.tab.scripts')} (${scripts.length})`}
        >
          <FileCode2 className="w-4 h-4" />
        </button>
      </aside>
    );
  }

  return (
    <aside
      style={{ width }}
      className={`shrink-0 flex flex-col border-r select-none ${borderCls} ${
        darkMode ? 'bg-slate-900 text-slate-200' : 'bg-white text-slate-800'
      }`}
    >
      {/* Sidebar Tabs + Collapse Control */}
      <div className={`flex items-center border-b text-xs font-medium ${borderCls}`}>
        <button
          onClick={() => setSidebarTab('navigator')}
          className={`flex-1 py-2 px-2 flex items-center justify-center gap-1.5 cursor-pointer border-b-2 whitespace-nowrap ${
            sidebarTab === 'navigator'
              ? 'border-sky-600 text-sky-600 dark:text-sky-400'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          {t('explorer.tab.explorer')}
        </button>
        <button
          onClick={() => setSidebarTab('scripts')}
          className={`flex-1 py-2 px-2 flex items-center justify-center gap-1.5 cursor-pointer border-b-2 whitespace-nowrap ${
            sidebarTab === 'scripts'
              ? 'border-sky-600 text-sky-600 dark:text-sky-400'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <FileCode2 className="w-3.5 h-3.5" />
          {t('explorer.tab.scripts')} ({scripts.length})
        </button>
        {onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            className="px-2 py-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-500/10 cursor-pointer shrink-0"
            title={t('panel.collapse_explorer')}
          >
            <PanelLeftClose className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Navigator Content */}
      {sidebarTab === 'navigator' ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className={`p-2 border-b space-y-1.5 ${borderCls}`}>
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-500 truncate">
                {t('explorer.title')} ({connections.length})
              </span>
              <button
                onClick={onNewConnection}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-600/10 text-sky-600 dark:text-sky-400 hover:bg-sky-600/20 font-medium cursor-pointer shrink-0"
                title={t('explorer.new_tooltip')}
              >
                <Plus className="w-3 h-3" />
                {t('explorer.new')}
              </button>
            </div>
            <div className="relative">
              <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('explorer.search_placeholder')}
                className={`w-full pl-7 pr-2 py-1 rounded border text-[11px] outline-none ${
                  darkMode
                    ? 'bg-slate-950 border-slate-700 text-slate-200 focus:border-sky-500'
                    : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-sky-600'
                }`}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto cb-scrollbar p-1.5 text-xs space-y-0.5">
            {connections.map((conn) => {
              const driver = drivers.find((d) => d.id === conn.driverId);
              const spec = resolveConnectorForDriver(conn.driverId, driver?.name || conn.name);
              const isOpen = Boolean(expandedConns[conn.id]);
              const schemas = schemasByConn[conn.id] ?? [];
              const routines = routinesByConn[conn.id] ?? [];
              const principals = principalsByConn[conn.id] ?? [];

              return (
                <div key={conn.id}>
                  <div
                    className={`group flex items-center justify-between px-1.5 py-1.5 rounded cursor-pointer ${
                      darkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                    }`}
                  >
                    <div
                      onClick={() => toggleConnExpand(conn)}
                      className="flex items-center gap-1.5 min-w-0 flex-1"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <ConnectorLogo
                        driverId={conn.driverId}
                        nameHint={conn.name}
                        darkMode={darkMode}
                        size={20}
                        className={conn.connected ? '' : 'opacity-45 grayscale'}
                      />
                      <span className="truncate font-medium">{conn.name}</span>
                    </div>

                    <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => onOpenSqlEditor(conn.id)}
                        className="p-0.5 rounded hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 cursor-pointer"
                        title={t('explorer.open_sql')}
                      >
                        <FileCode2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => loadObjects(conn.id)}
                        className="p-0.5 rounded hover:bg-slate-500/20 text-slate-400 cursor-pointer"
                        title={t('explorer.refresh')}
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onToggleConnection(conn.id)}
                        className="p-0.5 rounded hover:bg-slate-500/20 text-slate-400 cursor-pointer"
                        title={conn.connected ? t('explorer.disconnect') : t('explorer.connect')}
                      >
                        {conn.connected ? (
                          <Unplug className="w-3 h-3" />
                        ) : (
                          <Plug className="w-3 h-3 text-emerald-500" />
                        )}
                      </button>
                      <button
                        onClick={() => onDeleteConnection(conn.id)}
                        className="p-0.5 rounded hover:bg-rose-500/20 text-rose-500 cursor-pointer"
                        title={t('explorer.delete')}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Hierarchy: Server -> Instance -> Database -> Schemas & Objects */}
                  {isOpen && conn.connected && (
                    <div className="pl-3.5 space-y-0.5">
                      <div className="flex items-center gap-1.5 px-1.5 py-0.5 text-[11px] text-slate-500">
                        <ConnectorLogo
                          driverId={conn.driverId}
                          nameHint={conn.name}
                          darkMode={darkMode}
                          size={15}
                        />
                        <Server className="w-3 h-3 shrink-0 text-slate-400" />
                        <span className="truncate">
                          {conn.instanceName || conn.host}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 px-1.5 py-0.5 text-[11px] text-slate-500">
                        <ConnectorLogo
                          driverId={conn.driverId}
                          nameHint={conn.name}
                          darkMode={darkMode}
                          size={15}
                        />
                        <Database className="w-3 h-3 shrink-0" style={{ color: spec.primaryColor }} />
                        <span className="truncate font-medium">
                          {conn.databaseName}
                        </span>
                      </div>

                      {schemas.map((schema) => {
                        const sKey = `${conn.id}:${schema.name}`;
                        const sOpen = Boolean(expandedSchemas[sKey]) || normalizedSearch.length > 0;
                        const matchingTables = normalizedSearch
                          ? schema.tables.filter(
                              (t) =>
                                t.name.toLowerCase().includes(normalizedSearch) ||
                                t.columns.some((c) => c.name.toLowerCase().includes(normalizedSearch)),
                            )
                          : schema.tables;
                        const schemaRoutines = routines.filter(
                          (r) =>
                            r.schema.toLowerCase() === schema.name.toLowerCase() &&
                            (!normalizedSearch || r.name.toLowerCase().includes(normalizedSearch)),
                        );

                        return (
                          <div key={schema.name}>
                            <div
                              onClick={() =>
                                setExpandedSchemas((prev) => ({ ...prev, [sKey]: !sOpen }))
                              }
                              className={`flex items-center gap-1.5 px-1.5 py-1 rounded cursor-pointer ${
                                darkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                              }`}
                            >
                              {sOpen ? (
                                <ChevronDown className="w-3 h-3 text-slate-400" />
                              ) : (
                                <ChevronRight className="w-3 h-3 text-slate-400" />
                              )}
                              <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              <span className="truncate font-medium text-slate-600 dark:text-slate-300">
                                {schema.name}
                              </span>
                              <span className="text-[10px] text-slate-400 ml-auto tabular-nums">
                                {matchingTables.length}
                              </span>
                            </div>

                            {sOpen && (
                              <div className="pl-4 space-y-0.5">
                                {matchingTables.map((tbl) => {
                                  const tKey = `${conn.id}:${schema.name}:${tbl.name}`;
                                  const tOpen = Boolean(expandedTables[tKey]);
                                  return (
                                    <div key={tbl.name}>
                                      <div
                                        className={`flex items-center gap-1.5 px-1.5 py-1 rounded cursor-pointer ${
                                          darkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                                        }`}
                                      >
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setExpandedTables((prev) => ({
                                              ...prev,
                                              [tKey]: !tOpen,
                                            }));
                                          }}
                                          className="p-0.5 text-slate-400 cursor-pointer"
                                        >
                                          {tOpen ? (
                                            <ChevronDown className="w-3 h-3" />
                                          ) : (
                                            <ChevronRight className="w-3 h-3" />
                                          )}
                                        </button>
                                        <div
                                          onClick={() =>
                                            onSelectTable(conn.id, schema.name, tbl.name)
                                          }
                                          className="flex items-center gap-1.5 flex-1 min-w-0"
                                        >
                                          {tbl.type === 'VIEW' || tbl.type === 'MATERIALIZED_VIEW' ? (
                                            <Eye
                                              className="w-3.5 h-3.5 shrink-0"
                                              style={{ color: spec.primaryColor }}
                                            />
                                          ) : (
                                            <Table2
                                              className="w-3.5 h-3.5 shrink-0"
                                              style={{ color: spec.primaryColor }}
                                            />
                                          )}
                                          <span className="truncate">{tbl.name}</span>
                                          <span className="text-[10px] text-slate-400 ml-auto tabular-nums">
                                            {tbl.rowCount}
                                          </span>
                                        </div>
                                      </div>

                                      {tOpen && (
                                        <div className="pl-6 space-y-0.5 py-0.5">
                                          {tbl.columns.map((col) => (
                                            <div
                                              key={col.name}
                                              className="flex items-center gap-1.5 px-1.5 py-0.5 text-[11px] text-slate-500"
                                            >
                                              {col.primaryKey ? (
                                                <KeyRound className="w-3 h-3 text-amber-500 shrink-0" />
                                              ) : (
                                                <Columns3 className="w-3 h-3 text-slate-400 shrink-0" />
                                              )}
                                              <span className="truncate font-mono">{col.name}</span>
                                              <span className="text-[10px] text-slate-400 ml-auto">
                                                {col.typeName}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}

                                {/* Functions, Procedures, Packages, Triggers, Indexes, Sequences */}
                                {schemaRoutines.length > 0 && (
                                  <div className="pt-1">
                                    <button
                                      onClick={() =>
                                        setExpandedGroups((p) => ({
                                          ...p,
                                          [`${sKey}:routines`]: !p[`${sKey}:routines`],
                                        }))
                                      }
                                      className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded text-[11px] text-slate-500 hover:bg-slate-500/10 cursor-pointer"
                                    >
                                      {expandedGroups[`${sKey}:routines`] ? (
                                        <ChevronDown className="w-3 h-3" />
                                      ) : (
                                        <ChevronRight className="w-3 h-3" />
                                      )}
                                      <Cpu className="w-3 h-3" style={{ color: spec.primaryColor }} />
                                      <span className="truncate">{t('explorer.routines')}</span>
                                      <span className="ml-auto tabular-nums">{schemaRoutines.length}</span>
                                    </button>
                                    {(expandedGroups[`${sKey}:routines`] || normalizedSearch.length > 0) && (
                                      <div className="pl-5 space-y-0.5">
                                        {schemaRoutines.map((r) => (
                                          <button
                                            key={`${r.kind}-${r.name}`}
                                            onClick={() =>
                                              onOpenSqlEditor(conn.id, r.definition, `${r.name}.sql`)
                                            }
                                            className={`w-full flex items-center justify-between gap-1.5 px-1.5 py-1 rounded text-[11px] text-left cursor-pointer ${
                                              darkMode ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                                            }`}
                                            title={`${spec.name} · ${r.kind}: ${r.detail}`}
                                          >
                                            <span className="flex items-center gap-1.5 min-w-0">
                                              <Code2
                                                className="w-3 h-3 shrink-0"
                                                style={{ color: spec.primaryColor }}
                                              />
                                              <span className="truncate font-mono">{r.name}</span>
                                            </span>
                                            <span className="text-[10px] text-slate-400 shrink-0">
                                              {r.kind}
                                            </span>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {/* Users & Roles */}
                      {principals.length > 0 && (
                        <div>
                          <button
                            onClick={() =>
                              setExpandedGroups((p) => ({
                                ...p,
                                [`${conn.id}:principals`]: !p[`${conn.id}:principals`],
                              }))
                            }
                            className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded text-[11px] text-slate-500 hover:bg-slate-500/10 cursor-pointer"
                          >
                            {expandedGroups[`${conn.id}:principals`] ? (
                              <ChevronDown className="w-3 h-3" />
                            ) : (
                              <ChevronRight className="w-3 h-3" />
                            )}
                            <Shield className="w-3 h-3 text-emerald-600" />
                            <span>{t('explorer.principals')}</span>
                            <span className="ml-auto tabular-nums">{principals.length}</span>
                          </button>
                          {expandedGroups[`${conn.id}:principals`] && (
                            <div className="pl-6 space-y-0.5">
                              {principals.map((pr) => (
                                <div
                                  key={pr.name}
                                  className="flex items-center justify-between px-1.5 py-0.5 text-[11px] text-slate-500"
                                >
                                  <span className="font-mono truncate">{pr.name}</span>
                                  <span className="text-[10px] text-slate-400">{pr.kind}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Saved Scripts Tab */
        <div className="flex-1 overflow-y-auto cb-scrollbar p-2 space-y-1 text-xs">
          {scripts.length === 0 ? (
            <div className="p-6 text-center text-slate-400">
              {t('explorer.no_scripts')}
            </div>
          ) : (
            scripts.map((sc) => (
              <div
                key={sc.id}
                onClick={() =>
                  onOpenSqlEditor(
                    sc.connectionId || connections[0]?.id || '',
                    sc.content,
                    sc.name,
                  )
                }
                className={`group flex items-center justify-between px-2.5 py-2 rounded border cursor-pointer ${
                  darkMode
                    ? 'border-slate-800 hover:bg-slate-800'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FileCode2 className="w-4 h-4 text-sky-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium truncate">{sc.name}</div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {new Date(sc.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteScript(sc.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/20 text-rose-500 cursor-pointer"
                  title={t('explorer.delete_script')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </aside>
  );
};
