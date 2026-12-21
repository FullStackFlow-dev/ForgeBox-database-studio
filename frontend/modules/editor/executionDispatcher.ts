import type {
  EditorLanguage,
  NotebookCellLanguage,
  NotebookErrorOutput,
  NotebookOutput,
  SQLExecuteInfo,
} from '../../shared/types';
import { api } from '../../services/api/client';

export interface CodeDiagnostic {
  severity: 'error' | 'warning' | 'info';
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
  message: string;
  code?: string;
  source: string;
}

export type NonSqlExecutionKind = 'pip_magic' | 'colab' | 'magic' | 'shell' | 'python' | 'json' | 'markdown';

export interface DispatchMessage {
  level: 'info' | 'warning' | 'error' | 'success';
  engine: string;
  text: string;
  timestamp: string;
}

export interface DispatchExecutionResult {
  kind: 'sql' | NonSqlExecutionKind;
  detectedLanguage: EditorLanguage;
  engine: string;
  status: 'ok' | 'error' | 'preview';
  durationMs: number;
  sqlInfo?: SQLExecuteInfo;
  outputs: NotebookOutput[];
  messages: DispatchMessage[];
  errorOutput?: NotebookErrorOutput;
}

const SQL_LEAD_RE =
  /^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*(SELECT|WITH|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE|SHOW|DESCRIBE|DESC|EXPLAIN|PRAGMA|GRANT|REVOKE|USE|BEGIN|COMMIT|ROLLBACK|CALL|MERGE|REPLACE)\b/i;

