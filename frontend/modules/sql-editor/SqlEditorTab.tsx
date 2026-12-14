import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  Eraser,
  GripHorizontal,
  History,
  Play,
  Save,
  Sparkles,
  Star,
  Zap,
} from 'lucide-react';
import type {
  ConnectionConfig,
  ExplainPlanNode,
  SQLExecuteInfo,
  SqlHistoryEntry,
} from '../../shared/types';
import { api, type NavigatorSchema } from '../../services/api/client';
import { DataGridViewer } from '../explorer/DataGridViewer';
import { SqlCodeEditor } from './SqlCodeEditor';
import { ConnectorLogo } from '../connections/ConnectorLogo';
import { useI18n } from '../../shared/i18n';

interface SqlEditorTabProps {
  tabId: string;
  title: string;
  initialSql: string;
  initialConnectionId: string;
  connections: ConnectionConfig[];
  darkMode: boolean;
  onSaveScript: (name: string, connectionId: string, content: string) => Promise<void>;
}

const SAMPLE_SNIPPETS = [
  { label: 'SHOW TABLES', sql: 'SHOW TABLES;' },
  {
    label: 'SELECT Artists',
    sql: 'SELECT * FROM PUBLIC.ARTIST ORDER BY ARTIST_ID;',
  },
  {
    label: 'JOIN Albums & Artists',
    sql: 'SELECT a.ALBUM_ID, a.TITLE, ar.NAME AS ARTIST, a.RELEASE_YEAR\nFROM PUBLIC.ALBUM a\nJOIN PUBLIC.ARTIST ar ON a.ARTIST_ID = ar.ARTIST_ID\nORDER BY a.RELEASE_YEAR DESC;',
  },
  {
    label: 'Revenue Group By',
    sql: 'SELECT BILLING_COUNTRY, COUNT(*) AS INVOICES, SUM(TOTAL) AS REVENUE\nFROM PUBLIC.INVOICE\nGROUP BY BILLING_COUNTRY\nORDER BY REVENUE DESC;',
  },
];

