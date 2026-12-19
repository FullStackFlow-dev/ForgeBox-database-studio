import { GoogleGenAI } from '@google/genai';
import type { AiTaskKind } from '../../frontend/shared/types.ts';
import { detectSqlAntipatternsLocal } from '../services/sqlLineage.ts';

export type { AiTaskKind };

export interface AiAssistInput {
  task: AiTaskKind;
  prompt: string;
  dialect?: string;
  sourceDialect?: string;
  schemaSummary?: string;
  explainSummary?: string;
}

export async function runSqlAiAssist(input: AiAssistInput): Promise<{
  text: string;
  model: string;
}> {
  const apiKey = process.env.GEMINI_API_KEY;
  const staticFindings =
    input.task === 'detect_antipatterns' ? detectSqlAntipatternsLocal(input.prompt) : null;

  if (!apiKey) {
    if (input.task === 'detect_antipatterns' && staticFindings) {
      const formatted = staticFindings
        .map(
          (f) =>
            `[${f.severity}] ${f.rule}\n- Observation: ${f.message}\n- Recommandation: ${f.recommendation}`,
        )
        .join('\n\n');
      return {
        text: `Analyse statique ForgeBox SQL Guard (sans clé GEMINI_API_KEY) :\n\n${formatted}`,
        model: 'forgebox-static-sql-analyzer',
      };
    }
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets to use the AI Assistant.',
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const taskInstructions: Record<AiTaskKind, string> = {
    generate_sql:
      'Generate clean, production-ready SQL matching the user request and the provided schema context. Return the SQL code block first followed by a brief 2-line explanation.',
    optimize_sql:
      'Analyze the SQL query for performance bottlenecks (scans, joins, predicates, indexing) and provide an optimized SQL rewrite with bulleted tuning recommendations.',
    explain_sql:
      'Explain clearly step-by-step what the SQL query or script does, including tables read, joins, filters, aggregations, and expected output.',
    document_sql:
      'Produce structured technical documentation for the SQL query/model including Purpose, Source Tables, Business Rules, Output Columns, and inline SQL comments.',
    generate_ddl:
      'Generate complete, normalized DDL statements (CREATE TABLE, primary/foreign keys, indexes, comments) tailored to the requested target dialect.',
    analyze_explain_plan:
      'Analyze the SQL query and execution plan metrics. Identify sequential scans, hash spills, skew, and propose exact CREATE INDEX, CLUSTER BY (Snowflake), or PARTITION BY / ZORDER BY (Delta/Iceberg) DDL statements.',
    generate_quality_tests:
      'Generate executable SQL Data Quality assertions (NOT NULL, UNIQUE, REFERENTIAL INTEGRITY, RANGE, FRESHNESS checks) returning failing row counts.',
    detect_antipatterns:
      'Audit the SQL script for anti-patterns (SELECT *, implicit Cartesian joins, unbounded UPDATE/DELETE, non-sargable predicates, N+1 patterns) and output a refactored production SQL query.',
    translate_dialect:
      `Translate the input SQL accurately from ${input.sourceDialect || 'PostgreSQL'} to ${input.dialect || 'Snowflake'}, preserving window functions, date arithmetic, CTEs, and type casts.`,
  };

  const systemInstruction = [
    'You are the ForgeBox Database Studio AI Data Engineering Copilot.',
    `Target SQL Dialect: ${input.dialect || 'PostgreSQL / Standard SQL'}.`,
    taskInstructions[input.task],
    'Keep responses concise, accurate, and directly actionable for Data Engineers and DBAs.',
  ].join('\n');

  const fullPrompt = [
    input.schemaSummary ? `Available Schema Context:\n${input.schemaSummary}\n` : '',
    input.explainSummary ? `Execution Plan Context:\n${input.explainSummary}\n` : '',
    staticFindings
      ? `Static Pre-Checks:\n${staticFindings.map((f) => `- [${f.severity}] ${f.rule}: ${f.message}`).join('\n')}\n`
      : '',
    `User Request / SQL Input:\n${input.prompt}`,
  ]
    .filter(Boolean)
    .join('\n');

  const model = 'gemini-4-hydrogen';
  const response = await ai.models.generateContent({
    model,
    contents: fullPrompt,
    config: {
      systemInstruction,
    },
  });

  return {
    text: response.text ?? '',
    model,
  };
}
