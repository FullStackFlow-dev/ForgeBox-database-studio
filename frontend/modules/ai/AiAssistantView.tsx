import React, { useState } from 'react';
import { AlertCircle, ArrowUpRight, Sparkles } from 'lucide-react';
import type { AiTaskKind, ConnectionConfig } from '../../shared/types';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface AiAssistantViewProps {
  connections: ConnectionConfig[];
  darkMode: boolean;
  onOpenSql: (connectionId: string, sql: string, title?: string) => void;
}

const TASKS: Array<{
  id: AiTaskKind;
  label: string;
  labelFr: string;
  placeholder: string;
  placeholderFr: string;
  example: string;
  exampleFr: string;
}> = [
  {
    id: 'generate_sql',
    label: 'Generate SQL',
    labelFr: 'Générer SQL',
    placeholder: 'Describe the query you want to generate...',
    placeholderFr: 'Décrivez la requête SQL à générer...',
    example: 'Top 5 customers by total invoice revenue in Senegal and Ivory Coast',
    exampleFr: 'Top 5 des clients par chiffre d’affaires facturé au Sénégal et en Côte d’Ivoire',
  },
  {
    id: 'optimize_sql',
    label: 'Optimize SQL',
    labelFr: 'Optimiser SQL',
    placeholder: 'Paste a slow SQL query to analyze indexes, joins, and predicates...',
    placeholderFr: 'Collez une requête SQL lente pour analyser index, jointures et prédicats...',
    example: 'SELECT * FROM ORDERS o JOIN CUSTOMERS c ON o.CUSTOMER_ID = c.ID WHERE LOWER(c.EMAIL) LIKE \'%@domain.com\';',
    exampleFr: 'SELECT * FROM ORDERS o JOIN CUSTOMERS c ON o.CUSTOMER_ID = c.ID WHERE LOWER(c.EMAIL) LIKE \'%@domain.com\';',
  },
  {
    id: 'analyze_explain_plan',
    label: 'Explain Plan Advisor',
    labelFr: 'Analyse Plan EXPLAIN',
    placeholder: 'Paste SQL or an EXPLAIN output to receive indexing recommendations...',
    placeholderFr: 'Collez une requête ou un plan EXPLAIN pour obtenir des recommandations d’indexation...',
    example: 'EXPLAIN ANALYZE SELECT region, SUM(amount) FROM ledger_entries GROUP BY region;',
    exampleFr: 'EXPLAIN ANALYZE SELECT region, SUM(amount) FROM ledger_entries GROUP BY region;',
  },
  {
    id: 'detect_antipatterns',
    label: 'Anti-Patterns Audit',
    labelFr: 'Audit Anti-Patterns',
    placeholder: 'Paste SQL to audit anti-patterns (SELECT *, cartesian joins, missing filters)...',
    placeholderFr: 'Collez du SQL pour détecter les anti-patterns (SELECT *, jointures cartésiennes...)...',
    example: 'SELECT * FROM invoices, customers WHERE status != \'CANCELLED\';',
    exampleFr: 'SELECT * FROM invoices, customers WHERE status != \'CANCELLED\';',
  },
  {
    id: 'generate_quality_tests',
    label: 'Quality Tests',
    labelFr: 'Tests Qualité',
    placeholder: 'Enter table name or DDL/SQL to generate NOT NULL, UNIQUE, and RANGE assertions...',
    placeholderFr: 'Indiquez une table ou un DDL pour générer des assertions NOT NULL, UNIQUE, RANGE...',
    example: 'CREATE TABLE transactions (id UUID PRIMARY KEY, amount NUMERIC(12,2), currency VARCHAR(3), created_at TIMESTAMP);',
    exampleFr: 'CREATE TABLE transactions (id UUID PRIMARY KEY, amount NUMERIC(12,2), currency VARCHAR(3), created_at TIMESTAMP);',
  },
  {
    id: 'translate_dialect',
    label: 'Translate Dialect',
    labelFr: 'Traduire Dialecte',
    placeholder: 'Paste SQL from the source engine to transpile cleanly...',
    placeholderFr: 'Collez le SQL source à convertir vers le dialecte cible...',
    example: 'SELECT NVL(account_name, \'N/A\'), SYSDATE FROM DUAL WHERE ROWNUM <= 10;',
    exampleFr: 'SELECT NVL(account_name, \'N/A\'), SYSDATE FROM DUAL WHERE ROWNUM <= 10;',
  },
  {
    id: 'explain_sql',
    label: 'Explain SQL',
    labelFr: 'Expliquer SQL',
    placeholder: 'Paste a complex SQL query or procedure to get a step-by-step explanation...',
    placeholderFr: 'Collez une requête SQL ou procédure complexe pour obtenir une explication détaillée...',
    example: 'WITH ranked AS (SELECT id, total, ROW_NUMBER() OVER (PARTITION BY country ORDER BY total DESC) rn FROM sales) SELECT * FROM ranked WHERE rn <= 3;',
    exampleFr: 'WITH ranked AS (SELECT id, total, ROW_NUMBER() OVER (PARTITION BY country ORDER BY total DESC) rn FROM sales) SELECT * FROM ranked WHERE rn <= 3;',
  },
  {
    id: 'document_sql',
    label: 'Document SQL',
    labelFr: 'Documenter SQL',
    placeholder: 'Paste SQL script to generate technical documentation and lineage notes...',
    placeholderFr: 'Collez un script SQL pour générer la documentation technique et le lignage...',
    example: 'CREATE VIEW v_monthly_revenue AS SELECT DATE_TRUNC(\'month\', paid_at) AS month, SUM(amount) AS revenue FROM payments GROUP BY 1;',
    exampleFr: 'CREATE VIEW v_monthly_revenue AS SELECT DATE_TRUNC(\'month\', paid_at) AS month, SUM(amount) AS revenue FROM payments GROUP BY 1;',
  },
  {
    id: 'generate_ddl',
    label: 'Generate DDL',
    labelFr: 'Générer DDL',
    placeholder: 'Describe the table schema, constraints, and indexes to create...',
    placeholderFr: 'Décrivez le schéma de table, les contraintes et les index à créer...',
    example: 'Design a normalized mobile money transactions schema with ledger entries and indexes',
    exampleFr: 'Concevoir un schéma normalisé de transactions mobile money avec écritures comptables et index',
  },
];

