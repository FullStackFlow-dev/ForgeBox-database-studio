import React, { useState } from 'react';
import { Lock, User, X } from 'lucide-react';
import type { UserProfile } from '../../shared/types';
import { api, setStoredSessionToken } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface AuthModalProps {
  darkMode: boolean;
  onClose: () => void;
  onAuthenticated: (user: UserProfile) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ darkMode, onClose, onAuthenticated }) => {
  const { t } = useI18n();
  const [userId, setUserId] = useState('cbadmin');
  const [password, setPassword] = useState('admin123');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(userId, password);
      setStoredSessionToken(res.sessionToken);
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  const borderCls = darkMode ? 'border-slate-700' : 'border-slate-200';
  const inputCls = `w-full pl-8 pr-3 py-2 rounded-lg border text-xs outline-none ${
    darkMode
      ? 'bg-slate-800 border-slate-700 text-white focus:border-sky-500'
      : 'bg-white border-slate-300 text-slate-900 focus:border-sky-600'
  }`;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div
        className={`w-full max-w-sm rounded-xl border shadow-2xl overflow-hidden ${borderCls} ${
          darkMode ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
        }`}
      >
        <div className={`flex items-center justify-between px-5 py-3.5 border-b ${borderCls}`}>
          <span className="font-semibold text-sm">{t('auth.modal_title')}</span>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-500/10 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-medium text-slate-500">{t('auth.username')}</label>
            <div className="relative">
              <User className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                required
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-slate-500">{t('auth.password')}</label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div
            className={`p-2.5 rounded-lg border text-[11px] space-y-1 ${
              darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="font-semibold text-slate-500">{t('auth.demo_accounts')}</div>
            <div className="flex items-center justify-between">
              <span>
                Admin: <code>cbadmin</code> / <code>admin123</code>
              </span>
              <button
                type="button"
                onClick={() => {
                  setUserId('cbadmin');
                  setPassword('admin123');
                }}
                className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
              >
                {t('auth.use')}
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span>
                Developer: <code>developer</code> / <code>dev123</code>
              </span>
              <button
                type="button"
                onClick={() => {
                  setUserId('developer');
                  setPassword('dev123');
                }}
                className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
              >
                {t('auth.use')}
              </button>
            </div>
          </div>

          {error && (
            <div className="p-2 rounded bg-rose-500/10 border border-rose-500/30 text-rose-500">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg hover:bg-slate-500/10 cursor-pointer"
            >
              {t('auth.cancel')}
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {loading ? t('auth.signing_in') : t('auth.sign_in')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
