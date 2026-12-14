import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  GitBranch,
  Plus,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type {
  ConnectionConfig,
  DataCatalogEntry,
  DataQualityReport,
  EtlPipeline,
  GlossaryTerm,
} from '../../shared/types';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface GovernanceSuiteViewProps {
  initialSection: 'catalog' | 'lineage' | 'governance' | 'quality';
  connections: ConnectionConfig[];
  darkMode: boolean;
}

export const GovernanceSuiteView: React.FC<GovernanceSuiteViewProps> = ({
  initialSection,
  connections,
  darkMode,
}) => {
  const { t } = useI18n();
  const [section, setSection] = useState<'catalog' | 'lineage' | 'governance' | 'quality'>(
    initialSection,
  );
  useEffect(() => setSection(initialSection), [initialSection]);

  const [catalog, setCatalog] = useState<DataCatalogEntry[]>([]);
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([]);
  const [pipelines, setPipelines] = useState<EtlPipeline[]>([]);
  const [search, setSearch] = useState('');

  // Quality state
  const [qualityConnId, setQualityConnId] = useState(connections[0]?.id || '');
  const [qualityReports, setQualityReports] = useState<DataQualityReport[]>([]);

  // New Glossary Term
  const [termName, setTermName] = useState('');
  const [termDomain, setTermDomain] = useState('Finance & ERP');
  const [termDef, setTermDef] = useState('');
  const [termSteward, setTermSteward] = useState('Data Governance Lead');
  const [termSens, setTermSens] = useState<GlossaryTerm['sensitivity']>('Internal');

  async function loadOverview() {
    const res = await api.getGovernanceOverview();
    setCatalog(res.catalog);
    setGlossary(res.glossary);
    setPipelines(res.pipelines);
  }

  useEffect(() => {
    loadOverview().catch(() => {});
  }, []);

  useEffect(() => {
    if (!qualityConnId) return;
    api
      .getQualityReports(qualityConnId)
      .then((res) => setQualityReports(res.reports))
      .catch(() => setQualityReports([]));
  }, [qualityConnId]);

  async function updateSensitivity(entry: DataCatalogEntry, classification: DataCatalogEntry['classification']) {
    await api.updateCatalogEntry({
      id: entry.id,
      classification,
      owner: entry.owner,
      domain: entry.domain,
      glossaryTerm: entry.glossaryTerm,
      description: entry.description,
    });
    await loadOverview();
  }

  async function handleAddGlossary(e: React.FormEvent) {
    e.preventDefault();
    if (!termName.trim() || !termDef.trim()) return;
    await api.saveGlossaryTerm({
      term: termName.trim(),
      domain: termDomain.trim(),
      definition: termDef.trim(),
      steward: termSteward.trim(),
      sensitivity: termSens,
    });
    setTermName('');
    setTermDef('');
    await loadOverview();
  }

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const inputCls = `px-2.5 py-1.5 rounded border text-xs outline-none ${
    darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-300'
  }`;

  const filteredCatalog = catalog.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.tableName.toLowerCase().includes(q) ||
      c.domain.toLowerCase().includes(q) ||
      c.connectionName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('mod.gov.title')}</h1>
          <p className="text-xs text-slate-500">
            {t('mod.gov.subtitle')}
          </p>
        </div>

        <div className={`flex items-center gap-1 p-1 rounded-lg border ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-slate-100'}`}>
          {[
            { id: 'catalog', label: t('mod.gov.catalog') },
            { id: 'lineage', label: t('mod.gov.lineage') },
            { id: 'governance', label: t('mod.gov.governance') },
            { id: 'quality', label: t('mod.gov.quality') },
          ].map((sec) => (
            <button
              key={sec.id}
              onClick={() => setSection(sec.id as typeof section)}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                section === sec.id
                  ? darkMode
                    ? 'bg-slate-800 text-sky-400'
                    : 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              {sec.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Data Catalog */}
      {section === 'catalog' && (
        <div className="space-y-3">
          <div className="relative max-w-sm">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('mod.gov.search')}
              className={`w-full pl-8 pr-3 py-1.5 rounded-lg border ${
                darkMode ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
              }`}
            />
          </div>

          <div className={`rounded-lg border overflow-hidden ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={`border-b ${borderCls} ${darkMode ? 'bg-slate-950/60 text-slate-400' : 'bg-slate-50 text-slate-500'}`}>
                  <th className="py-2.5 px-3">Dataset</th>
                  <th className="py-2.5 px-3">Source Connection</th>
                  <th className="py-2.5 px-3">Domain & Owner</th>
                  <th className="py-2.5 px-3">Classification</th>
                  <th className="py-2.5 px-3 text-right">Volume</th>
                </tr>
              </thead>
              <tbody>
                {filteredCatalog.map((entry) => (
                  <tr key={entry.id} className={`border-b last:border-b-0 ${borderCls}`}>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold font-mono">
                        {entry.schema}.{entry.tableName}
                      </div>
                      <div className="text-[11px] text-slate-500">{entry.description}</div>
                    </td>
                    <td className="py-2.5 px-3">{entry.connectionName}</td>
                    <td className="py-2.5 px-3">
                      <div>{entry.domain}</div>
                      <div className="text-[11px] text-slate-500">{entry.owner}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={entry.classification}
                        onChange={(e) =>
                          updateSensitivity(
                            entry,
                            e.target.value as DataCatalogEntry['classification'],
                          )
                        }
                        className={inputCls}
                      >
                        <option value="Public">Public</option>
                        <option value="Internal">Internal</option>
                        <option value="Confidential">Confidential</option>
                        <option value="Restricted (PII)">Restricted (PII)</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {entry.rowCount} rows · {entry.columnCount} cols
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. Data Lineage */}
      {section === 'lineage' && (
        <div className="space-y-4">
          <div className="text-slate-500">
            Visualizing active pipeline traceability across Source → Transformation → Destination
          </div>
          {pipelines.map((p) => {
            const srcConn = connections.find((c) => c.id === p.sourceConnectionId)?.name || p.sourceConnectionId;
            return (
              <div
                key={p.id}
                className={`p-4 rounded-lg border space-y-3 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold flex items-center gap-2">
                    <GitBranch className="w-4 h-4 text-sky-500" />
                    {p.name}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {p.lastRunAt ? `Last run ${new Date(p.lastRunAt).toLocaleString()}` : 'Configured'}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-7 gap-3 items-center">
                  <div className={`md:col-span-2 p-3 rounded border ${borderCls} ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
                    <div className="text-[10px] text-slate-400 uppercase font-semibold">Source</div>
                    <div className="font-semibold mt-0.5">{srcConn}</div>
                    <div className="text-[11px] font-mono text-slate-500 truncate mt-1">{p.sourceSql}</div>
                  </div>
                  <div className="flex justify-center text-slate-400">
                    <ArrowRight className="w-4 h-4" />
                  </div>
                  <div className={`md:col-span-2 p-3 rounded border ${borderCls} ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
                    <div className="text-[10px] text-slate-400 uppercase font-semibold">Transformations</div>
                    <div className="font-semibold mt-0.5">{p.transforms.length} Quality & Prep Step(s)</div>
                    <div className="text-[11px] text-slate-500 truncate mt-1">
                      {p.transforms.map((t) => t.kind).join(' · ') || 'Pass-through'}
                    </div>
                  </div>
                  <div className="flex justify-center text-slate-400">
                    <ArrowRight className="w-4 h-4" />
                  </div>
                  <div className={`p-3 rounded border ${borderCls} ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
                    <div className="text-[10px] text-slate-400 uppercase font-semibold">Destination</div>
                    <div className="font-semibold mt-0.5">{p.destinationType}</div>
                    <div className="text-[11px] font-mono text-slate-500 truncate mt-1">{p.destinationTarget}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Data Governance & Glossary */}
      {section === 'governance' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={handleAddGlossary}
            className={`p-4 rounded-lg border space-y-3 h-fit ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}
          >
            <div className="font-semibold flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-sky-500" />
              {t('mod.gov.add_term')}
            </div>
            <input
              value={termName}
              onChange={(e) => setTermName(e.target.value)}
              placeholder="Term name (e.g., Net ARR)"
              className={`w-full ${inputCls}`}
              required
            />
            <input
              value={termDomain}
              onChange={(e) => setTermDomain(e.target.value)}
              placeholder="Domain"
              className={`w-full ${inputCls}`}
            />
            <textarea
              value={termDef}
              onChange={(e) => setTermDef(e.target.value)}
              rows={3}
              placeholder="Business definition & calculation rule..."
              className={`w-full ${inputCls}`}
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={termSteward}
                onChange={(e) => setTermSteward(e.target.value)}
                placeholder="Data Steward"
                className={inputCls}
              />
              <select
                value={termSens}
                onChange={(e) => setTermSens(e.target.value as GlossaryTerm['sensitivity'])}
                className={inputCls}
              >
                <option value="Public">Public</option>
                <option value="Internal">Internal</option>
                <option value="Confidential">Confidential</option>
                <option value="Restricted (PII)">Restricted (PII)</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('mod.gov.save_term')}
            </button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            {glossary.map((g) => (
              <div
                key={g.id}
                className={`p-4 rounded-lg border ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{g.term}</span>
                  <span className="text-[11px] text-slate-500">
                    {g.domain} · Steward: {g.steward} · {g.sensitivity}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 mt-1.5">{g.definition}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Data Quality Center */}
      {section === 'quality' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="font-medium text-slate-500">Target Connection:</span>
            <select
              value={qualityConnId}
              onChange={(e) => setQualityConnId(e.target.value)}
              className={inputCls}
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className={`rounded-lg border overflow-hidden ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={`border-b ${borderCls} ${darkMode ? 'bg-slate-950/60 text-slate-400' : 'bg-slate-50 text-slate-500'}`}>
                  <th className="py-2.5 px-3">Table</th>
                  <th className="py-2.5 px-3 text-right">Rows</th>
                  <th className="py-2.5 px-3 text-right">Completeness</th>
                  <th className="py-2.5 px-3 text-right">Uniqueness</th>
                  <th className="py-2.5 px-3 text-right">Consistency</th>
                  <th className="py-2.5 px-3">Freshness</th>
                  <th className="py-2.5 px-3 text-right">Overall</th>
                  <th className="py-2.5 px-3">Findings</th>
                </tr>
              </thead>
              <tbody>
                {qualityReports.map((r) => (
                  <tr key={`${r.schema}.${r.tableName}`} className={`border-b last:border-b-0 ${borderCls}`}>
                    <td className="py-2.5 px-3 font-mono font-semibold">
                      {r.schema}.{r.tableName}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.rowCount}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.completenessScore}%</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.uniquenessScore}%</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.consistencyScore}%</td>
                    <td className="py-2.5 px-3 text-emerald-600 dark:text-emerald-400">{r.freshnessStatus}</td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums">{r.overallScore}%</td>
                    <td className="py-2.5 px-3">
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        {r.overallScore >= 95 ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        )}
                        {r.issues.join(', ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