export const SqlEditorTab: React.FC<SqlEditorTabProps> = ({
  title,
  initialSql,
  initialConnectionId,
  connections,
  darkMode,
  onSaveScript,
}) => {
  const { t } = useI18n();
  const [sql, setSql] = useState(initialSql);
  const [connectionId, setConnectionId] = useState(
    initialConnectionId || connections[0]?.id || '',
  );
  const [executing, setExecuting] = useState(false);
  const [execInfo, setExecInfo] = useState<SQLExecuteInfo | null>(null);
  const [explainNodes, setExplainNodes] = useState<ExplainPlanNode[] | null>(null);
  const [historyList, setHistoryList] = useState<SqlHistoryEntry[]>([]);
  const [bottomMode, setBottomMode] = useState<'results' | 'explain' | 'history'>('results');
  const [activeResultIdx, setActiveResultIdx] = useState(0);
  const [savingName, setSavingName] = useState<string | null>(null);
  const [schemas, setSchemas] = useState<NavigatorSchema[]>([]);
  const [editorPercent, setEditorPercent] = useState<number>(() => {
    const saved = Number(localStorage.getItem('cb_sql_editor_split_pct'));
    return Number.isFinite(saved) && saved >= 15 && saved <= 85 ? saved : 38;
  });
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);

  const updateSplitFromClientY = useCallback((clientY: number) => {
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.height <= 0) return;
    const minTopPx = 96;
    const minBottomPx = 110;
    const clampedPx = Math.min(
      Math.max(clientY - rect.top, minTopPx),
      Math.max(minTopPx, rect.height - minBottomPx),
    );
    const pct = Math.round((clampedPx / rect.height) * 1000) / 10;
    setEditorPercent(pct);
    localStorage.setItem('cb_sql_editor_split_pct', String(pct));
  }, []);

  useEffect(() => {
    if (!isDraggingSplit) return;
    const handlePointerMove = (e: PointerEvent) => {
      updateSplitFromClientY(e.clientY);
    };
    const handlePointerUp = () => {
      setIsDraggingSplit(false);
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isDraggingSplit, updateSplitFromClientY]);

  useEffect(() => {
    if (!connectionId) {
      setSchemas([]);
      return;
    }
    api
      .getConnectionObjects(connectionId)
      .then((res) => setSchemas(res.schemas))
      .catch(() => setSchemas([]));
  }, [connectionId]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api.getSqlHistory();
      setHistoryList(res.history);
    } catch {
      // ignore
    }
  }, []);

  async function runQuery(customSql?: string) {
    const targetSql = (customSql ?? sql).trim();
    if (!connectionId || !targetSql) return;
    setExecuting(true);
    setBottomMode('results');
    try {
      const res = await api.executeSql(connectionId, targetSql);
      setExecInfo(res);
      setActiveResultIdx(0);
      loadHistory();
    } catch (err) {
      setExecInfo({
        statusMessage: err instanceof Error ? err.message : 'Execution failed',
        duration: 0,
        results: [],
        error: err instanceof Error ? err.message : 'Execution failed',
      });
    } finally {
      setExecuting(false);
    }
  }

  async function runSelected() {
    const sel = window.getSelection()?.toString().trim();
    await runQuery(sel || sql);
  }

  async function runParallel() {
    const statements = sql
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!connectionId || statements.length === 0) return;
    setExecuting(true);
    setBottomMode('results');
    const started = performance.now();
    try {
      const responses = await Promise.all(
        statements.map((stmt) => api.executeSql(connectionId, stmt)),
      );
      const mergedResults = responses.flatMap((r) => r.results);
      const firstErr = responses.find((r) => r.error)?.error;
      const duration = Math.max(1, Math.round(performance.now() - started));
      setExecInfo({
        statusMessage: `Parallel execution: ${statements.length} statement(s) in ${duration} ms`,
        duration,
        results: mergedResults,
        error: firstErr,
      });
      setActiveResultIdx(0);
      loadHistory();
    } finally {
      setExecuting(false);
    }
  }

  async function runExplain() {
    if (!connectionId || !sql.trim()) return;
    const res = await api.explainSql(connectionId, sql);
    setExplainNodes(res.nodes);
    setBottomMode('explain');
  }

  async function handleSaveSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!savingName?.trim()) return;
    await onSaveScript(savingName.trim(), connectionId, sql);
    setSavingName(null);
  }

  const borderCls = darkMode ? 'border-slate-700' : 'border-slate-200';

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* SQL Editor Toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b ${borderCls} ${
          darkMode ? 'bg-slate-900' : 'bg-slate-50'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => runQuery()}
            disabled={executing || !connectionId}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm cursor-pointer whitespace-nowrap"
            title={t('sql.execute_tip')}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {executing ? t('sql.running') : t('sql.execute')}
          </button>

          <button
            onClick={runSelected}
            disabled={executing || !connectionId}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer whitespace-nowrap ${
              darkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
            }`}
            title={t('sql.selection_tip')}
          >
            {t('sql.selection')}
          </button>

          <button
            onClick={runParallel}
            disabled={executing || !connectionId}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer whitespace-nowrap ${
              darkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
            }`}
            title={t('sql.parallel_tip')}
          >
            <Zap className="w-3 h-3 text-amber-500" />
            {t('sql.parallel')}
          </button>

          <button
            onClick={runExplain}
            disabled={!connectionId || !sql.trim()}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer whitespace-nowrap ${
              darkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
            }`}
            title={t('sql.explain_tip')}
          >
            <Activity className="w-3 h-3 text-sky-500" />
            {t('sql.explain')}
          </button>

          <div className="flex items-center gap-1.5 ml-1">
            {(() => {
              const activeConn = connections.find((c) => c.id === connectionId);
              return activeConn ? (
                <ConnectorLogo
                  driverId={activeConn.driverId}
                  nameHint={activeConn.name}
                  darkMode={darkMode}
                  size={22}
                />
              ) : (
                <Database className="w-3.5 h-3.5 text-slate-400" />
              );
            })()}
            <select
              value={connectionId}
              onChange={(e) => setConnectionId(e.target.value)}
              className={`px-2 py-1 rounded border text-xs outline-none ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200'
                  : 'bg-white border-slate-300 text-slate-800'
              }`}
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={() => setSavingName(title.endsWith('.sql') ? title : `${title}.sql`)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs cursor-pointer whitespace-nowrap ${
              darkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 hover:bg-white text-slate-700'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            {t('sql.save')}
          </button>

          <button
            onClick={() => setSql('')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-xs cursor-pointer ${
              darkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                : 'border-slate-300 hover:bg-white text-slate-600'
            }`}
            title={t('sql.clear_tip')}
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[11px]">
          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
          <span className="text-slate-400">{t('sql.snippets')}</span>
          {SAMPLE_SNIPPETS.map((sn) => (
            <button
              key={sn.label}
              onClick={() => setSql(sn.sql)}
              className={`px-2 py-0.5 rounded border cursor-pointer whitespace-nowrap ${
                darkMode
                  ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                  : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-600'
              }`}
            >
              {sn.label}
            </button>
          ))}
        </div>
      </div>

      {/* Inline Save Script prompt */}
      {savingName !== null && (
        <form
          onSubmit={handleSaveSubmit}
          className={`flex items-center gap-2 px-3 py-2 border-b text-xs ${borderCls} ${
            darkMode ? 'bg-slate-800' : 'bg-sky-50'
          }`}
        >
          <span className="font-medium">{t('sql.script_name')}</span>
          <input
            autoFocus
            value={savingName}
            onChange={(e) => setSavingName(e.target.value)}
            placeholder={t('sql.save_placeholder')}
            className={`px-2 py-1 rounded border text-xs w-64 ${
              darkMode
                ? 'bg-slate-900 border-slate-700 text-white'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          />
          <button
            type="submit"
            className="px-3 py-1 rounded bg-sky-600 text-white font-medium hover:bg-sky-700 cursor-pointer"
          >
            {t('sql.save_confirm')}
          </button>
          <button
            type="button"
            onClick={() => setSavingName(null)}
            className="px-2 py-1 rounded border border-slate-400/40 cursor-pointer"
          >
            {t('sql.cancel')}
          </button>
        </form>
      )}

      {/* Resizable Split Workspace: SQL Editor (top) + Results/Explain/History (bottom) */}
      <div ref={splitContainerRef} className="flex-1 flex flex-col min-h-0">
        <div style={{ height: `${editorPercent}%` }} className="min-h-24 shrink-0">
          <SqlCodeEditor
            value={sql}
            onChange={setSql}
            onExecute={() => runQuery()}
            schemas={schemas}
            darkMode={darkMode}
          />
        </div>

        {/* Draggable Horizontal Splitter */}
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize SQL editor and results panel"
          aria-valuenow={Math.round(editorPercent)}
          aria-valuemin={15}
          aria-valuemax={85}
          tabIndex={0}
          title={t('sql.split_tooltip')}
          onPointerDown={(e) => {
            e.preventDefault();
            setIsDraggingSplit(true);
          }}
          onDoubleClick={() => {
            setEditorPercent(38);
            localStorage.setItem('cb_sql_editor_split_pct', '38');
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const delta = e.key === 'ArrowUp' ? -4 : 4;
              setEditorPercent((prev) => {
                const next = Math.min(85, Math.max(15, prev + delta));
                localStorage.setItem('cb_sql_editor_split_pct', String(next));
                return next;
              });
            }
          }}
          className={`group relative h-2 shrink-0 flex items-center justify-center border-y cursor-row-resize select-none transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${borderCls} ${
            isDraggingSplit
              ? 'bg-sky-500/25 border-sky-500'
              : darkMode
                ? 'bg-slate-900 hover:bg-slate-800'
                : 'bg-slate-100 hover:bg-slate-200'
          }`}
        >
          <GripHorizontal
            className={`w-4 h-3 transition-colors ${
              isDraggingSplit
                ? 'text-sky-500'
                : darkMode
                  ? 'text-slate-600 group-hover:text-sky-400'
                  : 'text-slate-400 group-hover:text-sky-600'
            }`}
          />
        </div>

        {/* Bottom Panel: Results / Explain Plan / SQL History */}
        <div className="flex-1 flex flex-col min-h-0">
          <div
            className={`flex items-center justify-between px-3 py-1.5 border-b text-xs ${borderCls} ${
              darkMode ? 'bg-slate-900 text-slate-300' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-1">
              {bottomMode === 'results' &&
                execInfo?.results.map((res, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActiveResultIdx(idx)}
                    className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                      activeResultIdx === idx
                        ? darkMode
                          ? 'bg-slate-800 text-sky-400 border border-slate-700'
                          : 'bg-white text-sky-700 border border-slate-300 shadow-2xs'
                        : 'hover:bg-slate-500/10 text-slate-500'
                    }`}
                  >
                    {res.title}
                  </button>
                ))}

              <button
                onClick={() => setBottomMode('results')}
                className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  bottomMode === 'results' && (!execInfo || execInfo.results.length === 0)
                    ? darkMode
                      ? 'bg-slate-800 text-sky-400'
                      : 'bg-white text-sky-700 shadow-2xs'
                    : 'text-slate-500 hover:bg-slate-500/10'
                }`}
              >
                {t('sql.results')}
              </button>

              <button
                onClick={runExplain}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  bottomMode === 'explain'
                    ? darkMode
                      ? 'bg-slate-800 text-sky-400'
                      : 'bg-white text-sky-700 shadow-2xs'
                    : 'text-slate-500 hover:bg-slate-500/10'
                }`}
              >
                <Activity className="w-3 h-3" />
                {t('sql.execution_plan')}
              </button>

              <button
                onClick={() => {
                  loadHistory();
                  setBottomMode('history');
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  bottomMode === 'history'
                    ? darkMode
                      ? 'bg-slate-800 text-sky-400'
                      : 'bg-white text-sky-700 shadow-2xs'
                    : 'text-slate-500 hover:bg-slate-500/10'
                }`}
              >
                <History className="w-3 h-3" />
                {t('sql.history')} ({historyList.length})
              </button>
            </div>

            {execInfo && (
              <div className="flex items-center gap-1.5 tabular-nums">
                {execInfo.error ? (
                  <span className="inline-flex items-center gap-1 text-rose-500 font-medium">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {execInfo.error}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {execInfo.statusMessage}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-auto cb-scrollbar">
            {bottomMode === 'explain' ? (
              <div className="p-4 space-y-3 text-xs">
                <div className="font-semibold">{t('sql.explain_heading')}</div>
                <table className={`w-full text-left border-collapse border ${borderCls}`}>
                  <thead>
                    <tr className={`border-b ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-slate-50'}`}>
                      <th className="py-2 px-3">{t('sql.explain_step')}</th>
                      <th className="py-2 px-3">{t('sql.explain_op')}</th>
                      <th className="py-2 px-3">{t('sql.explain_obj')}</th>
                      <th className="py-2 px-3 text-right">{t('sql.explain_cost')}</th>
                      <th className="py-2 px-3 text-right">{t('sql.explain_rows')}</th>
                      <th className="py-2 px-3">{t('sql.explain_notes')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(explainNodes ?? []).map((n) => (
                      <tr key={n.id} className={`border-b ${borderCls}`}>
                        <td className="py-2 px-3 font-mono text-slate-400">{n.id}</td>
                        <td className="py-2 px-3 font-semibold text-sky-600 dark:text-sky-400">
                          {n.operation}
                        </td>
                        <td className="py-2 px-3 font-mono">{n.objectName}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{n.cost}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{n.estimatedRows}</td>
                        <td className="py-2 px-3 text-slate-500">{n.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : bottomMode === 'history' ? (
              <div className="p-4 space-y-2 text-xs">
                {historyList.length === 0 ? (
                  <div className="text-slate-400 text-center py-6">
                    {t('sql.no_history')}
                  </div>
                ) : (
                  historyList.map((h) => (
                    <div
                      key={h.id}
                      className={`flex items-center justify-between gap-3 p-2.5 rounded border ${borderCls} ${
                        darkMode ? 'bg-slate-900' : 'bg-slate-50'
                      }`}
                    >
                      <button
                        onClick={async () => {
                          await api.toggleSqlFavorite(h.id);
                          loadHistory();
                        }}
                        className="p-1 cursor-pointer"
                        title={t('sql.toggle_fav')}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            h.favorite ? 'text-amber-500 fill-amber-500' : 'text-slate-400'
                          }`}
                        />
                      </button>
                      <div
                        onClick={() => setSql(h.sql)}
                        className="flex-1 min-w-0 cursor-pointer"
                        title={t('sql.load_editor')}
                      >
                        <div className="font-mono truncate">{h.sql}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {h.connectionName} · {h.durationMs} ms · {h.rowCount} {t('sql.rows')} ·{' '}
                          {new Date(h.executedAt).toLocaleTimeString()}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : !execInfo ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-2 p-6">
                <Play className="w-7 h-7 opacity-30" />
                <p>
                  {t('sql.empty_hint_pre')} <strong>{t('sql.execute')}</strong> {t('sql.empty_hint_mid')}{' '}
                  <kbd className="px-1.5 py-0.5 rounded border border-slate-400/40 font-mono">
                    Ctrl+Enter
                  </kbd>{' '}
                  {t('sql.empty_hint_post')}
                </p>
              </div>
            ) : execInfo.error && execInfo.results.length === 0 ? (
              <div className="p-4 m-4 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-mono">
                {t('sql.error_prefix')} {execInfo.error}
              </div>
            ) : execInfo.results[activeResultIdx]?.resultSet ? (
              <DataGridViewer
                connectionId={connectionId}
                resultSet={execInfo.results[activeResultIdx].resultSet!}
                darkMode={darkMode}
                onRefreshData={() => runQuery()}
              />
            ) : execInfo.results[activeResultIdx] ? (
              <div className="p-6 text-xs space-y-2">
                <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {t('sql.stmt_ok')}
                </div>
                <div className="text-slate-500 tabular-nums">
                  {t('sql.affected_rows')} {execInfo.results[activeResultIdx].updateRowCount ?? 0}
                </div>
                <pre
                  className={`p-3 rounded border font-mono ${
                    darkMode ? 'bg-slate-900 border-slate-700' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  {execInfo.results[activeResultIdx].sourceQuery}
                </pre>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
