import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import type { ColumnDefinition, ConnectionConfig, EtlTransformStep } from '../../shared/types';
import { api, type NavigatorSchema } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface DataPreparationViewProps {
  connections: ConnectionConfig[];
  darkMode: boolean;
  onDatasetCommitted: () => Promise<void>;
}

export const DataPreparationView: React.FC<DataPreparationViewProps> = ({
  connections,
  darkMode,
  onDatasetCommitted,
}) => {
  const { t, lang } = useI18n();
  const [connectionId, setConnectionId] = useState(connections[0]?.id || '');
  const [schemas, setSchemas] = useState<NavigatorSchema[]>([]);
  const [selectedTable, setSelectedTable] = useState('');
  const [transforms, setTransforms] = useState<EtlTransformStep[]>([]);
  const [newStepKind, setNewStepKind] = useState<EtlTransformStep['kind']>('drop_nulls');
  const [newStepCol, setNewStepCol] = useState('');
  const [targetTableName, setTargetTableName] = useState('');

  const [previewCols, setPreviewCols] = useState<ColumnDefinition[]>([]);
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
  const [qualityBefore, setQualityBefore] = useState(100);
  const [qualityAfter, setQualityAfter] = useState(100);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!connectionId) return;
    api
      .getConnectionObjects(connectionId)
      .then((res) => {
        setSchemas(res.schemas);
        const first = res.schemas[0]?.tables[0];
        if (first) {
          setNewStepCol(first.columns[0]?.name || '');
        }
      })
      .catch(() => setSchemas([]));
  }, [connectionId]);

  const allTables = schemas.flatMap((s) => s.tables);
  const currentTbl = allTables.find((t) => `${t.schema}.${t.name}` === selectedTable);

  async function runPreview() {
    if (!currentTbl) return;
    const res = await api.previewPrep({
      connectionId,
      schema: currentTbl.schema,
      tableName: currentTbl.name,
      transforms,
    });
    setPreviewCols(res.columns);
    setPreviewRows(res.rows);
    setQualityBefore(res.qualityBefore);
    setQualityAfter(res.qualityAfter);
  }

  useEffect(() => {
    if (currentTbl) {
      runPreview().catch(() => {});
    }
  }, [selectedTable, transforms]);

  function addTransform() {
    const labels: Record<EtlTransformStep['kind'], string> = {
      trim: 'Trim text whitespace',
      deduplicate: 'Deduplicate rows',
      drop_nulls: 'Drop rows with missing values',
      uppercase_col: `Normalize ${newStepCol} to UPPERCASE`,
      filter_not_empty: `Require non-empty ${newStepCol}`,
      add_timestamp: 'Add PROCESSED_AT timestamp column',
    };
    setTransforms((prev) => [
      ...prev,
      {
        id: `prep-${Date.now()}`,
        kind: newStepKind,
        column: newStepCol || undefined,
        label: labels[newStepKind],
      },
    ]);
  }

  async function handleCommit() {
    if (!currentTbl || !targetTableName.trim()) return;
    const res = await api.commitPrep({
      connectionId,
      schema: currentTbl.schema,
      tableName: currentTbl.name,
      targetTableName: targetTableName.trim(),
      transforms,
    });
    await onDatasetCommitted();
    setStatusMsg(
      `Materialized ${currentTbl.schema}.${res.tableName} (Quality ${res.qualityBefore}% → ${res.qualityAfter}%)`,
    );
  }

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const inputCls = `px-2.5 py-1.5 rounded border text-xs outline-none ${
    darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-300'
  }`;

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('mod.prep.title')}</h1>
          <p className="text-xs text-slate-500">
            {t('mod.prep.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-3 tabular-nums">
          <div className={`px-3 py-1.5 rounded-lg border ${borderCls}`}>
            {t('mod.prep.before')} <span className="font-bold">{qualityBefore}%</span>
          </div>
          <div className="px-3 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
            {t('mod.prep.after')} <span className="font-bold">{qualityAfter}%</span>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recipe Builder */}
        <div className={`p-4 rounded-lg border space-y-4 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
          <div className="space-y-2">
            <label className="block space-y-1">
              <span className="font-medium text-slate-500">{t('mod.prep.connection')}</span>
              <select
                value={connectionId}
                onChange={(e) => setConnectionId(e.target.value)}
                className={`w-full ${inputCls}`}
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-slate-500">{t('mod.prep.source')}</span>
              <select
                value={selectedTable}
                onChange={(e) => {
                  setSelectedTable(e.target.value);
                  const found = allTables.find((t) => `${t.schema}.${t.name}` === e.target.value);
                  if (found) setNewStepCol(found.columns[0]?.name || '');
                }}
                className={`w-full ${inputCls}`}
              >
                <option value="">
                  {lang === 'fr' ? '-- Sélectionner une table source --' : '-- Select a source table --'}
                </option>
                {allTables.map((tbl) => (
                  <option key={`${tbl.schema}.${tbl.name}`} value={`${tbl.schema}.${tbl.name}`}>
                    {tbl.schema}.{tbl.name} ({tbl.rowCount})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className={`pt-3 border-t space-y-2 ${borderCls}`}>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-500 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                {t('mod.prep.steps')} ({transforms.length})
              </span>
              {transforms.length === 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setTransforms([
                      { id: `prep-${Date.now()}-1`, kind: 'trim', label: 'Trim leading/trailing whitespace' },
                      { id: `prep-${Date.now()}-2`, kind: 'deduplicate', label: 'Remove duplicate rows' },
                    ])
                  }
                  className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  {lang === 'fr' ? 'Insérer un exemple' : 'Insert example'}
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              {transforms.map((step, i) => (
                <div
                  key={step.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border ${borderCls} ${
                    darkMode ? 'bg-slate-950' : 'bg-slate-50'
                  }`}
                >
                  <span className="truncate">
                    {i + 1}. {step.label}
                  </span>
                  <button
                    onClick={() => setTransforms((prev) => prev.filter((s) => s.id !== step.id))}
                    className="text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 space-y-2">
              <select
                value={newStepKind}
                onChange={(e) => setNewStepKind(e.target.value as EtlTransformStep['kind'])}
                className={`w-full ${inputCls}`}
              >
                <option value="trim">Trim Whitespace</option>
                <option value="drop_nulls">Drop Missing Values (Nulls)</option>
                <option value="deduplicate">Remove Duplicates</option>
                <option value="uppercase_col">Format Column UPPERCASE</option>
                <option value="filter_not_empty">Validate Non-Empty Column</option>
                <option value="add_timestamp">Append Audit Timestamp</option>
              </select>
              {(newStepKind === 'uppercase_col' || newStepKind === 'filter_not_empty') && (
                <select
                  value={newStepCol}
                  onChange={(e) => setNewStepCol(e.target.value)}
                  className={`w-full ${inputCls}`}
                >
                  {(currentTbl?.columns ?? []).map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={addTransform}
                className={`w-full inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded border font-medium cursor-pointer ${borderCls} hover:bg-slate-500/10`}
              >
                <Plus className="w-3.5 h-3.5" /> {t('mod.prep.add_step')}
              </button>
            </div>
          </div>

          <div className={`pt-3 border-t space-y-2 ${borderCls}`}>
            <label className="block space-y-1">
              <span className="font-medium text-slate-500">{t('mod.prep.output')}</span>
              <input
                value={targetTableName}
                onChange={(e) => setTargetTableName(e.target.value)}
                placeholder={
                  lang === 'fr'
                    ? 'Nom de la table cible en snake_case (ex. : dataset_cleaned)'
                    : 'Target table name in snake_case (e.g. dataset_cleaned)'
                }
                className={`w-full ${inputCls}`}
              />
            </label>
            <button
              type="button"
              onClick={handleCommit}
              disabled={!currentTbl || !targetTableName.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {t('mod.prep.save')}
            </button>
          </div>
        </div>

        {/* Live Transformed Preview */}
        <div className={`lg:col-span-2 rounded-lg border overflow-hidden flex flex-col ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
          <div className={`px-4 py-2.5 border-b flex items-center justify-between ${borderCls}`}>
            <span className="font-semibold">{t('mod.prep.preview')} ({previewRows.length})</span>
          </div>
          <div className="flex-1 overflow-auto cb-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={`border-b ${borderCls} ${darkMode ? 'bg-slate-950/60 text-slate-400' : 'bg-slate-50 text-slate-500'}`}>
                  {previewCols.map((c) => (
                    <th key={c.name} className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                      {c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, idx) => (
                  <tr key={idx} className={`border-b ${borderCls}`}>
                    {previewCols.map((c) => (
                      <td key={c.name} className="py-1.5 px-3 font-mono text-[11px] whitespace-nowrap">
                        {row[c.name] === null || row[c.name] === undefined ? (
                          <span className="italic text-slate-400">NULL</span>
                        ) : (
                          String(row[c.name])
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