const DIALECTS = [
  'PostgreSQL',
  'Snowflake',
  'Databricks Spark SQL',
  'BigQuery',
  'Oracle SQL',
  'SQL Server (T-SQL)',
  'MySQL',
];

export const AiAssistantView: React.FC<AiAssistantViewProps> = ({
  connections,
  darkMode,
  onOpenSql,
}) => {
  const { t, lang } = useI18n();
  const [task, setTask] = useState<AiTaskKind>('generate_sql');
  const [connectionId, setConnectionId] = useState(connections[0]?.id || '');
  const [sourceDialect, setSourceDialect] = useState('Oracle SQL');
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
        sourceDialect: task === 'translate_dialect' ? sourceDialect : undefined,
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
                {lang === 'fr' ? tsk.labelFr : tsk.label}
              </button>
            ))}
          </div>

          <div className={`grid gap-3 ${task === 'translate_dialect' ? 'grid-cols-3' : 'grid-cols-2'}`}>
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
            {task === 'translate_dialect' && (
              <label className="space-y-1">
                <span className="font-medium text-slate-500">Source Dialect</span>
                <select
                  value={sourceDialect}
                  onChange={(e) => setSourceDialect(e.target.value)}
                  className={`w-full ${inputCls}`}
                >
                  {DIALECTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="space-y-1">
              <span className="font-medium text-slate-500">
                {task === 'translate_dialect' ? 'Target Dialect' : t('mod.ai.dialect')}
              </span>
              <select
                value={dialect}
                onChange={(e) => setDialect(e.target.value)}
                className={`w-full ${inputCls}`}
              >
                {DIALECTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                {lang === 'fr'
                  ? 'Saisissez votre instruction ou requête SQL ci-dessous.'
                  : 'Enter your instruction or SQL query below.'}
              </span>
              <button
                type="button"
                onClick={() => setPrompt(lang === 'fr' ? currentTask.exampleFr : currentTask.example)}
                className={`px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer ${borderCls} hover:bg-slate-500/10`}
              >
                {lang === 'fr' ? 'Insérer un exemple' : 'Insert example'}
              </button>
            </div>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={8}
              placeholder={lang === 'fr' ? currentTask.placeholderFr : currentTask.placeholder}
              className={`w-full font-mono text-xs ${inputCls}`}
              required
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {loading
              ? t('mod.ai.analyzing')
              : `${t('mod.ai.run')} — ${lang === 'fr' ? currentTask.labelFr : currentTask.label}`}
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
