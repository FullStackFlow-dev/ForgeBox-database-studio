import React, { useCallback, useEffect, useState } from 'react';
import {
  Code2,
  Columns3,
  Copy,
  KeyRound,
  RefreshCw,
  Table2,
} from 'lucide-react';
import type { SQLResultSet, TableDetailsResponse } from '../../shared/types';
import { api } from '../../services/api/client';
import { DataGridViewer } from './DataGridViewer';
import { useI18n } from '../../shared/i18n';

interface TableViewerTabProps {
  connectionId: string;
  schema: string;
  tableName: string;
  darkMode: boolean;
  onOpenSql?: (sql: string, connectionId: string) => void;
}

export const TableViewerTab: React.FC<TableViewerTabProps> = ({
  connectionId,
  schema,
  tableName,
  darkMode,
  onOpenSql,
}) => {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<'data' | 'columns' | 'ddl'>('data');
  const [details, setDetails] = useState<TableDetailsResponse | null>(null);
  const [resultSet, setResultSet] = useState<SQLResultSet | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [det, exec] = await Promise.all([
        api.getTableDetails(connectionId, schema, tableName),
        api.executeSql(connectionId, `SELECT * FROM "${schema}"."${tableName}";`, 500),
      ]);
      setDetails(det);
      setResultSet(exec.results[0]?.resultSet ?? null);
    } finally {
      setLoading(false);
    }
  }, [connectionId, schema, tableName]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function copyDdl() {
    if (!details?.ddl) return;
    navigator.clipboard.writeText(details.ddl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const borderCls = darkMode ? 'border-slate-700' : 'border-slate-200';

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Sub-navigation bar */}
      <div
        className={`flex items-center justify-between px-3 py-1.5 border-b text-xs ${borderCls} ${
          darkMode ? 'bg-slate-900' : 'bg-slate-50'
        }`}
      >
        <div className="flex items-center gap-1">
          <button
            onClick={() => setSubTab('data')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium cursor-pointer ${
              subTab === 'data'
                ? 'bg-sky-600 text-white'
                : 'text-slate-500 hover:bg-slate-500/10'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            {t('table.data')}
          </button>
          <button
            onClick={() => setSubTab('columns')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium cursor-pointer ${
              subTab === 'columns'
                ? 'bg-sky-600 text-white'
                : 'text-slate-500 hover:bg-slate-500/10'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" />
            {t('table.properties')}
          </button>
          <button
            onClick={() => setSubTab('ddl')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium cursor-pointer ${
              subTab === 'ddl'
                ? 'bg-sky-600 text-white'
                : 'text-slate-500 hover:bg-slate-500/10'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            {t('table.ddl')}
          </button>
        </div>

        <div className="flex items-center gap-2">
          {onOpenSql && (
            <button
              onClick={() =>
                onOpenSql(`SELECT * FROM "${schema}"."${tableName}";`, connectionId)
              }
              className={`px-2.5 py-1 rounded border text-xs cursor-pointer ${
                darkMode
                  ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                  : 'border-slate-300 hover:bg-white text-slate-700'
              }`}
            >
              {t('table.open_sql')}
            </button>
          )}
          <button
            onClick={loadData}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs cursor-pointer ${
              darkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 hover:bg-white text-slate-700'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('table.refresh')}
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-auto cb-scrollbar">
        {loading && !resultSet ? (
          <div className="p-8 text-center text-xs text-slate-400">{t('table.loading')}</div>
        ) : subTab === 'data' && resultSet ? (
          <DataGridViewer
            connectionId={connectionId}
            resultSet={resultSet}
            darkMode={darkMode}
            onRefreshData={loadData}
          />
        ) : subTab === 'columns' && details ? (
          <div className="p-4">
            <table className={`w-full border text-xs ${borderCls}`}>
              <thead className={darkMode ? 'bg-slate-800' : 'bg-slate-100'}>
                <tr>
                  <th className={`px-3 py-2 text-left border-b ${borderCls}`}>{t('table.col_name')}</th>
                  <th className={`px-3 py-2 text-left border-b ${borderCls}`}>{t('table.col_type')}</th>
                  <th className={`px-3 py-2 text-left border-b ${borderCls}`}>{t('table.col_notnull')}</th>
                  <th className={`px-3 py-2 text-left border-b ${borderCls}`}>{t('table.col_pk')}</th>
                  <th className={`px-3 py-2 text-left border-b ${borderCls}`}>{t('table.col_auto')}</th>
                </tr>
              </thead>
              <tbody>
                {details.columns.map((col) => (
                  <tr key={col.name} className={`border-b ${borderCls}`}>
                    <td className="px-3 py-2 font-mono font-medium flex items-center gap-1.5">
                      {col.primaryKey && <KeyRound className="w-3.5 h-3.5 text-amber-500" />}
                      {col.name}
                    </td>
                    <td className="px-3 py-2 font-mono text-sky-600 dark:text-sky-400">
                      {col.typeName}
                    </td>
                    <td className="px-3 py-2">{col.required ? t('table.yes') : t('table.no')}</td>
                    <td className="px-3 py-2">{col.primaryKey ? 'PRI' : '—'}</td>
                    <td className="px-3 py-2">{col.autoGenerated ? t('table.yes') : t('table.no')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : subTab === 'ddl' && details ? (
          <div className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">
                {t('table.ddl_for')} {details.schema}.{details.tableName}
              </span>
              <button
                onClick={copyDdl}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs cursor-pointer ${
                  darkMode
                    ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                    : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                }`}
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? t('table.copied') : t('table.copy_ddl')}
              </button>
            </div>
            <pre
              className={`p-4 rounded-lg border font-mono text-xs leading-6 overflow-auto ${
                darkMode
                  ? 'bg-slate-950 border-slate-700 text-sky-300'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              {details.ddl}
            </pre>
          </div>
        ) : null}
      </div>
    </div>
  );
};
