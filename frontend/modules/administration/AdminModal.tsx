import React, { useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  KeyRound,
  Server,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AuditLogEntry,
  DriverInfo,
  ServerConfiguration,
  TeamInfo,
  UserProfile,
} from '../../shared/types';
import { api } from '../../services/api/client';
import { ConnectorLogo } from '../connections/ConnectorLogo';
import { useI18n } from '../../shared/i18n';

interface AdminModalProps {
  serverConfig: ServerConfiguration;
  drivers: DriverInfo[];
  darkMode: boolean;
  isAdmin?: boolean;
  embedded?: boolean;
  onClose?: () => void;
  onConfigUpdated: (cfg: ServerConfiguration) => void;
  onRequestSignIn?: () => void;
}

const DEFAULT_AUTH_PROVIDERS = {
  rbac: true,
  ldap: false,
  oauth2: true,
  azureAd: false,
  googleWorkspace: true,
};

export const AdminModal: React.FC<AdminModalProps> = ({
  serverConfig,
  drivers,
  darkMode,
  isAdmin = true,
  embedded = false,
  onClose,
  onConfigUpdated,
  onRequestSignIn,
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<'server' | 'security' | 'users' | 'audit' | 'drivers'>('server');
  const [cfg, setCfg] = useState<ServerConfiguration>({
    ...serverConfig,
    authProviders: serverConfig.authProviders ?? DEFAULT_AUTH_PROVIDERS,
  });
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [teams, setTeams] = useState<TeamInfo[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [newUserId, setNewUserId] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setCfg({
      ...serverConfig,
      authProviders: serverConfig.authProviders ?? DEFAULT_AUTH_PROVIDERS,
    });
  }, [serverConfig]);

  useEffect(() => {
    if (tab === 'users' && isAdmin) {
      api
        .getAdminUsers()
        .then((res) => {
          setUsers(res.users);
          setTeams(res.teams);
        })
        .catch(() => {});
    }
    if (tab === 'audit') {
      api
        .getMonitoringSnapshot()
        .then((res) => setAuditLogs(res.recentLogs))
        .catch(() => {});
    }
  }, [tab, isAdmin]);

  async function saveServerConfig(e?: React.FormEvent) {
    if (e) e.preventDefault();
    try {
      const res = await api.updateServerConfig(cfg);
      onConfigUpdated(res.serverConfig);
      setMessage({ ok: true, text: 'Server & security configuration saved' });
    } catch (err) {
      setMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to save configuration',
      });
    }
    setTimeout(() => setMessage(null), 3000);
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!newUserId.trim() || !newPassword.trim()) return;
    try {
      const res = await api.createAdminUser({
        userId: newUserId.trim(),
        displayName: newUserName.trim() || newUserId.trim(),
        password: newPassword,
        teams: ['user'],
      });
      setUsers((prev) => [...prev, res.user]);
      setNewUserId('');
      setNewUserName('');
      setNewPassword('');
      setMessage({ ok: true, text: `User "${res.user.userId}" created` });
    } catch (err) {
      setMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to create user',
      });
    }
    setTimeout(() => setMessage(null), 3000);
  }

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const inputCls = `w-full px-2.5 py-1.5 rounded border text-xs outline-none ${
    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  const authProviders = cfg.authProviders ?? DEFAULT_AUTH_PROVIDERS;
  const providerRows: Array<{
    key: keyof typeof DEFAULT_AUTH_PROVIDERS;
    name: string;
    detail: string;
  }> = [
    {
      key: 'rbac',
      name: 'RBAC (Role-Based Access Control)',
      detail: 'Team-scoped permissions across connections, SQL scripts, ETL pipelines, and governance.',
    },
    {
      key: 'ldap',
      name: 'LDAP / Active Directory',
      detail: 'Enterprise directory bind & group synchronization for corporate DBAs and engineers.',
    },
    {
      key: 'oauth2',
      name: 'OAuth 2.0 / OIDC',
      detail: 'Generic OpenID Connect identity broker for enterprise single sign-on.',
    },
    {
      key: 'azureAd',
      name: 'Microsoft Entra ID (Azure AD)',
      detail: 'Federated authentication for Azure SQL, Synapse, and enterprise tenants.',
    },
    {
      key: 'googleWorkspace',
      name: 'Google Workspace SSO',
      detail: 'Domain SSO integration for Cloud SQL, BigQuery, and Google Storage engineering teams.',
    },
  ];

  const navItems: Array<{ id: typeof tab; label: string; icon: React.ReactNode }> = [
    { id: 'server', label: t('admin.tab.server'), icon: <Server className="w-3.5 h-3.5" /> },
    { id: 'security', label: t('admin.tab.security'), icon: <KeyRound className="w-3.5 h-3.5" /> },
    { id: 'users', label: t('admin.tab.users'), icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'audit', label: t('admin.tab.audit'), icon: <Activity className="w-3.5 h-3.5" /> },
    { id: 'drivers', label: `${t('admin.tab.drivers')} (${drivers.length})`, icon: <Cpu className="w-3.5 h-3.5" /> },
  ];

  const body = (
    <div
      className={`flex flex-col overflow-hidden ${
        embedded
          ? 'h-full'
          : `w-full max-w-4xl max-h-[86vh] rounded-xl border shadow-2xl ${borderCls} ${
              darkMode ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
            }`
      }`}
    >
      <div className={`flex items-center justify-between px-6 py-3.5 border-b shrink-0 ${borderCls}`}>
        <div>
          <div className="flex items-center gap-2 font-semibold text-sm">
            <ShieldCheck className="w-4 h-4 text-sky-600" />
            {t('admin.title')}
          </div>
          <p className="text-[11px] text-slate-500">
            {t('admin.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isAdmin && onRequestSignIn && (
            <button
              onClick={onRequestSignIn}
              className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium cursor-pointer"
            >
              {t('admin.sign_in_admin')}
            </button>
          )}
          {!embedded && onClose && (
            <button onClick={onClose} className="p-1 rounded hover:bg-slate-500/10 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <div className={`w-52 shrink-0 border-r p-3 space-y-1 text-xs ${borderCls}`}>
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left cursor-pointer ${
                tab === item.id ? 'bg-sky-600 text-white font-medium' : 'hover:bg-slate-500/10'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex-1 p-6 overflow-y-auto cb-scrollbar text-xs">
          {!isAdmin && (tab === 'server' || tab === 'security' || tab === 'users') && (
            <div className="mb-4 p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
              {t('admin.readonly')}
            </div>
          )}

          {message && (
            <div
              className={`mb-4 p-2.5 rounded-lg border ${
                message.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-500'
              }`}
            >
              {message.text}
            </div>
          )}

          {tab === 'server' && (
            <form onSubmit={saveServerConfig} className="space-y-4 max-w-2xl">
              <h3 className="text-sm font-semibold">{t('admin.server_cfg')}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-500 font-medium">{t('admin.server_name')}</span>
                  <input
                    value={cfg.serverName}
                    onChange={(e) => setCfg({ ...cfg, serverName: e.target.value })}
                    className={inputCls}
                    disabled={!isAdmin}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 font-medium">{t('admin.row_limit')}</span>
                  <input
                    type="number"
                    value={cfg.sqlResultSetRowsLimit}
                    onChange={(e) =>
                      setCfg({ ...cfg, sqlResultSetRowsLimit: Number(e.target.value) })
                    }
                    className={`${inputCls} tabular-nums`}
                    disabled={!isAdmin}
                  />
                </label>
              </div>

              <div className="space-y-2 pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.anonymousAccessEnabled}
                    disabled={!isAdmin}
                    onChange={(e) =>
                      setCfg({ ...cfg, anonymousAccessEnabled: e.target.checked })
                    }
                  />
                  <span>{t('admin.anon_access')}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.supportsCustomConnections}
                    disabled={!isAdmin}
                    onChange={(e) =>
                      setCfg({ ...cfg, supportsCustomConnections: e.target.checked })
                    }
                  />
                  <span>{t('admin.custom_conns')}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.resourceManagerEnabled}
                    disabled={!isAdmin}
                    onChange={(e) =>
                      setCfg({ ...cfg, resourceManagerEnabled: e.target.checked })
                    }
                  />
                  <span>{t('admin.res_mgr')}</span>
                </label>
              </div>

              {isAdmin && (
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
                >
                  {t('admin.save_changes')}
                </button>
              )}
            </form>
          )}

          {tab === 'security' && (
            <div className="space-y-4 max-w-2xl">
              <div>
                <h3 className="text-sm font-semibold">{t('admin.auth_title')}</h3>
                <p className="text-slate-500 mt-0.5">
                  {t('admin.auth_sub')}
                </p>
              </div>

              <div className="space-y-2.5">
                {providerRows.map((p) => {
                  const enabled = authProviders[p.key];
                  return (
                    <div
                      key={p.key}
                      className={`p-3.5 rounded-lg border flex items-center justify-between gap-4 ${borderCls} ${
                        darkMode ? 'bg-slate-900/60' : 'bg-slate-50'
                      }`}
                    >
                      <div>
                        <div className="font-semibold">{p.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{p.detail}</div>
                      </div>
                      <button
                        type="button"
                        disabled={!isAdmin}
                        onClick={() =>
                          setCfg((prev) => ({
                            ...prev,
                            authProviders: {
                              ...(prev.authProviders ?? DEFAULT_AUTH_PROVIDERS),
                              [p.key]: !enabled,
                            },
                          }))
                        }
                        className={`px-3 py-1 rounded text-[11px] font-semibold shrink-0 cursor-pointer disabled:opacity-50 ${
                          enabled
                            ? 'bg-emerald-600 text-white'
                            : darkMode
                              ? 'bg-slate-800 text-slate-400'
                              : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {enabled ? t('admin.enabled') : t('admin.disabled')}
                      </button>
                    </div>
                  );
                })}
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => saveServerConfig()}
                  className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
                >
                  {t('admin.save_security')}
                </button>
              )}
            </div>
          )}

          {tab === 'users' && (
            <div className="space-y-5 max-w-3xl">
              <div>
                <h3 className="text-sm font-semibold mb-2">{t('admin.users_title')}</h3>
                {users.length === 0 ? (
                  <div className="text-slate-500">{t('admin.readonly')}</div>
                ) : (
                  <table className={`w-full border ${borderCls}`}>
                    <thead className={darkMode ? 'bg-slate-800' : 'bg-slate-100'}>
                      <tr>
                        <th className={`px-3 py-1.5 text-left border-b ${borderCls}`}>User ID</th>
                        <th className={`px-3 py-1.5 text-left border-b ${borderCls}`}>Display Name</th>
                        <th className={`px-3 py-1.5 text-left border-b ${borderCls}`}>Teams / Roles</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((u) => (
                        <tr key={u.userId} className={`border-b ${borderCls}`}>
                          <td className="px-3 py-1.5 font-mono">{u.userId}</td>
                          <td className="px-3 py-1.5">{u.displayName}</td>
                          <td className="px-3 py-1.5">{u.teams.join(', ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {isAdmin && (
                <form onSubmit={handleCreateUser} className={`p-3.5 rounded-lg border space-y-2.5 ${borderCls}`}>
                  <div className="font-semibold">{t('admin.create_user')}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      placeholder="User ID"
                      value={newUserId}
                      onChange={(e) => setNewUserId(e.target.value)}
                      className={inputCls}
                    />
                    <input
                      placeholder="Display Name"
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                      className={inputCls}
                    />
                    <input
                      type="password"
                      placeholder={t('auth.password')}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-700 text-white font-medium cursor-pointer"
                  >
                    {t('admin.add_user')}
                  </button>
                </form>
              )}

              {teams.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold mb-2">RBAC Teams</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {teams.map((tm) => (
                      <div key={tm.teamId} className={`p-3 rounded-lg border ${borderCls}`}>
                        <div className="font-semibold">
                          {tm.teamName} ({tm.teamId})
                        </div>
                        <div className="text-slate-500 mt-0.5">{tm.description}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{t('admin.audit_title')}</h3>
                <button
                  onClick={() =>
                    api
                      .getMonitoringSnapshot()
                      .then((res) => setAuditLogs(res.recentLogs))
                      .catch(() => {})
                  }
                  className={`px-2.5 py-1 rounded border cursor-pointer ${borderCls}`}
                >
                  {t('mon.refresh')}
                </button>
              </div>
              <div className={`rounded-lg border overflow-hidden ${borderCls}`}>
                <table className="w-full text-left border-collapse">
                  <thead className={darkMode ? 'bg-slate-900' : 'bg-slate-50'}>
                    <tr>
                      <th className={`px-3 py-2 border-b ${borderCls}`}>{t('mon.col_time')}</th>
                      <th className={`px-3 py-2 border-b ${borderCls}`}>{t('mon.col_actor')}</th>
                      <th className={`px-3 py-2 border-b ${borderCls}`}>{t('mon.col_cat')}</th>
                      <th className={`px-3 py-2 border-b ${borderCls}`}>{t('mon.col_action')}</th>
                      <th className={`px-3 py-2 border-b ${borderCls}`}>{t('mon.col_target')}</th>
                      <th className={`px-3 py-2 border-b ${borderCls}`}>{t('mon.col_status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => (
                      <tr key={log.id} className={`border-b ${borderCls}`}>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {new Date(log.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="px-3 py-1.5">{log.actor}</td>
                        <td className="px-3 py-1.5 font-semibold">{log.category}</td>
                        <td className="px-3 py-1.5">{log.action}</td>
                        <td className="px-3 py-1.5 font-mono text-[11px] max-w-xs truncate">
                          {log.target}
                        </td>
                        <td
                          className={`px-3 py-1.5 font-semibold ${
                            log.status === 'SUCCESS' ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          {log.status}
                        </td>
                      </tr>
                    ))}
                    {auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                          —
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'drivers' && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t('admin.drivers_title')}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {drivers.map((d) => (
                  <div
                    key={d.id}
                    className={`p-3 rounded-lg border flex items-start gap-2.5 ${borderCls}`}
                  >
                    <ConnectorLogo driverId={d.id} nameHint={d.name} darkMode={darkMode} size={32} />
                    <div className="min-w-0">
                      <div className="font-semibold">
                        {d.name} <span className="text-[10px] text-slate-400">· {d.category}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        {d.driverClassName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{d.description}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (embedded) return body;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      {body}
    </div>
  );
};
