import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  Eraser,
  Eye,
  EyeOff,
  GitCompare,
  GripHorizontal,
  History,
  Link2,
  Lock,
  Map,
  Maximize2,
  MessageSquareText,
  Minimize2,
  MoreHorizontal,
  Play,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Square,
  Star,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type {
  ComputeWarehouse,
  ConnectionConfig,
  EditorLanguage,
  ExplainPlanNode,
  NotebookErrorOutput,
  NotebookOutput,
  SQLExecuteInfo,
  SqlHistoryEntry,
} from '../../shared/types';
import { api, type NavigatorSchema } from '../../services/api/client';
import { DataGridViewer } from '../explorer/DataGridViewer';
import { SqlCodeEditor, type MonacoEditorHandle } from './SqlCodeEditor';
import { ConnectorLogo } from '../connections/ConnectorLogo';
import { parseConnectionUri } from '../../shared/connectionUriParser';
import { useI18n } from '../../shared/i18n';
import {
  dispatchSqlEditorExecution,
  getEditorLanguageLabel,
  type DispatchMessage,
} from '../editor/executionDispatcher';
import {
  ExecutionConsole,
  MessagesPanel,
  StructuredErrorCard,
} from '../editor/ExecutionConsole';
import {
  MarkdownRenderer,
  MarkdownViewToggle,
  type MarkdownViewMode,
} from '../editor/MarkdownRenderer';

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

