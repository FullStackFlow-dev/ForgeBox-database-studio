import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  Lock,
  Plug,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import type { DriverCategory, DriverInfo, StorageMode } from '../../shared/types';
import { resolveConnectorForDriver } from '../../shared/connectorRegistry';
import {
  buildConnectionUriFromFields,
  getConnectionUriSyntaxExample,
  parseConnectionUri,
} from '../../shared/connectionUriParser';
import { ConnectorLogo } from './ConnectorLogo';
import { api, isPersistenceUnavailableError } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface ConnectionModalProps {
  drivers: DriverInfo[];
  darkMode: boolean;
  storageMode?: StorageMode | null;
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
  storageMode,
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
  const [inputMode, setInputMode] = useState<'params' | 'uri'>('params');
  const [connectionString, setConnectionString] = useState('');
  const [showUri, setShowUri] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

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

  const parsedUri = useMemo(() => {
    const trimmed = connectionString.trim();
    if (!trimmed) return null;
    return parseConnectionUri(trimmed);
  }, [connectionString]);

  function applyParsedToFields(parsed: ReturnType<typeof parseConnectionUri>) {
    if (!parsed.ok) return;
    const matchedDriver = drivers.find((d) => d.id === parsed.driverId);
    if (matchedDriver) {
      setSelectedDriver(matchedDriver);
    }
    if (parsed.host) setHost(parsed.host);
    if (parsed.port) setPort(parsed.port);
    if (parsed.databaseName) setDatabaseName(parsed.databaseName);
    if (parsed.serviceName) setServiceName(parsed.serviceName);
    if (parsed.instanceName) setInstanceName(parsed.instanceName);
    if (parsed.user) setUser(parsed.user);
    if (parsed.password) setPassword(parsed.password);
    setSslMode(parsed.sslMode);
    setTlsEnabled(parsed.tlsEnabled);
  }

  function switchInputMode(nextMode: 'params' | 'uri') {
    if (nextMode === inputMode) return;
    setTestResult(null);
    setSubmitError(null);
    if (nextMode === 'params' && parsedUri?.ok) {
      applyParsedToFields(parsedUri);
    } else if (nextMode === 'uri' && !connectionString.trim() && (host.trim() || databaseName.trim())) {
      const built = buildConnectionUriFromFields({
        driverId: selectedDriver.id,
        host: host.trim(),
        port: port.trim(),
        databaseName: databaseName.trim(),
        serviceName: serviceName.trim(),
        instanceName: instanceName.trim(),
        user: user.trim(),
        password,
        sslMode,
        tlsEnabled,
      });
      if (built) setConnectionString(built);
    }
    setInputMode(nextMode);
  }

  function handleUriChange(val: string) {
    setConnectionString(val);
    setTestResult(null);
    setSubmitError(null);
    const trimmed = val.trim();
    if (!trimmed) return;
    const parsed = parseConnectionUri(trimmed);
    if (parsed.ok) {
      const matched = drivers.find((d) => d.id === parsed.driverId);
      if (matched && matched.id !== selectedDriver.id) {
        setSelectedDriver(matched);
      }
    }
  }

  function handleInsertSyntaxExample() {
    const example = getConnectionUriSyntaxExample(selectedDriver.id);
    setConnectionString(example);
    setShowUri(true);
    setTestResult(null);
    setSubmitError(null);
  }

  function pickDriver(d: DriverInfo) {
    setSelectedDriver(d);
    setTlsEnabled(Boolean(d.supportsSsl));
    setSslMode(d.supportsSsl ? 'require' : 'disable');
    setTestResult(null);
    setSubmitError(null);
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
    setSubmitError(null);
    setTesting(true);
    try {
      const res =
        inputMode === 'uri'
          ? await api.testConnection({ connectionString: connectionString.trim() })
          : await api.testConnection({
              driverId: selectedDriver.id,
              mode: isOracle ? oracleMode : 'in-memory',
              host,
              port,
              databaseName,
              serviceName: isOracle ? serviceName : undefined,
              user,
              password,
              sslMode,
              tlsEnabled,
            });
      setTestResult({ ok: res.ok, message: `${res.message} (${res.latencyMs} ms)` });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    if (inputMode === 'uri') {
      if (!connectionString.trim()) {
        setSubmitError(
          lang === 'fr'
            ? 'Veuillez saisir une chaîne de connexion valide.'
            : 'Please enter a valid connection string.',
        );
        return;
      }
      if (parsedUri && !parsedUri.ok) {
        setSubmitError(parsedUri.error || 'Invalid connection string');
        return;
      }
    }

    setSaving(true);
    try {
      const effectiveDriverId =
        inputMode === 'uri' && parsedUri?.ok ? parsedUri.driverId || selectedDriver.id : selectedDriver.id;
      const effectiveHost =
        inputMode === 'uri' && parsedUri?.ok ? parsedUri.host || host : host;
      const effectivePort =
        inputMode === 'uri' && parsedUri?.ok ? parsedUri.port || port : port;
      const effectiveDb =
        inputMode === 'uri' && parsedUri?.ok ? parsedUri.databaseName || databaseName : databaseName;
      const effectiveService =
        inputMode === 'uri' && parsedUri?.ok
          ? parsedUri.serviceName
          : isOracle
            ? serviceName
            : undefined;
      const effectiveInstance =
        inputMode === 'uri' && parsedUri?.ok ? parsedUri.instanceName : instanceName;
      const effectiveUser =
        inputMode === 'uri' && parsedUri?.ok ? parsedUri.user || user : user;
      const effectiveSsl =
        inputMode === 'uri' && parsedUri?.ok ? parsedUri.sslMode : sslMode;
      const effectiveTls =
        inputMode === 'uri' && parsedUri?.ok ? parsedUri.tlsEnabled : tlsEnabled;
      const fallbackName =
        inputMode === 'uri' && parsedUri?.ok
          ? `${parsedUri.engineLabel} (${parsedUri.databaseName || parsedUri.host || 'URI'})`
          : '';

      await api.createConnection({
        name: name.trim() || fallbackName,
        driverId: effectiveDriverId,
        connectionString: inputMode === 'uri' ? connectionString.trim() : undefined,
        mode: isOracle ? oracleMode : 'in-memory',
        host: effectiveHost,
        port: effectivePort,
        instanceName: effectiveInstance,
        databaseName: effectiveDb,
        serviceName: effectiveService,
        user: effectiveUser,
        password: inputMode === 'params' ? password || undefined : undefined,
        sslMode: effectiveSsl,
        tlsEnabled: effectiveTls,
        profile,
        favorite,
        groupName,
        folder: groupName,
      });
      await onCreated();
      onClose();
    } catch (err) {
      setSubmitError(
        isPersistenceUnavailableError(err)
          ? t('storage.write_blocked')
          : err instanceof Error
            ? err.message
            : 'Creation failed',
      );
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

          {/* Mode Toggle: Parameters vs Connection String (URI) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className={`inline-flex items-center p-0.5 rounded-lg border text-xs ${borderCls} ${
                darkMode ? 'bg-slate-950' : 'bg-slate-100'
              }`}
            >
              <button
                type="button"
                onClick={() => switchInputMode('params')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                  inputMode === 'params'
                    ? darkMode
                      ? 'bg-slate-800 text-sky-400'
                      : 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {t('conn.mode_params')}
              </button>
              <button
                type="button"
                onClick={() => switchInputMode('uri')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                  inputMode === 'uri'
                    ? darkMode
                      ? 'bg-slate-800 text-sky-400'
                      : 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                {t('conn.mode_uri')}
              </button>
            </div>

            {inputMode === 'params' ? (
              <button
                type="button"
                onClick={applyDriverDefaults}
                className={`px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                  darkMode ? 'border-slate-700 hover:bg-slate-800 text-sky-400' : 'border-slate-300 hover:bg-slate-50 text-sky-700'
                }`}
              >
                {lang === 'fr' ? 'Pré-remplir valeurs pilote' : 'Fill driver defaults'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleInsertSyntaxExample}
                className={`px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                  darkMode ? 'border-slate-700 hover:bg-slate-800 text-sky-400' : 'border-slate-300 hover:bg-slate-50 text-sky-700'
                }`}
              >
                {t('conn.uri_insert_example')}
              </button>
            )}
          </div>

          {inputMode === 'uri' ? (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-500">{t('conn.name')}</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={
                      lang === 'fr'
                        ? `Nom optionnel (auto-généré si vide)`
                        : `Optional name (auto-generated if empty)`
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
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-500 flex items-center gap-1.5">
                    <Lock className="w-3 h-3" /> {t('conn.uri_label')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowUri((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-sky-600 cursor-pointer"
                  >
                    {showUri ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    {showUri ? t('conn.uri_hide') : t('conn.uri_show')}
                  </button>
                </div>
                <input
                  type={showUri ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={connectionString}
                  onChange={(e) => handleUriChange(e.target.value)}
                  placeholder={t('conn.uri_placeholder')}
                  className={`${inputCls} font-mono`}
                />
                <p className="text-[11px] text-slate-500">
                  {lang === 'fr'
                    ? 'SGBDR & NoSQL pris en charge : postgresql://, mysql://, mariadb://, sqlserver://, JDBC/ODBC, oracle://, sqlite:///, snowflake://, bigquery://, redshift://, clickhouse://, duckdb://, mongodb+srv://, redis://, rediss://, valkey://, elasticsearch://, opensearch://, cassandra://, scylladb://, couchbase://, dynamodb://, neo4j+s://, bolt://, cosmosdb://'
                    : 'Supported RDBMS & NoSQL: postgresql://, mysql://, mariadb://, sqlserver://, JDBC/ODBC, oracle://, sqlite:///, snowflake://, bigquery://, redshift://, clickhouse://, duckdb://, mongodb+srv://, redis://, rediss://, valkey://, elasticsearch://, opensearch://, cassandra://, scylladb://, couchbase://, dynamodb://, neo4j+s://, bolt://, cosmosdb://'}
                </p>
              </div>

              {parsedUri && parsedUri.ok && (
                <div
                  className={`p-3 rounded-lg border space-y-2 ${borderCls} ${
                    darkMode ? 'bg-slate-950/70' : 'bg-slate-50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ConnectorLogo
                        driverId={parsedUri.driverId}
                        nameHint={parsedUri.engineLabel}
                        darkMode={darkMode}
                        size={26}
                      />
                      <span className="font-semibold">
                        {t('conn.uri_detected')} : {parsedUri.engineLabel}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400 font-mono">
                        {parsedUri.scheme}
                      </span>
                    </div>
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                      {parsedUri.hasPassword
                        ? lang === 'fr'
                          ? 'Secret détecté (masqué & chiffré)'
                          : 'Secret detected (masked & encrypted)'
                        : lang === 'fr'
                          ? 'Sans mot de passe'
                          : 'No password'}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 break-all">
                    {parsedUri.maskedUri}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px]">
                    <div>
                      <span className="text-slate-400">{t('conn.host')}: </span>
                      <span className="font-mono">{parsedUri.host || 'embedded'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">{t('conn.port')}: </span>
                      <span className="font-mono">{parsedUri.port || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">{t('conn.database')}: </span>
                      <span className="font-mono">{parsedUri.serviceName || parsedUri.databaseName || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">TLS: </span>
                      <span>{parsedUri.tlsEnabled ? parsedUri.sslMode : 'disable'}</span>
                    </div>
                  </div>
                  {parsedUri.warnings.length > 0 && (
                    <div className="text-[11px] text-amber-600 dark:text-amber-400 flex items-start gap-1.5 pt-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{parsedUri.warnings.join(' · ')}</span>
                    </div>
                  )}
                </div>
              )}

              {parsedUri && !parsedUri.ok && (
                <div className="p-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{parsedUri.error}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="space-y-1 flex-1 min-w-44">
                  <span className="font-medium text-slate-500">{t('conn.group')}</span>
                  <input
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder={
                      lang === 'fr'
                        ? `Dossier / Groupe (optionnel)`
                        : `Folder / Group (optional)`
                    }
                    className={inputCls}
                  />
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer pt-5">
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
          ) : (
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
          )}

          {storageMode === 'ephemeral' && !submitError && (
            <div
              className={`flex items-center gap-2 p-2.5 rounded-lg border text-[11px] ${
                darkMode
                  ? 'bg-amber-950/30 border-amber-800/50 text-amber-200'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              <span>{t('storage.ephemeral_warning')}</span>
            </div>
          )}

          {submitError && (
            <div className="flex items-center gap-2 p-2.5 rounded-lg border bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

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
              disabled={testing}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50 ${
                darkMode ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Plug className="w-3.5 h-3.5" />
              {testing
                ? t('conn.testing')
                : inputMode === 'uri'
                  ? t('conn.uri_test_btn')
                  : t('conn.test_btn')}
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
