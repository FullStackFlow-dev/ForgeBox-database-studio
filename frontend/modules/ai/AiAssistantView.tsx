import React, { useState } from 'react';
import { AlertCircle, ArrowUpRight, Sparkles } from 'lucide-react';
import type { ConnectionConfig } from '../../shared/types';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface AiAssistantViewProps {
  connections: ConnectionConfig[];
  darkMode: boolean;
  onOpenSql: (connectionId: string, sql: string, title?: string) => void;
}

type TaskId = 'generate_sql' | 'optimize_sql' | 'explain_sql' | 'document_sql' | 'generate_ddl';

const TASKS: Array<{ id: TaskId; label: string; placeholder: string }> = [
  {
    id: 'generate_sql',
    label: 'Generate SQL',
    placeholder: 'e.g. Top 5 customers by total invoice revenue in Senegal and Ivory Coast',
  },
  {
    id: 'optimize_sql',
    label: 'Optimize SQL',
    placeholder: 'Paste a slow SQL query to analyze indexes, joins, and predicates...',
  },
  {
    id: 'explain_sql',
    label: 'Explain SQL',
    placeholder: 'Paste any complex SQL query or stored procedure to get a step-by-step explanation...',
  },
  {
    id: 'document_sql',
    label: 'Document SQL',
    placeholder: 'Paste SQL script to generate technical documentation and column lineage notes...',
  },
  {
    id: 'generate_ddl',
    label: 'Generate DDL',
    placeholder: 'e.g. Design a normalized mobile money transactions schema with ledger entries and indexes',
  },
];

export const AiAssistantView: React.FC<AiAssistantViewProps> = ({
  connections,
  darkMode,
  onOpenSql,
}) => {
  const { t } = useI18n();
  const [task, setTask] = useState<TaskId>('generate_sql');
  const [connectionId, setConnectionId] = useState(connections[0]?.id || '');
  const [dialect, setDialect] = useState('PostgreSQL');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState('');
  const [modelUsed, setModelUsed] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.runAiAssist({
        task,
        prompt,
        dialect,
        connectionId: connectionId || undefined,
      });
      setOutput(res.text);
      setModelUsed(res.model);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI request failed');
    } finally {
      setLoading(false);
    }
  }

  function extractSqlBlock(text: string): string {
    const match = text.match(/```(?:sql)?\s*([\s\S]*?)```/i);
    return match ? match[1].trim() : text.trim();
  }

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const inputCls = `px-2.5 py-1.5 rounded border text-xs outline-none ${
    darkMode ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-slate-300'
  }`;
  const currentTask = TASKS.find((t) => t.id === task)!;

  return (
    <div className="h-full overflow-y-auto cb-scrollbar p-6 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t('mod.ai.title')}</h1>
          <p className="text-xs text-slate-500">
            {t('mod.ai.subtitle')}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleRun}
          className={`p-4 rounded-lg border space-y-4 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}
        >
          <div className="flex flex-wrap gap-1.5">
            {TASKS.map((tsk) => (
              <button
                key={tsk.id}
                type="button"
                onClick={() => setTask(tsk.id)}
                className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                  task === tsk.id
                    ? 'border-sky-600 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                    : `${borderCls} text-slate-500`
                }`}
              >
                {tsk.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('mod.ai.ctx_conn')}</span>
              <select
                value={connectionId}
                onChange={(e) => setConnectionId(e.target.value)}
                className={`w-full ${inputCls}`}
              >
                <option value="">None (Generic)</option>
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-500">{t('mod.ai.dialect')}</span>
              <select
                value={dialect}
                onChange={(e) => setDialect(e.target.value)}
                className={`w-full ${inputCls}`}
              >
                <option value="PostgreSQL">PostgreSQL</option>
                <option value="Oracle SQL">Oracle SQL</option>
                <option value="SQL Server (T-SQL)">SQL Server (T-SQL)</option>
                <option value="MySQL">MySQL</option>
                <option value="Snowflake">Snowflake</option>
                <option value="BigQuery">BigQuery</option>
              </select>
            </label>
          </div>

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={8}
            placeholder={currentTask.placeholder}
            className={`w-full font-mono text-xs ${inputCls}`}
            required
          />

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {loading ? t('mod.ai.analyzing') : `${t('mod.ai.run')} — ${currentTask.label}`}
          </button>

          {error && (
            <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </form>

        <div className={`p-4 rounded-lg border flex flex-col gap-3 ${borderCls} ${darkMode ? 'bg-slate-900' : 'bg-white'}`}>
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              {t('mod.ai.output')} {modelUsed ? `· ${modelUsed}` : ''}
            </span>
            {output && (
              <button
                onClick={() => onOpenSql(connectionId || connections[0]?.id || '', extractSqlBlock(output), 'ai_generated.sql')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white font-medium cursor-pointer"
              >
                {t('mod.ai.open_sql')}
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {output ? (
            <pre
              className={`flex-1 p-3.5 rounded-lg border font-mono text-xs whitespace-pre-wrap overflow-auto cb-scrollbar ${borderCls} ${
                darkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-800'
              }`}
            >
              {output}
            </pre>
          ) : (
            <div className="flex-1 flex items-center justify-center text-slate-400 py-12 text-center">
              {t('mod.ai.empty')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
