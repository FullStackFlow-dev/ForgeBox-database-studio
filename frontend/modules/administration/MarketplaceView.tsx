import React, { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, Package, Plus, Search } from 'lucide-react';
import type { MarketplaceExtension } from '../../shared/types';
import { getConnectorById, resolveConnectorForDriver } from '../../shared/connectorRegistry';
import { ConnectorLogo } from '../connections/ConnectorLogo';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface MarketplaceViewProps {
  darkMode: boolean;
  onConnectTechnology?: (driverId?: string) => void;
}

const DOMAIN_FILTERS = [
  'ALL',
  'Databases',
  'Cloud',
  'Big Data',
  'Analytics',
  'Storage',
  'ERP',
  'CRM',
  'Plugin',
] as const;

type DomainFilter = (typeof DOMAIN_FILTERS)[number];

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  darkMode,
  onConnectTechnology,
}) => {
  const { t } = useI18n();
  const [extensions, setExtensions] = useState<MarketplaceExtension[]>([]);
  const [filter, setFilter] = useState<DomainFilter>('ALL');
  const [search, setSearch] = useState('');

  async function load() {
    const res = await api.getMarketplace();
    setExtensions(res.extensions);
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function handleToggle(id: string) {
    await api.toggleMarketplaceExtension(id);
    await load();
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return extensions.filter((e) => {
      const cat = e.domainCategory || (e.category === 'Plugin' ? 'Plugin' : 'Databases');
      if (filter !== 'ALL' && cat !== filter) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.vendor.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q)
      );
    });
  }, [extensions, filter, search]);

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('mkt.title')}</h1>
          <p className="text-xs text-slate-500">
            {t('mkt.subtitle')}
          </p>
        </div>

        <div className="relative min-w-56">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('mkt.search')}
            className={`w-full pl-8 pr-3 py-1.5 rounded-lg border text-xs outline-none ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-300'
            }`}
          />
        </div>
      </div>

      {/* Category Filter Gallery Bar */}
      <div
        className={`flex flex-wrap items-center gap-1 p-1 rounded-lg border w-fit ${borderCls} ${
          darkMode ? 'bg-slate-900' : 'bg-slate-100'
        }`}
      >
        {DOMAIN_FILTERS.map((cat) => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer whitespace-nowrap ${
              filter === cat
                ? darkMode
                  ? 'bg-slate-800 text-sky-400'
                  : 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {cat === 'ALL' ? t('mkt.all') : cat === 'Plugin' ? t('mkt.plugins') : cat}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visible.map((ext) => {
          const spec = ext.connectorId
            ? getConnectorById(ext.connectorId)
            : ext.category === 'Connector'
              ? resolveConnectorForDriver(undefined, ext.name)
              : undefined;
          const docUrl = ext.documentationUrl || spec?.documentation_url || 'https://docs.forgebox.io/';
          const domainLabel = ext.domainCategory || ext.category;

          return (
            <div
              key={ext.id}
              className={`p-4 rounded-lg border flex flex-col justify-between gap-4 ${borderCls} ${
                darkMode ? 'bg-slate-900' : 'bg-white'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start gap-3">
                  {spec ? (
                    <ConnectorLogo connectorId={spec.id} darkMode={darkMode} size={40} />
                  ) : (
                    <span
                      className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 ${
                        darkMode ? 'bg-slate-800 ring-1 ring-slate-700' : 'bg-slate-50 ring-1 ring-slate-200'
                      }`}
                    >
                      <Package className="w-5 h-5 text-sky-500" />
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm truncate">{ext.name}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {domainLabel} · {ext.vendor} · v{ext.version}
                    </div>
                  </div>
                </div>

                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {ext.description}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-500/10">
                <div className="flex items-center gap-3 text-[11px]">
                  <span
                    className={`font-semibold ${
                      ext.installed ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    {ext.installed ? t('mkt.installed') : t('mkt.available')}
                  </span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <a
                    href={docUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    {t('mkt.docs')} <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="flex items-center gap-1.5">
                  {spec?.driverId && onConnectTechnology && (
                    <button
                      onClick={() => onConnectTechnology(spec.driverId)}
                      className={`px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer ${borderCls} hover:bg-slate-500/10`}
                    >
                      {t('mkt.connect')}
                    </button>
                  )}
                  <button
                    onClick={() => handleToggle(ext.id)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                      ext.installed
                        ? `border ${borderCls} text-slate-600 dark:text-slate-300 hover:bg-rose-500/10 hover:text-rose-500`
                        : 'bg-sky-600 hover:bg-sky-700 text-white'
                    }`}
                  >
                    {ext.installed ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    {ext.installed ? t('mkt.installed') : t('mkt.install')}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
