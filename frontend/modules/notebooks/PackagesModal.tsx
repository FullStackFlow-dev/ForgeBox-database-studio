import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { NotebookOutput, PythonPackageInfo } from '../../shared/types';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';
import { ExecutionConsole } from '../editor/ExecutionConsole';

interface PackagesModalProps {
  open: boolean;
  darkMode: boolean;
  onClose: () => void;
}

export const PackagesModal: React.FC<PackagesModalProps> = ({ open, darkMode, onClose }) => {
  const { lang } = useI18n();
  const [packages, setPackages] = useState<PythonPackageInfo[]>([]);
  const [pythonVersion, setPythonVersion] = useState('');
  const [pipAvailable, setPipAvailable] = useState(true);
  const [loading, setLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [specInput, setSpecInput] = useState('');
  const [filter, setFilter] = useState('');
  const [upgrade, setUpgrade] = useState(true);
  const [logs, setLogs] = useState<NotebookOutput[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPackages = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getNotebookPackages();
      setPackages(res.packages || []);
      setPythonVersion(res.pythonVersion || '');
      setPipAvailable(Boolean(res.pipAvailable));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'fr'
            ? 'Impossible de lister les packages Python.'
            : 'Failed to list Python packages.',
      );
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    if (open) {
      loadPackages();
    }
  }, [open, loadPackages]);

  if (!open) return null;

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const surfaceCls = darkMode ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900';
  const inputCls = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-500'
    : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400';

  const filtered = filter.trim()
    ? packages.filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase()))
    : packages;

  async function handleInstall(e: React.FormEvent) {
    e.preventDefault();
    const spec = specInput.trim();
    if (!spec || installing) return;
    setInstalling(true);
    setErrorMsg(null);
    setLogs([
      {
        output_type: 'stream',
        name: 'stdout',
        text: [`$ pip install ${upgrade ? '--upgrade ' : ''}${spec}\n`],
      },
    ]);
    try {
      const res = await api.installNotebookPackage({ spec, upgrade });
      setLogs(res.outputs || []);
      setPackages(res.packages || []);
      if (res.status === 'ok') {
        setSpecInput('');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      setLogs([
        {
          output_type: 'error',
          ename: 'PipInstallError',
          evalue: msg,
          traceback: [],
        },
      ]);
    } finally {
      setInstalling(false);
    }
  }

  async function handleUninstall(pkgName: string) {
    if (removing) return;
    setRemoving(pkgName);
    setErrorMsg(null);
    try {
      const res = await api.uninstallNotebookPackage(pkgName);
      setPackages(res.packages || []);
      setLogs([
        res.status === 'ok'
          ? {
              output_type: 'stream',
              name: 'stdout',
              text: [res.message || `Removed ${pkgName}`],
            }
          : {
              output_type: 'error',
              ename: 'PipUninstallError',
              evalue: res.message || 'Uninstall failed',
              traceback: [],
            },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-3xl max-h-[85vh] flex flex-col rounded-xl border shadow-2xl overflow-hidden ${borderCls} ${surfaceCls}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`px-4 py-3 border-b flex items-center justify-between gap-3 ${borderCls}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Package className="w-4 h-4 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">
                {lang === 'fr' ? 'Packages Python isolés' : 'Isolated Python Packages'}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {pythonVersion ? `Python ${pythonVersion}` : 'Python'} ·{' '}
                {pipAvailable
                  ? lang === 'fr'
                    ? 'Environnement isolé (.forgebox_py_env)'
                    : 'Isolated environment (.forgebox_py_env)'
                  : lang === 'fr'
                    ? 'pip indisponible'
                    : 'pip unavailable'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={loadPackages}
              disabled={loading}
              title={lang === 'fr' ? 'Actualiser' : 'Refresh'}
              className={`p-1.5 rounded-md border cursor-pointer hover:border-sky-500 disabled:opacity-50 ${borderCls}`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`p-1.5 rounded-md border cursor-pointer hover:border-rose-500 hover:text-rose-500 ${borderCls}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto cb-scrollbar p-4 space-y-4 text-xs">
          {/* Install form */}
          <form onSubmit={handleInstall} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={specInput}
                onChange={(e) => setSpecInput(e.target.value)}
                placeholder={
                  lang === 'fr'
                    ? 'ex. google-genai>=1.0.0 ou requests'
                    : 'e.g. google-genai>=1.0.0 or requests'
                }
                disabled={installing}
                className={`flex-1 min-w-[220px] px-3 py-1.5 rounded-md border font-mono text-xs outline-none focus:border-emerald-500 ${inputCls}`}
              />
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={upgrade}
                  onChange={(e) => setUpgrade(e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>--upgrade</span>
              </label>
              <button
                type="submit"
                disabled={installing || !specInput.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
              >
                {installing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>
                  {installing
                    ? lang === 'fr'
                      ? 'Installation…'
                      : 'Installing…'
                    : lang === 'fr'
                      ? 'Installer'
                      : 'Install'}
                </span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              {lang === 'fr'
                ? 'Les installations restent confinées dans le dossier isolé ForgeBox (jamais Python système). Les noms sont validés (PEP 508, sans shell).'
                : 'Installs are confined to the isolated ForgeBox folder (never system Python). Specs are validated (PEP 508, no shell).'}
            </p>
          </form>

          {errorMsg && (
            <div
              className={`px-3 py-2 rounded-md border text-[11px] ${
                darkMode
                  ? 'bg-rose-950/50 border-rose-800 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {errorMsg}
            </div>
          )}

          {/* Real pip execution logs */}
          {logs.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>{lang === 'fr' ? 'Journal pip réel' : 'Live pip output'}</span>
                <button
                  type="button"
                  onClick={() => setLogs([])}
                  className="underline font-normal cursor-pointer"
                >
                  {lang === 'fr' ? 'Effacer' : 'Clear'}
                </button>
              </div>
              <ExecutionConsole outputs={logs} darkMode={darkMode} />
            </div>
          )}

          {/* Installed packages table */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {lang === 'fr'
                  ? `Packages installés (${filtered.length})`
                  : `Installed packages (${filtered.length})`}
              </span>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={lang === 'fr' ? 'Filtrer…' : 'Filter…'}
                  className={`pl-7 pr-2.5 py-1 rounded-md border text-[11px] outline-none focus:border-sky-500 ${inputCls}`}
                />
              </div>
            </div>

            <div className={`border rounded-lg overflow-hidden max-h-64 overflow-y-auto cb-scrollbar ${borderCls}`}>
              {loading && packages.length === 0 ? (
                <div className="py-8 text-center text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{lang === 'fr' ? 'Chargement…' : 'Loading…'}</span>
                </div>
              ) : filtered.length === 0 ? (
                <div className="py-8 text-center text-slate-400">
                  {lang === 'fr'
                    ? 'Aucun package installé dans l’environnement isolé.'
                    : 'No packages installed in the isolated environment.'}
                </div>
              ) : (
                <table className="w-full text-[11px] font-mono border-collapse">
                  <thead
                    className={`sticky top-0 ${
                      darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <tr>
                      <th className="text-left px-3 py-1.5 font-semibold">Package</th>
                      <th className="text-left px-3 py-1.5 font-semibold">Version</th>
                      <th className="text-right px-3 py-1.5 font-semibold">
                        {lang === 'fr' ? 'Action' : 'Action'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((pkg) => (
                      <tr
                        key={pkg.name}
                        className={`border-t ${borderCls} ${
                          darkMode ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-1.5 font-semibold">{pkg.name}</td>
                        <td className="px-3 py-1.5 text-slate-500">{pkg.version}</td>
                        <td className="px-3 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleUninstall(pkg.name)}
                            disabled={removing === pkg.name}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
                          >
                            {removing === pkg.name ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                            <span>{lang === 'fr' ? 'Retirer' : 'Remove'}</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
