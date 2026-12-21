import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Info,
  Lock,
  Terminal,
} from 'lucide-react';
import type {
  NotebookDisplayOutput,
  NotebookErrorOutput,
  NotebookOutput,
  NotebookTableOutputData,
} from '../../shared/types';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { DispatchMessage } from './executionDispatcher';

const BASE64_PATTERN = /^[A-Za-z0-9+/=\r\n]+$/;
const MAX_MEDIA_CHARS = 5_000_000;

function safeBase64Src(mime: 'image/png' | 'image/jpeg', data: string): string | null {
  if (!data || data.length > MAX_MEDIA_CHARS || !BASE64_PATTERN.test(data)) return null;
  return `data:${mime};base64,${data.replace(/\s+/g, '')}`;
}

function safeSvgImgSrc(svgRaw: string): string | null {
  if (!svgRaw || svgRaw.length > MAX_MEDIA_CHARS) return null;
  try {
    const bytes = new TextEncoder().encode(svgRaw);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return `data:image/svg+xml;base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

const CopyBtn: React.FC<{ text: string; label?: string; darkMode: boolean }> = ({
  text,
  label = 'Copier',
  darkMode,
}) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // ignore
        }
      }}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
        darkMode
          ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
          : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900'
      }`}
    >
      {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
      <span>{copied ? 'Copié' : label}</span>
    </button>
  );
};

