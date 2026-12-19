import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileUp, Upload } from 'lucide-react';
import type { ColumnDefinition, ConnectionConfig } from '../../shared/types';
import { api, type NavigatorSchema } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface DataImportExportViewProps {
  mode: 'import' | 'export';
  connections: ConnectionConfig[];
  darkMode: boolean;
  onImported: () => Promise<void>;
}

const SAMPLE_IMPORT: Record<'csv' | 'json' | 'xml' | 'excel', string> = {
  csv: `ID,CLIENT,COUNTRY,AMOUNT\n1,Dakar Telecom,Senegal,12500.50\n2,Abidjan FinTech,Ivory Coast,8900.00\n3,Douala Port,Cameroon,15400.75`,
  excel: `ID\tCLIENT\tCOUNTRY\tAMOUNT\n1\tDakar Telecom\tSenegal\t12500.50\n2\tAbidjan FinTech\tIvory Coast\t8900.00`,
  json: JSON.stringify(
    [
      { ID: 1, CLIENT: 'Dakar Telecom', COUNTRY: 'Senegal', AMOUNT: 12500.5 },
      { ID: 2, CLIENT: 'Abidjan FinTech', COUNTRY: 'Ivory Coast', AMOUNT: 8900.0 },
    ],
    null,
    2,
  ),
  xml: `<dataset>\n  <row>\n    <ID>1</ID>\n    <CLIENT>Dakar Telecom</CLIENT>\n    <COUNTRY>Senegal</COUNTRY>\n    <AMOUNT>12500.50</AMOUNT>\n  </row>\n  <row>\n    <ID>2</ID>\n    <CLIENT>Abidjan FinTech</CLIENT>\n    <COUNTRY>Ivory Coast</COUNTRY>\n    <AMOUNT>8900.00</AMOUNT>\n  </row>\n</dataset>`,
};

