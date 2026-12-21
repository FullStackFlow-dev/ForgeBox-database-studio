import React, { useRef, useState } from 'react';
import {
  Cpu,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Package,
  PlayCircle,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { parseConnectionUri } from '../../shared/connectionUriParser';
import type {
  ComputeWarehouse,
  ConnectionConfig,
  NotebookCellLanguage,
  NotebookKernelMode,
  NotebookKernelState,
} from '../../shared/types';
import { useI18n } from '../../shared/i18n';

interface KernelToolbarProps {
  title: string;
  onTitleChange: (title: string) => void;
  connectionId: string;
  onConnectionChange: (id: string) => void;
  connections: ConnectionConfig[];
  quickUri?: string;
  onQuickUriChange?: (uri: string) => void;
  warehouseId: string;
  onWarehouseChange: (id: string) => void;
  warehouses: ComputeWarehouse[];
  kernelMode: NotebookKernelMode;
  kernelState: NotebookKernelState;
  kernelConnected: boolean;
  pythonVersion: string;
  activeLanguageLabel: string;
  gatewayReachable: boolean;
  isDirty: boolean;
  isSaving: boolean;
  isRunningAll: boolean;
  isConnecting: boolean;
  darkMode: boolean;
  onConnect: () => void;
  onReconnect: () => void;
  onRunAll: () => void;
  onInterrupt: () => void;
  onRestart: () => void;
  onSave: () => void;
  onOpenPackages: () => void;
  onOpenSecrets: () => void;
  onAddCell: (cellType: 'code' | 'markdown', language?: NotebookCellLanguage) => void;
  onInsertExample: () => void;
  onImportFile: (file: File) => void;
  onExport: () => void;
}

export const KernelToolbar: React.FC<KernelToolbarProps> = ({
  title,
  onTitleChange,
  connectionId,
  onConnectionChange,
  connections,
  quickUri = '',
  onQuickUriChange,
  warehouseId,
  onWarehouseChange,
  warehouses,
  kernelMode,
  kernelState,
  kernelConnected,
  pythonVersion,
  activeLanguageLabel,
  gatewayReachable,
  isDirty,
  isSaving,
  isRunningAll,
  isConnecting,
  darkMode,
  onConnect,
  onReconnect,
  onRunAll,
  onInterrupt,
  onRestart,
  onSave,
  onOpenPackages,
  onOpenSecrets,
  onAddCell,
  onInsertExample,
  onImportFile,
  onExport,
}) => {
  const { lang, t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showQuickUri, setShowQuickUri] = useState(false);
  const [revealQuickUri, setRevealQuickUri] = useState(false);
  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const surfaceCls = darkMode ? 'bg-slate-900' : 'bg-white';
  const inputCls = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100'
    : 'bg-slate-50 border-slate-300 text-slate-900';

  const statusColor =
    kernelState === 'busy' || kernelState === 'starting'
      ? 'bg-amber-500 animate-pulse'
      : kernelState === 'error'
        ? 'bg-rose-500'
        : kernelConnected
          ? 'bg-emerald-500'
          : 'bg-slate-400';

  const statusText =
    kernelState === 'busy'
      ? lang === 'fr'
        ? 'Exécution'
        : 'Running'
      : kernelState === 'starting'
        ? lang === 'fr'
          ? 'Connexion…'
          : 'Connecting…'
        : kernelState === 'error'
          ? lang === 'fr'
            ? 'Erreur'
            : 'Error'
          : lang === 'fr'
            ? 'Prêt'
            : 'Ready';

  const kernelConnText = kernelConnected
    ? lang === 'fr'
      ? 'Connecté'
      : 'Connected'
    : lang === 'fr'
      ? 'Déconnecté'
      : 'Disconnected';

  const modeBadge =
    kernelMode === 'jupyter_gateway'
      ? `Jupyter Gateway${pythonVersion ? ` · Py ${pythonVersion}` : ''}`
      : kernelMode === 'local_python'
        ? pythonVersion
          ? `Python ${pythonVersion}`
          : 'Python 3'
        : 'SQL Only';

  return (
    <div className={`border-b px-4 py-2.5 space-y-2 text-xs ${borderCls} ${surfaceCls}`}>
      {/* Row 1: Title, Connection, Warehouse, Clear Kernel/Language/Status readout */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <input
            type="text"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder={t('nb.rename_placeholder')}
            className={`px-2.5 py-1 rounded-md border font-semibold text-sm min-w-[180px] max-w-xs outline-none focus:border-sky-500 ${inputCls}`}
          />
          <select
            value={connectionId}
            onChange={(e) => onConnectionChange(e.target.value)}
            title={t('nb.connection')}
            className={`px-2 py-1 rounded-md border outline-none focus:border-sky-500 max-w-[200px] ${inputCls}`}
          >
            <option value="">{t('nb.no_connection')}</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.databaseName})
              </option>
            ))}
          </select>
          {onQuickUriChange && (
            <>
              <button
                type="button"
                onClick={() => setShowQuickUri((v) => !v)}
                title={t('conn.uri_quick_placeholder')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer whitespace-nowrap ${
                  quickUri.trim() || showQuickUri
                    ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-400'
                    : borderCls
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">{t('conn.uri_quick')}</span>
              </button>
              {showQuickUri && (
                <div className="flex items-center gap-1">
                  <input
                    type={revealQuickUri ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={quickUri}
                    onChange={(e) => onQuickUriChange(e.target.value)}
                    placeholder={t('conn.uri_quick_placeholder')}
                    className={`w-48 px-2 py-1 rounded-md border text-[11px] font-mono outline-none focus:border-sky-500 ${inputCls}`}
                  />
                  <button
                    type="button"
                    onClick={() => setRevealQuickUri((v) => !v)}
                    className="p-1 rounded hover:bg-slate-500/10 text-slate-500 cursor-pointer"
                    title={revealQuickUri ? t('conn.uri_hide') : t('conn.uri_show')}
                  >
                    {revealQuickUri ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                  {quickUri && (
                    <button
                      type="button"
                      onClick={() => onQuickUriChange('')}
                      className="p-1 rounded hover:bg-rose-500/10 text-slate-400 hover:text-rose-500 cursor-pointer"
                      title={t('conn.uri_clear')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {quickUri.trim() && (() => {
                    const p = parseConnectionUri(quickUri.trim());
                    return p.ok ? (
                      <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {p.engineLabel}
                      </span>
                    ) : (
                      <span className="text-[10px] text-rose-500 whitespace-nowrap" title={p.error}>
                        URI invalide
                      </span>
                    );
                  })()}
                </div>
              )}
            </>
          )}
          {warehouses.length > 0 && (
            <select
              value={warehouseId}
              onChange={(e) => onWarehouseChange(e.target.value)}
              title={t('nb.warehouse')}
              className={`px-2 py-1 rounded-md border outline-none focus:border-sky-500 max-w-[160px] ${inputCls}`}
            >
              {warehouses.map((wh) => (
                <option key={wh.id} value={wh.id}>
                  {wh.name} ({wh.size})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Explicit Kernel / Language / Status telemetry strip */}
        <div
          className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 px-2.5 py-1 rounded-md border text-[11px] ${borderCls} ${
            darkMode ? 'bg-slate-950/70' : 'bg-slate-50'
          }`}
          title={
            kernelMode === 'jupyter_gateway' && !gatewayReachable
              ? t('nb.gateway_offline')
              : modeBadge
          }
        >
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span className="text-slate-500">Kernel:</span>
            <span className={`w-2 h-2 rounded-full ${statusColor}`} />
            <span className="font-semibold">{kernelConnText}</span>
          </span>
          <span className="text-slate-400">·</span>
          <span>
            <span className="text-slate-500">{lang === 'fr' ? 'Langage:' : 'Language:'}</span>{' '}
            <span className="font-mono font-semibold">{activeLanguageLabel}</span>
          </span>
          <span className="text-slate-400">·</span>
          <span>
            <span className="text-slate-500">{lang === 'fr' ? 'Statut:' : 'Status:'}</span>{' '}
            <span className="font-semibold">{statusText}</span>
          </span>
          {pythonVersion && (
            <>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-emerald-600 dark:text-emerald-400">
                Py {pythonVersion}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Row 2: Kernel lifecycle, Execution actions, Packages/Secrets, Cells, Import/Export */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {!kernelConnected ? (
            <button
              type="button"
              onClick={onConnect}
              disabled={isConnecting}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
            >
              <PlugZap className="w-3.5 h-3.5" />
              <span>
                {isConnecting
                  ? lang === 'fr'
                    ? 'Connexion…'
                    : 'Connecting…'
                  : lang === 'fr'
                    ? 'Connecter'
                    : 'Connect'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onReconnect}
              disabled={isConnecting}
              title={lang === 'fr' ? 'Reconnecter le noyau Python' : 'Reconnect Python kernel'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 ${borderCls}`}
            >
              <RefreshCw className={`w-3 h-3 ${isConnecting ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">
                {lang === 'fr' ? 'Reconnecter' : 'Reconnect'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onRunAll}
            disabled={isRunningAll}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            {isRunningAll ? t('nb.running') : t('nb.run_all')}
          </button>

          <button
            type="button"
            onClick={onInterrupt}
            title={t('nb.interrupt')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 ${borderCls}`}
          >
            <Square className="w-3 h-3" />
            <span className="hidden sm:inline">{t('nb.interrupt')}</span>
          </button>

          <button
            type="button"
            onClick={onRestart}
            title={t('nb.restart')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer hover:border-sky-500 ${borderCls}`}
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden sm:inline">{t('nb.restart')}</span>
          </button>

          <span className={`h-4 w-px mx-0.5 ${darkMode ? 'bg-slate-800' : 'bg-slate-200'}`} />

          <button
            type="button"
            onClick={onOpenPackages}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-medium cursor-pointer hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 ${borderCls}`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Packages</span>
          </button>

          <button
            type="button"
            onClick={onOpenSecrets}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-medium cursor-pointer hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 ${borderCls}`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Secrets</span>
          </button>

          <span className={`h-4 w-px mx-0.5 ${darkMode ? 'bg-slate-800' : 'bg-slate-200'}`} />

          <button
            type="button"
            onClick={() => onAddCell('code', 'sql')}
            className={`px-2 py-1 rounded-md border font-mono text-[11px] font-semibold cursor-pointer hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 ${borderCls}`}
          >
            {t('nb.add_sql')}
          </button>
          <button
            type="button"
            onClick={() => onAddCell('code', 'python')}
            className={`px-2 py-1 rounded-md border font-mono text-[11px] font-semibold cursor-pointer hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 ${borderCls}`}
          >
            {t('nb.add_python')}
          </button>
          <button
            type="button"
            onClick={() => onAddCell('code', 'json')}
            className={`px-2 py-1 rounded-md border font-mono text-[11px] font-semibold cursor-pointer hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 ${borderCls}`}
          >
            + JSON
          </button>
          <button
            type="button"
            onClick={() => onAddCell('markdown')}
            className={`px-2 py-1 rounded-md border font-mono text-[11px] font-semibold cursor-pointer hover:border-violet-500 hover:text-violet-600 dark:hover:text-violet-400 ${borderCls}`}
          >
            {t('nb.add_markdown')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onInsertExample}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer hover:border-sky-500 ${borderCls}`}
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-500" />
            <span>{t('nb.insert_example')}</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".ipynb,.json,application/x-ipynb+json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportFile(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer hover:border-sky-500 ${borderCls}`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t('nb.import_ipynb')}</span>
          </button>

          <button
            type="button"
            onClick={onExport}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer hover:border-sky-500 ${borderCls}`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t('nb.export_ipynb')}</span>
          </button>

          <button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-semibold cursor-pointer ${
              isDirty
                ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                : `${borderCls} text-slate-600 dark:text-slate-300`
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? t('nb.saving') : isDirty ? t('nb.save') : t('nb.saved')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