export const StructuredErrorCard: React.FC<{
  error: NotebookErrorOutput;
  darkMode: boolean;
}> = ({ error, darkMode }) => {
  const fullText = [
    `${error.ename}: ${error.evalue}`,
    error.engine ? `Engine: ${error.engine}` : '',
    error.line ? `Line: ${error.line}` : '',
    error.hint ? `Hint: ${error.hint}` : '',
    ...error.traceback,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div
      className={`rounded-lg border overflow-hidden text-xs ${
        darkMode
          ? 'bg-rose-950/35 border-rose-800/70 text-rose-100'
          : 'bg-rose-50 border-rose-200 text-rose-950'
      }`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b ${
          darkMode
            ? 'border-rose-800/60 bg-rose-950/60'
            : 'border-rose-200 bg-rose-100/70'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
          <span className="font-mono font-bold text-rose-600 dark:text-rose-300 truncate">
            {error.ename}
          </span>
          {typeof error.line === 'number' && (
            <span
              className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                darkMode ? 'bg-rose-900/70 text-rose-200' : 'bg-rose-200 text-rose-900'
              }`}
            >
              Ligne {error.line}
            </span>
          )}
          {error.engine && (
            <span
              className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                darkMode ? 'bg-slate-900 text-slate-300' : 'bg-white text-slate-700 border border-rose-200'
              }`}
            >
              {error.engine}
            </span>
          )}
        </div>
        <CopyBtn text={fullText} label="Copier" darkMode={darkMode} />
      </div>

      <div className="p-3 space-y-2">
        <p className="font-medium leading-relaxed">{error.evalue}</p>
        {error.hint && (
          <div
            className={`flex items-start gap-2 px-2.5 py-1.5 rounded border text-[11px] ${
              darkMode
                ? 'bg-slate-950/70 border-slate-800 text-amber-300'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error.hint}</span>
          </div>
        )}
        {error.traceback && error.traceback.length > 0 && (
          <details open={error.traceback.length <= 6} className="group">
            <summary className="text-[11px] font-mono cursor-pointer text-rose-600 dark:text-rose-300 select-none">
              Traceback ({error.traceback.length} lignes)
            </summary>
            <pre
              className={`mt-1.5 p-2.5 rounded font-mono text-[11px] overflow-x-auto cb-scrollbar whitespace-pre-wrap break-words border ${
                darkMode
                  ? 'bg-slate-950 border-rose-900/50 text-rose-200'
                  : 'bg-white border-rose-200 text-rose-900'
              }`}
            >
              {error.traceback.join('\n')}
            </pre>
          </details>
        )}
      </div>
    </div>
  );
};

const TableOutputView: React.FC<{
  table: NotebookTableOutputData;
  darkMode: boolean;
}> = ({ table, darkMode }) => {
  const [search, setSearch] = useState('');
  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const filteredRows = search.trim()
    ? table.rows.filter((r) =>
        r.some((v) => String(v ?? '').toLowerCase().includes(search.toLowerCase())),
      )
    : table.rows;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono font-medium">
            {filteredRows.length} / {table.totalRows} lignes
          </span>
          {table.maskedColumns && table.maskedColumns.length > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
              <Lock className="w-3 h-3" />
              PII masqué: {table.maskedColumns.join(', ')}
            </span>
          )}
          {table.truncated && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
              <AlertTriangle className="w-3 h-3" />
              Résultat tronqué
            </span>
          )}
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filtrer..."
          className={`px-2 py-0.5 rounded border text-[11px] outline-none focus:border-sky-500 ${
            darkMode
              ? 'bg-slate-950 border-slate-700 text-slate-200'
              : 'bg-white border-slate-300 text-slate-800'
          }`}
        />
      </div>
      <div className={`overflow-x-auto max-h-80 rounded-md border cb-scrollbar ${borderCls}`}>
        <table className="w-full text-[11px] font-mono border-collapse">
          <thead
            className={`sticky top-0 z-10 ${
              darkMode ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <tr>
              {table.columns.map((col, idx) => (
                <th
                  key={`${col.name}-${idx}`}
                  className={`px-2.5 py-1.5 text-left font-semibold border-b border-r last:border-r-0 whitespace-nowrap ${borderCls}`}
                >
                  <span className="inline-flex items-center gap-1">
                    {col.masked && <Lock className="w-3 h-3 text-amber-500" />}
                    {col.label || col.name}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className={
                  darkMode
                    ? 'hover:bg-slate-800/50 border-b border-slate-800/70 last:border-b-0'
                    : 'hover:bg-slate-50 border-b border-slate-100 last:border-b-0'
                }
              >
                {row.map((val, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-2.5 py-1 border-r last:border-r-0 whitespace-nowrap max-w-xs truncate ${borderCls}`}
                    title={val === null || val === undefined ? 'NULL' : String(val)}
                  >
                    {val === null || val === undefined ? (
                      <span className="text-slate-400 italic">NULL</span>
                    ) : (
                      String(val)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const JsonViewer: React.FC<{ data: unknown; darkMode: boolean }> = ({ data, darkMode }) => {
  const formatted = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  return (
    <div
      className={`rounded-lg border overflow-hidden ${
        darkMode ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-slate-50'
      }`}
    >
      <div
        className={`flex items-center justify-between px-3 py-1 border-b text-[10px] ${
          darkMode ? 'border-slate-800 bg-slate-900 text-slate-400' : 'border-slate-200 bg-slate-100 text-slate-600'
        }`}
      >
        <span className="font-mono font-semibold uppercase tracking-wider">JSON</span>
        <CopyBtn text={formatted} darkMode={darkMode} />
      </div>
      <pre
        className={`p-3 font-mono text-[11px] overflow-x-auto max-h-96 cb-scrollbar whitespace-pre ${
          darkMode ? 'text-emerald-300' : 'text-slate-900'
        }`}
      >
        {formatted}
      </pre>
    </div>
  );
};

export const OutputItemView: React.FC<{ output: NotebookOutput; darkMode: boolean }> = ({
  output,
  darkMode,
}) => {
  if (output.output_type === 'stream') {
    const text = Array.isArray(output.text) ? output.text.join('') : String(output.text || '');
    const isErr = output.name === 'stderr';
    return (
      <div
        className={`rounded-md border overflow-hidden ${
          isErr
            ? darkMode
              ? 'border-amber-800/60 bg-amber-950/35'
              : 'border-amber-200 bg-amber-50'
            : darkMode
              ? 'border-slate-800 bg-slate-950'
              : 'border-slate-200 bg-slate-50'
        }`}
      >
        <div
          className={`flex items-center justify-between px-2.5 py-1 border-b text-[10px] font-mono ${
            isErr
              ? darkMode
                ? 'border-amber-900/60 text-amber-300'
                : 'border-amber-200 text-amber-800'
              : darkMode
                ? 'border-slate-800 text-slate-400'
                : 'border-slate-200 text-slate-500'
          }`}
        >
          <span className="inline-flex items-center gap-1 uppercase">
            <Terminal className="w-3 h-3" />
            {isErr ? 'stderr' : 'stdout'}
          </span>
          <CopyBtn text={text} darkMode={darkMode} />
        </div>
        <pre
          className={`p-2.5 font-mono text-[11px] whitespace-pre-wrap break-words ${
            isErr
              ? darkMode
                ? 'text-amber-200'
                : 'text-amber-900'
              : darkMode
                ? 'text-slate-200'
                : 'text-slate-800'
          }`}
        >
          {text}
        </pre>
      </div>
    );
  }

  if (output.output_type === 'error') {
    return <StructuredErrorCard error={output} darkMode={darkMode} />;
  }

  const disp = output as NotebookDisplayOutput;
  const tableData = disp.data['application/vnd.forgebox.table+json'];
  const jsonData = disp.data['application/json'];
  const mdRaw = Array.isArray(disp.data['text/markdown'])
    ? disp.data['text/markdown'].join('')
    : typeof disp.data['text/markdown'] === 'string'
      ? disp.data['text/markdown']
      : '';
  const pngSrc =
    typeof disp.data['image/png'] === 'string'
      ? safeBase64Src('image/png', disp.data['image/png'])
      : null;
  const jpegSrc =
    typeof disp.data['image/jpeg'] === 'string'
      ? safeBase64Src('image/jpeg', disp.data['image/jpeg'])
      : null;
  const svgSrc =
    typeof disp.data['image/svg+xml'] === 'string'
      ? safeSvgImgSrc(disp.data['image/svg+xml'])
      : Array.isArray(disp.data['image/svg+xml'])
        ? safeSvgImgSrc((disp.data['image/svg+xml'] as string[]).join(''))
        : null;
  const plainText = Array.isArray(disp.data['text/plain'])
    ? disp.data['text/plain'].join('')
    : typeof disp.data['text/plain'] === 'string'
      ? disp.data['text/plain']
      : '';

  return (
    <div className="space-y-2">
      {tableData && <TableOutputView table={tableData} darkMode={darkMode} />}
      {jsonData !== undefined && <JsonViewer data={jsonData} darkMode={darkMode} />}
      {mdRaw && (
        <div
          className={`p-3 rounded-lg border ${
            darkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-white'
          }`}
        >
          <MarkdownRenderer source={mdRaw} darkMode={darkMode} />
        </div>
      )}
      {pngSrc && (
        <img
          src={pngSrc}
          alt="Execution output"
          className="max-w-full rounded-md border border-slate-200 dark:border-slate-800"
        />
      )}
      {jpegSrc && (
        <img
          src={jpegSrc}
          alt="Execution output"
          className="max-w-full rounded-md border border-slate-200 dark:border-slate-800"
        />
      )}
      {svgSrc && (
        <img
          src={svgSrc}
          alt="Execution SVG output"
          className="max-w-full rounded-md border border-slate-200 dark:border-slate-800 bg-white"
        />
      )}
      {!tableData && jsonData === undefined && !mdRaw && !pngSrc && !jpegSrc && !svgSrc && plainText && (
        <div
          className={`rounded-md border overflow-hidden ${
            darkMode ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div
            className={`flex items-center justify-between px-2.5 py-1 border-b text-[10px] font-mono ${
              darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'
            }`}
          >
            <span>text/plain</span>
            <CopyBtn text={plainText} darkMode={darkMode} />
          </div>
          <pre
            className={`p-2.5 font-mono text-[11px] whitespace-pre-wrap break-words ${
              darkMode ? 'text-slate-200' : 'text-slate-800'
            }`}
          >
            {plainText}
          </pre>
        </div>
      )}
    </div>
  );
};

export const ExecutionConsole: React.FC<{
  outputs: NotebookOutput[];
  darkMode: boolean;
  emptyText?: string;
}> = ({ outputs, darkMode, emptyText = 'Aucune sortie à afficher.' }) => {
  if (!outputs.length) {
    return <p className="text-xs italic text-slate-400">{emptyText}</p>;
  }
  return (
    <div className="space-y-2.5">
      {outputs.map((out, idx) => (
        <OutputItemView key={idx} output={out} darkMode={darkMode} />
      ))}
    </div>
  );
};

export const MessagesPanel: React.FC<{
  messages: DispatchMessage[];
  darkMode: boolean;
}> = ({ messages, darkMode }) => {
  if (!messages.length) {
    return <p className="text-xs text-slate-400 italic">Aucun message d’exécution pour cet onglet.</p>;
  }
  return (
    <div className="space-y-1.5 text-xs">
      {messages.map((m, idx) => {
        const badgeCls =
          m.level === 'error'
            ? 'text-rose-600 dark:text-rose-300 bg-rose-500/10 border-rose-500/30'
            : m.level === 'warning'
              ? 'text-amber-600 dark:text-amber-300 bg-amber-500/10 border-amber-500/30'
              : m.level === 'success'
                ? 'text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                : 'text-sky-600 dark:text-sky-300 bg-sky-500/10 border-sky-500/30';
        return (
          <div
            key={idx}
            className={`px-3 py-2 rounded-md border flex items-start justify-between gap-3 ${
              darkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold uppercase ${badgeCls}`}>
                  {m.level}
                </span>
                <span className="font-mono text-[10px] text-slate-400">{m.engine}</span>
              </div>
              <p className="text-xs break-words">{m.text}</p>
            </div>
            <span className="text-[10px] font-mono text-slate-400 shrink-0">
              {new Date(m.timestamp).toLocaleTimeString()}
            </span>
          </div>
        );
      })}
    </div>
  );
};
