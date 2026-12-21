import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  FileCode2,
  Lock,
  Plug,
  Plus,
  Search,
  Star,
  Trash2,
  Unplug,
} from 'lucide-react';
import type { ConnectionConfig, DriverInfo, StorageMode } from '../../shared/types';
import { CONNECTOR_REGISTRY, resolveConnectorForDriver } from '../../shared/connectorRegistry';
import { ConnectorLogo } from './ConnectorLogo';
import { api, isPersistenceUnavailableError } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface ConnectionsHubViewProps {
  connections: ConnectionConfig[];
  drivers: DriverInfo[];
  darkMode: boolean;
  storageMode?: StorageMode | null;
  onNewConnection: (driverId?: string) => void;
  onOpenSql: (connectionId: string) => void;
  onToggleConnection: (id: string) => Promise<void>;
  onDeleteConnection: (id: string) => Promise<void>;
  onRefreshConnections: () => Promise<void>;
}

export const ConnectionsHubView: React.FC<ConnectionsHubViewProps> = ({
  connections,
  drivers,
  darkMode,
  onNewConnection,
  onOpenSql,
  onToggleConnection,
  onDeleteConnection,
  onRefreshConnections,
}) => {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [profileFilter, setProfileFilter] = useState<string>('ALL');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [catalogCat, setCatalogCat] = useState<string>('ALL');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testBanner, setTestBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return connections.filter((c) => {
      if (onlyFavorites && !c.favorite) return false;
      if (profileFilter !== 'ALL' && (c.profile || 'Development') !== profileFilter) return false;
      if (!q) return true;
      const spec = resolveConnectorForDriver(c.driverId, c.name);
      return (
        c.name.toLowerCase().includes(q) ||
        c.host.toLowerCase().includes(q) ||
        c.databaseName.toLowerCase().includes(q) ||
        spec.name.toLowerCase().includes(q) ||
        (c.groupName || '').toLowerCase().includes(q)
      );
    });
  }, [connections, search, profileFilter, onlyFavorites]);

  const catalogItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CONNECTOR_REGISTRY.filter((c) => {
      if (catalogCat !== 'ALL' && c.category !== catalogCat) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.typeLabel.toLowerCase().includes(q) ||
        (c.services?.some((s) => s.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [catalogCat, search]);

  async function handleToggleFavorite(conn: ConnectionConfig) {
    setTestBanner(null);
    try {
      await api.updateConnection(conn.id, { favorite: !conn.favorite });
      await onRefreshConnections();
    } catch (err) {
      setTestBanner({
        ok: false,
        text: isPersistenceUnavailableError(err)
          ? t('storage.write_blocked')
          : err instanceof Error
            ? err.message
            : 'Update failed',
      });
    }
  }

  async function handleQuickTest(conn: ConnectionConfig) {
    setTestingId(conn.id);
    setTestBanner(null);
    try {
      const res = await api.testConnection({
        connectionId: conn.id,
        driverId: conn.driverId,
        mode: conn.mode,
        host: conn.host,
        port: conn.port,
        databaseName: conn.databaseName,
        serviceName: conn.serviceName,
        user: conn.user,
      });
      setTestBanner({ ok: res.ok, text: `${conn.name}: ${res.message} (${res.latencyMs} ms)` });
    } catch (err) {
      setTestBanner({ ok: false, text: err instanceof Error ? err.message : 'Test failed' });
    } finally {
      setTestingId(null);
    }
  }

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('conn.hub_title')}</h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {t('conn.hub_subtitle')} · {connections.length} {t('conn.profiles_label')} · {CONNECTOR_REGISTRY.length} {t('conn.connectors_label')} · {drivers.length} {t('conn.drivers_label')}
          </p>
        </div>
        <button
          onClick={() => onNewConnection()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {t('action.new_connection')}
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('conn.search')}
            className={`w-full pl-8 pr-3 py-1.5 rounded-lg border text-xs outline-none ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-300'
            }`}
          />
        </div>

        <div className={`flex items-center gap-1 p-1 rounded-lg border text-xs ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-slate-100'}`}>
          {['ALL', 'Production', 'Staging', 'Development', 'Analytics'].map((prof) => (
            <button
              key={prof}
              onClick={() => setProfileFilter(prof)}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                profileFilter === prof
                  ? darkMode
                    ? 'bg-slate-800 text-sky-400'
                    : 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              {prof === 'ALL' ? t('conn.all_profiles') : prof}
            </button>
          ))}
        </div>

        <button
          onClick={() => setOnlyFavorites((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
            onlyFavorites
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400'
              : `${borderCls} text-slate-500 hover:bg-slate-500/5`
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-amber-500 text-amber-500' : ''}`} />
          {t('conn.favorites_only')}
        </button>
      </div>

      {testBanner && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            testBanner.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {testBanner.text}
        </div>
      )}

      {/* Active Connections Table */}
      <div className={`rounded-lg border overflow-hidden ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className={`border-b ${borderCls} ${darkMode ? 'bg-slate-950/60 text-slate-400' : 'bg-slate-50 text-slate-500'}`}>
                <th className="py-2.5 px-3 w-8"></th>
                <th className="py-2.5 px-3 font-semibold">{t('conn.col_connection')}</th>
                <th className="py-2.5 px-3 font-semibold">{t('conn.col_tech')}</th>
                <th className="py-2.5 px-3 font-semibold">{t('conn.col_profile')}</th>
                <th className="py-2.5 px-3 font-semibold">{t('conn.col_ssl')}</th>
                <th className="py-2.5 px-3 font-semibold">{t('conn.col_status')}</th>
                <th className="py-2.5 px-3 font-semibold text-right">{t('conn.col_actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((conn) => {
                const drv = drivers.find((d) => d.id === conn.driverId);
                const spec = resolveConnectorForDriver(conn.driverId, conn.name);
                return (
                  <tr
                    key={conn.id}
                    className={`border-b last:border-b-0 ${borderCls} ${
                      darkMode ? 'hover:bg-slate-800/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-3">
                      <button
                        onClick={() => handleToggleFavorite(conn)}
                        className="p-1 rounded hover:bg-slate-500/10 cursor-pointer"
                        title="Toggle Favorite"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            conn.favorite ? 'text-amber-500 fill-amber-500' : 'text-slate-400'
                          }`}
                        />
                      </button>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5">
                        <ConnectorLogo
                          driverId={conn.driverId}
                          nameHint={conn.name}
                          darkMode={darkMode}
                          size={30}
                        />
                        <div>
                          <div className="font-semibold flex items-center gap-1.5">
                            <span>{conn.name}</span>
                            {conn.hasConnectionString && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400">
                                {t('conn.uri_badge')}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono truncate max-w-xs">
                            {conn.maskedConnectionString ||
                              `${conn.host}${conn.port ? `:${conn.port}` : ''} · ${conn.databaseName}`}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium">{drv?.name || spec.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {spec.typeLabel} · {conn.groupName || conn.folder || 'Default'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      {conn.profile || 'Development'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                        <Lock className="w-3 h-3 text-slate-400" />
                        {conn.tlsEnabled ? `TLS (${conn.sslMode || 'require'})` : 'Plain'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`font-medium ${
                          conn.connected
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {conn.connected ? t('conn.connected') : t('conn.disconnected')}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => onOpenSql(conn.id)}
                          className="px-2 py-1 rounded border border-sky-600/30 text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 font-medium cursor-pointer inline-flex items-center gap-1"
                        >
                          <FileCode2 className="w-3 h-3" />
                          SQL
                        </button>
                        <button
                          onClick={() => handleQuickTest(conn)}
                          disabled={testingId === conn.id}
                          className={`px-2 py-1 rounded border cursor-pointer ${borderCls} hover:bg-slate-500/10`}
                        >
                          {testingId === conn.id ? t('conn.testing') : t('conn.test')}
                        </button>
                        <button
                          onClick={() => onToggleConnection(conn.id)}
                          className="p-1 rounded hover:bg-slate-500/10 text-slate-500 cursor-pointer"
                          title={conn.connected ? t('explorer.disconnect') : t('explorer.connect')}
                        >
                          {conn.connected ? <Unplug className="w-3.5 h-3.5" /> : <Plug className="w-3.5 h-3.5 text-emerald-500" />}
                        </button>
                        <button
                          onClick={() => onDeleteConnection(conn.id)}
                          className="p-1 rounded hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                          title={t('explorer.delete')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Connector Visual Registry Catalog */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">{t('conn.catalog_title')}</h2>
            <p className="text-[11px] text-slate-500">
              {t('conn.catalog_subtitle')}
            </p>
          </div>
          <div
            className={`flex items-center gap-1 p-1 rounded-lg border text-[11px] overflow-x-auto ${borderCls} ${
              darkMode ? 'bg-slate-900' : 'bg-slate-100'
            }`}
          >
            {['ALL', 'Databases', 'NoSQL', 'Data Warehouse', 'Cloud', 'Big Data', 'Analytics', 'Storage', 'ERP', 'CRM', 'Files'].map(
              (cat) => (
                <button
                  key={cat}
                  onClick={() => setCatalogCat(cat)}
                  className={`px-2 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                    catalogCat === cat
                      ? darkMode
                        ? 'bg-slate-800 text-sky-400'
                        : 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500'
                  }`}
                >
                  {cat === 'ALL' ? t('conn.all_tech') : cat}
                </button>
              ),
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {catalogItems.map((spec) => (
            <div
              key={spec.id}
              className={`p-3.5 rounded-lg border flex flex-col justify-between gap-3 ${borderCls} ${
                darkMode ? 'bg-slate-900' : 'bg-white'
              }`}
            >
              <div className="flex items-start gap-3">
                <ConnectorLogo connectorId={spec.id} darkMode={darkMode} size={38} />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-xs truncate">{spec.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {spec.typeLabel} · {spec.category}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                    {spec.description}
                  </p>
                </div>
              </div>

              {spec.services && spec.services.length > 0 && (
                <div className="text-[10px] text-slate-500 truncate">
                  Services: {spec.services.join(' · ')}
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-500/10 text-[11px]">
                <a
                  href={spec.documentation_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-sky-600 dark:hover:text-sky-400"
                >
                  Docs v{spec.version} <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  onClick={() => onNewConnection(spec.driverId)}
                  className="px-2.5 py-1 rounded bg-sky-600/10 hover:bg-sky-600 text-sky-600 dark:text-sky-400 hover:text-white font-semibold cursor-pointer transition-colors"
                >
                  {t('conn.connect')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
