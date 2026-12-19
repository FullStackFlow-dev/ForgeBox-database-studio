import React, { useMemo, useState } from 'react';
import { CheckCircle2, Database, ExternalLink, Lock, Plug, Search, Star, X } from 'lucide-react';
import type { DriverCategory, DriverInfo } from '../../shared/types';
import { resolveConnectorForDriver } from '../../shared/connectorRegistry';
import { ConnectorLogo } from './ConnectorLogo';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface ConnectionModalProps {
  drivers: DriverInfo[];
  darkMode: boolean;
  initialDriverId?: string;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

const CATEGORIES: Array<{ id: 'ALL' | DriverCategory; labelKey: string }> = [
  { id: 'ALL', labelKey: 'conn.cat_all' },
  { id: 'Database', labelKey: 'conn.cat_db' },
  { id: 'NoSQL', labelKey: 'conn.cat_nosql' },
  { id: 'Data Platform', labelKey: 'conn.cat_dw' },
  { id: 'Cloud', labelKey: 'conn.cat_cloud' },
  { id: 'Big Data', labelKey: 'conn.cat_bigdata' },
  { id: 'File', labelKey: 'conn.cat_files' },
];

export const ConnectionModal: React.FC<ConnectionModalProps> = ({
  drivers,
  darkMode,
  initialDriverId,
  onClose,
  onCreated,
}) => {
  const { t, lang } = useI18n();
  const defaultDrv =
    (initialDriverId ? drivers.find((d) => d.id === initialDriverId) : undefined) || drivers[0];

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | DriverCategory>('ALL');
  const [driverSearch, setDriverSearch] = useState('');
  const [selectedDriver, setSelectedDriver] = useState<DriverInfo>(defaultDrv);
  const [name, setName] = useState('');
  const [oracleMode, setOracleMode] = useState<'oracle-thin' | 'in-memory'>('oracle-thin');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('');
  const [instanceName, setInstanceName] = useState('');
  const [databaseName, setDatabaseName] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [sslMode, setSslMode] = useState<'disable' | 'require' | 'verify-ca' | 'verify-full'>(
    defaultDrv?.supportsSsl ? 'require' : 'disable',
  );
  const [tlsEnabled, setTlsEnabled] = useState(Boolean(defaultDrv?.supportsSsl));
  const [profile, setProfile] = useState<'Production' | 'Staging' | 'Development' | 'Analytics'>('Development');
  const [groupName, setGroupName] = useState('');
  const [favorite, setFavorite] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const visibleDrivers = useMemo(() => {
    const q = driverSearch.trim().toLowerCase();
    return drivers.filter((d) => {
      if (categoryFilter !== 'ALL' && d.category !== categoryFilter) return false;
      if (!q) return true;
      const spec = resolveConnectorForDriver(d.id, d.name);
      return (
        d.name.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        spec.typeLabel.toLowerCase().includes(q)
      );
    });
  }, [drivers, categoryFilter, driverSearch]);

  const selectedSpec = useMemo(
    () => resolveConnectorForDriver(selectedDriver.id, selectedDriver.name),
    [selectedDriver],
  );

  const isOracle =
    selectedDriver?.id === 'oracle:oracle_thin' || selectedDriver?.id === 'cloud:oci_autonomous';

  function pickDriver(d: DriverInfo) {
    setSelectedDriver(d);
    setTlsEnabled(Boolean(d.supportsSsl));
    setSslMode(d.supportsSsl ? 'require' : 'disable');
    setTestResult(null);
  }

  function applyDriverDefaults() {
    const d = selectedDriver;
    if (!name.trim()) setName(`${d.name} ${profile}`);
    if (!host.trim()) setHost(d.embedded ? 'localhost' : 'db.internal');
    if (!port.trim() && d.defaultPort) setPort(d.defaultPort);
    if (!databaseName.trim() && d.defaultDatabase) setDatabaseName(d.defaultDatabase);
    if (isOracle && !serviceName.trim()) setServiceName(d.defaultDatabase || 'ORCL');
    if (!user.trim() && d.defaultUser) setUser(d.defaultUser);
    if (!groupName.trim()) setGroupName(d.category);
  }

  async function handleTest() {
    setTestResult(null);
    const res = await api.testConnection({
      driverId: selectedDriver.id,
      mode: isOracle ? oracleMode : 'in-memory',
      host,
      port,
      databaseName,
      serviceName: isOracle ? serviceName : undefined,
      user,
      password,
    });
    setTestResult({ ok: res.ok, message: `${res.message} (${res.latencyMs} ms)` });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createConnection({
        name,
        driverId: selectedDriver.id,
        mode: isOracle ? oracleMode : 'in-memory',
        host,
        port,
        instanceName,
        databaseName,
        serviceName: isOracle ? serviceName : undefined,
        user,
        password: password || undefined,
        sslMode,
        tlsEnabled,
        profile,
        favorite,
        groupName,
        folder: groupName,
      });
      await onCreated();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const borderCls = darkMode ? 'border-slate-700' : 'border-slate-200';
  const inputCls = `w-full px-2.5 py-1.5 rounded border text-xs outline-none ${
    darkMode
      ? 'bg-slate-800 border-slate-700 text-white focus:border-sky-500'
      : 'bg-white border-slate-300 text-slate-900 focus:border-sky-600'
  }`;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
      <div
        className={`w-full max-w-4xl max-h-[92vh] flex flex-col rounded-xl border shadow-2xl overflow-hidden ${borderCls} ${
          darkMode ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
        }`}
      >
        <div className={`flex items-center justify-between px-5 py-3.5 border-b shrink-0 ${borderCls}`}>
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Database className="w-4 h-4 text-sky-600" />
            {t('conn.modal_title')}
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-500/10 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="p-5 space-y-4 overflow-y-auto cb-scrollbar">
          {/* Category Filter + Driver Selector Cards */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  {t('conn.select_tech')} ({visibleDrivers.length})
                </span>
                <div className="relative">
                  <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={driverSearch}
                    onChange={(e) => setDriverSearch(e.target.value)}
                    placeholder={t('conn.filter_engine')}
                    className={`pl-6 pr-2 py-1 rounded border text-[11px] outline-none w-36 ${
                      darkMode ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-200'
                    }`}
                  />
                </div>
              </div>
              <div
                className={`flex items-center gap-1 p-0.5 rounded-lg border text-[11px] overflow-x-auto ${borderCls} ${
                  darkMode ? 'bg-slate-950' : 'bg-slate-100'
                }`}
              >
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategoryFilter(c.id)}
                    className={`px-2 py-1 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      categoryFilter === c.id
                        ? darkMode
                          ? 'bg-slate-800 text-sky-400'
                          : 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    {t(c.labelKey)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto cb-scrollbar p-0.5">
              {visibleDrivers.map((d) => {
                const active = d.id === selectedDriver.id;
                const spec = resolveConnectorForDriver(d.id, d.name);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => pickDriver(d)}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left cursor-pointer transition ${
                      active
                        ? 'border-sky-600 bg-sky-500/10'
                        : `${borderCls} hover:bg-slate-500/5`
                    }`}
                  >
                    <ConnectorLogo driverId={d.id} nameHint={d.name} darkMode={darkMode} size={34} />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-xs truncate">{d.name}</div>
                      <div className="text-[10px] text-slate-500 truncate">{spec.typeLabel}</div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">{d.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Connector Identity Banner */}
            <div
              className={`p-3 rounded-lg border flex flex-wrap items-center justify-between gap-3 text-xs ${borderCls} ${
                darkMode ? 'bg-slate-950/60' : 'bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <ConnectorLogo
                  driverId={selectedDriver.id}
                  nameHint={selectedDriver.name}
                  darkMode={darkMode}
                  size={38}
                />
                <div className="min-w-0">
                  <div className="font-semibold text-sm flex items-center gap-2">
                    <span>{selectedDriver.name}</span>
                    <span className="text-[11px] font-normal text-slate-500">
                      · {selectedSpec.typeLabel}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{selectedDriver.description}</div>
                </div>
              </div>
              <div className="flex items-center gap-3 text-[11px] shrink-0">
                <a
                  href={selectedSpec.documentation_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                >
                  Docs <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={selectedSpec.driver_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:underline"
                >
                  Driver <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>

          {isOracle && (
            <div
              className={`p-3 rounded-lg border text-xs space-y-2 ${
                darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-amber-50/70 border-amber-200'
              }`}
            >
              <div className="font-semibold text-amber-700 dark:text-amber-400">
                Oracle SQL — Direct Thin Mode (Agentless TCP)
              </div>
              <div className="flex flex-wrap gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={oracleMode === 'oracle-thin'}
                    onChange={() => setOracleMode('oracle-thin')}
                  />
                  <span>Oracle Thin Direct (TCP :1521, no Instant Client)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={oracleMode === 'in-memory'}
                    onChange={() => setOracleMode('in-memory')}
                  />
                  <span>Sandbox Demo (In-Memory)</span>
                </label>
              </div>
            </div>
          )}

          {/* Connection Parameters */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              {lang === 'fr'
                ? 'Renseignez les paramètres cibles de votre instance ou utilisez les valeurs indicatives du pilote.'
                : 'Enter your target instance parameters or apply the driver defaults explicitly.'}
            </span>
            <button
              type="button"
              onClick={applyDriverDefaults}
              className={`px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                darkMode ? 'border-slate-700 hover:bg-slate-800 text-sky-400' : 'border-slate-300 hover:bg-slate-50 text-sky-700'
              }`}
            >
              {lang === 'fr' ? 'Pré-remplir valeurs pilote' : 'Fill driver defaults'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1 sm:col-span-2">
              <span className="font-medium text-slate-500">{t('conn.name')}</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  lang === 'fr'
                    ? `Nom de la connexion (ex. : ${selectedDriver.name} Prod)`
                    : `Connection name (e.g. ${selectedDriver.name} Prod)`
                }
                className={inputCls}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('conn.profile')}</span>
              <select
                value={profile}
                onChange={(e) => setProfile(e.target.value as typeof profile)}
                className={inputCls}
              >
                <option value="Development">Development</option>
                <option value="Staging">Staging</option>
                <option value="Production">Production</option>
                <option value="Analytics">Analytics</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('conn.host')}</span>
              <input
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder={
                  selectedDriver.embedded
                    ? 'localhost'
                    : lang === 'fr'
                      ? 'Hôte ou endpoint (ex. : db.domaine.internal)'
                      : 'Host or endpoint (e.g. db.domain.internal)'
                }
                className={inputCls}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('conn.port')}</span>
              <input
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder={selectedDriver.embedded ? 'Embedded' : selectedDriver.defaultPort || '5432'}
                className={inputCls}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('conn.instance')}</span>
              <input
                value={instanceName}
                onChange={(e) => setInstanceName(e.target.value)}
                placeholder={lang === 'fr' ? 'Nom d’instance (optionnel)' : 'Instance name (optional)'}
                className={inputCls}
              />
            </label>

            {isOracle ? (
              <label className="space-y-1">
                <span className="font-medium text-slate-500">{t('conn.service_name')}</span>
                <input
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="Service Name / SID (ex. : ORCLPDB1)"
                  className={inputCls}
                />
              </label>
            ) : (
              <label className="space-y-1">
                <span className="font-medium text-slate-500">{t('conn.database')}</span>
                <input
                  value={databaseName}
                  onChange={(e) => setDatabaseName(e.target.value)}
                  placeholder={
                    selectedDriver.defaultDatabase
                      ? `ex. : ${selectedDriver.defaultDatabase}`
                      : 'ex. : analytics_prod'
                  }
                  className={inputCls}
                />
              </label>
            )}
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('conn.user')}</span>
              <input
                value={user}
                onChange={(e) => setUser(e.target.value)}
                placeholder={
                  selectedDriver.defaultUser
                    ? `ex. : ${selectedDriver.defaultUser}`
                    : 'ex. : data_engineer'
                }
                className={inputCls}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('conn.password')}</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className={inputCls}
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('conn.group')}</span>
              <input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={
                  lang === 'fr'
                    ? `Dossier / Groupe (ex. : ${selectedDriver.category})`
                    : `Folder / Group (e.g. ${selectedDriver.category})`
                }
                className={inputCls}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500 flex items-center gap-1">
                <Lock className="w-3 h-3" /> {t('conn.ssl_mode')}
              </span>
              <select
                value={sslMode}
                onChange={(e) => {
                  const val = e.target.value as typeof sslMode;
                  setSslMode(val);
                  setTlsEnabled(val !== 'disable');
                }}
                className={inputCls}
              >
                <option value="disable">Disabled</option>
                <option value="require">Require SSL/TLS</option>
                <option value="verify-ca">Verify CA</option>
                <option value="verify-full">Verify Full (TLS 1.3)</option>
              </select>
            </label>
            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={favorite}
                  onChange={(e) => setFavorite(e.target.checked)}
                />
                <Star className={`w-3.5 h-3.5 ${favorite ? 'text-amber-500 fill-amber-500' : 'text-slate-400'}`} />
                <span>{t('conn.mark_favorite')}</span>
              </label>
            </div>
          </div>

          {testResult && (
            <div
              className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs ${
                testResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{testResult.message}</span>
            </div>
          )}

          <div className={`flex items-center justify-between pt-3 border-t ${borderCls}`}>
            <button
              type="button"
              onClick={handleTest}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                darkMode ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Plug className="w-3.5 h-3.5" />
              {t('conn.test_btn')}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg text-xs hover:bg-slate-500/10 cursor-pointer"
              >
                {t('conn.cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? t('conn.creating') : t('conn.create_btn')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
