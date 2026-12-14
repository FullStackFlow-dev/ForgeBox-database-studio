import { GoogleGenAI } from '@google/genai';

export type AiTaskKind =
  | 'generate_sql'
  | 'optimize_sql'
  | 'explain_sql'
  | 'document_sql'
  | 'generate_ddl';

export interface AiAssistInput {
  task: AiTaskKind;
  prompt: string;
  dialect?: string;
  schemaSummary?: string;
}

export async function runSqlAiAssist(input: AiAssistInput): Promise<{
  text: string;
  model: string;
}> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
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
  };

  const systemInstruction = [
    'You are the ForgeBox Database Studio AI Data Engineering Assistant.',
    `Target SQL Dialect: ${input.dialect || 'PostgreSQL / Standard SQL'}.`,
    taskInstructions[input.task],
    'Keep responses concise, accurate, and directly actionable for Data Engineers and DBAs.',
  ].join('\n');

  const fullPrompt = [
    input.schemaSummary ? `Available Schema Context:\n${input.schemaSummary}\n` : '',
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
