import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Play,
  Plus,
  Trash2,
  Workflow,
  XCircle,
} from 'lucide-react';
import type { ConnectionConfig, EtlPipeline, EtlTransformStep } from '../../shared/types';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface EtlStudioViewProps {
  connections: ConnectionConfig[];
  darkMode: boolean;
  onRefreshExplorer: () => Promise<void>;
}

export const EtlStudioView: React.FC<EtlStudioViewProps> = ({
  connections,
  darkMode,
  onRefreshExplorer,
}) => {
  const { t } = useI18n();
  const [pipelines, setPipelines] = useState<EtlPipeline[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [name, setName] = useState('New Data Pipeline');
  const [sourceConnectionId, setSourceConnectionId] = useState(connections[0]?.id || '');
  const [sourceSql, setSourceSql] = useState('SELECT * FROM PUBLIC.ARTIST;');
  const [transforms, setTransforms] = useState<EtlTransformStep[]>([
    { id: 'st-1', kind: 'trim', label: 'Trim whitespace across text fields' },
    { id: 'st-2', kind: 'deduplicate', label: 'Remove duplicate records' },
  ]);
  const [destinationType, setDestinationType] = useState<EtlPipeline['destinationType']>('SQL_TABLE');
  const [destinationConnectionId, setDestinationConnectionId] = useState(connections[0]?.id || '');
  const [destinationTarget, setDestinationTarget] = useState('PUBLIC.ETL_STAGING');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  async function loadPipelines() {
    const res = await api.getEtlPipelines();
    setPipelines(res.pipelines);
    if (!selectedId && res.pipelines[0]) {
      selectPipeline(res.pipelines[0]);
    }
  }

  useEffect(() => {
    loadPipelines().catch(() => {});
  }, []);

  function selectPipeline(p: EtlPipeline) {
    setSelectedId(p.id);
    setName(p.name);
    setSourceConnectionId(p.sourceConnectionId);
    setSourceSql(p.sourceSql);
    setTransforms(p.transforms);
    setDestinationType(p.destinationType);
    setDestinationConnectionId(p.destinationConnectionId || connections[0]?.id || '');
    setDestinationTarget(p.destinationTarget);
  }

  function startNewPipeline() {
    setSelectedId('');
    setName('Oracle ERP → Cloud Destination');
    setSourceConnectionId(connections[0]?.id || '');
    setSourceSql('SELECT * FROM ERP.ERP_SALES;');
    setTransforms([{ id: `st-${Date.now()}`, kind: 'trim', label: 'Trim whitespace' }]);
    setDestinationType('SQL_TABLE');
    setDestinationTarget('public.erp_sales_sync');
    setBanner(null);
  }

  async function handleSavePipeline(e: React.FormEvent) {
    e.preventDefault();
    const res = await api.saveEtlPipeline({
      id: selectedId || undefined,
      name,
      sourceConnectionId,
      sourceSql,
      transforms,
      destinationType,
      destinationConnectionId: destinationType === 'SQL_TABLE' ? destinationConnectionId : undefined,
      destinationTarget,
    });
    setSelectedId(res.pipeline.id);
    await loadPipelines();
    setBanner({ ok: true, text: `Pipeline "${res.pipeline.name}" saved.` });
  }

  async function handleRun(pipelineId: string) {
    setRunningId(pipelineId);
    setBanner(null);
    try {
      const res = await api.runEtlPipeline(pipelineId);
      await loadPipelines();
      await onRefreshExplorer();
      setBanner({ ok: res.outcome.ok, text: res.outcome.message });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'ETL run failed' });
    } finally {
      setRunningId(null);
    }
  }

  async function handleDelete(pipelineId: string) {
    await api.deleteEtlPipeline(pipelineId);
    if (selectedId === pipelineId) startNewPipeline();
    await loadPipelines();
  }

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const inputCls = `w-full px-2.5 py-1.5 rounded border text-xs outline-none ${
    darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-300'
  }`;

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('mod.etl.title')}</h1>
          <p className="text-xs text-slate-500">
            {t('mod.etl.subtitle')}
          </p>
        </div>
        <button
          onClick={startNewPipeline}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {t('mod.etl.new')}
        </button>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-lg border flex items-center gap-2 ${
            banner.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {banner.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        {/* Saved Pipelines List */}
        <div className={`p-3 rounded-lg border space-y-2 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
          <div className="font-semibold text-slate-500 px-1">{t('mod.etl.pipelines')} ({pipelines.length})</div>
          {pipelines.map((p) => (
            <div
              key={p.id}
              onClick={() => selectPipeline(p)}
              className={`p-2.5 rounded-lg border cursor-pointer space-y-1.5 ${
                selectedId === p.id
                  ? 'border-sky-600 bg-sky-500/10'
                  : `${borderCls} hover:bg-slate-500/5`
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold leading-snug">{p.name}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDelete(p.id);
                  }}
                  className="text-slate-400 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-[11px] text-slate-500">
                {p.destinationType} · {p.transforms.length}
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className={`text-[10px] font-medium ${p.lastStatus === 'ERROR' ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {p.lastStatus ? `${p.lastStatus} (${p.lastRowsProcessed ?? 0})` : 'Ready'}
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRun(p.id);
                  }}
                  disabled={runningId === p.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium cursor-pointer"
                >
                  <Play className="w-3 h-3 fill-current" />
                  {runningId === p.id ? t('mod.etl.running') : t('mod.etl.run')}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Visual Flow Designer */}
        <form
          onSubmit={handleSavePipeline}
          className={`lg:col-span-3 p-5 rounded-lg border space-y-5 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex-1 min-w-64 space-y-1">
              <span className="font-medium text-slate-500">{t('mod.etl.name')}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required />
            </label>
            <div className="flex items-center gap-2 pt-4">
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
              >
                {t('mod.etl.save')}
              </button>
              {selectedId && (
                <button
                  type="button"
                  onClick={() => handleRun(selectedId)}
                  disabled={runningId === selectedId}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {t('mod.etl.execute')}
                </button>
              )}
            </div>
          </div>

          {/* 3-Stage Visual Pipeline Flow */}
          <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-stretch">
            {/* Stage 1: Extract */}
            <div className={`md:col-span-3 p-3.5 rounded-lg border space-y-2.5 ${borderCls} ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
              <div className="font-semibold flex items-center gap-1.5">
                <Workflow className="w-3.5 h-3.5 text-sky-500" />
                {t('mod.etl.stage1')}
              </div>
              <select
                value={sourceConnectionId}
                onChange={(e) => setSourceConnectionId(e.target.value)}
                className={inputCls}
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <textarea
                value={sourceSql}
                onChange={(e) => setSourceSql(e.target.value)}
                rows={4}
                className={`${inputCls} font-mono text-[11px]`}
              />
            </div>

            <div className="hidden md:flex items-center justify-center text-slate-400">
              <ArrowRight className="w-5 h-5" />
            </div>

            {/* Stage 2: Transform */}
            <div className={`md:col-span-3 p-3.5 rounded-lg border space-y-2.5 ${borderCls} ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
              <div className="font-semibold">{t('mod.etl.stage2')}</div>
              <div className="space-y-1.5">
                {transforms.map((t) => (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between gap-2 px-2 py-1 rounded border text-[11px] ${borderCls} ${
                      darkMode ? 'bg-slate-900' : 'bg-white'
                    }`}
                  >
                    <span className="truncate">{t.label}</span>
                    <button
                      type="button"
                      onClick={() => setTransforms((prev) => prev.filter((x) => x.id !== t.id))}
                      className="text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
              <select
                value=""
                onChange={(e) => {
                  const kind = e.target.value as EtlTransformStep['kind'];
                  if (!kind) return;
                  const mapLabels: Record<EtlTransformStep['kind'], string> = {
                    trim: 'Trim whitespace',
                    deduplicate: 'Deduplicate rows',
                    drop_nulls: 'Drop null rows',
                    uppercase_col: 'Normalize text casing',
                    filter_not_empty: 'Filter empty values',
                    add_timestamp: 'Add PROCESSED_AT timestamp',
                  };
                  setTransforms((prev) => [
                    ...prev,
                    { id: `st-${Date.now()}`, kind, label: mapLabels[kind] },
                  ]);
                }}
                className={inputCls}
              >
                <option value="">+ Add Transform Step...</option>
                <option value="trim">Trim Whitespace</option>
                <option value="deduplicate">Deduplicate Rows</option>
                <option value="drop_nulls">Drop Nulls</option>
                <option value="add_timestamp">Add Audit Timestamp</option>
              </select>
            </div>

            <div className="hidden md:flex items-center justify-center text-slate-400">
              <ArrowRight className="w-5 h-5" />
            </div>

            {/* Stage 3: Load */}
            <div className={`md:col-span-3 p-3.5 rounded-lg border space-y-2.5 ${borderCls} ${darkMode ? 'bg-slate-950' : 'bg-slate-50'}`}>
              <div className="font-semibold">{t('mod.etl.stage3')}</div>
              <select
                value={destinationType}
                onChange={(e) => {
                  const val = e.target.value as EtlPipeline['destinationType'];
                  setDestinationType(val);
                  if (val === 'S3') setDestinationTarget('s3://forgebox-lake/exports/batch.parquet');
                  else if (val === 'AZURE_STORAGE') setDestinationTarget('abfss://raw@forgebox.dfs.core.windows.net/out.parquet');
                  else if (val === 'GOOGLE_STORAGE') setDestinationTarget('gs://forgebox-bucket/curated/data.json');
                  else if (val === 'REST_API') setDestinationTarget('https://miratics.app/sources');
                  else setDestinationTarget('public.etl_output');
                }}
                className={inputCls}
              >
                <option value="SQL_TABLE">SQL Database Table</option>
                <option value="S3">Amazon S3</option>
                <option value="AZURE_STORAGE">Azure Storage</option>
                <option value="GOOGLE_STORAGE">Google Cloud Storage</option>
                <option value="REST_API">REST API Endpoint</option>
              </select>

              {destinationType === 'SQL_TABLE' && (
                <select
                  value={destinationConnectionId}
                  onChange={(e) => setDestinationConnectionId(e.target.value)}
                  className={inputCls}
                >
                  {connections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}

              <input
                value={destinationTarget}
                onChange={(e) => setDestinationTarget(e.target.value)}
                placeholder="Target table, bucket URI, or REST URL"
                className={`${inputCls} font-mono text-[11px]`}
              />
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
