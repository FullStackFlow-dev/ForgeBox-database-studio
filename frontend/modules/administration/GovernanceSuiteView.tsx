import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  GitBranch,
  Lock,
  Play,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  ConnectionConfig,
  DataCatalogEntry,
  DataQualityReport,
  DataQualityRule,
  DataQualityRuleKind,
  DatasetProfileResponse,
  GlossaryTerm,
  LineageGraphResponse,
  QualityRunHistoryItem,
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
  const { t, lang } = useI18n();
  const [section, setSection] = useState<'catalog' | 'lineage' | 'governance' | 'quality'>(
    initialSection,
  );
  useEffect(() => setSection(initialSection), [initialSection]);

  const [catalog, setCatalog] = useState<DataCatalogEntry[]>([]);
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([]);
  const [search, setSearch] = useState('');
  const [selectedProfile, setSelectedProfile] = useState<DatasetProfileResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  // AST Lineage state
  const [lineageGraph, setLineageGraph] = useState<LineageGraphResponse>({ nodes: [], edges: [] });
  const [selectedEdgeId, setSelectedEdgeId] = useState<string>('');

  // Quality & Executable Rules state
  const [qualityConnId, setQualityConnId] = useState(connections[0]?.id || '');
  const [qualityReports, setQualityReports] = useState<DataQualityReport[]>([]);
  const [qualityRules, setQualityRules] = useState<DataQualityRule[]>([]);
  const [qualityHistory, setQualityHistory] = useState<QualityRunHistoryItem[]>([]);

  // New Rule form
  const [ruleName, setRuleName] = useState('');
  const [ruleSchema, setRuleSchema] = useState('');
  const [ruleTable, setRuleTable] = useState('');
  const [ruleColumn, setRuleColumn] = useState('');
  const [ruleKind, setRuleKind] = useState<DataQualityRuleKind>('NOT_NULL');
  const [ruleSeverity, setRuleSeverity] = useState<'CRITICAL' | 'WARNING'>('CRITICAL');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleMin, setRuleMin] = useState('');
  const [ruleMax, setRuleMax] = useState('');

  // New Glossary Term
  const [termName, setTermName] = useState('');
  const [termDomain, setTermDomain] = useState('');
  const [termDef, setTermDef] = useState('');
  const [termSteward, setTermSteward] = useState('');
  const [termSens, setTermSens] = useState<GlossaryTerm['sensitivity']>('Internal');

  async function loadOverview() {
    const [overview, lineage] = await Promise.all([
      api.getGovernanceOverview(),
      api.getGovernanceLineage(),
    ]);
    setCatalog(overview.catalog);
    setGlossary(overview.glossary);
    setLineageGraph(lineage);
    if (!selectedEdgeId && lineage.edges[0]) {
      setSelectedEdgeId(lineage.edges[0].id);
    }
  }

  async function loadQualityRules() {
    const res = await api.getQualityRules();
    setQualityRules(res.rules);
    setQualityHistory(res.history);
  }

  useEffect(() => {
    loadOverview().catch(() => {});
    loadQualityRules().catch(() => {});
  }, []);

  useEffect(() => {
    if (!qualityConnId) return;
    api
      .getQualityReports(qualityConnId)
      .then((res) => setQualityReports(res.reports))
      .catch(() => setQualityReports([]));
  }, [qualityConnId]);

  async function handleInspectProfile(entry: DataCatalogEntry) {
    setProfileLoading(true);
    try {
      const res = await api.getDatasetProfile(entry.connectionId, entry.schema, entry.tableName);
      setSelectedProfile(res);
    } catch {
      setSelectedProfile(null);
    } finally {
      setProfileLoading(false);
    }
  }

  async function updateSensitivity(
    entry: DataCatalogEntry,
    classification: DataCatalogEntry['classification'],
  ) {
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
      domain: termDomain.trim() || 'General',
      definition: termDef.trim(),
      steward: termSteward.trim() || 'Unassigned',
      sensitivity: termSens,
    });
    setTermName('');
    setTermDomain('');
    setTermDef('');
    setTermSteward('');
    await loadOverview();
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleName.trim() || !qualityConnId || !ruleTable.trim()) return;
    await api.saveQualityRule({
      name: ruleName.trim(),
      connectionId: qualityConnId,
      schema: ruleSchema.trim() || 'public',
      tableName: ruleTable.trim(),
      columnName: ruleKind === 'FRESHNESS' ? undefined : ruleColumn.trim() || undefined,
      ruleKind,
      severity: ruleSeverity,
      enabled: true,
      config:
        ruleKind === 'REGEX'
          ? { pattern: rulePattern.trim() }
          : ruleKind === 'RANGE'
            ? {
                min: ruleMin.trim() === '' ? 0 : Number(ruleMin),
                max: ruleMax.trim() === '' ? 10000 : Number(ruleMax),
              }
            : ruleKind === 'FRESHNESS'
              ? { maxAgeHours: 24 }
              : {},
    });
    setRuleName('');
    setRuleSchema('');
    setRuleTable('');
    setRuleColumn('');
    setRulePattern('');
    setRuleMin('');
    setRuleMax('');
    await loadQualityRules();
  }

  async function handleRunRule(ruleId: string) {
    await api.runQualityRule(ruleId);
    await loadQualityRules();
  }

  async function handleDeleteRule(ruleId: string) {
    await api.deleteQualityRule(ruleId);
    await loadQualityRules();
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
      c.connectionName.toLowerCase().includes(q) ||
      c.classification.toLowerCase().includes(q) ||
      (c.tags ?? []).some((tag) => tag.toLowerCase().includes(q)) ||
      (c.columnsSummary ?? []).some((col) => col.toLowerCase().includes(q))
    );
  });

  // Compute coordinates for SVG Lineage Graph
  const sourceNodes = lineageGraph.nodes.filter((n) => n.kind === 'SOURCE_TABLE');
  const transformNodes = lineageGraph.nodes.filter((n) => n.kind === 'TRANSFORM');
  const targetNodes = lineageGraph.nodes.filter((n) => n.kind === 'TARGET_TABLE');
  const nodePositions = new Map<string, { x: number; y: number }>();

  const placeColumn = (nodes: typeof sourceNodes, x: number) => {
    nodes.forEach((n, idx) => {
      nodePositions.set(n.id, { x, y: 42 + idx * 78 });
    });
  };
  placeColumn(sourceNodes, 24);
  placeColumn(transformNodes, 310);
  placeColumn(targetNodes, transformNodes.length > 0 ? 590 : 420);
  const svgHeight = Math.max(
    240,
    Math.max(sourceNodes.length, transformNodes.length, targetNodes.length) * 82 + 40,
  );
  const selectedEdge = lineageGraph.edges.find((e) => e.id === selectedEdgeId);

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('mod.gov.title')}</h1>
          <p className="text-xs text-slate-500">
            {lang === 'fr'
              ? 'Unity Catalog & Profiling colonnes, Lineage SQL AST interactif, Glossaire métier & Règles Qualité exécutables'
              : t('mod.gov.subtitle')}
          </p>
        </div>

        <div
          className={`flex items-center gap-1 p-1 rounded-lg border ${borderCls} ${
            darkMode ? 'bg-slate-900' : 'bg-slate-100'
          }`}
        >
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

      {/* 1. Unity Catalog & Live Column Profiler */}
      {section === 'catalog' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-64 max-w-md">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  lang === 'fr'
                    ? 'Rechercher tables, colonnes, tags (PII, Financial)...'
                    : 'Search datasets, columns, tags (PII, Financial)...'
                }
                className={`w-full pl-8 pr-3 py-1.5 rounded-lg border ${
                  darkMode ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
            </div>
            <span className="text-slate-500">{filteredCatalog.length} dataset(s)</span>
          </div>

          <div
            className={`rounded-lg border overflow-hidden ${borderCls} ${
              darkMode ? 'bg-slate-900' : 'bg-white'
            }`}
          >
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className={`border-b ${borderCls} ${
                    darkMode ? 'bg-slate-950/60 text-slate-400' : 'bg-slate-50 text-slate-500'
                  }`}
                >
                  <th className="py-2.5 px-3">Dataset & Tags</th>
                  <th className="py-2.5 px-3">Source & Format</th>
                  <th className="py-2.5 px-3">Domain & Owner</th>
                  <th className="py-2.5 px-3">Classification</th>
                  <th className="py-2.5 px-3 text-right">Profiling</th>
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
                      {entry.tags && entry.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {entry.tags.map((tag) => (
                            <span
                              key={tag}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                tag === 'PII' || tag === 'Secret'
                                  ? 'bg-rose-500/15 text-rose-500'
                                  : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                              }`}
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div>{entry.connectionName}</div>
                      <div className="text-[10px] font-mono text-cyan-600 dark:text-cyan-400">
                        {entry.format || 'STANDARD'}
                      </div>
                    </td>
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
                    <td className="py-2.5 px-3 text-right space-y-1">
                      <div className="font-mono tabular-nums text-[11px]">
                        {entry.rowCount} rows · {entry.columnCount} cols
                      </div>
                      <button
                        onClick={() => handleInspectProfile(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-medium cursor-pointer"
                      >
                        <BarChart3 className="w-3 h-3" />
                        Profile Columns
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {profileLoading && (
            <div className="p-4 text-center text-slate-500">Profiling dataset columns...</div>
          )}

          {selectedProfile && !profileLoading && (
            <div
              className={`p-4 rounded-lg border space-y-3 ${borderCls} ${
                darkMode ? 'bg-slate-900' : 'bg-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="font-semibold flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-sky-500" />
                  <span>
                    Column Profile: {selectedProfile.schema}.{selectedProfile.tableName} (
                    {selectedProfile.format} v{selectedProfile.version} · {selectedProfile.rowCount}{' '}
                    rows)
                  </span>
                </div>
                <button
                  onClick={() => setSelectedProfile(null)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="overflow-x-auto cb-scrollbar">
                <table className={`w-full text-left border-collapse border ${borderCls}`}>
                  <thead>
                    <tr className={`border-b ${borderCls}`}>
                      <th className="py-2 px-3">Column</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3 text-right">Nulls (%)</th>
                      <th className="py-2 px-3 text-right">Cardinality</th>
                      <th className="py-2 px-3">Min / Max</th>
                      <th className="py-2 px-3">Top Values</th>
                      <th className="py-2 px-3">Tags</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedProfile.columns.map((col) => (
                      <tr key={col.columnName} className={`border-b ${borderCls}`}>
                        <td className="py-2 px-3 font-mono font-semibold flex items-center gap-1.5">
                          {col.piiDetected && <Lock className="w-3 h-3 text-rose-500" />}
                          {col.columnName}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-500">{col.typeName}</td>
                        <td className="py-2 px-3 text-right font-mono">
                          {col.nullCount} ({col.nullPercent}%)
                        </td>
                        <td className="py-2 px-3 text-right font-mono">{col.distinctCount}</td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                          {String(col.minValue ?? '—')} → {String(col.maxValue ?? '—')}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px]">
                          {col.topValues.map((tv) => `${tv.value} (${tv.count})`).join(', ')}
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap gap-1">
                            {col.tags.map((tg) => (
                              <span
                                key={tg}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  tg === 'PII' || tg === 'Secret'
                                    ? 'bg-rose-500/15 text-rose-500'
                                    : 'bg-slate-500/15 text-slate-500'
                                }`}
                              >
                                {tg}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Interactive SQL AST Table & Column Lineage */}
      {section === 'lineage' && (
        <div className="space-y-4">
          <div className="text-slate-500">
            {lang === 'fr'
              ? 'Graphe de lignage généré par analyse AST des requêtes ETL DAG et scripts SQL (table → table & colonne → colonne).'
              : 'End-to-end lineage extracted automatically via SQL AST parsing across ETL DAGs and saved SQL scripts.'}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div
              className={`lg:col-span-2 p-4 rounded-lg border overflow-x-auto cb-scrollbar ${borderCls} ${
                darkMode ? 'bg-slate-900' : 'bg-white'
              }`}
            >
              <svg width="780" height={svgHeight} className="block">
                <defs>
                  <marker
                    id="arrow-lineage"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="3"
                    orient="auto"
                  >
                    <path d="M0,0 L0,6 L7,3 z" fill="#0284c7" />
                  </marker>
                </defs>

                {lineageGraph.edges.map((edge) => {
                  const p1 = nodePositions.get(edge.from);
                  const p2 = nodePositions.get(edge.to);
                  if (!p1 || !p2) return null;
                  const x1 = p1.x + 185;
                  const y1 = p1.y + 24;
                  const x2 = p2.x;
                  const y2 = p2.y + 24;
                  const selected = edge.id === selectedEdgeId;
                  return (
                    <path
                      key={edge.id}
                      d={`M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`}
                      fill="none"
                      stroke={selected ? '#38bdf8' : '#0284c7'}
                      strokeWidth={selected ? 2.8 : 1.6}
                      strokeOpacity={selected ? 1 : 0.6}
                      markerEnd="url(#arrow-lineage)"
                      className="cursor-pointer"
                      onClick={() => setSelectedEdgeId(edge.id)}
                    />
                  );
                })}

                {lineageGraph.nodes.map((node) => {
                  const pos = nodePositions.get(node.id);
                  if (!pos) return null;
                  const fill =
                    node.kind === 'TARGET_TABLE'
                      ? darkMode
                        ? '#064e3b'
                        : '#ecfdf5'
                      : darkMode
                        ? '#0f172a'
                        : '#f8fafc';
                  const stroke =
                    node.kind === 'TARGET_TABLE'
                      ? '#10b981'
                      : node.kind === 'TRANSFORM'
                        ? '#f59e0b'
                        : '#0284c7';
                  return (
                    <g key={node.id} transform={`translate(${pos.x}, ${pos.y})`}>
                      <rect
                        width="185"
                        height="48"
                        rx="8"
                        fill={fill}
                        stroke={stroke}
                        strokeWidth="1.5"
                      />
                      <text
                        x="10"
                        y="18"
                        fontSize="11"
                        fontWeight="700"
                        fontFamily="monospace"
                        fill={darkMode ? '#f1f5f9' : '#0f172a'}
                      >
                        {node.label.slice(0, 24)}
                      </text>
                      <text x="10" y="35" fontSize="9.5" fill="#64748b">
                        {node.kind} {node.connectionName ? `· ${node.connectionName.slice(0, 14)}` : ''}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Column-to-Column Lineage Edge Inspector */}
            <div
              className={`p-4 rounded-lg border space-y-3 ${borderCls} ${
                darkMode ? 'bg-slate-900' : 'bg-white'
              }`}
            >
              <div className="font-semibold flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-sky-500" />
                Column-Level Mapping
              </div>

              <div className="space-y-1.5">
                {lineageGraph.edges.map((edge) => (
                  <button
                    key={edge.id}
                    onClick={() => setSelectedEdgeId(edge.id)}
                    className={`w-full text-left p-2 rounded border cursor-pointer ${
                      edge.id === selectedEdgeId
                        ? 'border-sky-600 bg-sky-500/10'
                        : `${borderCls} hover:bg-slate-500/5`
                    }`}
                  >
                    <div className="font-semibold truncate">{edge.sourceName}</div>
                    <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1">
                      <span className="truncate">{edge.from}</span>
                      <ArrowRight className="w-3 h-3 shrink-0" />
                      <span className="truncate">{edge.to}</span>
                    </div>
                  </button>
                ))}
              </div>

              {selectedEdge && (
                <div className={`pt-2 border-t space-y-1.5 ${borderCls}`}>
                  <div className="text-[11px] font-semibold text-slate-500">
                    AST Column Projections ({selectedEdge.columnMappings.length})
                  </div>
                  {selectedEdge.columnMappings.map((cm, idx) => (
                    <div
                      key={idx}
                      className={`p-2 rounded border font-mono text-[11px] flex items-center justify-between gap-2 ${borderCls} ${
                        darkMode ? 'bg-slate-950' : 'bg-slate-50'
                      }`}
                    >
                      <span className="truncate text-sky-500">{cm.sourceColumn}</span>
                      <ArrowRight className="w-3 h-3 shrink-0 text-slate-400" />
                      <span className="truncate text-emerald-500">{cm.targetColumn}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. Business Glossary & Governance */}
      {section === 'governance' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-3">
            {glossary.map((term) => (
              <div
                key={term.id}
                className={`p-4 rounded-lg border space-y-1.5 ${borderCls} ${
                  darkMode ? 'bg-slate-900' : 'bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-sky-500" />
                    {term.term}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      term.sensitivity === 'Restricted (PII)'
                        ? 'bg-rose-500/15 text-rose-500'
                        : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                    }`}
                  >
                    {term.sensitivity}
                  </span>
                </div>
                <p className="text-slate-500">{term.definition}</p>
                <div className="text-[11px] text-slate-400">
                  Domain: {term.domain} · Steward: {term.steward}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddGlossary}
            className={`p-4 rounded-lg border space-y-3 h-fit ${borderCls} ${
              darkMode ? 'bg-slate-900' : 'bg-white'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-sky-500" />
                {t('mod.gov.add_term')}
              </div>
              <button
                type="button"
                onClick={() => {
                  setTermName(lang === 'fr' ? 'Revenu Récurrent Net (ARR)' : 'Net ARR');
                  setTermDomain('Finance & ERP');
                  setTermDef(
                    lang === 'fr'
                      ? 'Revenu annuel récurrent net après remises et résiliations.'
                      : 'Net annualized recurring revenue excluding churn and discounts.',
                  );
                  setTermSteward('Data Governance Lead');
                }}
                className={`px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer ${borderCls} hover:bg-slate-500/10`}
              >
                {lang === 'fr' ? 'Exemple' : 'Example'}
              </button>
            </div>
            <input
              value={termName}
              onChange={(e) => setTermName(e.target.value)}
              placeholder={lang === 'fr' ? 'Intitulé du terme (ex. : Net ARR)' : 'Term title (e.g. Net ARR)'}
              className={`w-full ${inputCls}`}
              required
            />
            <input
              value={termDomain}
              onChange={(e) => setTermDomain(e.target.value)}
              placeholder={lang === 'fr' ? 'Domaine (ex. : Finance & ERP)' : 'Domain (e.g. Finance & ERP)'}
              className={`w-full ${inputCls}`}
            />
            <textarea
              value={termDef}
              onChange={(e) => setTermDef(e.target.value)}
              rows={3}
              placeholder={
                lang === 'fr' ? 'Définition métier officielle...' : 'Official business definition...'
              }
              className={`w-full ${inputCls}`}
              required
            />
            <input
              value={termSteward}
              onChange={(e) => setTermSteward(e.target.value)}
              placeholder={lang === 'fr' ? 'Responsable / Data Steward' : 'Data Steward'}
              className={`w-full ${inputCls}`}
            />
            <select
              value={termSens}
              onChange={(e) => setTermSens(e.target.value as GlossaryTerm['sensitivity'])}
              className={`w-full ${inputCls}`}
            >
              <option value="Public">Public</option>
              <option value="Internal">Internal</option>
              <option value="Confidential">Confidential</option>
              <option value="Restricted (PII)">Restricted (PII)</option>
            </select>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
            >
              {t('mod.gov.save_term')}
            </button>
          </form>
        </div>
      )}

      {/* 4. Data Quality Center & Executable Rules */}
      {section === 'quality' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-slate-500">Data Source:</span>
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

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {qualityReports.map((rep) => (
              <div
                key={`${rep.schema}.${rep.tableName}`}
                className={`p-4 rounded-lg border space-y-3 ${borderCls} ${
                  darkMode ? 'bg-slate-900' : 'bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold font-mono">
                      {rep.schema}.{rep.tableName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {rep.rowCount} rows · {rep.freshnessStatus}
                    </div>
                  </div>
                  <div
                    className={`text-lg font-bold tabular-nums ${
                      rep.overallScore >= 90 ? 'text-emerald-500' : 'text-amber-500'
                    }`}
                  >
                    {rep.overallScore}%
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className={`p-2 rounded ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
                    <div className="text-[10px] text-slate-400">Completeness</div>
                    <div className="font-semibold">{rep.completenessScore}%</div>
                  </div>
                  <div className={`p-2 rounded ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
                    <div className="text-[10px] text-slate-400">Uniqueness</div>
                    <div className="font-semibold">{rep.uniquenessScore}%</div>
                  </div>
                  <div className={`p-2 rounded ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
                    <div className="text-[10px] text-slate-400">Consistency</div>
                    <div className="font-semibold">{rep.consistencyScore}%</div>
                  </div>
                </div>

                <div className="space-y-1 text-[11px]">
                  {rep.issues.map((iss, idx) => (
                    <div key={idx} className="flex items-center gap-1.5 text-slate-500">
                      {rep.overallScore >= 95 ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      )}
                      <span>{iss}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Executable Quality Rules & Compliance History */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div
              className={`lg:col-span-2 p-4 rounded-lg border space-y-3 ${borderCls} ${
                darkMode ? 'bg-slate-900' : 'bg-white'
              }`}
            >
              <div className="font-semibold flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-500" />
                Executable Data Quality Rules ({qualityRules.length})
              </div>
              <div className="space-y-2">
                {qualityRules.map((rule) => (
                  <div
                    key={rule.id}
                    className={`p-3 rounded border flex flex-wrap items-center justify-between gap-2 ${borderCls} ${
                      darkMode ? 'bg-slate-950' : 'bg-slate-50'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold flex items-center gap-2">
                        <span>{rule.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500 font-mono text-[10px]">
                          {rule.ruleKind}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            rule.severity === 'CRITICAL'
                              ? 'bg-rose-500/15 text-rose-500'
                              : 'bg-amber-500/15 text-amber-500'
                          }`}
                        >
                          {rule.severity}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {rule.schema}.{rule.tableName}
                        {rule.columnName ? `.${rule.columnName}` : ''} ·{' '}
                        {rule.lastMessage || 'Not executed yet'}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {rule.lastStatus && (
                        <span
                          className={`font-mono font-bold ${
                            rule.lastStatus === 'PASS' ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          {rule.lastStatus} ({rule.lastScore}%)
                        </span>
                      )}
                      <button
                        onClick={() => handleRunRule(rule.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        Run
                      </button>
                      <button
                        onClick={() => handleDeleteRule(rule.id)}
                        className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {qualityHistory.length > 0 && (
                <div className={`pt-3 border-t space-y-2 ${borderCls}`}>
                  <div className="font-semibold text-slate-500">
                    Compliance History & Alerts ({qualityHistory.length})
                  </div>
                  <div className="max-h-44 overflow-y-auto cb-scrollbar space-y-1">
                    {qualityHistory.slice(0, 12).map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between text-[11px] font-mono py-1"
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          {h.status === 'PASS' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                          )}
                          <span className="truncate">{h.ruleName}</span>
                          <span className="text-slate-400">({h.tableName})</span>
                        </span>
                        <span className="shrink-0 text-slate-500">
                          {h.complianceScore}% · {new Date(h.executedAt).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Create Quality Rule Form */}
            <form
              onSubmit={handleCreateRule}
              className={`p-4 rounded-lg border space-y-3 h-fit ${borderCls} ${
                darkMode ? 'bg-slate-900' : 'bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-sky-500" />
                  {lang === 'fr' ? 'Nouvelle règle qualité' : 'New Quality Rule'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRuleName(lang === 'fr' ? 'Validation format email' : 'Email Format Check');
                    setRuleSchema('public');
                    setRuleTable('users');
                    setRuleColumn('email');
                    setRuleKind('REGEX');
                    setRulePattern('^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$');
                  }}
                  className={`px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer ${borderCls} hover:bg-slate-500/10`}
                >
                  {lang === 'fr' ? 'Exemple' : 'Example'}
                </button>
              </div>
              <input
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder={
                  lang === 'fr'
                    ? 'Nom de la règle (ex. : Contrôle email)'
                    : 'Rule name (e.g. Email Regex Check)'
                }
                className={`w-full ${inputCls}`}
                required
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={ruleSchema}
                  onChange={(e) => setRuleSchema(e.target.value)}
                  placeholder={lang === 'fr' ? 'Schéma (ex. : public)' : 'Schema (e.g. public)'}
                  className={inputCls}
                />
                <input
                  value={ruleTable}
                  onChange={(e) => setRuleTable(e.target.value)}
                  placeholder={lang === 'fr' ? 'Table cible (ex. : users)' : 'Target table (e.g. users)'}
                  className={inputCls}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={ruleKind}
                  onChange={(e) => setRuleKind(e.target.value as DataQualityRuleKind)}
                  className={inputCls}
                >
                  <option value="NOT_NULL">NOT_NULL</option>
                  <option value="UNIQUE">UNIQUE</option>
                  <option value="RANGE">RANGE</option>
                  <option value="REGEX">REGEX</option>
                  <option value="FRESHNESS">FRESHNESS</option>
                </select>
                <select
                  value={ruleSeverity}
                  onChange={(e) => setRuleSeverity(e.target.value as 'CRITICAL' | 'WARNING')}
                  className={inputCls}
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="WARNING">WARNING</option>
                </select>
              </div>
              {ruleKind !== 'FRESHNESS' && (
                <input
                  value={ruleColumn}
                  onChange={(e) => setRuleColumn(e.target.value)}
                  placeholder={lang === 'fr' ? 'Colonne cible (ex. : email)' : 'Target column (e.g. email)'}
                  className={`w-full ${inputCls}`}
                />
              )}
              {ruleKind === 'REGEX' && (
                <input
                  value={rulePattern}
                  onChange={(e) => setRulePattern(e.target.value)}
                  placeholder="Pattern regex (ex. : ^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$)"
                  className={`w-full font-mono ${inputCls}`}
                />
              )}
              {ruleKind === 'RANGE' && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={ruleMin}
                    onChange={(e) => setRuleMin(e.target.value)}
                    placeholder={lang === 'fr' ? 'Min (ex. : 0)' : 'Min (e.g. 0)'}
                    className={inputCls}
                  />
                  <input
                    value={ruleMax}
                    onChange={(e) => setRuleMax(e.target.value)}
                    placeholder={lang === 'fr' ? 'Max (ex. : 10000)' : 'Max (e.g. 10000)'}
                    className={inputCls}
                  />
                </div>
              )}
              <button
                type="submit"
                className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
              >
                Create & Execute Rule
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
