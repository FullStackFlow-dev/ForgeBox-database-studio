import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Loader2, Lock, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import type { NotebookSecretSummary } from '../../shared/types';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface SecretsModalProps {
  open: boolean;
  darkMode: boolean;
  onClose: () => void;
}

export const SecretsModal: React.FC<SecretsModalProps> = ({ open, darkMode, onClose }) => {
  const { lang } = useI18n();
  const [secrets, setSecrets] = useState<NotebookSecretSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [valueInput, setValueInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadSecrets = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getNotebookSecrets();
      setSecrets(res.secrets || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'fr'
            ? 'Impossible de charger les secrets.'
            : 'Failed to load secrets.',
      );
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    if (open) {
      setSuccessMsg(null);
      loadSecrets();
    }
  }, [open, loadSecrets]);

  if (!open) return null;

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const surfaceCls = darkMode ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900';
  const inputCls = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-500'
    : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400';

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const key = keyInput.trim();
    if (!key || !valueInput || saving) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await api.saveNotebookSecret(key, valueInput);
      setSecrets(res.secrets || []);
      setKeyInput('');
      setValueInput('');
      setSuccessMsg(
        lang === 'fr'
          ? `Secret « ${res.secret.key} » enregistré (valeur masquée).`
          : `Secret "${res.secret.key}" saved (write-only).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(key: string) {
    if (deletingKey) return;
    setDeletingKey(key);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await api.deleteNotebookSecret(key);
      setSecrets(res.secrets || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingKey(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-xl max-h-[85vh] flex flex-col rounded-xl border shadow-2xl overflow-hidden ${borderCls} ${surfaceCls}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`px-4 py-3 border-b flex items-center justify-between gap-3 ${borderCls}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <KeyRound className="w-4 h-4 text-amber-500 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">
                {lang === 'fr' ? 'Secrets Notebook (Colab userdata)' : 'Notebook Secrets (Colab userdata)'}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                google.colab.userdata.get(&quot;KEY&quot;)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-md border cursor-pointer hover:border-rose-500 hover:text-rose-500 ${borderCls}`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto cb-scrollbar p-4 space-y-4 text-xs">
          {/* Security notice */}
          <div
            className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-[11px] ${
              darkMode
                ? 'bg-amber-950/30 border-amber-800/60 text-amber-200'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {lang === 'fr'
                ? 'ForgeBox n’accède jamais aux secrets privés de Google Colab. Les valeurs saisies ici sont en écriture seule (jamais relues dans le navigateur ni journalisées) et automatiquement masquées dans stdout/stderr/tracebacks.'
                : 'ForgeBox never accesses private Google Colab secrets. Values saved here are write-only (never sent back to the browser or logged) and automatically redacted from stdout/stderr/tracebacks.'}
            </p>
          </div>

          {/* Add / Update secret form */}
          <form onSubmit={handleSave} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500">
                  {lang === 'fr' ? 'Nom de la clé' : 'Key name'}
                </label>
                <input
                  type="text"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="EX: GEMINI_API_KEY"
                  autoComplete="off"
                  className={`w-full px-2.5 py-1.5 rounded-md border font-mono text-xs outline-none focus:border-amber-500 ${inputCls}`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500">
                  {lang === 'fr' ? 'Valeur (écriture seule)' : 'Value (write-only)'}
                </label>
                <input
                  type="password"
                  value={valueInput}
                  onChange={(e) => setValueInput(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  className={`w-full px-2.5 py-1.5 rounded-md border font-mono text-xs outline-none focus:border-amber-500 ${inputCls}`}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || !keyInput.trim() || !valueInput}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>{lang === 'fr' ? 'Enregistrer le secret' : 'Save secret'}</span>
              </button>
            </div>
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

          {successMsg && (
            <div
              className={`px-3 py-2 rounded-md border text-[11px] ${
                darkMode
                  ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {successMsg}
            </div>
          )}

          {/* Configured keys list */}
          <div className={`border rounded-lg overflow-hidden ${borderCls}`}>
            {loading && secrets.length === 0 ? (
              <div className="py-6 text-center text-slate-400 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{lang === 'fr' ? 'Chargement…' : 'Loading…'}</span>
              </div>
            ) : secrets.length === 0 ? (
              <div className="py-6 text-center text-slate-400">
                {lang === 'fr'
                  ? 'Aucun secret configuré pour ce compte.'
                  : 'No secrets configured for this account.'}
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {secrets.map((sec) => (
                  <li
                    key={sec.key}
                    className={`flex items-center justify-between gap-3 px-3 py-2 ${
                      darkMode ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-mono font-semibold truncate">{sec.key}</div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          {sec.masked} · {new Date(sec.updatedAt).toLocaleString()}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(sec.key)}
                      disabled={deletingKey === sec.key}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {deletingKey === sec.key ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Trash2 className="w-3 h-3" />
                      )}
                      <span>{lang === 'fr' ? 'Supprimer' : 'Delete'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
