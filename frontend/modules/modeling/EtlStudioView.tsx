import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Copy,
  GitBranch,
  History,
  Layers,
  Play,
  Plus,
  Terminal,
  Trash2,
  Workflow,
  XCircle,
} from 'lucide-react';
import type {
  ColumnDefinition,
  ConnectionConfig,
  EtlDagTask,
  EtlPipeline,
  EtlRunLogEntry,
  EtlTransformStep,
  LakehouseSnapshot,
  TableFormat,
} from '../../shared/types';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface EtlStudioViewProps {
  connections: ConnectionConfig[];
  darkMode: boolean;
  onRefreshExplorer: () => Promise<void>;
}

interface LakehouseTableItem {
  connectionId: string;
  connectionName: string;
  schema: string;
  tableName: string;
  format: TableFormat;
  version: number;
  rowCount: number;
  snapshotCount: number;
}

export const EtlStudioView: React.FC<EtlStudioViewProps> = ({
  connections,
  darkMode,
  onRefreshExplorer,
}) => {
  const { t, lang } = useI18n();
  const [studioMode, setStudioMode] = useState<'dag' | 'lakehouse'>('dag');

  // DAG Workflows state
  const [pipelines, setPipelines] = useState<EtlPipeline[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [name, setName] = useState('');
  const [sourceConnectionId, setSourceConnectionId] = useState(connections[0]?.id || '');
  const [sourceSql, setSourceSql] = useState('');
  const [transforms, setTransforms] = useState<EtlTransformStep[]>([]);
  const [tasks, setTasks] = useState<EtlDagTask[]>([]);
  const [triggerType, setTriggerType] = useState<'manual' | 'cron'>('manual');
  const [scheduleCron, setScheduleCron] = useState('');
  const [maxRetries, setMaxRetries] = useState(1);
  const [destinationType, setDestinationType] =
    useState<EtlPipeline['destinationType']>('DELTA_LAKE');
  const [destinationConnectionId, setDestinationConnectionId] = useState(connections[0]?.id || '');
  const [destinationTarget, setDestinationTarget] = useState('');
  const [structuredLogs, setStructuredLogs] = useState<EtlRunLogEntry[]>([]);
  const [schemaEvolution, setSchemaEvolution] = useState<
    NonNullable<EtlPipeline['schemaEvolutionPreview']>
  >([]);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Lakehouse Time Travel & Clone state
  const [lhTables, setLhTables] = useState<LakehouseTableItem[]>([]);
  const [selectedLh, setSelectedLh] = useState<LakehouseTableItem | null>(null);
  const [snapshots, setSnapshots] = useState<LakehouseSnapshot[]>([]);
  const [timeTravelView, setTimeTravelView] = useState<{
    version: number;
    timestamp: string;
    columns: ColumnDefinition[];
    rows: Record<string, unknown>[];
    summary: string;
  } | null>(null);
  const [cloneTargetName, setCloneTargetName] = useState('');
  const [cloneVersion, setCloneVersion] = useState<number | ''>('');
  const [cloneFormat, setCloneFormat] = useState<TableFormat>('DELTA_LAKE');

  async function loadPipelines() {
    const res = await api.getEtlPipelines();
    setPipelines(res.pipelines);
    if (selectedId) {
      const updated = res.pipelines.find((p) => p.id === selectedId);
      if (updated) selectPipeline(updated);
    }
  }

  async function loadLakehouseTables() {
    const res = await api.getLakehouseTables();
    setLhTables(res.tables);
    if (!selectedLh && res.tables[0]) {
      await handleSelectLhTable(res.tables[0]);
    }
  }

  useEffect(() => {
    loadPipelines().catch(() => {});
    loadLakehouseTables().catch(() => {});
  }, []);

  function selectPipeline(p: EtlPipeline) {
    setSelectedId(p.id);
    setName(p.name);
    setSourceConnectionId(p.sourceConnectionId);
    setSourceSql(p.sourceSql);
    setTransforms(p.transforms);
    setTasks(p.tasks ?? []);
    setTriggerType(p.triggerType ?? 'manual');
    setScheduleCron(p.scheduleCron ?? '');
    setMaxRetries(p.maxRetries ?? 1);
    setDestinationType(p.destinationType);
    setDestinationConnectionId(p.destinationConnectionId || connections[0]?.id || '');
    setDestinationTarget(p.destinationTarget);
    setStructuredLogs(p.structuredLogs ?? []);
    setSchemaEvolution(p.schemaEvolutionPreview ?? []);
  }

  function startNewPipeline() {
    setSelectedId('');
    setName('');
    setSourceConnectionId(connections[0]?.id || '');
    setSourceSql('');
    setTransforms([]);
    setTasks([]);
    setTriggerType('manual');
    setScheduleCron('');
    setMaxRetries(1);
    setDestinationType('DELTA_LAKE');
    setDestinationTarget('');
    setStructuredLogs([]);
    setSchemaEvolution([]);
    setBanner(null);
  }

  function insertPipelineExample() {
    setSelectedId('');
    setName(lang === 'fr' ? 'Ingestion Ventes → Delta Gold' : 'Sales Ingestion → Delta Gold');
    setSourceConnectionId(connections[0]?.id || '');
    setSourceSql('SELECT * FROM PUBLIC.ARTIST;');
    setTransforms([
      { id: `st-${Date.now()}-1`, kind: 'trim', label: 'Trim whitespace across text fields' },
      { id: `st-${Date.now()}-2`, kind: 'deduplicate', label: 'Remove duplicate records' },
    ]);
    setTasks([
      {
        id: `task-${Date.now()}`,
        name: lang === 'fr' ? 'Extraction & validation' : 'Extract & Validate Source',
        sql: 'SELECT * FROM PUBLIC.ARTIST;',
        dependsOn: [],
        retries: 1,
        timeoutSec: 30,
      },
    ]);
    setTriggerType('manual');
    setScheduleCron('0 */6 * * *');
    setMaxRetries(1);
    setDestinationType('DELTA_LAKE');
    setDestinationTarget('PUBLIC.ETL_STAGING');
    setBanner(null);
  }

  async function handleSavePipeline(e: React.FormEvent) {
    e.preventDefault();
    const isDbDest =
      destinationType === 'SQL_TABLE' ||
      destinationType === 'DELTA_LAKE' ||
      destinationType === 'APACHE_ICEBERG';
    const res = await api.saveEtlPipeline({
      id: selectedId || undefined,
      name,
      sourceConnectionId,
      sourceSql,
      transforms,
      tasks,
      triggerType,
      scheduleCron: scheduleCron.trim() || undefined,
      maxRetries,
      destinationType,
      destinationConnectionId: isDbDest ? destinationConnectionId : undefined,
      destinationTarget,
    });
    setSelectedId(res.pipeline.id);
    await loadPipelines();
    setBanner({ ok: true, text: `Workflow DAG "${res.pipeline.name}" saved.` });
  }

  async function handleRun(pipelineId: string) {
    setRunningId(pipelineId);
    setBanner(null);
    try {
      const res = await api.runEtlPipeline(pipelineId);
      setStructuredLogs(res.outcome.structuredLogs ?? []);
      setSchemaEvolution(res.outcome.schemaEvolutionPreview ?? []);
      await loadPipelines();
      await loadLakehouseTables();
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

  async function handleSelectLhTable(tbl: LakehouseTableItem) {
    setSelectedLh(tbl);
    setCloneTargetName('');
    setTimeTravelView(null);
    const res = await api.getLakehouseSnapshots(tbl.connectionId, tbl.schema, tbl.tableName);
    setSnapshots(res.snapshots);
    setCloneVersion(res.currentVersion);
    setCloneFormat(res.format);
  }

  async function handleTimeTravel(version: number) {
    if (!selectedLh) return;
    const res = await api.timeTravelPreview({
      connectionId: selectedLh.connectionId,
      schema: selectedLh.schema,
      tableName: selectedLh.tableName,
      version,
    });
    setTimeTravelView(res);
  }

  async function handleZeroCopyClone(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLh || !cloneTargetName.trim()) return;
    try {
      await api.cloneLakehouseTable({
        connectionId: selectedLh.connectionId,
        sourceSchema: selectedLh.schema,
        sourceTable: selectedLh.tableName,
        targetSchema: selectedLh.schema,
        targetTable: cloneTargetName.trim(),
        asOfVersion: typeof cloneVersion === 'number' ? cloneVersion : undefined,
        targetFormat: cloneFormat,
      });
      await loadLakehouseTables();
      await onRefreshExplorer();
      setBanner({
        ok: true,
        text: `Zero-Copy Clone created: ${selectedLh.schema}.${cloneTargetName.trim()} (${cloneFormat})`,
      });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Clone failed' });
    }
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
            {lang === 'fr'
              ? 'Orchestration DAG multi-tâches, Delta Lake & Apache Iceberg Time Travel, Zero-Copy Clone et évolution de schéma'
              : t('mod.etl.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-1 p-1 rounded-lg border ${borderCls} ${
              darkMode ? 'bg-slate-900' : 'bg-slate-100'
            }`}
          >
            <button
              onClick={() => setStudioMode('dag')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                studioMode === 'dag'
                  ? darkMode
                    ? 'bg-slate-800 text-sky-400'
                    : 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <Workflow className="w-3.5 h-3.5" />
              DAG Workflows
            </button>
            <button
              onClick={() => setStudioMode('lakehouse')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                studioMode === 'lakehouse'
                  ? darkMode
                    ? 'bg-slate-800 text-sky-400'
                    : 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Delta / Iceberg Time Travel
            </button>
          </div>

          {studioMode === 'dag' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={insertPipelineExample}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border font-medium cursor-pointer ${borderCls} hover:bg-slate-500/10`}
              >
                {lang === 'fr' ? 'Insérer un exemple' : 'Insert example'}
              </button>
              <button
                onClick={startNewPipeline}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {t('mod.etl.new')}
              </button>
            </div>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-lg border flex items-center gap-2 ${
            banner.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {banner.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {studioMode === 'dag' ? (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
          {/* Saved Pipelines List */}
          <div
            className={`p-3 rounded-lg border space-y-2 ${borderCls} ${
              darkMode ? 'bg-slate-900' : 'bg-white'
            }`}
          >
            <div className="font-semibold text-slate-500 px-1">
              {t('mod.etl.pipelines')} ({pipelines.length})
            </div>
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
                <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                  <span>{p.destinationType}</span>
                  <span>·</span>
                  <span>{p.tasks?.length || 1} task(s)</span>
                  {p.triggerType === 'cron' && (
                    <span className="font-mono text-cyan-600 dark:text-cyan-400">
                      ({p.scheduleCron})
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span
                    className={`text-[10px] font-medium ${
                      p.lastStatus === 'ERROR'
                        ? 'text-rose-500'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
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

          {/* Visual DAG Flow Designer */}
          <form
            onSubmit={handleSavePipeline}
            className={`lg:col-span-3 p-5 rounded-lg border space-y-5 ${borderCls} ${
              darkMode ? 'bg-slate-900' : 'bg-white'
            }`}
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <label className="md:col-span-5 space-y-1">
                <span className="font-medium text-slate-500">{t('mod.etl.name')}</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={lang === 'fr' ? 'Nom du pipeline (ex. : Sync_ERP_Gold)' : 'Pipeline name (e.g. Sync_ERP_Gold)'}
                  className={inputCls}
                  required
                />
              </label>

              <label className="md:col-span-2 space-y-1">
                <span className="font-medium text-slate-500">Trigger</span>
                <select
                  value={triggerType}
                  onChange={(e) => setTriggerType(e.target.value as 'manual' | 'cron')}
                  className={inputCls}
                >
                  <option value="manual">Manual</option>
                  <option value="cron">Cron Schedule</option>
                </select>
              </label>

              <label className="md:col-span-2 space-y-1">
                <span className="font-medium text-slate-500">Cron / Retries</span>
                <div className="flex gap-1">
                  <input
                    value={scheduleCron}
                    onChange={(e) => setScheduleCron(e.target.value)}
                    disabled={triggerType !== 'cron'}
                    placeholder="0 */6 * * *"
                    className={`${inputCls} font-mono`}
                    title="Cron expression"
                  />
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(Number(e.target.value))}
                    className={`${inputCls} w-14`}
                    title="Max retries"
                  />
                </div>
              </label>

              <div className="md:col-span-3 flex items-center justify-end gap-2">
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
                >
                  {t('mod.etl.save')}
                </button>
                {selectedId && (
                  <button
                    type="button"
                    onClick={() => handleRun(selectedId)}
                    disabled={runningId === selectedId}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {t('mod.etl.execute')}
                  </button>
                )}
              </div>
            </div>

            {/* Multi-Task DAG Builder */}
            <div
              className={`p-3.5 rounded-lg border space-y-3 ${borderCls} ${
                darkMode ? 'bg-slate-950' : 'bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5 text-sky-500" />
                  DAG Tasks ({tasks.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setTasks((prev) => [
                      ...prev,
                      {
                        id: `task-${Date.now()}`,
                        name: `Task ${prev.length + 1}`,
                        sql: sourceSql,
                        dependsOn: prev.length > 0 ? [prev[prev.length - 1].id] : [],
                        retries: maxRetries,
                        timeoutSec: 30,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add DAG Task
                </button>
              </div>

              {tasks.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {tasks.map((task, idx) => (
                    <div
                      key={task.id}
                      className={`p-2.5 rounded border space-y-2 ${borderCls} ${
                        darkMode ? 'bg-slate-900' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          value={task.name}
                          onChange={(e) =>
                            setTasks((prev) =>
                              prev.map((item) =>
                                item.id === task.id ? { ...item, name: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder={lang === 'fr' ? 'Nom de la tâche...' : 'Task name...'}
                          className={`${inputCls} font-semibold`}
                        />
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                            task.status === 'SUCCESS'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : task.status === 'ERROR'
                                ? 'bg-rose-500/15 text-rose-500'
                                : 'bg-slate-500/15 text-slate-400'
                          }`}
                        >
                          {task.status || `Step ${idx + 1}`}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setTasks((prev) => prev.filter((item) => item.id !== task.id))
                          }
                          className="text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <textarea
                        value={task.sql}
                        onChange={(e) =>
                          setTasks((prev) =>
                            prev.map((item) =>
                              item.id === task.id ? { ...item, sql: e.target.value } : item,
                            ),
                          )
                        }
                        rows={2}
                        placeholder={lang === 'fr' ? 'Requête SQL de la tâche...' : 'Task SQL query...'}
                        className={`${inputCls} font-mono`}
                      />
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          Depends on:{' '}
                          {task.dependsOn.length > 0
                            ? task.dependsOn
                                .map((d) => tasks.find((t2) => t2.id === d)?.name || d)
                                .join(', ')
                            : 'Root'}
                        </span>
                        <span>
                          Retries: {task.retries} · Timeout: {task.timeoutSec}s
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3-Stage Visual Pipeline Flow */}
            <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-stretch">
              {/* Stage 1: Extract */}
              <div
                className={`md:col-span-3 p-3.5 rounded-lg border space-y-2.5 ${borderCls} ${
                  darkMode ? 'bg-slate-950' : 'bg-slate-50'
                }`}
              >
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
                  rows={5}
                  placeholder={lang === 'fr' ? 'Saisissez la requête SQL d’extraction source...' : 'Enter source extraction SQL query...'}
                  className={`${inputCls} font-mono`}
                  required
                />
              </div>

              <div className="hidden md:flex items-center justify-center text-slate-400">
                <ArrowRight className="w-5 h-5" />
              </div>

              {/* Stage 2: Transform */}
              <div
                className={`md:col-span-3 p-3.5 rounded-lg border space-y-2.5 ${borderCls} ${
                  darkMode ? 'bg-slate-950' : 'bg-slate-50'
                }`}
              >
                <div className="font-semibold">{t('mod.etl.stage2')}</div>
                <div className="space-y-1.5">
                  {transforms.map((st, idx) => (
                    <div
                      key={st.id}
                      className={`p-2 rounded border flex items-center justify-between gap-2 ${borderCls} ${
                        darkMode ? 'bg-slate-900' : 'bg-white'
                      }`}
                    >
                      <span className="truncate">
                        {idx + 1}. {st.label}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setTransforms((prev) => prev.filter((item) => item.id !== st.id))
                        }
                        className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const kind = e.target.value as EtlTransformStep['kind'];
                    e.target.value = '';
                    if (!kind) return;
                    const labels: Record<EtlTransformStep['kind'], string> = {
                      trim: 'Trim whitespace across fields',
                      deduplicate: 'Remove duplicate records',
                      drop_nulls: 'Drop rows with missing fields',
                      uppercase_col: 'Standardize uppercase text',
                      filter_not_empty: 'Filter empty values',
                      add_timestamp: 'Append PROCESSED_AT timestamp',
                    };
                    setTransforms((prev) => [
                      ...prev,
                      { id: `st-${Date.now()}`, kind, label: labels[kind] },
                    ]);
                  }}
                  className={inputCls}
                >
                  <option value="" disabled>
                    + Add transformation step...
                  </option>
                  <option value="trim">Trim Whitespace</option>
                  <option value="deduplicate">Deduplicate Rows</option>
                  <option value="drop_nulls">Drop Null Rows</option>
                  <option value="add_timestamp">Add Timestamp Column</option>
                </select>
              </div>

              <div className="hidden md:flex items-center justify-center text-slate-400">
                <ArrowRight className="w-5 h-5" />
              </div>

              {/* Stage 3: Load */}
              <div
                className={`md:col-span-3 p-3.5 rounded-lg border space-y-2.5 ${borderCls} ${
                  darkMode ? 'bg-slate-950' : 'bg-slate-50'
                }`}
              >
                <div className="font-semibold">{t('mod.etl.stage3')}</div>
                <select
                  value={destinationType}
                  onChange={(e) =>
                    setDestinationType(e.target.value as EtlPipeline['destinationType'])
                  }
                  className={inputCls}
                >
                  <option value="DELTA_LAKE">Delta Lake Table (ACID + Time Travel)</option>
                  <option value="APACHE_ICEBERG">Apache Iceberg Table (Open Table)</option>
                  <option value="SQL_TABLE">Relational SQL Table</option>
                  <option value="S3">Amazon S3 (Parquet Lakehouse)</option>
                  <option value="AZURE_STORAGE">Azure Blob / ADLS Gen2</option>
                  <option value="GOOGLE_STORAGE">Google Cloud Storage</option>
                  <option value="REST_API">REST API Endpoint</option>
                </select>
                {(destinationType === 'SQL_TABLE' ||
                  destinationType === 'DELTA_LAKE' ||
                  destinationType === 'APACHE_ICEBERG') && (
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
                  placeholder={
                    lang === 'fr'
                      ? 'Table cible ou URI cloud (ex. : schema.table)'
                      : 'Target table or cloud URI (e.g. schema.table)'
                  }
                  className={`${inputCls} font-mono`}
                  required
                />
              </div>
            </div>

            {/* Structured Run Logs & Schema Evolution Preview */}
            {(structuredLogs.length > 0 || schemaEvolution.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {structuredLogs.length > 0 && (
                  <div
                    className={`p-3 rounded-lg border space-y-2 ${borderCls} ${
                      darkMode ? 'bg-slate-950' : 'bg-slate-50'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <Terminal className="w-3.5 h-3.5 text-emerald-500" />
                      Structured Run Logs
                    </div>
                    <div className="max-h-40 overflow-y-auto cb-scrollbar space-y-1 font-mono text-[11px]">
                      {structuredLogs.map((log, i) => (
                        <div key={i} className="flex gap-2">
                          <span className="text-slate-400 shrink-0">
                            {new Date(log.timestamp).toLocaleTimeString()}
                          </span>
                          <span
                            className={`font-semibold shrink-0 ${
                              log.level === 'ERROR'
                                ? 'text-rose-500'
                                : log.level === 'WARN'
                                  ? 'text-amber-500'
                                  : 'text-sky-500'
                            }`}
                          >
                            [{log.level}]
                          </span>
                          <span className="break-all">{log.message}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {schemaEvolution.length > 0 && (
                  <div
                    className={`p-3 rounded-lg border space-y-2 ${borderCls} ${
                      darkMode ? 'bg-slate-950' : 'bg-slate-50'
                    }`}
                  >
                    <div className="font-semibold">Schema Evolution Preview</div>
                    <div className="max-h-40 overflow-y-auto cb-scrollbar space-y-1">
                      {schemaEvolution.map((col) => (
                        <div
                          key={col.column}
                          className="flex items-center justify-between font-mono text-[11px]"
                        >
                          <span>
                            {col.column}{' '}
                            <span className="text-slate-400">({col.typeName})</span>
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold ${
                              col.change === 'ADDED'
                                ? 'bg-emerald-500/15 text-emerald-500'
                                : col.change === 'MODIFIED'
                                  ? 'bg-amber-500/15 text-amber-500'
                                  : 'bg-slate-500/15 text-slate-400'
                            }`}
                          >
                            {col.change}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>
        </div>
      ) : (
        /* Lakehouse Delta Lake & Apache Iceberg Time Travel + Zero-Copy Clone */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div
            className={`p-3 rounded-lg border space-y-2 ${borderCls} ${
              darkMode ? 'bg-slate-900' : 'bg-white'
            }`}
          >
            <div className="font-semibold text-slate-500 px-1">
              Open Lakehouse Tables ({lhTables.length})
            </div>
            <div className="max-h-[540px] overflow-y-auto cb-scrollbar space-y-1.5">
              {lhTables.map((tbl) => {
                const active =
                  selectedLh?.connectionId === tbl.connectionId &&
                  selectedLh?.schema === tbl.schema &&
                  selectedLh?.tableName === tbl.tableName;
                return (
                  <button
                    key={`${tbl.connectionId}:${tbl.schema}.${tbl.tableName}`}
                    onClick={() => handleSelectLhTable(tbl)}
                    className={`w-full text-left p-2.5 rounded-lg border cursor-pointer space-y-1 ${
                      active
                        ? 'border-sky-600 bg-sky-500/10'
                        : `${borderCls} hover:bg-slate-500/5`
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold truncate">
                        {tbl.schema}.{tbl.tableName}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 font-mono text-[10px]">
                        {tbl.format}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex justify-between">
                      <span>{tbl.connectionName}</span>
                      <span>
                        v{tbl.version} · {tbl.rowCount} rows
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-2 space-y-5">
            {selectedLh && (
              <>
                {/* Zero-Copy Clone Card */}
                <form
                  onSubmit={handleZeroCopyClone}
                  className={`p-4 rounded-lg border space-y-3 ${borderCls} ${
                    darkMode ? 'bg-slate-900' : 'bg-white'
                  }`}
                >
                  <div className="font-semibold flex items-center gap-2">
                    <Copy className="w-4 h-4 text-sky-500" />
                    Zero-Copy Clone — {selectedLh.schema}.{selectedLh.tableName}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                    <label className="space-y-1">
                      <span className="text-slate-500">Target Table Name</span>
                      <input
                        value={cloneTargetName}
                        onChange={(e) => setCloneTargetName(e.target.value)}
                        placeholder={
                          lang === 'fr'
                            ? 'Nom du clone (ex. : table_clone)'
                            : 'Clone name (e.g. table_clone)'
                        }
                        className={`${inputCls} font-mono`}
                        required
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-500">AS OF VERSION</span>
                      <select
                        value={cloneVersion}
                        onChange={(e) => setCloneVersion(Number(e.target.value))}
                        className={inputCls}
                      >
                        {snapshots.map((s) => (
                          <option key={s.version} value={s.version}>
                            v{s.version} ({s.operation})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-500">Target Format</span>
                      <select
                        value={cloneFormat}
                        onChange={(e) => setCloneFormat(e.target.value as TableFormat)}
                        className={inputCls}
                      >
                        <option value="DELTA_LAKE">DELTA_LAKE</option>
                        <option value="APACHE_ICEBERG">APACHE_ICEBERG</option>
                        <option value="STANDARD">STANDARD</option>
                      </select>
                    </label>
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      CLONE Table
                    </button>
                  </div>
                </form>

                {/* Commit Log & Time Travel */}
                <div
                  className={`p-4 rounded-lg border space-y-3 ${borderCls} ${
                    darkMode ? 'bg-slate-900' : 'bg-white'
                  }`}
                >
                  <div className="font-semibold flex items-center gap-2">
                    <History className="w-4 h-4 text-cyan-500" />
                    Commit Log & Time Travel ({snapshots.length} snapshots)
                  </div>
                  <div className="space-y-2">
                    {snapshots.map((s) => (
                      <div
                        key={s.version}
                        className={`p-2.5 rounded border flex flex-wrap items-center justify-between gap-2 ${borderCls} ${
                          darkMode ? 'bg-slate-950' : 'bg-slate-50'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="font-mono font-semibold flex items-center gap-2">
                            <span className="text-sky-500">v{s.version}</span>
                            <span>{s.operation}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-500/15 text-slate-400">
                              {s.format}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2">
                            <Clock className="w-3 h-3" />
                            <span>{new Date(s.timestamp).toLocaleString()}</span>
                            <span>· {s.rowCount} rows</span>
                            <span>· {s.summary}</span>
                          </div>
                        </div>
                        <button
                          onClick={() => handleTimeTravel(s.version)}
                          className="px-3 py-1 rounded border border-sky-600/40 text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 font-medium cursor-pointer"
                        >
                          Time Travel (AS OF v{s.version})
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {timeTravelView && (
                  <div
                    className={`p-4 rounded-lg border space-y-3 ${borderCls} ${
                      darkMode ? 'bg-slate-900' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        Snapshot Preview: AS OF VERSION {timeTravelView.version} (
                        {timeTravelView.rows.length} rows)
                      </span>
                      <span className="text-[11px] text-slate-500">{timeTravelView.summary}</span>
                    </div>
                    <div className="overflow-x-auto cb-scrollbar">
                      <table className={`w-full text-left border-collapse border ${borderCls}`}>
                        <thead>
                          <tr className={`border-b ${borderCls}`}>
                            {timeTravelView.columns.map((c) => (
                              <th key={c.name} className="py-1.5 px-2.5 font-mono">
                                {c.name}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {timeTravelView.rows.slice(0, 15).map((r, idx) => (
                            <tr key={idx} className={`border-b ${borderCls}`}>
                              {timeTravelView.columns.map((c) => (
                                <td key={c.name} className="py-1.5 px-2.5 font-mono">
                                  {String(r[c.name] ?? 'NULL')}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
