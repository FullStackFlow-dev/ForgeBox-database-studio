import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpenText,
  FilePlus2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ComputeWarehouse,
  ConnectionConfig,
  NotebookCellData,
  NotebookCellLanguage,
  NotebookDocument,
  NotebookKernelMode,
  NotebookKernelState,
  NotebookSummary,
  StorageMode,
} from '../../shared/types';
import { api, isPersistenceUnavailableError } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';
import { KernelToolbar } from './KernelToolbar';
import { NotebookCell } from './NotebookCell';
import { PackagesModal } from './PackagesModal';
import { SecretsModal } from './SecretsModal';

interface NotebooksViewProps {
  connections: ConnectionConfig[];
  darkMode: boolean;
  storageMode?: StorageMode | null;
}

function makeCellId(): string {
  return `cell-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function splitToLines(text: string): string[] {
  if (!text) return [];
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [text];
}

export const NotebooksView: React.FC<NotebooksViewProps> = ({
  connections,
  darkMode,
  storageMode,
}) => {
  const { lang, t } = useI18n();
  const [summaries, setSummaries] = useState<NotebookSummary[]>([]);
  const [activeDoc, setActiveDoc] = useState<NotebookDocument | null>(null);
  const [warehouses, setWarehouses] = useState<ComputeWarehouse[]>([]);
  const [kernelMode, setKernelMode] = useState<NotebookKernelMode>('local_python');
  const [kernelState, setKernelState] = useState<NotebookKernelState>('disconnected');
  const [kernelConnected, setKernelConnected] = useState<boolean>(false);
  const [pythonVersion, setPythonVersion] = useState<string>('');
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [packagesOpen, setPackagesOpen] = useState<boolean>(false);
  const [secretsOpen, setSecretsOpen] = useState<boolean>(false);
  const [gatewayReachable, setGatewayReachable] = useState<boolean>(false);
  const [executingCells, setExecutingCells] = useState<Set<string>>(new Set());
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [quickUri, setQuickUri] = useState('');
  const interruptRef = useRef(false);
  const emptyImportRef = useRef<HTMLInputElement>(null);

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const sidebarCls = darkMode ? 'bg-slate-900/70' : 'bg-white';

  const loadMetadata = useCallback(async (notebookId?: string) => {
    try {
      const [listRes, kernelRes, whRes] = await Promise.all([
        api.getNotebooks(),
        api.getNotebookKernels(notebookId).catch(() => null),
        api.getComputeWarehouses().catch(() => ({ warehouses: [] })),
      ]);
      setSummaries(listRes.notebooks);
      const effectiveMode = kernelRes?.mode || listRes.kernelMode;
      setKernelMode(effectiveMode);
      setGatewayReachable(Boolean(kernelRes?.gatewayReachable));
      if (effectiveMode === 'local_python') {
        const ks = kernelRes?.kernelStatus;
        if (ks) {
          setKernelConnected(Boolean(ks.connected));
          setPythonVersion(ks.pythonVersion || '');
          setKernelState(ks.connected ? ks.state : 'disconnected');
        } else {
          setKernelConnected(false);
          setKernelState('disconnected');
        }
      } else if (effectiveMode === 'jupyter_gateway') {
        const reachable = Boolean(kernelRes?.gatewayReachable);
        setKernelConnected(reachable);
        setKernelState(reachable ? 'idle' : 'disconnected');
      } else {
        setKernelConnected(false);
        setKernelState('idle');
      }
      setWarehouses(whRes.warehouses || []);
    } catch (err) {
      if (isPersistenceUnavailableError(err) || storageMode === 'ephemeral') {
        setSummaries([]);
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load notebooks');
    }
  }, [storageMode]);

  useEffect(() => {
    loadMetadata(activeDoc?.id);
  }, [loadMetadata, activeDoc?.id]);

  async function openNotebook(id: string) {
    setErrorMsg(null);
    try {
      const res = await api.getNotebook(id);
      setActiveDoc(res.notebook);
      setIsDirty(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to open notebook');
    }
  }

  /**
   * Create a brand-new notebook with an empty SQL cell (zero pre-filled code).
   */
  async function handleCreateEmpty() {
    setErrorMsg(null);
    try {
      const defaultConn = connections[0]?.id || '';
      const defaultWh = warehouses[0]?.id || '';
      const res = await api.createNotebook({
        title: t('nb.untitled'),
        connectionId: defaultConn || undefined,
        warehouseId: defaultWh || undefined,
        cells: [
          {
            id: makeCellId(),
            cell_type: 'code',
            source: [],
            execution_count: null,
            outputs: [],
            metadata: { language: 'sql' },
          },
        ],
      });
      setActiveDoc(res.notebook);
      setIsDirty(false);
      await loadMetadata();
    } catch (err) {
      setErrorMsg(
        isPersistenceUnavailableError(err)
          ? t('storage.write_blocked')
          : err instanceof Error
            ? err.message
            : 'Failed to create notebook',
      );
    }
  }

  /**
   * Opt-in example insertion (only executed when the user explicitly clicks the button).
   */
  async function handleInsertExample() {
    setErrorMsg(null);
    const mdHeading =
      lang === 'fr'
        ? '# Exploration rapide\nUtilisez les cellules SQL ou Python ci-dessous (`%%sql` supporté).'
        : '# Quick Exploration\nUse the SQL or Python cells below (`%%sql` supported).';
    const exampleCells: NotebookCellData[] = [
      {
        id: makeCellId(),
        cell_type: 'markdown',
        source: splitToLines(mdHeading),
        execution_count: null,
        outputs: [],
        metadata: {},
      },
      {
        id: makeCellId(),
        cell_type: 'code',
        source: splitToLines('SELECT 1 AS status_check;'),
        execution_count: null,
        outputs: [],
        metadata: { language: 'sql' },
      },
      {
        id: makeCellId(),
        cell_type: 'code',
        source: splitToLines('%%sql\nSELECT 42 AS sample_metric;'),
        execution_count: null,
        outputs: [],
        metadata: { language: 'python' },
      },
    ];

    if (!activeDoc) {
      try {
        const res = await api.createNotebook({
          title: lang === 'fr' ? 'Exemple Notebook' : 'Example Notebook',
          connectionId: connections[0]?.id || undefined,
          warehouseId: warehouses[0]?.id || undefined,
          cells: exampleCells,
        });
        setActiveDoc(res.notebook);
        setIsDirty(false);
        await loadMetadata();
      } catch (err) {
        setErrorMsg(
          isPersistenceUnavailableError(err)
            ? t('storage.write_blocked')
            : err instanceof Error
              ? err.message
              : 'Failed to insert example',
        );
      }
      return;
    }

    setActiveDoc((prev) =>
      prev ? { ...prev, cells: [...prev.cells, ...exampleCells] } : prev,
    );
    setIsDirty(true);
  }

  async function handleSave(docToSave?: NotebookDocument) {
    const target = docToSave || activeDoc;
    if (!target) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const res = await api.updateNotebook(target.id, {
        title: target.title,
        connectionId: target.connectionId,
        warehouseId: target.warehouseId,
        cells: target.cells,
      });
      setActiveDoc(res.notebook);
      setIsDirty(false);
      await loadMetadata();
    } catch (err) {
      setErrorMsg(
        isPersistenceUnavailableError(err)
          ? t('storage.write_blocked')
          : err instanceof Error
            ? err.message
            : 'Failed to save notebook',
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeleteNotebook(id: string) {
    setErrorMsg(null);
    try {
      await api.deleteNotebook(id);
      if (activeDoc?.id === id) {
        setActiveDoc(null);
        setIsDirty(false);
      }
      setConfirmDeleteId(null);
      await loadMetadata();
    } catch (err) {
      setErrorMsg(
        isPersistenceUnavailableError(err)
          ? t('storage.write_blocked')
          : err instanceof Error
            ? err.message
            : 'Failed to delete notebook',
      );
    }
  }

  async function handleImportFile(file: File) {
    setErrorMsg(null);
    const maxBytes = 25 * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrorMsg(t('nb.import_error'));
      return;
    }
    try {
      const rawText = await file.text();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        setErrorMsg(t('nb.import_error'));
        return;
      }
      const title = file.name.replace(/\.ipynb$/i, '').trim() || t('nb.untitled');
      const res = await api.importNotebook({ title, content: parsed });
      setActiveDoc(res.notebook);
      setIsDirty(false);
      await loadMetadata();
    } catch (err) {
      setErrorMsg(
        isPersistenceUnavailableError(err)
          ? t('storage.write_blocked')
          : err instanceof Error
            ? err.message
            : t('nb.import_error'),
      );
    }
  }

  function handleExport() {
    if (!activeDoc) return;
    const url = api.getNotebookExportUrl(activeDoc.id);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeDoc.title.replace(/[^a-zA-Z0-9._-]+/g, '_') || 'notebook'}.ipynb`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function handleAddCell(cellType: 'code' | 'markdown', language?: NotebookCellLanguage) {
    if (!activeDoc) return;
    const newCell: NotebookCellData = {
      id: makeCellId(),
      cell_type: cellType,
      source: [],
      execution_count: null,
      outputs: [],
      metadata: cellType === 'code' ? { language: language || 'sql' } : {},
    };
    setActiveDoc({ ...activeDoc, cells: [...activeDoc.cells, newCell] });
    setIsDirty(true);
  }

  function handleChangeSource(cellId: string, source: string) {
    setActiveDoc((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        cells: prev.cells.map((c) =>
          c.id === cellId ? { ...c, source: splitToLines(source) } : c,
        ),
      };
    });
    setIsDirty(true);
  }

  function handleChangeType(
    cellId: string,
    cellType: 'code' | 'markdown',
    language?: NotebookCellLanguage,
  ) {
    setActiveDoc((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        cells: prev.cells.map((c) =>
          c.id === cellId
            ? {
                ...c,
                cell_type: cellType,
                outputs: cellType === 'markdown' ? [] : c.outputs,
                execution_count: cellType === 'markdown' ? null : c.execution_count,
                metadata:
                  cellType === 'code'
                    ? { ...c.metadata, language: language || 'sql' }
                    : {},
              }
            : c,
        ),
      };
    });
    setIsDirty(true);
  }

  function handleClearOutput(cellId: string) {
    setActiveDoc((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        cells: prev.cells.map((c) =>
          c.id === cellId ? { ...c, outputs: [], execution_count: null } : c,
        ),
      };
    });
    setIsDirty(true);
  }

  function handleMoveCell(cellId: string, direction: 'up' | 'down') {
    setActiveDoc((prev) => {
      if (!prev) return prev;
      const idx = prev.cells.findIndex((c) => c.id === cellId);
      if (idx < 0) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.cells.length) return prev;
      const copy = [...prev.cells];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      return { ...prev, cells: copy };
    });
    setIsDirty(true);
  }

  function handleDeleteCell(cellId: string) {
    setActiveDoc((prev) => {
      if (!prev) return prev;
      return { ...prev, cells: prev.cells.filter((c) => c.id !== cellId) };
    });
    setIsDirty(true);
  }

  async function executeSingleCell(cellId: string, docSnapshot?: NotebookDocument) {
    const doc = docSnapshot || activeDoc;
    if (!doc) return;
    const cell = doc.cells.find((c) => c.id === cellId);
    if (!cell || cell.cell_type !== 'code') return;

    setExecutingCells((prev) => new Set(prev).add(cellId));
    setKernelState('busy');
    setErrorMsg(null);
    try {
      const sourceStr = Array.isArray(cell.source) ? cell.source.join('') : String(cell.source || '');
      const validLangs: NotebookCellLanguage[] = ['sql', 'python', 'json', 'shell', 'magic'];
      const rawLang = String(cell.metadata?.language || 'sql').toLowerCase() as NotebookCellLanguage;
      const language: NotebookCellLanguage = validLangs.includes(rawLang) ? rawLang : 'sql';
      const res = await api.executeNotebookCell(doc.id, cellId, {
        source: sourceStr,
        language,
        cell_type: 'code',
        connectionId: doc.connectionId || connections[0]?.id,
        connectionUri: quickUri.trim() || undefined,
        warehouseId: doc.warehouseId || warehouses[0]?.id,
      });
      setActiveDoc((prev) => {
        if (!prev || prev.id !== doc.id) return prev;
        return {
          ...prev,
          cells: prev.cells.map((c) => (c.id === cellId ? res.cell : c)),
        };
      });
      setIsDirty(false);
      setKernelState(res.status === 'error' ? 'error' : 'idle');
      const engineTag = String(res.cell?.metadata?.lastEngine || '');
      if (engineTag.startsWith('python-')) {
        setKernelConnected(true);
        setPythonVersion(engineTag.slice('python-'.length));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cell execution failed');
      setKernelState('error');
    } finally {
      setExecutingCells((prev) => {
        const next = new Set(prev);
        next.delete(cellId);
        return next;
      });
    }
  }

  async function handleRunAll() {
    if (!activeDoc || isRunningAll) return;
    interruptRef.current = false;
    setIsRunningAll(true);
    try {
      const snapshot = { ...activeDoc, cells: activeDoc.cells.map((c) => ({ ...c })) };
      await handleSave(snapshot);
      for (const cell of snapshot.cells) {
        if (interruptRef.current) break;
        if (cell.cell_type === 'code') {
          await executeSingleCell(cell.id, snapshot);
        }
      }
    } finally {
      setIsRunningAll(false);
    }
  }

  async function handleInterrupt() {
    interruptRef.current = true;
    if (!activeDoc) return;
    try {
      await api.manageNotebookKernel({ action: 'interrupt', notebookId: activeDoc.id });
      setKernelState('idle');
    } catch {
      setKernelState('idle');
    }
  }

  async function handleConnect() {
    if (!activeDoc || isConnecting) return;
    setIsConnecting(true);
    setErrorMsg(null);
    setKernelState('starting');
    try {
      const res = await api.manageNotebookKernel({
        action: 'connect',
        notebookId: activeDoc.id,
      });
      if (res.ok) {
        setKernelConnected(true);
        setKernelState('idle');
        if (res.pythonVersion) setPythonVersion(res.pythonVersion);
      } else {
        setKernelConnected(false);
        setKernelState('error');
        setErrorMsg(res.message || 'Kernel connection failed');
      }
    } catch (err) {
      setKernelConnected(false);
      setKernelState('error');
      setErrorMsg(err instanceof Error ? err.message : 'Kernel connection failed');
    } finally {
      setIsConnecting(false);
    }
  }

  async function handleReconnect() {
    if (!activeDoc || isConnecting) return;
    setIsConnecting(true);
    setErrorMsg(null);
    setKernelState('starting');
    try {
      const res = await api.manageNotebookKernel({
        action: 'reconnect',
        notebookId: activeDoc.id,
      });
      if (res.ok) {
        setKernelConnected(true);
        setKernelState('idle');
        if (res.pythonVersion) setPythonVersion(res.pythonVersion);
      } else {
        setKernelConnected(false);
        setKernelState('error');
        setErrorMsg(res.message || 'Kernel reconnection failed');
      }
    } catch (err) {
      setKernelConnected(false);
      setKernelState('error');
      setErrorMsg(err instanceof Error ? err.message : 'Kernel reconnection failed');
    } finally {
      setIsConnecting(false);
    }
  }

  async function handleRestart() {
    if (!activeDoc) return;
    setKernelState('starting');
    try {
      const res = await api.manageNotebookKernel({ action: 'restart', notebookId: activeDoc.id });
      setActiveDoc((prev) =>
        prev
          ? {
              ...prev,
              cells: prev.cells.map((c) =>
                c.cell_type === 'code' ? { ...c, execution_count: null } : c,
              ),
            }
          : prev,
      );
      if (res.pythonVersion) setPythonVersion(res.pythonVersion);
      setKernelConnected(kernelMode === 'local_python' ? res.ok : gatewayReachable);
      setKernelState(
        kernelMode === 'jupyter_gateway' && !gatewayReachable ? 'disconnected' : 'idle',
      );
    } catch (err) {
      setKernelState('error');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to restart kernel');
    }
  }

  const activeLanguageLabel = (() => {
    if (!activeDoc) return 'Python';
    const hasPython = activeDoc.cells.some(
      (c) =>
        c.cell_type === 'code' &&
        (c.metadata?.language === 'python' || c.metadata?.language === 'magic'),
    );
    const hasSql = activeDoc.cells.some(
      (c) => c.cell_type === 'code' && (!c.metadata?.language || c.metadata?.language === 'sql'),
    );
    if (hasPython && hasSql) return 'Python + SQL';
    if (hasPython) return 'Python';
    if (hasSql) return 'SQL';
    return 'Python';
  })();

  return (
    <div className="h-full flex min-h-0">
      {/* Notebooks sidebar list */}
      <aside className={`w-64 shrink-0 border-r flex flex-col min-h-0 ${borderCls} ${sidebarCls}`}>
        <div className={`px-3 py-3 border-b flex items-center justify-between gap-2 ${borderCls}`}>
          <div className="min-w-0">
            <h2 className="text-xs font-bold truncate flex items-center gap-1.5">
              <BookOpenText className="w-4 h-4 text-sky-500 shrink-0" />
              {t('nb.title')}
            </h2>
            <p className="text-[11px] text-slate-500 truncate">{t('nb.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={handleCreateEmpty}
            title={t('nb.new')}
            className="p-1.5 rounded-md bg-sky-600 hover:bg-sky-700 text-white cursor-pointer shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto cb-scrollbar p-2 space-y-1">
          {summaries.length === 0 ? (
            <div className="text-center text-slate-400 text-xs py-8 px-2">
              {t('nb.empty_list')}
            </div>
          ) : (
            summaries.map((nb) => {
              const selected = activeDoc?.id === nb.id;
              return (
                <div
                  key={nb.id}
                  onClick={() => openNotebook(nb.id)}
                  className={`group rounded-md px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                    selected
                      ? darkMode
                        ? 'bg-sky-600/20 text-sky-400 font-semibold'
                        : 'bg-sky-50 text-sky-700 font-semibold'
                      : darkMode
                        ? 'text-slate-300 hover:bg-slate-800'
                        : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">{nb.title}</span>
                    {confirmDeleteId === nb.id ? (
                      <span
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handleDeleteNotebook(nb.id)}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-rose-600 text-white cursor-pointer"
                        >
                          {t('nb.confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-[10px] px-1 py-0.5 rounded hover:bg-slate-500/20 cursor-pointer"
                        >
                          {t('nb.cancel')}
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(nb.id);
                        }}
                        title={t('nb.delete')}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/15 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                    {nb.cellCount} cells · {new Date(nb.updatedAt).toLocaleDateString()}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main notebook workspace */}
      <div className={`flex-1 flex flex-col min-w-0 min-h-0 ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
        {errorMsg && (
          <div
            className={`px-4 py-2 text-xs border-b flex items-center justify-between ${
              darkMode
                ? 'bg-rose-950/50 border-rose-800 text-rose-200'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span className="truncate">{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-[11px] underline ml-4 cursor-pointer"
            >
              OK
            </button>
          </div>
        )}

        {!activeDoc ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
            <BookOpenText className="w-10 h-10 text-sky-500 opacity-60" />
            <div className="space-y-1 max-w-md">
              <h3 className="text-base font-bold">{t('nb.empty_state_title')}</h3>
              <p className="text-xs text-slate-500">{t('nb.empty_state_desc')}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleCreateEmpty}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                {t('nb.new')}
              </button>
              <button
                type="button"
                onClick={handleInsertExample}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border font-medium cursor-pointer hover:border-sky-500 ${borderCls}`}
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                {t('nb.insert_example')}
              </button>
              <input
                ref={emptyImportRef}
                type="file"
                accept=".ipynb,.json,application/x-ipynb+json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImportFile(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => emptyImportRef.current?.click()}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border font-medium cursor-pointer hover:border-sky-500 ${borderCls}`}
              >
                <Upload className="w-3.5 h-3.5" />
                {t('nb.import_ipynb')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <KernelToolbar
              title={activeDoc.title}
              onTitleChange={(title) => {
                setActiveDoc({ ...activeDoc, title });
                setIsDirty(true);
              }}
              connectionId={activeDoc.connectionId || ''}
              onConnectionChange={(connectionId) => {
                setActiveDoc({ ...activeDoc, connectionId: connectionId || undefined });
                setIsDirty(true);
              }}
              connections={connections}
              warehouseId={activeDoc.warehouseId || warehouses[0]?.id || ''}
              onWarehouseChange={(warehouseId) => {
                setActiveDoc({ ...activeDoc, warehouseId: warehouseId || undefined });
                setIsDirty(true);
              }}
              warehouses={warehouses}
              kernelMode={kernelMode}
              kernelState={kernelState}
              kernelConnected={kernelConnected}
              pythonVersion={pythonVersion}
              activeLanguageLabel={activeLanguageLabel}
              gatewayReachable={gatewayReachable}
              isDirty={isDirty}
              isSaving={isSaving}
              isRunningAll={isRunningAll}
              isConnecting={isConnecting}
              darkMode={darkMode}
              onConnect={handleConnect}
              onReconnect={handleReconnect}
              onRunAll={handleRunAll}
              onInterrupt={handleInterrupt}
              onRestart={handleRestart}
              onSave={() => handleSave()}
              onOpenPackages={() => setPackagesOpen(true)}
              onOpenSecrets={() => setSecretsOpen(true)}
              onAddCell={handleAddCell}
              onInsertExample={handleInsertExample}
              onImportFile={handleImportFile}
              onExport={handleExport}
              quickUri={quickUri}
              onQuickUriChange={setQuickUri}
            />

            <div className="flex-1 overflow-y-auto cb-scrollbar p-4 space-y-3">
              {activeDoc.cells.length === 0 ? (
                <div className="text-center text-xs text-slate-400 py-12">
                  {t('nb.no_cells')}
                </div>
              ) : (
                activeDoc.cells.map((cell, idx) => (
                  <NotebookCell
                    key={cell.id}
                    cell={cell}
                    index={idx}
                    totalCells={activeDoc.cells.length}
                    isExecuting={executingCells.has(cell.id)}
                    darkMode={darkMode}
                    onChangeSource={handleChangeSource}
                    onChangeType={handleChangeType}
                    onExecute={(id) => executeSingleCell(id)}
                    onClearOutput={handleClearOutput}
                    onMove={handleMoveCell}
                    onDelete={handleDeleteCell}
                  />
                ))
              )}
            </div>
          </>
        )}
      </div>

      <PackagesModal
        open={packagesOpen}
        darkMode={darkMode}
        onClose={() => setPackagesOpen(false)}
      />
      <SecretsModal
        open={secretsOpen}
        darkMode={darkMode}
        onClose={() => setSecretsOpen(false)}
      />
    </div>
  );
};