export const DataImportExportView: React.FC<DataImportExportViewProps> = ({
  mode,
  connections,
  darkMode,
  onImported,
}) => {
  const { t, lang } = useI18n();
  const [activeTab, setActiveTab] = useState<'import' | 'export'>(mode);
  useEffect(() => setActiveTab(mode), [mode]);

  // Import state
  const [format, setFormat] = useState<'csv' | 'excel' | 'json' | 'xml'>('csv');
  const [rawText, setRawText] = useState('');
  const [connectionId, setConnectionId] = useState(connections[0]?.id || '');
  const [targetTableName, setTargetTableName] = useState('');
  const [inferredColumns, setInferredColumns] = useState<ColumnDefinition[]>([]);
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
  const [importStatus, setImportStatus] = useState<{ ok: boolean; text: string } | null>(null);

  // Export state
  const [exportConnId, setExportConnId] = useState(connections[0]?.id || '');
  const [exportSchemas, setExportSchemas] = useState<NavigatorSchema[]>([]);
  const [exportTable, setExportTable] = useState('');
  const [exportFormat, setExportFormat] = useState<'csv' | 'excel' | 'json' | 'xml' | 'parquet' | 'pdf'>('csv');
  const [exportNote, setExportNote] = useState<string | null>(null);

  useEffect(() => {
    if (!exportConnId) return;
    api
      .getConnectionObjects(exportConnId)
      .then((res) => {
        setExportSchemas(res.schemas);
        const first = res.schemas[0]?.tables[0];
        if (first) setExportTable(`${first.schema}.${first.name}`);
      })
      .catch(() => setExportSchemas([]));
  }, [exportConnId]);

  async function handlePreview() {
    setImportStatus(null);
    try {
      const res = await api.previewImport(format, rawText);
      setInferredColumns(res.inferredColumns);
      setPreviewRows(res.previewRows);
      setImportStatus({
        ok: true,
        text: `Detected ${res.inferredColumns.length} column(s) and ${res.totalRows} row(s).`,
      });
    } catch (err) {
      setImportStatus({ ok: false, text: err instanceof Error ? err.message : 'Preview failed' });
    }
  }

  async function handleCommitImport() {
    setImportStatus(null);
    try {
      const res = await api.commitImport({
        connectionId,
        tableName: targetTableName,
        format,
        rawText,
      });
      await onImported();
      setImportStatus({
        ok: true,
        text: `Imported ${res.rowCount} row(s) into ${res.schema}.${res.tableName}.`,
      });
    } catch (err) {
      setImportStatus({ ok: false, text: err instanceof Error ? err.message : 'Import failed' });
    }
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(String(reader.result || ''));
    };
    reader.readAsText(file);
  }

  async function handleExportDataset() {
    if (!exportTable) return;
    const exec = await api.executeSql(exportConnId, `SELECT * FROM ${exportTable};`, 5000);
    const rs = exec.results[0]?.resultSet;
    if (!rs) return;

    const download = (content: string, mime: string, ext: string) => {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${exportTable.replace('.', '_')}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    };

    if (exportFormat === 'pdf') {
      window.print();
      setExportNote(`Prepared print/PDF export for ${exportTable} (${rs.rows.length} rows).`);
      return;
    }

    if (exportFormat === 'csv') {
      const header = rs.columns.map((c) => `"${c.name}"`).join(',');
      const body = rs.rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      download(`${header}\n${body}`, 'text/csv;charset=utf-8;', 'csv');
    } else if (exportFormat === 'excel') {
      const header = rs.columns.map((c) => c.name).join('\t');
      const body = rs.rows.map((r) => r.map((v) => String(v ?? '')).join('\t')).join('\n');
      download(`${header}\n${body}`, 'application/vnd.ms-excel;charset=utf-8;', 'xls');
    } else if (exportFormat === 'json') {
      const objs = rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, idx) => [c.name, r[idx]])));
      download(JSON.stringify(objs, null, 2), 'application/json', 'json');
    } else if (exportFormat === 'xml') {
      const rowsXml = rs.rows
        .map(
          (r) =>
            `  <row>\n${rs.columns.map((c, i) => `    <${c.name}>${String(r[i] ?? '')}</${c.name}>`).join('\n')}\n  </row>`,
        )
        .join('\n');
      download(`<?xml version="1.0" encoding="UTF-8"?>\n<dataset>\n${rowsXml}\n</dataset>`, 'application/xml', 'xml');
    } else if (exportFormat === 'parquet') {
      const manifest = {
        format: 'parquet-columnar-v1',
        table: exportTable,
        columns: rs.columns.map((c, idx) => ({
          name: c.name,
          type: c.typeName,
          values: rs.rows.map((r) => r[idx]),
        })),
      };
      download(JSON.stringify(manifest, null, 2), 'application/octet-stream', 'parquet.json');
    }
    setExportNote(`Exported ${rs.rows.length} row(s) from ${exportTable} as ${exportFormat.toUpperCase()}.`);
  }

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const inputCls = `px-2.5 py-1.5 rounded border text-xs outline-none ${
    darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-300'
  }`;

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">
            {activeTab === 'import' ? t('mod.import.title') : t('mod.export.title')}
          </h1>
          <p className="text-xs text-slate-500">
            {t('mod.ie.subtitle')}
          </p>
        </div>
        <div className={`flex items-center gap-1 p-1 rounded-lg border ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-slate-100'}`}>
          <button
            onClick={() => setActiveTab('import')}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              activeTab === 'import'
                ? darkMode
                  ? 'bg-slate-800 text-sky-400'
                  : 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-500'
            }`}
          >
            {t('mod.import.title')}
          </button>
          <button
            onClick={() => setActiveTab('export')}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              activeTab === 'export'
                ? darkMode
                  ? 'bg-slate-800 text-sky-400'
                  : 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-500'
            }`}
          >
            {t('mod.export.title')}
          </button>
        </div>
      </div>

      {activeTab === 'import' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className={`p-4 rounded-lg border space-y-3 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={format}
                  onChange={(e) => {
                    const fmt = e.target.value as typeof format;
                    setFormat(fmt);
                  }}
                  className={inputCls}
                >
                  <option value="csv">CSV</option>
                  <option value="excel">Excel / TSV</option>
                  <option value="json">JSON</option>
                  <option value="xml">XML</option>
                </select>
                <label className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border cursor-pointer ${borderCls} hover:bg-slate-500/10`}>
                  <Upload className="w-3.5 h-3.5" />
                  {t('mod.ie.load_file')}
                  <input type="file" accept=".csv,.tsv,.txt,.json,.xml" onChange={handleFileUpload} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setRawText(SAMPLE_IMPORT[format]);
                    if (!targetTableName.trim()) setTargetTableName('imported_partners');
                  }}
                  className={`px-2.5 py-1.5 rounded border text-[11px] font-medium cursor-pointer ${borderCls} hover:bg-slate-500/10 text-sky-600 dark:text-sky-400`}
                >
                  {lang === 'fr' ? 'Insérer un exemple' : 'Insert example'}
                </button>
              </div>
              <button
                type="button"
                onClick={handlePreview}
                disabled={!rawText.trim()}
                className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-medium cursor-pointer"
              >
                {t('mod.ie.detect')}
              </button>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] text-slate-500 block">
                {lang === 'fr'
                  ? `Collez vos données brutes au format ${format.toUpperCase()} ou importez un fichier local.`
                  : `Paste raw ${format.toUpperCase()} data or upload a local file.`}
              </span>
              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                rows={10}
                placeholder={
                  format === 'json'
                    ? '[{"id": 1, "colonne": "valeur"}]'
                    : format === 'xml'
                      ? '<dataset><row><colonne>valeur</colonne></row></dataset>'
                      : 'id,nom,statut\n1,exemple,actif'
                }
                className={`w-full font-mono text-[11px] ${inputCls}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="space-y-1">
                <span className="font-medium text-slate-500">{t('mod.ie.target_conn')}</span>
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
              <label className="space-y-1">
                <span className="font-medium text-slate-500">{t('mod.ie.target_table')}</span>
                <input
                  value={targetTableName}
                  onChange={(e) => setTargetTableName(e.target.value)}
                  placeholder={
                    lang === 'fr'
                      ? 'Nom de la table cible en snake_case (ex. : raw_aid_worker_incidents)'
                      : 'Target table name in snake_case (e.g. raw_aid_worker_incidents)'
                  }
                  className={`w-full ${inputCls}`}
                />
              </label>
            </div>

            <button
              type="button"
              onClick={handleCommitImport}
              disabled={!rawText.trim() || !targetTableName.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
              {t('mod.ie.import_btn')}
            </button>

            {importStatus && (
              <div
                className={`p-2.5 rounded border ${
                  importStatus.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                {importStatus.text}
              </div>
            )}
          </div>

          <div className={`p-4 rounded-lg border space-y-3 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
            <div className="font-semibold">{t('mod.ie.schema_preview')}</div>
            {inferredColumns.length === 0 ? (
              <div className="text-slate-400 py-10 text-center">
                {t('mod.ie.detect')}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {inferredColumns.map((col) => (
                    <div
                      key={col.name}
                      className={`px-2.5 py-1.5 rounded border flex items-center justify-between ${borderCls}`}
                    >
                      <span className="font-mono font-semibold">{col.name}</span>
                      <span className="text-[11px] text-sky-600 dark:text-sky-400 font-mono">
                        {col.typeName}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="overflow-auto max-h-64 cb-scrollbar">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className={`border-b ${borderCls}`}>
                        {inferredColumns.map((c) => (
                          <th key={c.name} className="py-1.5 px-2 font-mono text-[11px]">
                            {c.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((r, i) => (
                        <tr key={i} className={`border-b ${borderCls}`}>
                          {inferredColumns.map((c) => (
                            <td key={c.name} className="py-1.5 px-2 font-mono text-[11px]">
                              {String(r[c.name] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className={`max-w-2xl p-5 rounded-lg border space-y-4 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('mod.ie.source_conn')}</span>
              <select
                value={exportConnId}
                onChange={(e) => setExportConnId(e.target.value)}
                className={`w-full ${inputCls}`}
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('mod.ie.dataset')}</span>
              <select
                value={exportTable}
                onChange={(e) => setExportTable(e.target.value)}
                className={`w-full ${inputCls}`}
              >
                {exportSchemas.flatMap((s) =>
                  s.tables.map((tbl) => (
                    <option key={`${s.name}.${tbl.name}`} value={`${s.name}.${tbl.name}`}>
                      {s.name}.{tbl.name} ({tbl.rowCount})
                    </option>
                  )),
                )}
              </select>
            </label>
          </div>

          <div className="space-y-2">
            <span className="font-medium text-slate-500 block">{t('mod.ie.format')}</span>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {(['csv', 'excel', 'json', 'xml', 'parquet', 'pdf'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setExportFormat(fmt)}
                  className={`py-2 px-3 rounded-lg border font-semibold uppercase cursor-pointer ${
                    exportFormat === fmt
                      ? 'border-sky-600 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                      : `${borderCls} text-slate-500`
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportDataset}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {t('mod.ie.download')} {exportFormat.toUpperCase()}
          </button>

          {exportNote && (
            <div className="p-2.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{exportNote}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
