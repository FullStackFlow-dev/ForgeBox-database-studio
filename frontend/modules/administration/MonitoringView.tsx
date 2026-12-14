import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, RefreshCw, Search } from 'lucide-react';
import type { ConnectionConfig, MonitoringSnapshot } from '../../shared/types';
import { resolveConnectorForDriver, type ConnectorSpec } from '../../shared/connectorRegistry';
import { ConnectorLogo } from '../connections/ConnectorLogo';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface MonitoringViewProps {
  darkMode: boolean;
  connections?: ConnectionConfig[];
}

export const MonitoringView: React.FC<MonitoringViewProps> = ({
  darkMode,
  connections: propConnections,
}) => {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<MonitoringSnapshot | null>(null);
  const [connections, setConnections] = useState<ConnectionConfig[]>(propConnections ?? []);
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (propConnections) {
      setConnections(propConnections);
    }
  }, [propConnections]);

  const load = useCallback(async () => {
    const [snapRes, connRes] = await Promise.all([
      api.getMonitoringSnapshot(),
      propConnections ? Promise.resolve(null) : api.getConnections(),
    ]);
    setSnapshot(snapRes);
    if (connRes) {
      setConnections(connRes.connections);
    }
  }, [propConnections]);

  useEffect(() => {
    load().catch(() => {});
    const timer = setInterval(() => load().catch(() => {}), 8000);
    return () => clearInterval(timer);
  }, [load]);

  const techDistribution = useMemo(() => {
    const map = new Map<
      string,
      { spec: ConnectorSpec; total: number; connected: number }
    >();
    for (const c of connections) {
      const spec = resolveConnectorForDriver(c.driverId, c.name);
      const existing = map.get(spec.id);
      if (existing) {
        existing.total += 1;
        if (c.connected) existing.connected += 1;
      } else {
        map.set(spec.id, {
          spec,
          total: 1,
          connected: c.connected ? 1 : 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [connections]);

  const totalConnections = connections.length;

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const logs = (snapshot?.recentLogs ?? []).filter((l) => {
    if (catFilter !== 'ALL' && l.category !== catFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        l.action.toLowerCase().includes(q) ||
        l.target.toLowerCase().includes(q) ||
        l.actor.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const metrics = [
    { label: t('mon.kpi.sessions'), value: snapshot?.activeConnections ?? 0 },
    { label: t('mon.kpi.response'), value: `${snapshot?.avgResponseMs ?? 0} ms` },
    { label: t('mon.kpi.queries'), value: snapshot?.totalQueries ?? 0 },
    { label: t('mon.kpi.rows'), value: snapshot?.rowsProcessed ?? 0 },
  ];

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-6 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('mon.title')}</h1>
          <p className="text-xs text-slate-500 tabular-nums">
            {t('mon.subtitle')} · {t('mon.uptime')} {snapshot?.uptimeSeconds ?? 0}s
          </p>
        </div>
        <button
          onClick={() => load()}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${borderCls} hover:bg-slate-500/10`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {t('mon.refresh')}
        </button>
      </div>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {metrics.map((m) => (
          <div
            key={m.label}
            className={`p-4 rounded-lg border ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}
          >
            <div className="text-slate-500 text-[11px]">{m.label}</div>
            <div className="text-2xl font-bold mt-1 tabular-nums">{m.value}</div>
          </div>
        ))}
      </div>

      {/* Connections by Technology & Logo Distribution */}
      <div className={`p-4 rounded-lg border space-y-4 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">{t('mon.tech_title')}</h2>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {t('mon.tech_sub_pre')} {techDistribution.length} {t('mon.tech_sub_mid')} ({totalConnections} {t('mon.tech_sub_post')})
            </p>
          </div>
          {totalConnections > 0 && (
            <div className="flex h-2 w-48 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800">
              {techDistribution.map((item) => (
                <div
                  key={item.spec.id}
                  style={{
                    width: `${Math.max(6, Math.round((item.total / totalConnections) * 100))}%`,
                    backgroundColor: item.spec.primaryColor,
                  }}
                  title={`${item.spec.name}: ${item.total}`}
                />
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {techDistribution.map((item) => {
            const pct = totalConnections > 0 ? Math.round((item.total / totalConnections) * 100) : 0;
            return (
              <div
                key={item.spec.id}
                className={`p-3 rounded-lg border flex items-center gap-3 ${borderCls} ${
                  darkMode ? 'bg-slate-950/60' : 'bg-slate-50/70'
                }`}
              >
                <ConnectorLogo connectorId={item.spec.id} darkMode={darkMode} size={36} />
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">{item.spec.name}</span>
                    <span className="font-mono font-bold tabular-nums">
                      {item.total} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: item.spec.primaryColor,
                      }}
                    />
                  </div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    {item.spec.typeLabel} · {item.connected}/{item.total} connected
                  </div>
                </div>
              </div>
            );
          })}
          {techDistribution.length === 0 && (
            <div className="text-slate-500 py-4">{t('mon.no_conns')}</div>
          )}
        </div>
      </div>

      {/* Log Stream */}
      <div className={`rounded-lg border overflow-hidden ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
        <div className={`p-3 border-b flex flex-wrap items-center justify-between gap-3 ${borderCls}`}>
          <div className="font-semibold flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-500" />
            {t('mon.logs_title')} ({logs.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('mon.filter_logs')}
                className={`pl-8 pr-2.5 py-1 rounded border text-xs outline-none ${
                  darkMode ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-300'
                }`}
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className={`px-2 py-1 rounded border text-xs ${
                darkMode ? 'bg-slate-950 border-slate-700' : 'bg-white border-slate-300'
              }`}
            >
              <option value="ALL">{t('mon.all_categories')}</option>
              <option value="QUERY">SQL</option>
              <option value="ETL">ETL</option>
              <option value="CONNECTION">Connections</option>
              <option value="IMPORT">Import</option>
              <option value="MODIFICATION">Modifications</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className={`border-b ${borderCls} ${darkMode ? 'bg-slate-950/60 text-slate-400' : 'bg-slate-50 text-slate-500'}`}>
                <th className="py-2 px-3">{t('mon.col_time')}</th>
                <th className="py-2 px-3">{t('mon.col_cat')}</th>
                <th className="py-2 px-3">{t('mon.col_actor')}</th>
                <th className="py-2 px-3">{t('mon.col_target')}</th>
                <th className="py-2 px-3">{t('mon.col_action')}</th>
                <th className="py-2 px-3 text-right">{t('mon.col_duration')}</th>
                <th className="py-2 px-3">{t('mon.col_status')}</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className={`border-b last:border-b-0 ${borderCls}`}>
                  <td className="py-2 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                    {new Date(l.timestamp).toLocaleTimeString()}
                  </td>
                  <td className="py-2 px-3 font-medium">{l.category}</td>
                  <td className="py-2 px-3 font-mono">{l.actor}</td>
                  <td className="py-2 px-3 font-medium">{l.target}</td>
                  <td className="py-2 px-3 font-mono text-[11px] max-w-md truncate">{l.action}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {l.durationMs !== undefined ? `${l.durationMs} ms` : '—'}
                  </td>
                  <td className="py-2 px-3">
                    <span
                      className={`font-semibold ${
                        l.status === 'SUCCESS'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {l.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