function formatSqlClient(sql: string): string {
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
    .replace(
      /\b(select|from|where|join|on|group by|order by|having|limit|offset|as|distinct|desc|asc)\b/gi,
      (m) => m.toUpperCase(),
    );
  return out
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SqlEditorTab: React.FC<SqlEditorTabProps> = ({
  title,
  initialSql,
  initialConnectionId,
  connections,
  darkMode,
  onSaveScript,
}) => {
  const { t, lang } = useI18n();
  const [sql, setSql] = useState(initialSql);
  const [editorLanguage, setEditorLanguage] = useState<EditorLanguage>('sql');
  const [mdViewMode, setMdViewMode] = useState<MarkdownViewMode>('split');
  const [showMinimap, setShowMinimap] = useState<boolean>(() => {
    return localStorage.getItem('fb_editor_minimap') === '1';
  });
  const [cursorInfo, setCursorInfo] = useState({ line: 1, column: 1, selectionLength: 0 });
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [lastStatus, setLastStatus] = useState<'idle' | 'running' | 'ok' | 'error' | 'preview'>('idle');
  const [consoleOutputs, setConsoleOutputs] = useState<NotebookOutput[]>([]);
  const [messages, setMessages] = useState<DispatchMessage[]>([]);
  const [errors, setErrors] = useState<NotebookErrorOutput[]>([]);
  const [connectionId, setConnectionId] = useState(
    initialConnectionId || connections[0]?.id || '',
  );
  const [showQuickUri, setShowQuickUri] = useState(false);
  const [quickUri, setQuickUri] = useState('');
  const [revealQuickUri, setRevealQuickUri] = useState(false);
  const [warehouses, setWarehouses] = useState<ComputeWarehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState<string>('wh-analytics-xs');
  const [executing, setExecuting] = useState(false);
  const [execInfo, setExecInfo] = useState<SQLExecuteInfo | null>(null);
  const [explainNodes, setExplainNodes] = useState<ExplainPlanNode[] | null>(null);
  const [historyList, setHistoryList] = useState<SqlHistoryEntry[]>([]);
  const [comparePlanIds, setComparePlanIds] = useState<string[]>([]);
  const [bottomMode, setBottomMode] = useState<
    'results' | 'messages' | 'errors' | 'explain' | 'history'
  >('results');
  const [activeResultIdx, setActiveResultIdx] = useState(0);
  const [savingName, setSavingName] = useState<string | null>(null);
  const [schemas, setSchemas] = useState<NavigatorSchema[]>([]);
  const [editorPercent, setEditorPercent] = useState<number>(() => {
    const saved = Number(localStorage.getItem('cb_sql_editor_split_pct'));
    return Number.isFinite(saved) && saved >= 15 && saved <= 85 ? saved : 54;
  });
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [showSnippets, setShowSnippets] = useState<boolean>(() => {
    return localStorage.getItem('fb_sql_show_snippets') === '1';
  });
  const [focusMode, setFocusMode] = useState(false);
  const [resultsCollapsed, setResultsCollapsed] = useState(false);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MonacoEditorHandle | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeExecutionIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!showToolsMenu && !focusMode) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (showToolsMenu && toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setShowToolsMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showToolsMenu) {
          setShowToolsMenu(false);
        } else if (focusMode) {
          setFocusMode(false);
        }
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showToolsMenu, focusMode]);

  const toggleSnippets = useCallback(() => {
    setShowSnippets((prev) => {
      const next = !prev;
      localStorage.setItem('fb_sql_show_snippets', next ? '1' : '0');
      return next;
    });
  }, []);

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
    api
      .getComputeWarehouses()
      .then((res) => {
        setWarehouses(res.warehouses);
        if (res.warehouses[0]) setWarehouseId(res.warehouses[0].id);
      })
      .catch(() => {});
  }, []);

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

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const activeWarehouse = warehouses.find((w) => w.id === warehouseId);

  async function runQuery(customSql?: string, targetConnId?: string, overrideLang?: EditorLanguage) {
    const targetSql = (customSql ?? sql).trim();
    const cid = targetConnId || connectionId;
    const langToUse = overrideLang ?? editorLanguage;
    if (!targetSql) return;

    const controller = new AbortController();
    const executionId = `exec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    abortControllerRef.current = controller;
    activeExecutionIdRef.current = executionId;

    setExecuting(true);
    setLastStatus('running');
    try {
      const limit = activeWarehouse?.maxRows ?? 500;
      const trimmedQuickUri = quickUri.trim();
      const dispatched = await dispatchSqlEditorExecution({
        source: targetSql,
        selectedLanguage: langToUse,
        connectionId: cid,
        connectionUri: trimmedQuickUri || undefined,
        limit,
        warehouseId,
        executionId,
        signal: controller.signal,
      });

      setLastDurationMs(dispatched.durationMs);
      setMessages((prev) => [...dispatched.messages, ...prev].slice(0, 50));

      if (dispatched.kind === 'sql' && dispatched.sqlInfo) {
        setExecInfo(dispatched.sqlInfo);
        setConsoleOutputs([]);
        if (dispatched.sqlInfo.explainNodes) setExplainNodes(dispatched.sqlInfo.explainNodes);
        setActiveResultIdx(0);
        loadHistory();
        if (dispatched.errorOutput) {
          setErrors([dispatched.errorOutput]);
          setLastStatus('error');
          setBottomMode('errors');
        } else {
          setErrors([]);
          setLastStatus('ok');
          setBottomMode('results');
        }
      } else {
        setExecInfo(null);
        setConsoleOutputs(dispatched.outputs);
        if (dispatched.errorOutput) {
          setErrors([dispatched.errorOutput]);
          setLastStatus('error');
          setBottomMode('errors');
        } else {
          setErrors([]);
          setLastStatus(dispatched.status === 'preview' ? 'preview' : 'ok');
          setBottomMode('results');
        }
      }
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      const errMsg = isAbort
        ? lang === 'fr'
          ? 'Requête annulée par l’utilisateur'
          : 'Query cancelled by user'
        : err instanceof Error
          ? err.message
          : 'Execution failed';
      const errOut: NotebookErrorOutput = {
        output_type: 'error',
        ename: isAbort ? 'QueryCancelledError' : 'DatabaseExecutionError',
        evalue: errMsg,
        engine: 'ForgeBox Execution Dispatcher',
        traceback: [errMsg],
      };
      setErrors([errOut]);
      setConsoleOutputs([errOut]);
      setLastStatus('error');
      setBottomMode('errors');
      setMessages((prev) => [
        {
          level: isAbort ? 'warning' : 'error',
          engine: 'ForgeBox Execution Dispatcher',
          text: errMsg,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
      setExecInfo({
        statusMessage: errMsg,
        duration: 0,
        results: [],
        cancelled: isAbort,
        error: errMsg,
      });
    } finally {
      setExecuting(false);
      abortControllerRef.current = null;
      activeExecutionIdRef.current = null;
    }
  }

  async function cancelActiveQuery() {
    if (activeExecutionIdRef.current) {
      api.cancelSql(activeExecutionIdRef.current).catch(() => {});
    }
    abortControllerRef.current?.abort();
  }

  async function runSelected() {
    const monacoSel = editorRef.current?.getSelectedText()?.trim();
    const domSel = window.getSelection()?.toString().trim();
    await runQuery(monacoSel || domSel || sql);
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
        statements.map((stmt) =>
          api.executeSql(connectionId, stmt, activeWarehouse?.maxRows ?? 500, { warehouseId }),
        ),
      );
      const mergedResults = responses.flatMap((r) => r.results);
      const firstErr = responses.find((r) => r.error)?.error;
      const duration = Math.max(1, Math.round(performance.now() - started));
      setExecInfo({
        statusMessage: `Parallel execution: ${statements.length} statement(s) in ${duration} ms`,
        duration,
        results: mergedResults,
        error: firstErr,
        warehouseName: activeWarehouse ? `${activeWarehouse.name} (${activeWarehouse.size})` : undefined,
      });
      setActiveResultIdx(0);
      loadHistory();
    } finally {
      setExecuting(false);
    }
  }

  async function runExplain() {
    if (!connectionId || !sql.trim() || editorLanguage !== 'sql') return;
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

  function toggleComparePlan(id: string) {
    setComparePlanIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  }

  const comparedEntries = comparePlanIds
    .map((id) => historyList.find((h) => h.id === id))
    .filter((x): x is SqlHistoryEntry => Boolean(x));

  const borderCls = darkMode ? 'border-slate-700' : 'border-slate-200';

  const menuItemCls = `w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-left text-xs transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
    darkMode ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
  }`;

  const compactBtnCls = `inline-flex items-center justify-center gap-1 px-2 py-1 rounded border text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
    darkMode
      ? 'border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-200'
      : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
  }`;

  return (
    <div
      className={
        focusMode
          ? `fixed inset-0 z-40 flex flex-col h-screen w-screen min-h-0 ${
              darkMode ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'
            }`
          : 'flex flex-col h-full min-h-0'
      }
    >
      {/* Row 1: Single Compact SQL Editor Toolbar */}
      <div
        className={`flex items-center justify-between gap-1 px-2 py-1 min-h-9 border-b shrink-0 ${borderCls} ${
          darkMode ? 'bg-slate-900' : 'bg-slate-50'
        }`}
      >
        {/* Scrollable Left Primary Controls (keeps dropdown menu pinned outside overflow) */}
        <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto cb-scrollbar flex-nowrap">
          <button
            onClick={() => {
              setResultsCollapsed(false);
              runQuery();
            }}
            disabled={executing || (editorLanguage === 'sql' && !connectionId)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
            title={t('sql.execute_tip')}
          >
            <Play className="w-3 h-3 fill-current" />
            <span>{executing ? t('sql.running') : t('sql.execute')}</span>
          </button>

          {executing && (
            <button
              onClick={cancelActiveQuery}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              title={lang === 'fr' ? 'Annuler la requête en cours' : 'Cancel running query'}
            >
              <Square className="w-3 h-3 fill-current" />
              <span className="hidden sm:inline">{t('sql.cancel')}</span>
            </button>
          )}

          {/* Language Selector */}
          <select
            aria-label="Langage de l’éditeur"
            value={editorLanguage}
            onChange={(e) => setEditorLanguage(e.target.value as EditorLanguage)}
            className={`px-1.5 py-1 rounded border text-xs font-mono font-semibold outline-none cursor-pointer shrink-0 ${
              darkMode
                ? 'bg-slate-800 border-slate-700 text-sky-300'
                : 'bg-white border-slate-300 text-sky-800'
            }`}
          >
            <option value="sql">SQL</option>
            <option value="python">Python</option>
            <option value="markdown">Markdown</option>
            <option value="json">JSON</option>
            <option value="shell">Shell</option>
            <option value="magic">Magic</option>
          </select>

          {editorLanguage === 'markdown' && (
            <div className="shrink-0">
              <MarkdownViewToggle
                mode={mdViewMode}
                onChange={setMdViewMode}
                darkMode={darkMode}
              />
            </div>
          )}

          {/* Target Connection Selector */}
          <div className="flex items-center gap-1 shrink-0 ml-0.5">
            {(() => {
              const activeConn = connections.find((c) => c.id === connectionId);
              return activeConn ? (
                <ConnectorLogo
                  driverId={activeConn.driverId}
                  nameHint={activeConn.name}
                  darkMode={darkMode}
                  size={18}
                />
              ) : (
                <Database className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              );
            })()}
            <select
              aria-label={lang === 'fr' ? 'Connexion cible' : 'Target connection'}
              value={connectionId}
              onChange={(e) => setConnectionId(e.target.value)}
              className={`max-w-36 sm:max-w-44 truncate px-1.5 py-1 rounded border text-xs outline-none cursor-pointer ${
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

            <button
              type="button"
              onClick={() => setShowQuickUri((v) => !v)}
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded border text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                quickUri.trim() || showQuickUri
                  ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-400'
                  : darkMode
                    ? 'border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-300'
                    : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-600'
              }`}
              title={t('conn.uri_quick_placeholder')}
              aria-label={t('conn.uri_quick')}
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Snowflake-style Compute Warehouse Selector */}
          {warehouses.length > 0 && (
            <div
              className="flex items-center gap-1 shrink-0"
              title={
                activeWarehouse
                  ? `Quota: ${activeWarehouse.maxRows} rows · Timeout ${activeWarehouse.statementTimeoutMs / 1000}s · Concurrency ${activeWarehouse.runningQueries}/${activeWarehouse.maxConcurrency}`
                  : ''
              }
            >
              <Cpu className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
              <select
                aria-label="Compute Warehouse"
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className={`max-w-32 sm:max-w-44 truncate px-1.5 py-1 rounded border text-xs font-mono outline-none cursor-pointer ${
                  darkMode
                    ? 'bg-slate-800 border-slate-700 text-cyan-300'
                    : 'bg-white border-slate-300 text-sky-800'
                }`}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.size})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Save Script */}
          <button
            type="button"
            onClick={() => setSavingName('')}
            className={compactBtnCls}
            title={t('sql.save')}
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">{t('sql.save')}</span>
          </button>
        </div>

        {/* Right Pinned Actions: Outils Menu, Snippets Toggle, Fullscreen Focus */}
        <div className={`flex items-center gap-1 shrink-0 pl-1.5 border-l ${borderCls}`}>
          {/* Secondary Actions Dropdown ("Outils") */}
          <div ref={toolsMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowToolsMenu((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={showToolsMenu}
              className={`${compactBtnCls} ${
                showToolsMenu
                  ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-400'
                  : ''
              }`}
              title={lang === 'fr' ? 'Plus d’outils (Sélection, Parallèle, Plan, Formater...)' : 'More tools (Selection, Parallel, Explain, Format...)'}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{lang === 'fr' ? 'Outils' : 'Tools'}</span>
            </button>

            {showToolsMenu && (
              <div
                role="menu"
                className={`absolute right-0 top-full mt-1 w-56 p-1 rounded-lg border shadow-lg z-50 ${borderCls} ${
                  darkMode ? 'bg-slate-900' : 'bg-white'
                }`}
              >
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setResultsCollapsed(false);
                    runSelected();
                  }}
                  disabled={executing || (editorLanguage === 'sql' && !connectionId)}
                  className={menuItemCls}
                  title={t('sql.selection_tip')}
                >
                  <span className="flex items-center gap-2">
                    <Play className="w-3.5 h-3.5 text-sky-500" />
                    {t('sql.selection')}
                  </span>
                </button>

                {editorLanguage === 'sql' && (
                  <>
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setShowToolsMenu(false);
                        setResultsCollapsed(false);
                        runParallel();
                      }}
                      disabled={executing || !connectionId}
                      className={menuItemCls}
                      title={t('sql.parallel_tip')}
                    >
                      <span className="flex items-center gap-2">
                        <Zap className="w-3.5 h-3.5 text-amber-500" />
                        {t('sql.parallel')}
                      </span>
                    </button>

                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setShowToolsMenu(false);
                        setResultsCollapsed(false);
                        runExplain();
                      }}
                      disabled={!connectionId || !sql.trim()}
                      className={menuItemCls}
                      title={t('sql.explain_tip')}
                    >
                      <span className="flex items-center gap-2">
                        <Activity className="w-3.5 h-3.5 text-sky-500" />
                        {t('sql.explain')}
                      </span>
                    </button>
                  </>
                )}

                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setShowToolsMenu(false);
                    if (editorLanguage === 'sql') {
                      setSql((prev) => formatSqlClient(prev));
                    } else {
                      editorRef.current?.formatDocument();
                    }
                  }}
                  disabled={!sql.trim()}
                  className={menuItemCls}
                >
                  <span className="flex items-center gap-2">
                    <Wand2 className="w-3.5 h-3.5 text-indigo-500" />
                    {lang === 'fr' ? 'Formater' : 'Format'}
                  </span>
                </button>

                <div className={`my-1 border-t ${borderCls}`} />

                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setShowToolsMenu(false);
                    editorRef.current?.openFind();
                  }}
                  className={menuItemCls}
                >
                  <span className="flex items-center gap-2">
                    <Search className="w-3.5 h-3.5 text-slate-400" />
                    {lang === 'fr' ? 'Rechercher / Remplacer' : 'Find / Replace'}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">Ctrl+F</span>
                </button>

                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setShowMinimap((prev) => {
                      const next = !prev;
                      localStorage.setItem('fb_editor_minimap', next ? '1' : '0');
                      return next;
                    });
                    setShowToolsMenu(false);
                  }}
                  className={menuItemCls}
                >
                  <span className="flex items-center gap-2">
                    <Map className="w-3.5 h-3.5 text-slate-400" />
                    Minimap
                  </span>
                  {showMinimap && <Check className="w-3.5 h-3.5 text-sky-500" />}
                </button>

                <div className={`my-1 border-t ${borderCls}`} />

                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setSql('');
                  }}
                  className={`${menuItemCls} ${
                    darkMode ? 'hover:bg-rose-500/15 hover:text-rose-300' : 'hover:bg-rose-50 hover:text-rose-600'
                  }`}
                  title={t('sql.clear_tip')}
                >
                  <span className="flex items-center gap-2">
                    <Eraser className="w-3.5 h-3.5" />
                    {lang === 'fr' ? 'Effacer l’éditeur' : 'Clear editor'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Toggle Snippets Row */}
          <button
            type="button"
            onClick={toggleSnippets}
            aria-expanded={showSnippets}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              showSnippets
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : darkMode
                  ? 'border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-300'
                  : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-600'
            }`}
            title={
              showSnippets
                ? lang === 'fr'
                  ? 'Masquer les snippets'
                  : 'Hide snippets'
                : lang === 'fr'
                  ? 'Afficher les snippets'
                  : 'Show snippets'
            }
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span className="hidden lg:inline">{t('sql.snippets')}</span>
          </button>

          {/* Toggle Fullscreen Focus Mode */}
          <button
            type="button"
            onClick={() => setFocusMode((v) => !v)}
            className={`inline-flex items-center justify-center p-1 rounded border text-xs cursor-pointer shrink-0 transition-colors ${
              focusMode
                ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-400'
                : darkMode
                  ? 'border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-300'
                  : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-600'
            }`}
            title={
              focusMode
                ? lang === 'fr'
                  ? 'Quitter le mode plein écran (Échap)'
                  : 'Exit fullscreen editor (Esc)'
                : lang === 'fr'
                  ? 'Agrandir l’éditeur en plein écran'
                  : 'Expand editor fullscreen'
            }
            aria-label={focusMode ? 'Exit fullscreen editor' : 'Fullscreen editor'}
          >
            {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Row 2 (Optional): Quick URI Inline Bar */}
      {showQuickUri && (
        <div
          className={`flex items-center gap-1.5 px-2 py-1 border-b shrink-0 ${borderCls} ${
            darkMode ? 'bg-slate-900/80' : 'bg-slate-50/90'
          }`}
        >
          <Link2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          <input
            type={revealQuickUri ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            value={quickUri}
            onChange={(e) => setQuickUri(e.target.value)}
            placeholder={t('conn.uri_quick_placeholder')}
            className={`flex-1 min-w-0 max-w-lg px-2 py-0.5 rounded border text-[11px] font-mono outline-none ${
              darkMode
                ? 'bg-slate-950 border-slate-700 text-slate-100 focus:border-sky-500'
                : 'bg-white border-slate-300 text-slate-900 focus:border-sky-600'
            }`}
          />
          <button
            type="button"
            onClick={() => setRevealQuickUri((v) => !v)}
            className="p-1 rounded hover:bg-slate-500/10 text-slate-500 cursor-pointer shrink-0"
            title={revealQuickUri ? t('conn.uri_hide') : t('conn.uri_show')}
          >
            {revealQuickUri ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          </button>
          {quickUri && (
            <button
              type="button"
              onClick={() => setQuickUri('')}
              className="p-1 rounded hover:bg-rose-500/10 text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
              title={t('conn.uri_clear')}
            >
              <X className="w-3 h-3" />
            </button>
          )}
          {quickUri.trim() && (() => {
            const p = parseConnectionUri(quickUri.trim());
            return p.ok ? (
              <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                {p.engineLabel}
              </span>
            ) : (
              <span
                className="text-[10px] font-medium text-rose-500 whitespace-nowrap max-w-36 truncate shrink-0"
                title={p.error}
              >
                URI invalide
              </span>
            );
          })()}
          <button
            type="button"
            onClick={() => setShowQuickUri(false)}
            className="ml-auto p-0.5 rounded hover:bg-slate-500/15 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0"
            title={lang === 'fr' ? 'Fermer' : 'Close'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Row 2 (Optional, Collapsible): Horizontally Scrollable Snippets Bar */}
      {showSnippets && !focusMode && (
        <div
          className={`flex items-center gap-1.5 px-2 py-1 border-b text-[11px] shrink-0 overflow-x-auto cb-scrollbar flex-nowrap ${borderCls} ${
            darkMode ? 'bg-slate-900/60' : 'bg-slate-50/70'
          }`}
        >
          <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
          <span className="text-slate-400 shrink-0">{t('sql.snippets')}</span>
          {SAMPLE_SNIPPETS.map((sn) => (
            <button
              key={sn.label}
              type="button"
              onClick={() => setSql(sn.sql)}
              className={`px-2 py-0.5 rounded border cursor-pointer whitespace-nowrap shrink-0 ${
                darkMode
                  ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                  : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-600'
              }`}
            >
              {sn.label}
            </button>
          ))}
          <button
            type="button"
            onClick={toggleSnippets}
            className="ml-auto p-0.5 rounded hover:bg-slate-500/15 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0"
            title={lang === 'fr' ? 'Masquer les snippets' : 'Hide snippets'}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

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
            placeholder={
              lang === 'fr'
                ? 'Nom du script (ex. : analyse_ventes.sql)'
                : 'Script name (e.g. sales_analysis.sql)'
            }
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
        <div
          style={
            focusMode || resultsCollapsed ? undefined : { height: `${editorPercent}%` }
          }
          className={`flex flex-col overflow-hidden ${
            focusMode || resultsCollapsed ? 'flex-1 min-h-0' : 'min-h-24 shrink-0'
          }`}
        >
          {editorLanguage === 'markdown' && mdViewMode === 'preview' ? (
            <div
              className={`flex-1 h-full overflow-y-auto cb-scrollbar p-4 ${
                darkMode ? 'bg-slate-950' : 'bg-white'
              }`}
            >
              <MarkdownRenderer source={sql} darkMode={darkMode} />
            </div>
          ) : editorLanguage === 'markdown' && mdViewMode === 'split' ? (
            <div className="flex-1 h-full grid grid-cols-1 md:grid-cols-2 min-h-0">
              <div className={`flex flex-col min-h-0 border-r ${borderCls}`}>
                <SqlCodeEditor
                  ref={editorRef}
                  value={sql}
                  onChange={setSql}
                  onExecute={(selOnly) => (selOnly ? runSelected() : runQuery())}
                  schemas={schemas}
                  darkMode={darkMode}
                  language="markdown"
                  minimap={showMinimap}
                  onCursorChange={setCursorInfo}
                  placeholder="Écrivez votre documentation Markdown (GFM)..."
                />
              </div>
              <div
                className={`h-full overflow-y-auto cb-scrollbar p-4 ${
                  darkMode ? 'bg-slate-950' : 'bg-white'
                }`}
              >
                <MarkdownRenderer source={sql} darkMode={darkMode} />
              </div>
            </div>
          ) : (
            <SqlCodeEditor
              ref={editorRef}
              value={sql}
              onChange={setSql}
              onExecute={(selOnly) => (selOnly ? runSelected() : runQuery())}
              schemas={schemas}
              darkMode={darkMode}
              language={editorLanguage}
              minimap={showMinimap}
              onCursorChange={setCursorInfo}
              placeholder={
                editorLanguage === 'sql'
                  ? 'Saisissez une requête SQL... (Ctrl+Entrée pour exécuter)'
                  : editorLanguage === 'json'
                    ? 'Saisissez un document JSON à valider...'
                    : editorLanguage === 'markdown'
                      ? 'Saisissez du Markdown...'
                      : 'Saisissez votre script...'
              }
            />
          )}
        </div>

        {/* Draggable Horizontal Splitter */}
        {!focusMode && !resultsCollapsed && (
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
              setEditorPercent(54);
              localStorage.setItem('cb_sql_editor_split_pct', '54');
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
        )}

        {/* Bottom Panel: Results / Explain Plan / SQL History */}
        {!focusMode && (
        <div
          className={`flex flex-col min-h-0 ${
            resultsCollapsed ? 'shrink-0 border-t ' + borderCls : 'flex-1'
          }`}
        >
          <div
            className={`flex items-center justify-between gap-2 px-2 py-1 border-b text-xs shrink-0 ${borderCls} ${
              darkMode ? 'bg-slate-900 text-slate-300' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto cb-scrollbar flex-nowrap">
              {bottomMode === 'results' &&
                execInfo?.results.map((res, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      setResultsCollapsed(false);
                      setActiveResultIdx(idx);
                    }}
                    className={`px-2 py-0.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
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
                onClick={() => {
                  setResultsCollapsed(false);
                  setBottomMode('results');
                }}
                className={`px-2 py-0.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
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
                onClick={() => {
                  setResultsCollapsed(false);
                  setBottomMode('messages');
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                  bottomMode === 'messages'
                    ? darkMode
                      ? 'bg-slate-800 text-sky-400'
                      : 'bg-white text-sky-700 shadow-2xs'
                    : 'text-slate-500 hover:bg-slate-500/10'
                }`}
              >
                <MessageSquareText className="w-3 h-3" />
                Messages ({messages.length})
              </button>

              <button
                onClick={() => {
                  setResultsCollapsed(false);
                  setBottomMode('errors');
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                  bottomMode === 'errors'
                    ? darkMode
                      ? 'bg-slate-800 text-rose-400'
                      : 'bg-white text-rose-700 shadow-2xs'
                    : errors.length > 0
                      ? 'text-rose-500 hover:bg-rose-500/10'
                      : 'text-slate-500 hover:bg-slate-500/10'
                }`}
              >
                <AlertTriangle className="w-3 h-3" />
                Erreurs ({errors.length})
              </button>

              <button
                onClick={() => {
                  setResultsCollapsed(false);
                  runExplain();
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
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
                  setResultsCollapsed(false);
                  loadHistory();
                  setBottomMode('history');
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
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

            <div className="flex items-center gap-2 shrink-0">
              {execInfo && (
                <div className="hidden md:flex items-center gap-2 tabular-nums text-[11px]">
                  {execInfo.warehouseName && (
                    <span className="font-mono text-cyan-600 dark:text-cyan-400">
                      {execInfo.warehouseName}
                    </span>
                  )}
                  {typeof execInfo.bytesScanned === 'number' && (
                    <span className="text-slate-500">{formatBytes(execInfo.bytesScanned)}</span>
                  )}
                  {execInfo.maskedColumns && execInfo.maskedColumns.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-500 font-medium">
                      <Lock className="w-3 h-3" />
                      PII Masked ({execInfo.maskedColumns.length})
                    </span>
                  )}
                  {execInfo.error ? (
                    <span className="inline-flex items-center gap-1 text-rose-500 font-medium max-w-44 truncate">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{execInfo.error}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium max-w-52 truncate">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{execInfo.statusMessage}</span>
                    </span>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setResultsCollapsed((v) => !v)}
                className={`p-1 rounded hover:bg-slate-500/15 cursor-pointer ${
                  darkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800'
                }`}
                title={
                  resultsCollapsed
                    ? lang === 'fr'
                      ? 'Déplier le panneau résultats'
                      : 'Expand results panel'
                    : lang === 'fr'
                      ? 'Réduire le panneau résultats'
                      : 'Collapse results panel'
                }
                aria-label={resultsCollapsed ? 'Expand results panel' : 'Collapse results panel'}
              >
                {resultsCollapsed ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {!resultsCollapsed && (
          <div className="flex-1 min-h-0 overflow-auto cb-scrollbar">
            {bottomMode === 'messages' ? (
              <div className="p-4">
                <MessagesPanel messages={messages} darkMode={darkMode} />
              </div>
            ) : bottomMode === 'errors' ? (
              <div className="p-4 space-y-3">
                {errors.length === 0 ? (
                  <p className="text-xs italic text-slate-400">Aucune erreur détectée.</p>
                ) : (
                  errors.map((err, idx) => (
                    <StructuredErrorCard key={idx} error={err} darkMode={darkMode} />
                  ))
                )}
              </div>
            ) : bottomMode === 'explain' ? (
              <div className="p-4 space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <div className="font-semibold">{t('sql.explain_heading')}</div>
                  {comparedEntries.length === 2 && (
                    <button
                      onClick={() => setComparePlanIds([])}
                      className="text-[11px] text-sky-600 hover:underline cursor-pointer"
                    >
                      {lang === 'fr' ? 'Réinitialiser la comparaison' : 'Clear plan comparison'}
                    </button>
                  )}
                </div>

                {comparedEntries.length === 2 ? (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {comparedEntries.map((entry, idx) => (
                      <div
                        key={entry.id}
                        className={`p-3 rounded-lg border space-y-2 ${borderCls} ${
                          darkMode ? 'bg-slate-900' : 'bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-sky-600 dark:text-sky-400">
                            Plan {idx === 0 ? 'A' : 'B'} · {entry.durationMs} ms ·{' '}
                            {formatBytes(entry.bytesScanned)}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {entry.warehouseName}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] truncate text-slate-500">
                          {entry.sql}
                        </div>
                        <table className={`w-full text-left border-collapse border ${borderCls}`}>
                          <thead>
                            <tr className={`border-b ${borderCls}`}>
                              <th className="py-1.5 px-2">{t('sql.explain_op')}</th>
                              <th className="py-1.5 px-2">{t('sql.explain_obj')}</th>
                              <th className="py-1.5 px-2 text-right">{t('sql.explain_cost')}</th>
                              <th className="py-1.5 px-2 text-right">{t('sql.explain_rows')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(entry.explainNodes ?? []).map((n) => (
                              <tr key={n.id} className={`border-b ${borderCls}`}>
                                <td className="py-1.5 px-2 font-semibold">{n.operation}</td>
                                <td className="py-1.5 px-2 font-mono">{n.objectName}</td>
                                <td className="py-1.5 px-2 text-right font-mono">{n.cost}</td>
                                <td className="py-1.5 px-2 text-right font-mono">{n.estimatedRows}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                ) : (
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
                          <td className="py-2 px-3 text-right font-mono tabular-nums">
                            {n.estimatedRows}
                          </td>
                          <td className="py-2 px-3 text-slate-500">{n.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ) : bottomMode === 'history' ? (
              <div className="p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                  <span className="text-slate-500">
                    {lang === 'fr'
                      ? 'Sélectionnez 2 requêtes pour comparer leurs plans d’exécution côte à côte.'
                      : 'Select 2 queries to compare their Explain Execution Plans side by side.'}
                  </span>
                  {comparePlanIds.length === 2 && (
                    <button
                      onClick={() => setBottomMode('explain')}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
                    >
                      <GitCompare className="w-3.5 h-3.5" />
                      {lang === 'fr' ? 'Comparer les 2 plans' : 'Compare 2 Plans'}
                    </button>
                  )}
                </div>

                {historyList.length === 0 ? (
                  <div className="text-slate-400 text-center py-6">{t('sql.no_history')}</div>
                ) : (
                  historyList.map((h) => {
                    const statusLabel = h.status || (h.error ? 'ERROR' : 'SUCCESS');
                    const isChecked = comparePlanIds.includes(h.id);
                    return (
                      <div
                        key={h.id}
                        className={`flex items-center justify-between gap-3 p-2.5 rounded border ${borderCls} ${
                          darkMode ? 'bg-slate-900' : 'bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleComparePlan(h.id)}
                            title="Compare Explain Plan"
                            className="cursor-pointer"
                          />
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
                        </div>

                        <div
                          onClick={() => setSql(h.sql)}
                          className="flex-1 min-w-0 cursor-pointer"
                          title={t('sql.load_editor')}
                        >
                          <div className="font-mono truncate">{h.sql}</div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums mt-0.5">
                            <span
                              className={`font-semibold ${
                                statusLabel === 'SUCCESS'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : statusLabel === 'CANCELLED'
                                    ? 'text-amber-500'
                                    : 'text-rose-500'
                              }`}
                            >
                              {statusLabel}
                            </span>
                            <span>· {h.connectionName}</span>
                            {h.warehouseName && <span>· {h.warehouseName}</span>}
                            <span>· {h.durationMs} ms</span>
                            <span>
                              · {h.rowCount} {t('sql.rows')}
                            </span>
                            {typeof h.bytesScanned === 'number' && (
                              <span>· {formatBytes(h.bytesScanned)}</span>
                            )}
                            <span>· {new Date(h.executedAt).toLocaleTimeString()}</span>
                          </div>
                        </div>

                        <button
                          onClick={() => {
                            setSql(h.sql);
                            setConnectionId(h.connectionId);
                            runQuery(h.sql, h.connectionId);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-medium shrink-0 cursor-pointer"
                          title={lang === 'fr' ? 'Ré-exécuter cette requête' : 'Re-run query'}
                        >
                          <RotateCcw className="w-3 h-3" />
                          {lang === 'fr' ? 'Relancer' : 'Re-run'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            ) : consoleOutputs.length > 0 ? (
              <div className="p-4">
                <ExecutionConsole outputs={consoleOutputs} darkMode={darkMode} />
              </div>
            ) : !execInfo ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-2 p-6">
                <Play className="w-7 h-7 opacity-30" />
                <p>
                  {t('sql.empty_hint_pre')} <strong>{t('sql.execute')}</strong>{' '}
                  {t('sql.empty_hint_mid')}{' '}
                  <kbd className="px-1.5 py-0.5 rounded border border-slate-400/40 font-mono">
                    Ctrl+Enter
                  </kbd>{' '}
                  {t('sql.empty_hint_post')}
                </p>
              </div>
            ) : execInfo.error && execInfo.results.length === 0 ? (
              <div className="p-4">
                <StructuredErrorCard
                  error={{
                    output_type: 'error',
                    ename: execInfo.cancelled ? 'QueryCancelledError' : 'DatabaseExecutionError',
                    evalue: execInfo.error,
                    engine: execInfo.warehouseName || 'ForgeBox SQL Engine',
                    traceback: [execInfo.error],
                  }}
                  darkMode={darkMode}
                />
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
          )}
        </div>
        )}
      </div>

      {/* VS Code-style Status Bar */}
      <div
        className={`flex items-center justify-between gap-3 px-2.5 py-0.5 border-t text-[11px] font-mono shrink-0 overflow-x-auto cb-scrollbar flex-nowrap whitespace-nowrap ${borderCls} ${
          darkMode ? 'bg-slate-900 text-slate-400' : 'bg-slate-100 text-slate-600'
        }`}
      >
        <div className="flex items-center gap-3">
          <span className="font-semibold text-sky-600 dark:text-sky-400">
            {getEditorLanguageLabel(editorLanguage)}
          </span>
          <span className="truncate max-w-[200px]">
            {connections.find((c) => c.id === connectionId)?.name || 'Aucune connexion'}
          </span>
          <span>
            Ln {cursorInfo.line}, Col {cursorInfo.column}
            {cursorInfo.selectionLength > 0 ? ` (${cursorInfo.selectionLength} sel)` : ''}
          </span>
        </div>

        <div className="flex items-center gap-3 tabular-nums">
          <span
            className={
              lastStatus === 'error'
                ? 'text-rose-500 font-semibold'
                : lastStatus === 'running'
                  ? 'text-amber-500 font-semibold'
                  : lastStatus === 'ok'
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : lastStatus === 'preview'
                      ? 'text-violet-500 font-semibold'
                      : ''
            }
          >
            {lastStatus === 'running'
              ? 'Exécution...'
              : lastStatus === 'ok'
                ? 'Succès'
                : lastStatus === 'error'
                  ? 'Erreur'
                  : lastStatus === 'preview'
                    ? 'Aperçu'
                    : 'Prêt'}
          </span>
          {lastDurationMs !== null && <span>{lastDurationMs} ms</span>}
          {activeWarehouse && editorLanguage === 'sql' && (
            <span className="text-cyan-600 dark:text-cyan-400">{activeWarehouse.size}</span>
          )}
        </div>
      </div>
    </div>
  );
};
