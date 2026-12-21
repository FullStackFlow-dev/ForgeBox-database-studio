import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eraser,
  Play,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  NotebookCellData,
  NotebookCellLanguage,
} from '../../shared/types';
import { useI18n } from '../../shared/i18n';
import {
  MonacoCodeEditor,
  type MonacoEditorHandle,
} from '../editor/MonacoCodeEditor';
import {
  MarkdownRenderer,
  MarkdownViewToggle,
  type MarkdownViewMode,
} from '../editor/MarkdownRenderer';
import { ExecutionConsole } from '../editor/ExecutionConsole';

interface NotebookCellProps {
  cell: NotebookCellData;
  index: number;
  totalCells: number;
  isExecuting: boolean;
  darkMode: boolean;
  onChangeSource: (id: string, source: string) => void;
  onChangeType: (
    id: string,
    cellType: 'code' | 'markdown',
    language?: NotebookCellLanguage,
  ) => void;
  onExecute: (id: string) => void;
  onClearOutput: (id: string) => void;
  onMove: (id: string, direction: 'up' | 'down') => void;
  onDelete: (id: string) => void;
}

const VALID_CODE_LANGS: NotebookCellLanguage[] = ['sql', 'python', 'json', 'shell', 'magic'];

export const NotebookCell: React.FC<NotebookCellProps> = ({
  cell,
  index,
  totalCells,
  isExecuting,
  darkMode,
  onChangeSource,
  onChangeType,
  onExecute,
  onClearOutput,
  onMove,
  onDelete,
}) => {
  const { t } = useI18n();
  const sourceText = Array.isArray(cell.source) ? cell.source.join('') : String(cell.source || '');
  const [mdMode, setMdMode] = useState<MarkdownViewMode>(
    cell.cell_type === 'markdown' && sourceText.trim().length > 0 ? 'preview' : 'split',
  );
  const editorRef = useRef<MonacoEditorHandle | null>(null);

  const rawLang = String(cell.metadata?.language || 'sql').toLowerCase() as NotebookCellLanguage;
  const lang: NotebookCellLanguage = VALID_CODE_LANGS.includes(rawLang) ? rawLang : 'sql';

  const editorHeight = useMemo(() => {
    const lines = Math.max(3, sourceText.split(/\r?\n/).length + 1);
    return Math.min(420, Math.max(88, lines * 20 + 20));
  }, [sourceText]);

  const borderCls = darkMode ? 'border-slate-800' : 'border-slate-200';
  const cardCls = darkMode ? 'bg-slate-900' : 'bg-white';

  const placeholder =
    cell.cell_type === 'markdown'
      ? t('nb.placeholder_md')
      : lang === 'python'
        ? t('nb.placeholder_python')
        : lang === 'json'
          ? 'Saisissez un document JSON à valider...'
          : lang === 'shell'
            ? 'Commande shell (bloquée sans kernel isolé)...'
            : lang === 'magic'
              ? 'Directive Jupyter magic (ex. %%sql ou %pip)...'
              : t('nb.placeholder_sql');

  const execBadge =
    cell.cell_type === 'markdown'
      ? 'MD'
      : isExecuting
        ? '[*]'
        : cell.execution_count !== null
          ? `[${cell.execution_count}]`
          : '[ ]';

  const hasErrorOutput = cell.outputs.some((o) => o.output_type === 'error');

  return (
    <div
      className={`group rounded-lg border transition-colors ${borderCls} ${cardCls} ${
        isExecuting ? 'ring-1 ring-sky-500/60' : hasErrorOutput ? 'border-rose-500/40' : ''
      }`}
    >
      {/* Cell header bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b text-[11px] ${borderCls} ${
          darkMode ? 'bg-slate-900/80' : 'bg-slate-50/80'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`font-mono font-bold w-9 text-center ${
              isExecuting
                ? 'text-amber-500'
                : hasErrorOutput
                  ? 'text-rose-500'
                  : cell.cell_type === 'markdown'
                    ? 'text-violet-500'
                    : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {execBadge}
          </span>

          <select
            aria-label="Langage de cellule"
            value={cell.cell_type === 'markdown' ? 'markdown' : lang}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'markdown') {
                setMdMode('split');
                onChangeType(cell.id, 'markdown');
              } else {
                onChangeType(cell.id, 'code', val as NotebookCellLanguage);
              }
            }}
            className={`px-1.5 py-0.5 rounded border font-mono text-[11px] outline-none cursor-pointer ${
              darkMode
                ? 'bg-slate-950 border-slate-700 text-slate-200'
                : 'bg-white border-slate-300 text-slate-800'
            }`}
          >
            <option value="sql">SQL</option>
            <option value="python">Python</option>
            <option value="json">JSON</option>
            <option value="shell">Shell</option>
            <option value="magic">Jupyter Magic</option>
            <option value="markdown">Markdown</option>
          </select>

          {cell.cell_type === 'code' && cell.metadata?.lastEngine && (
            <span className="px-1.5 py-0.5 rounded bg-slate-500/10 text-slate-500 dark:text-slate-400 font-mono text-[10px]">
              {cell.metadata.lastEngine}
            </span>
          )}

          {cell.cell_type === 'code' && typeof cell.metadata?.lastDurationMs === 'number' && (
            <span className="text-slate-400 font-mono tabular-nums">
              {cell.metadata.lastDurationMs} ms
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {cell.cell_type === 'code' ? (
            <>
              <button
                type="button"
                onClick={() => onExecute(cell.id)}
                disabled={isExecuting}
                title={t('nb.run_cell')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>{isExecuting ? t('nb.running') : t('nb.run_cell')}</span>
              </button>
              <button
                type="button"
                onClick={() => editorRef.current?.formatDocument()}
                title="Formater la cellule"
                className="p-1 rounded hover:bg-slate-500/15 text-slate-500 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
              </button>
              {cell.outputs.length > 0 && (
                <button
                  type="button"
                  onClick={() => onClearOutput(cell.id)}
                  title={t('nb.clear_output')}
                  className="p-1 rounded hover:bg-slate-500/15 text-slate-500 cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          ) : (
            <MarkdownViewToggle mode={mdMode} onChange={setMdMode} darkMode={darkMode} />
          )}

          <button
            type="button"
            onClick={() => onMove(cell.id, 'up')}
            disabled={index === 0}
            title={t('nb.move_up')}
            className="p-1 rounded hover:bg-slate-500/15 disabled:opacity-30 text-slate-500 cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMove(cell.id, 'down')}
            disabled={index >= totalCells - 1}
            title={t('nb.move_down')}
            className="p-1 rounded hover:bg-slate-500/15 disabled:opacity-30 text-slate-500 cursor-pointer"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(cell.id)}
            title={t('nb.delete_cell')}
            className="p-1 rounded hover:bg-rose-500/15 text-slate-500 hover:text-rose-500 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Cell editor or Markdown Source / Preview / Split */}
      <div className="p-2">
        {cell.cell_type === 'markdown' ? (
          mdMode === 'preview' ? (
            <div
              onDoubleClick={() => setMdMode('split')}
              className="p-2 cursor-text min-h-[2.5rem]"
            >
              <MarkdownRenderer
                source={sourceText}
                darkMode={darkMode}
                emptyHint={t('nb.placeholder_md')}
              />
            </div>
          ) : mdMode === 'split' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <div className={`rounded-md border overflow-hidden ${borderCls}`}>
                <MonacoCodeEditor
                  ref={editorRef}
                  value={sourceText}
                  onChange={(next) => onChangeSource(cell.id, next)}
                  language="markdown"
                  darkMode={darkMode}
                  height={Math.max(120, editorHeight)}
                  minimap={false}
                  lineNumbers="off"
                  placeholder={placeholder}
                />
              </div>
              <div
                className={`rounded-md border p-3 overflow-y-auto cb-scrollbar ${borderCls} ${
                  darkMode ? 'bg-slate-950/60' : 'bg-slate-50/60'
                }`}
                style={{ maxHeight: Math.max(160, editorHeight + 40) }}
              >
                <MarkdownRenderer
                  source={sourceText}
                  darkMode={darkMode}
                  emptyHint={t('nb.placeholder_md')}
                />
              </div>
            </div>
          ) : (
            <div className={`rounded-md border overflow-hidden ${borderCls}`}>
              <MonacoCodeEditor
                ref={editorRef}
                value={sourceText}
                onChange={(next) => onChangeSource(cell.id, next)}
                language="markdown"
                darkMode={darkMode}
                height={Math.max(100, editorHeight)}
                minimap={false}
                lineNumbers="off"
                placeholder={placeholder}
              />
            </div>
          )
        ) : (
          <div className={`rounded-md border overflow-hidden ${borderCls}`}>
            <MonacoCodeEditor
              ref={editorRef}
              value={sourceText}
              onChange={(next) => onChangeSource(cell.id, next)}
              onExecute={() => onExecute(cell.id)}
              language={lang}
              darkMode={darkMode}
              height={editorHeight}
              minimap={false}
              placeholder={placeholder}
            />
          </div>
        )}
      </div>

      {/* Cell outputs (rich Python/SQL/JSON/Error console) */}
      {cell.cell_type === 'code' && cell.outputs.length > 0 && (
        <div className={`px-3 pb-3 pt-2 border-t ${borderCls}`}>
          <ExecutionConsole outputs={cell.outputs} darkMode={darkMode} />
        </div>
      )}
    </div>
  );
};