const PIP_LINE_RE = /^[ \t]*(?:%|!)?(?:pip3?|uv\s+pip|conda|poetry|mamba)\s+(install|uninstall|upgrade|freeze|list|show)\b/im;
const COLAB_RE = /\b(?:from\s+google\.colab\b|import\s+google\.colab\b|google\.colab\.)/m;
const COLAB_FORM_RE = /^[ \t]*#[ \t]*@(?:title|param|markdown)\b/im;
const SHELL_MAGIC_RE = /^[ \t]*(?:%%(?:bash|sh|shell|script|cmd|powershell)|![^\s=])/m;
const NOTEBOOK_MAGIC_RE = /^[ \t]*(?:%%?[a-zA-Z_][a-zA-Z0-9_]*)(?:[ \t]+|$)/m;
const PYTHON_HINT_RE =
  /^[ \t]*(?:from\s+[a-zA-Z_][\w.]*\s+import\b|import\s+[a-zA-Z_][\w.]*(?:\s+as\s+\w+)?(?:\s*,|\s*$)|def\s+\w+\s*\(|async\s+def\s+\w+\s*\(|class\s+\w+\s*[:(]|print\s*\(|await\s+|asyncio\.|contextlib\.|os\.environ|os\.getenv|userdata\.get\(|genai\.|pd\.|np\.|plt\.|display\s*\()/m;
const SQL_CELL_MAGIC_RE = /^[ \t]*%%sql\b(?:[ \t]+[^\r\n]*)?\r?\n?/i;

export function isHashCommentOnly(source: string): boolean {
  const nonEmpty = source
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter((ln) => ln.length > 0);
  return nonEmpty.length > 0 && nonEmpty.every((ln) => ln.startsWith('#'));
}

function splitLinesKeepNewline(text: string): string[] {
  if (!text) return [];
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [text];
}

function nowIso(): string {
  return new Date().toISOString();
}

export function findLineNumber(source: string, pattern: RegExp): number {
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (pattern.test(lines[i])) return i + 1;
  }
  return 1;
}

export function detectColabUsage(source: string): boolean {
  return COLAB_RE.test(source);
}

export function extractPipPackages(source: string): string[] {
  const match = source.match(/^[ \t]*(?:%|!)?(?:pip3?|uv\s+pip)\s+install\b([^\r\n]*)/im);
  if (!match) return [];
  return match[1]
    .trim()
    .split(/\s+/)
    .filter((tok) => tok && !tok.startsWith('-'))
    .map((tok) => tok.replace(/^['"]|['"]$/g, ''));
}

export function isProbablyJson(source: string): boolean {
  const trimmed = source.trim();
  if (!trimmed) return false;
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    return true;
  }
  return false;
}

/**
 * Classifies editor content so Python, %pip, Google Colab imports, shell commands,
 * Jupyter magics, and JSON are NEVER dispatched to the SQL engine.
 */
export function detectExecutionKind(
  source: string,
  selectedLanguage: EditorLanguage,
): { kind: 'sql' | NonSqlExecutionKind; detectedLanguage: EditorLanguage; sqlPayload?: string } {
  const trimmed = source.trim();
  if (!trimmed) {
    return {
      kind: selectedLanguage === 'markdown' ? 'markdown' : selectedLanguage,
      detectedLanguage: selectedLanguage,
    };
  }

  if (selectedLanguage === 'markdown') {
    return { kind: 'markdown', detectedLanguage: 'markdown' };
  }

  if (SQL_CELL_MAGIC_RE.test(source)) {
    const sqlPayload = source.replace(SQL_CELL_MAGIC_RE, '').trim();
    return { kind: 'sql', detectedLanguage: 'sql', sqlPayload };
  }

  if (PIP_LINE_RE.test(source)) {
    return { kind: 'pip_magic', detectedLanguage: 'magic' };
  }

  if (COLAB_RE.test(source)) {
    return { kind: 'colab', detectedLanguage: 'python' };
  }

  if (SHELL_MAGIC_RE.test(source)) {
    return { kind: 'shell', detectedLanguage: 'shell' };
  }

  if (NOTEBOOK_MAGIC_RE.test(source)) {
    return { kind: 'magic', detectedLanguage: 'magic' };
  }

  if (selectedLanguage === 'json') {
    return { kind: 'json', detectedLanguage: 'json' };
  }

  if (selectedLanguage === 'shell') {
    return { kind: 'shell', detectedLanguage: 'shell' };
  }

  if (selectedLanguage === 'magic') {
    return { kind: 'magic', detectedLanguage: 'magic' };
  }

  if (selectedLanguage === 'python') {
    return { kind: 'python', detectedLanguage: 'python' };
  }

  // User left selector on SQL — still protect SQL engine from obvious non-SQL payloads
  if (
    COLAB_FORM_RE.test(source) ||
    isHashCommentOnly(source) ||
    PYTHON_HINT_RE.test(source) ||
    (source.trimStart().startsWith('#') && !SQL_LEAD_RE.test(source.split(/\r?\n/).filter((l) => !l.trim().startsWith('#')).join('\n')))
  ) {
    return { kind: 'python', detectedLanguage: 'python' };
  }

  if (isProbablyJson(source) && !SQL_LEAD_RE.test(source)) {
    return { kind: 'json', detectedLanguage: 'json' };
  }

  return { kind: 'sql', detectedLanguage: 'sql', sqlPayload: source };
}

/**
 * Generates real-time editor diagnostics (Monaco squiggles) without executing code.
 */
export function analyzeCodeDiagnostics(
  source: string,
  language: EditorLanguage,
): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];
  if (!source.trim()) return diagnostics;

  const lines = source.split(/\r?\n/);

  if (language === 'json') {
    try {
      JSON.parse(source);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON syntax';
      const lineMatch = msg.match(/line\s+(\d+)/i);
      const posMatch = msg.match(/position\s+(\d+)/i);
      let line = lineMatch ? Number(lineMatch[1]) : 1;
      let col = 1;
      if (!lineMatch && posMatch) {
        const pos = Number(posMatch[1]);
        const before = source.slice(0, Math.min(pos, source.length));
        const split = before.split('\n');
        line = split.length;
        col = split[split.length - 1].length + 1;
      }
      const lineLen = Math.max(col + 1, (lines[line - 1]?.length ?? 1) + 1);
      diagnostics.push({
        severity: 'error',
        startLineNumber: Math.max(1, line),
        startColumn: Math.max(1, col),
        endLineNumber: Math.max(1, line),
        endColumn: lineLen,
        message: msg,
        code: 'JSONSyntaxError',
        source: 'ForgeBox JSON Validator',
      });
    }
    return diagnostics;
  }

  if (language === 'markdown') {
    return diagnostics;
  }

  // Cross-language safety warnings inside lines
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNum = i + 1;
    const endCol = Math.max(2, line.length + 1);

    if (PIP_LINE_RE.test(line)) {
      diagnostics.push({
        severity: language === 'sql' ? 'error' : 'warning',
        startLineNumber: lineNum,
        startColumn: 1,
        endLineNumber: lineNum,
        endColumn: endCol,
        message:
          'Commande pip / magic détectée : elle ne sera jamais envoyée au moteur SQL. Un environnement Python isolé autorisé est requis.',
        code: 'PackageInstallUnavailableError',
        source: 'ForgeBox Dispatcher',
      });
    } else if (COLAB_RE.test(line)) {
      diagnostics.push({
        severity: 'warning',
        startLineNumber: lineNum,
        startColumn: 1,
        endLineNumber: lineNum,
        endColumn: endCol,
        message:
          'Import google.colab détecté : le runtime Google Colab n’est pas disponible dans ForgeBox Database Studio.',
        code: 'ColabEnvironmentUnavailableError',
        source: 'ForgeBox Dispatcher',
      });
    } else if (language === 'sql' && SHELL_MAGIC_RE.test(line)) {
      diagnostics.push({
        severity: 'error',
        startLineNumber: lineNum,
        startColumn: 1,
        endLineNumber: lineNum,
        endColumn: endCol,
        message: 'Commande shell / magic détectée dans un éditeur SQL. Changez le langage vers Shell ou Magic.',
        code: 'ShellExecutionRestrictedError',
        source: 'ForgeBox Dispatcher',
      });
    } else if (language === 'sql' && COLAB_FORM_RE.test(line)) {
      diagnostics.push({
        severity: 'warning',
        startLineNumber: lineNum,
        startColumn: 1,
        endLineNumber: lineNum,
        endColumn: endCol,
        message: 'En-tête Google Colab (#@title / #@param) détecté : non envoyé au moteur SQL.',
        code: 'ColabFormHeader',
        source: 'ForgeBox Dispatcher',
      });
    } else if (
      language === 'sql' &&
      !SQL_CELL_MAGIC_RE.test(source) &&
      PYTHON_HINT_RE.test(line)
    ) {
      diagnostics.push({
        severity: 'warning',
        startLineNumber: lineNum,
        startColumn: 1,
        endLineNumber: lineNum,
        endColumn: endCol,
        message:
          'Syntaxe Python détectée dans un éditeur configuré en SQL. Le sélecteur de langage doit être réglé sur Python.',
        code: 'LanguageMismatch',
        source: 'ForgeBox Dispatcher',
      });
    } else if (language === 'sql' && !SQL_CELL_MAGIC_RE.test(source) && /^%%?[a-zA-Z_]+/.test(line.trim())) {
      diagnostics.push({
        severity: 'error',
        startLineNumber: lineNum,
        startColumn: 1,
        endLineNumber: lineNum,
        endColumn: endCol,
        message: 'Directive magic Jupyter détectée dans un éditeur SQL.',
        code: 'MagicCommandUnsupportedError',
        source: 'ForgeBox Dispatcher',
      });
    }
  }

  // Basic unbalanced delimiter check for SQL / Python
  if (language === 'sql') {
    const stripped = source
      .replace(/--[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/'(?:''|[^'])*'/g, "''");
    const openParens = (stripped.match(/\(/g) || []).length;
    const closeParens = (stripped.match(/\)/g) || []).length;
    if (openParens !== closeParens) {
      diagnostics.push({
        severity: 'warning',
        startLineNumber: lines.length,
        startColumn: 1,
        endLineNumber: lines.length,
        endColumn: Math.max(2, (lines[lines.length - 1]?.length ?? 1) + 1),
        message: `Parenthèses non équilibrées (${openParens} ouvrantes, ${closeParens} fermantes).`,
        code: 'SQLParenthesesMismatch',
        source: 'ForgeBox SQL Checker',
      });
    }
  }

  return diagnostics;
}

export function buildGuardErrorOutput(
  kind: NonSqlExecutionKind,
  source: string,
): NotebookErrorOutput {
  if (kind === 'pip_magic') {
    const line = findLineNumber(source, PIP_LINE_RE);
    const pkgs = extractPipPackages(source);
    const pkgLabel = pkgs.length > 0 ? pkgs.join(', ') : 'paquets Python';
    return {
      output_type: 'error',
      ename: 'PackageInstallUnavailableError',
      evalue: `L'installation de paquets (${pkgLabel}) via pip est bloquée dans ce moteur SQL / mode sans kernel Python isolé.`,
      line,
      engine: 'ForgeBox Magic Guard',
      hint: 'Connectez un kernel Jupyter isolé autorisé (NOTEBOOK_KERNEL_MODE=jupyter_gateway) ou installez les dépendances dans l’image du kernel.',
      traceback: [
        `Engine: ForgeBox Magic Guard (exécution SQL bloquée)`,
        `Line ${line}: ${source.split(/\r?\n/)[line - 1]?.trim() || ''}`,
        `PackageInstallUnavailableError: Aucune installation pip n'est simulée dans ForgeBox Database Studio.`,
      ],
    };
  }

  if (kind === 'colab') {
    const line = findLineNumber(source, COLAB_RE);
    return {
      output_type: 'error',
      ename: 'ColabEnvironmentUnavailableError',
      evalue: 'Le module google.colab (ex. userdata) est indisponible hors de Google Colab.',
      line,
      engine: 'ForgeBox Python Runtime Guard',
      hint: 'Remplacez google.colab.userdata par des variables d’environnement serveur (os.environ) et exécutez sur un kernel Jupyter dédié.',
      traceback: [
        `Engine: ForgeBox Python Runtime Guard (non envoyé au moteur SQL)`,
        `Line ${line}: ${source.split(/\r?\n/)[line - 1]?.trim() || ''}`,
        `ColabEnvironmentUnavailableError: Google Colab runtime absent dans ForgeBox Database Studio.`,
      ],
    };
  }

  if (kind === 'shell') {
    const line = findLineNumber(source, SHELL_MAGIC_RE);
    return {
      output_type: 'error',
      ename: 'ShellExecutionRestrictedError',
      evalue: 'Les commandes shell (!, %%bash, %%sh) sont bloquées hors d’un kernel isolé autorisé.',
      line,
      engine: 'ForgeBox Shell Guard',
      hint: 'Cette requête n’a pas été envoyée au moteur SQL. Activez un kernel Jupyter isolé si vous devez exécuter des commandes shell.',
      traceback: [
        `Engine: ForgeBox Shell Guard (exécution SQL bloquée)`,
        `Line ${line}: ${source.split(/\r?\n/)[line - 1]?.trim() || ''}`,
        `ShellExecutionRestrictedError: Aucun shell hôte n'est exécuté depuis le navigateur.`,
      ],
    };
  }

  if (kind === 'magic') {
    const line = findLineNumber(source, NOTEBOOK_MAGIC_RE);
    return {
      output_type: 'error',
      ename: 'MagicCommandUnsupportedError',
      evalue: 'Cette commande magic Jupyter (% / %%) nécessite un kernel IPython / Jupyter actif.',
      line,
      engine: 'ForgeBox Magic Guard',
      hint: 'Seule la directive %%sql est prise en charge nativement par le moteur SQL. Pour les autres magics, activez jupyter_gateway.',
      traceback: [
        `Engine: ForgeBox Magic Guard (exécution SQL bloquée)`,
        `Line ${line}: ${source.split(/\r?\n/)[line - 1]?.trim() || ''}`,
        `MagicCommandUnsupportedError: Kernel IPython non attaché.`,
      ],
    };
  }

  // Default: python without real kernel
  const line = findLineNumber(source, PYTHON_HINT_RE);
  return {
    output_type: 'error',
    ename: 'PythonKernelUnavailableError',
    evalue:
      'Aucun kernel Python réel n’est connecté dans cet environnement (NOTEBOOK_KERNEL_MODE=mock_sql). Le code n’a pas été exécuté ni envoyé au moteur SQL.',
    line,
    engine: 'ForgeBox Execution Dispatcher',
    hint: 'Démarrez un Jupyter Enterprise Gateway et configurez NOTEBOOK_KERNEL_MODE=jupyter_gateway pour exécuter du code Python réel.',
    traceback: [
      `Engine: ForgeBox Execution Dispatcher`,
      `Line ${line}: ${source.split(/\r?\n/)[line - 1]?.trim() || ''}`,
      `PythonKernelUnavailableError: Exécution réelle impossible sans kernel Python connecté.`,
    ],
  };
}

export function validateJsonLocal(
  source: string,
): { ok: true; value: unknown; outputs: NotebookOutput[] } | { ok: false; error: NotebookErrorOutput } {
  try {
    const parsed = JSON.parse(source);
    return {
      ok: true,
      value: parsed,
      outputs: [
        {
          output_type: 'execute_result',
          execution_count: 1,
          data: {
            'application/json': parsed,
            'text/plain': [JSON.stringify(parsed, null, 2)],
          },
        },
      ],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON';
    const lineMatch = msg.match(/line\s+(\d+)/i);
    const posMatch = msg.match(/position\s+(\d+)/i);
    let line = lineMatch ? Number(lineMatch[1]) : 1;
    if (!lineMatch && posMatch) {
      const pos = Number(posMatch[1]);
      line = source.slice(0, Math.min(pos, source.length)).split('\n').length;
    }
    return {
      ok: false,
      error: {
        output_type: 'error',
        ename: 'JSONSyntaxError',
        evalue: msg,
        line,
        engine: 'ForgeBox JSON Validator',
        hint: 'Vérifiez les guillemets doubles, virgules finales et accolades dans le document JSON.',
        traceback: [`JSONSyntaxError at line ${line}: ${msg}`],
      },
    };
  }
}

export function getMonacoLanguageId(lang: EditorLanguage): string {
  switch (lang) {
    case 'sql':
      return 'sql';
    case 'python':
    case 'magic':
      return 'python';
    case 'json':
      return 'json';
    case 'markdown':
      return 'markdown';
    case 'shell':
      return 'shell';
    default:
      return 'plaintext';
  }
}

export function getEditorLanguageLabel(lang: EditorLanguage): string {
  switch (lang) {
    case 'sql':
      return 'SQL';
    case 'python':
      return 'Python';
    case 'markdown':
      return 'Markdown';
    case 'json':
      return 'JSON';
    case 'shell':
      return 'Shell';
    case 'magic':
      return 'Jupyter Magic';
    default:
      return String(lang).toUpperCase();
  }
}

export function isCodeLanguage(lang: EditorLanguage): lang is NotebookCellLanguage {
  return lang !== 'markdown';
}

export interface DispatchSqlEditorParams {
  source: string;
  selectedLanguage: EditorLanguage;
  connectionId: string;
  connectionUri?: string;
  limit?: number;
  warehouseId?: string;
  executionId?: string;
  signal?: AbortSignal;
}

/**
 * Central Execution Dispatcher used by the SQL Studio Editor:
 * Editor -> Language Selector -> Execution Dispatcher ->
 *   SQL Engine | Python Kernel Guard | JSON Validator | Markdown Preview | Shell/Magic/Colab Guard
 */
export async function dispatchSqlEditorExecution(
  params: DispatchSqlEditorParams,
): Promise<DispatchExecutionResult> {
  const started = performance.now();
  const classification = detectExecutionKind(params.source, params.selectedLanguage);
  const messages: DispatchMessage[] = [];

  if (classification.kind === 'markdown') {
    const durationMs = Math.max(0, Math.round(performance.now() - started));
    messages.push({
      level: 'info',
      engine: 'ForgeBox Markdown Renderer',
      text: 'Aperçu Markdown mis à jour (aucune requête envoyée à la base de données).',
      timestamp: nowIso(),
    });
    return {
      kind: 'markdown',
      detectedLanguage: 'markdown',
      engine: 'ForgeBox Markdown Renderer',
      status: 'preview',
      durationMs,
      outputs: [
        {
          output_type: 'display_data',
          data: {
            'text/markdown': splitLinesKeepNewline(params.source),
          },
        },
      ],
      messages,
    };
  }

  if (classification.kind === 'json') {
    const validation = validateJsonLocal(params.source);
    const durationMs = Math.max(0, Math.round(performance.now() - started));
    if (validation.ok) {
      messages.push({
        level: 'success',
        engine: 'ForgeBox JSON Validator',
        text: `JSON valide (${durationMs} ms). Aucune requête SQL exécutée.`,
        timestamp: nowIso(),
      });
      return {
        kind: 'json',
        detectedLanguage: 'json',
        engine: 'ForgeBox JSON Validator',
        status: 'ok',
        durationMs,
        outputs: validation.outputs,
        messages,
      };
    }
    messages.push({
      level: 'error',
      engine: 'ForgeBox JSON Validator',
      text: `${validation.error.ename}: ${validation.error.evalue}`,
      timestamp: nowIso(),
    });
    return {
      kind: 'json',
      detectedLanguage: 'json',
      engine: 'ForgeBox JSON Validator',
      status: 'error',
      durationMs,
      outputs: [validation.error],
      messages,
      errorOutput: validation.error,
    };
  }

  if (classification.kind === 'python' && isHashCommentOnly(params.source)) {
    const titleMatch = params.source.match(/^[ \t]*#[ \t]*@title[ \t]*(.*)$/im);
    const label = titleMatch?.[1]?.trim() || 'Bloc de commentaires Python / Colab';
    const durationMs = Math.max(0, Math.round(performance.now() - started));
    messages.push({
      level: 'info',
      engine: 'ForgeBox Execution Dispatcher',
      text: `Cellule de commentaires uniquement (${label}) — aucune instruction exécutée ni envoyée au moteur SQL.`,
      timestamp: nowIso(),
    });
    return {
      kind: 'python',
      detectedLanguage: 'python',
      engine: 'ForgeBox Execution Dispatcher',
      status: 'ok',
      durationMs,
      outputs: [
        {
          output_type: 'stream',
          name: 'stdout',
          text: [`[Commentaires uniquement — aucune instruction exécutable] ${label}\n`],
        },
      ],
      messages,
    };
  }

  if (
    classification.kind === 'pip_magic' ||
    classification.kind === 'colab' ||
    classification.kind === 'shell' ||
    classification.kind === 'magic' ||
    classification.kind === 'python'
  ) {
    const guardError = buildGuardErrorOutput(classification.kind, params.source);
    const durationMs = Math.max(0, Math.round(performance.now() - started));

    if (params.selectedLanguage === 'sql') {
      messages.push({
        level: 'warning',
        engine: 'ForgeBox Execution Dispatcher',
        text: `Contenu détecté comme ${getEditorLanguageLabel(classification.detectedLanguage)} (sélecteur sur SQL). Envoi vers le moteur SQL bloqué pour éviter DatabaseExecutionError.`,
        timestamp: nowIso(),
      });
    }
    messages.push({
      level: 'error',
      engine: guardError.engine || 'ForgeBox Execution Dispatcher',
      text: `${guardError.ename}: ${guardError.evalue}`,
      timestamp: nowIso(),
    });

    return {
      kind: classification.kind,
      detectedLanguage: classification.detectedLanguage,
      engine: guardError.engine || 'ForgeBox Execution Dispatcher',
      status: 'error',
      durationMs,
      outputs: [guardError],
      messages,
      errorOutput: guardError,
    };
  }

  // SQL Engine path (real database execution)
  const sqlToRun = (classification.sqlPayload ?? params.source).trim();
  if (!params.connectionId) {
    const errOut: NotebookErrorOutput = {
      output_type: 'error',
      ename: 'NoConnectionError',
      evalue: 'Aucune connexion de base de données active. Sélectionnez une connexion avant d’exécuter une requête SQL.',
      engine: 'ForgeBox SQL Engine',
      hint: 'Utilisez le sélecteur de connexion dans la barre d’outils.',
      traceback: ['NoConnectionError: Active connectionId is required.'],
    };
    return {
      kind: 'sql',
      detectedLanguage: 'sql',
      engine: 'ForgeBox SQL Engine',
      status: 'error',
      durationMs: Math.max(0, Math.round(performance.now() - started)),
      outputs: [errOut],
      messages: [
        {
          level: 'error',
          engine: 'ForgeBox SQL Engine',
          text: errOut.evalue,
          timestamp: nowIso(),
        },
      ],
      errorOutput: errOut,
    };
  }

  const sqlInfo = await api.executeSql(params.connectionId, sqlToRun, params.limit ?? 500, {
    warehouseId: params.warehouseId,
    executionId: params.executionId,
    connectionUri: params.connectionUri,
    signal: params.signal,
  });

  const durationMs = typeof sqlInfo.duration === 'number'
    ? sqlInfo.duration
    : Math.max(0, Math.round(performance.now() - started));

  if (sqlInfo.error) {
    const errOut: NotebookErrorOutput = {
      output_type: 'error',
      ename: sqlInfo.cancelled ? 'QueryCancelledError' : 'DatabaseExecutionError',
      evalue: sqlInfo.error,
      engine: sqlInfo.warehouseName ? `SQL Engine · ${sqlInfo.warehouseName}` : 'ForgeBox SQL Engine',
      hint: sqlInfo.cancelled
        ? 'La requête a été annulée à la demande de l’utilisateur.'
        : 'Vérifiez la syntaxe SQL, les noms de tables/colonnes et les droits sur la connexion active.',
      traceback: [sqlInfo.error],
    };
    messages.push({
      level: sqlInfo.cancelled ? 'warning' : 'error',
      engine: errOut.engine || 'ForgeBox SQL Engine',
      text: sqlInfo.error,
      timestamp: nowIso(),
    });
    return {
      kind: 'sql',
      detectedLanguage: 'sql',
      engine: errOut.engine || 'ForgeBox SQL Engine',
      status: 'error',
      durationMs,
      sqlInfo,
      outputs: [errOut],
      messages,
      errorOutput: errOut,
    };
  }

  messages.push({
    level: 'success',
    engine: sqlInfo.warehouseName ? `SQL Engine · ${sqlInfo.warehouseName}` : 'ForgeBox SQL Engine',
    text: sqlInfo.statusMessage || `Requête exécutée en ${durationMs} ms.`,
    timestamp: nowIso(),
  });
  if (sqlInfo.maskedColumns && sqlInfo.maskedColumns.length > 0) {
    messages.push({
      level: 'warning',
      engine: 'ForgeBox Governance (PII)',
      text: `Colonnes masquées dynamiquement : ${sqlInfo.maskedColumns.join(', ')}`,
      timestamp: nowIso(),
    });
  }

  return {
    kind: 'sql',
    detectedLanguage: 'sql',
    engine: sqlInfo.warehouseName ? `SQL Engine · ${sqlInfo.warehouseName}` : 'ForgeBox SQL Engine',
    status: 'ok',
    durationMs,
    sqlInfo,
    outputs: [],
    messages,
  };
}
