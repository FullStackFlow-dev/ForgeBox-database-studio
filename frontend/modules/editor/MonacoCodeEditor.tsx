import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import Editor, { loader, type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import type { NavigatorSchema } from '../../services/api/client';
import type { EditorLanguage } from '../../shared/types';
import {
  analyzeCodeDiagnostics,
  getMonacoLanguageId,
} from './executionDispatcher';

// Configure Monaco workers locally for offline / sandboxed Vite builds (monaco-editor 0.58+ exports)
if (typeof self !== 'undefined') {
  const win = self as typeof self & {
    MonacoEnvironment?: {
      getWorker: (_workerId: string, label: string) => Worker;
    };
  };
  if (!win.MonacoEnvironment) {
    win.MonacoEnvironment = {
      getWorker(_workerId: string, label: string) {
        if (label === 'json') {
          return new Worker(
            new URL('monaco-editor/language/json/json.worker.js', import.meta.url),
            { type: 'module' },
          );
        }
        return new Worker(
          new URL('monaco-editor/editor/editor.worker.js', import.meta.url),
          { type: 'module' },
        );
      },
    };
  }
}

loader.config({ monaco });

const SQL_KEYWORDS = [
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL OUTER JOIN',
  'CROSS JOIN', 'ON', 'GROUP BY', 'ORDER BY', 'ASC', 'DESC', 'LIMIT', 'OFFSET', 'HAVING',
  'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'CREATE TABLE', 'DROP TABLE',
  'ALTER TABLE', 'ADD COLUMN', 'IF EXISTS', 'IF NOT EXISTS', 'PRIMARY KEY', 'FOREIGN KEY',
  'DISTINCT', 'AS', 'AND', 'OR', 'NOT', 'NULL', 'IS NULL', 'IS NOT NULL', 'IN', 'BETWEEN',
  'LIKE', 'ILIKE', 'UNION', 'UNION ALL', 'WITH', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
  'EXPLAIN', 'DESCRIBE', 'SHOW TABLES', 'TRUNCATE', 'MERGE', 'BEGIN', 'COMMIT', 'ROLLBACK',
];

const SQL_FUNCTIONS = [
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'NULLIF', 'CAST', 'LOWER', 'UPPER',
  'TRIM', 'LENGTH', 'SUBSTRING', 'CONCAT', 'ROUND', 'ABS', 'NOW', 'CURRENT_TIMESTAMP',
  'CURRENT_DATE', 'DATE_TRUNC', 'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'LAG', 'LEAD',
];

const PYTHON_KEYWORDS = [
  'import', 'from', 'as', 'def', 'async', 'await', 'class', 'return', 'if', 'elif', 'else',
  'for', 'while', 'try', 'except', 'finally', 'with', 'raise', 'yield', 'lambda', 'pass',
  'break', 'continue', 'and', 'or', 'not', 'in', 'is', 'None', 'True', 'False', 'print',
  'len', 'range', 'dict', 'list', 'set', 'tuple', 'str', 'int', 'float', 'bool', 'enumerate',
  'zip', 'isinstance', 'os', 'json', 'asyncio', 'contextlib', 'array',
];

export interface MonacoEditorHandle {
  getSelectedText: () => string;
  formatDocument: () => void;
  openFind: () => void;
  focus: () => void;
}

interface MonacoCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onExecute?: (selectedOnly: boolean) => void;
  language?: EditorLanguage;
  schemas?: NavigatorSchema[];
  darkMode: boolean;
  minimap?: boolean;
  height?: string | number;
  lineNumbers?: 'on' | 'off';
  wordWrap?: 'on' | 'off';
  placeholder?: string;
  onCursorChange?: (pos: { line: number; column: number; selectionLength: number }) => void;
  readOnly?: boolean;
}

let sqlProviderRegistered = false;
let pyProviderRegistered = false;
let latestSchemasRef: NavigatorSchema[] = [];

function ensureCompletionProviders() {
  if (!sqlProviderRegistered) {
    sqlProviderRegistered = true;
    monaco.languages.registerCompletionItemProvider('sql', {
      triggerCharacters: ['.', ' '],
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        const lineBefore = model
          .getValueInRange({
            startLineNumber: position.lineNumber,
            startColumn: 1,
            endLineNumber: position.lineNumber,
            endColumn: position.column,
          })
          .trimEnd();
        const dotMatch = lineBefore.match(/([a-zA-Z0-9_]+)\.\s*[a-zA-Z0-9_]*$/);
        const suggestions: monaco.languages.CompletionItem[] = [];

        if (dotMatch) {
          const target = dotMatch[1].toLowerCase();
          for (const schema of latestSchemasRef) {
            if (schema.name.toLowerCase() === target) {
              for (const tbl of schema.tables) {
                suggestions.push({
                  label: tbl.name,
                  kind: monaco.languages.CompletionItemKind.Struct,
                  insertText: tbl.name,
                  detail: `${schema.name} · ${tbl.rowCount} rows`,
                  range,
                });
              }
            }
            for (const tbl of schema.tables) {
              if (tbl.name.toLowerCase() === target) {
                for (const col of tbl.columns) {
                  suggestions.push({
                    label: col.name,
                    kind: monaco.languages.CompletionItemKind.Field,
                    insertText: col.name,
                    detail: `${tbl.name}.${col.name} (${col.typeName})`,
                    range,
                  });
                }
              }
            }
          }
          if (suggestions.length > 0) return { suggestions };
        }

        for (const schema of latestSchemasRef) {
          for (const tbl of schema.tables) {
            suggestions.push({
              label: `${schema.name}.${tbl.name}`,
              kind: monaco.languages.CompletionItemKind.Struct,
              insertText: `${schema.name}.${tbl.name}`,
              detail: `${tbl.rowCount} rows`,
              range,
            });
            for (const col of tbl.columns) {
              suggestions.push({
                label: col.name,
                kind: monaco.languages.CompletionItemKind.Field,
                insertText: col.name,
                detail: `${tbl.name} · ${col.typeName}`,
                range,
              });
            }
          }
        }
        for (const kw of SQL_KEYWORDS) {
          suggestions.push({
            label: kw,
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: kw,
            detail: 'SQL Keyword',
            range,
          });
        }
        for (const fn of SQL_FUNCTIONS) {
          suggestions.push({
            label: `${fn}()`,
            kind: monaco.languages.CompletionItemKind.Function,
            insertText: `${fn}($0)`,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: 'SQL Function',
            range,
          });
        }
        return { suggestions };
      },
    });
  }

  if (!pyProviderRegistered) {
    pyProviderRegistered = true;
    monaco.languages.registerCompletionItemProvider('python', {
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        const suggestions: monaco.languages.CompletionItem[] = PYTHON_KEYWORDS.map((kw) => ({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: kw,
          detail: 'Python',
          range,
        }));
        return { suggestions };
      },
    });
  }
}

export const MonacoCodeEditor = React.forwardRef<MonacoEditorHandle, MonacoCodeEditorProps>(
  (
    {
      value,
      onChange,
      onExecute,
      language = 'sql',
      schemas = [],
      darkMode,
      minimap = false,
      height = '100%',
      lineNumbers = 'on',
      wordWrap = 'on',
      placeholder,
      onCursorChange,
      readOnly = false,
    },
    ref,
  ) => {
    const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
    const onExecuteRef = useRef(onExecute);
    const onCursorRef = useRef(onCursorChange);
    const [mountFailed, setMountFailed] = useState(false);

    useEffect(() => {
      onExecuteRef.current = onExecute;
    }, [onExecute]);

    useEffect(() => {
      onCursorRef.current = onCursorChange;
    }, [onCursorChange]);

    useEffect(() => {
      latestSchemasRef = schemas;
    }, [schemas]);

    const monacoLang = useMemo(() => getMonacoLanguageId(language), [language]);

    const formatSqlQuick = (src: string): string => {
      const keywords = [
        'SELECT', 'FROM', 'WHERE', 'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN', 'JOIN',
        'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'OFFSET', 'UNION ALL', 'UNION',
      ];
      let out = src.trim().replace(/[ \t]+/g, ' ');
      for (const kw of keywords) {
        const re = new RegExp(`\\s+(${kw})\\b`, 'gi');
        out = out.replace(re, `\n${kw}`);
      }
      return out;
    };

    useImperativeHandle(ref, () => ({
      getSelectedText() {
        const ed = editorRef.current;
        if (!ed) return '';
        const model = ed.getModel();
        const selection = ed.getSelection();
        if (!model || !selection || selection.isEmpty()) return '';
        return model.getValueInRange(selection);
      },
      formatDocument() {
        const ed = editorRef.current;
        if (!ed) return;
        if (monacoLang === 'json') {
          try {
            const parsed = JSON.parse(ed.getValue());
            const pretty = JSON.stringify(parsed, null, 2);
            ed.setValue(pretty);
            onChange(pretty);
            return;
          } catch {
            // Leave invalid JSON intact
          }
        }
        if (monacoLang === 'sql') {
          const formatted = formatSqlQuick(ed.getValue());
          if (formatted !== ed.getValue()) {
            ed.setValue(formatted);
            onChange(formatted);
          }
          return;
        }
        ed.getAction('editor.action.formatDocument')?.run();
      },
      openFind() {
        editorRef.current?.getAction('actions.find')?.run();
      },
      focus() {
        editorRef.current?.focus();
      },
    }));

    // Update diagnostics markers live
    useEffect(() => {
      const ed = editorRef.current;
      const model = ed?.getModel();
      if (!model) return;
      const diags = analyzeCodeDiagnostics(value, language);
      const markers: monaco.editor.IMarkerData[] = diags.map((d) => ({
        severity:
          d.severity === 'error'
            ? monaco.MarkerSeverity.Error
            : d.severity === 'warning'
              ? monaco.MarkerSeverity.Warning
              : monaco.MarkerSeverity.Info,
        startLineNumber: d.startLineNumber,
        startColumn: d.startColumn,
        endLineNumber: d.endLineNumber,
        endColumn: d.endColumn,
        message: d.message,
        code: d.code,
        source: d.source,
      }));
      monaco.editor.setModelMarkers(model, 'forgebox-dispatcher', markers);
    }, [value, language]);

    const handleMount: OnMount = (editor) => {
      editorRef.current = editor;
      ensureCompletionProviders();

      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
        const selection = editor.getSelection();
        const hasSelection = Boolean(selection && !selection.isEmpty());
        onExecuteRef.current?.(hasSelection);
      });

      editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.Enter, () => {
        const selection = editor.getSelection();
        const hasSelection = Boolean(selection && !selection.isEmpty());
        onExecuteRef.current?.(hasSelection);
      });

      editor.onDidChangeCursorPosition((e) => {
        const sel = editor.getSelection();
        const model = editor.getModel();
        const selLen = sel && model && !sel.isEmpty() ? model.getValueInRange(sel).length : 0;
        onCursorRef.current?.({
          line: e.position.lineNumber,
          column: e.position.column,
          selectionLength: selLen,
        });
      });

      editor.onDidChangeCursorSelection((e) => {
        const model = editor.getModel();
        const selLen = model && !e.selection.isEmpty() ? model.getValueInRange(e.selection).length : 0;
        onCursorRef.current?.({
          line: e.selection.positionLineNumber,
          column: e.selection.positionColumn,
          selectionLength: selLen,
        });
      });
    };

    if (mountFailed) {
      return (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey || e.shiftKey) && e.key === 'Enter') {
              e.preventDefault();
              onExecute?.(false);
            }
          }}
          spellCheck={false}
          placeholder={placeholder}
          readOnly={readOnly}
          className={`w-full h-full p-3 font-mono text-xs outline-none resize-none ${
            darkMode
              ? 'bg-slate-950 text-slate-100 placeholder:text-slate-600'
              : 'bg-white text-slate-900 placeholder:text-slate-400'
          }`}
        />
      );
    }

    return (
      <div className={`relative flex-1 w-full h-full min-h-0 ${darkMode ? 'bg-[#1e1e1e]' : 'bg-white'}`}>
        {!value && placeholder && (
          <div className="pointer-events-none absolute top-2 left-14 right-4 z-10 font-mono text-xs text-slate-400/70 truncate">
            {placeholder}
          </div>
        )}
        <Editor
          height={height}
          language={monacoLang}
          theme={darkMode ? 'vs-dark' : 'vs'}
          value={value}
          onChange={(next) => onChange(next ?? '')}
          onMount={handleMount}
          loading={
            <div
              className={`w-full h-full flex items-center justify-center text-xs font-mono ${
                darkMode ? 'text-slate-500 bg-slate-950' : 'text-slate-400 bg-white'
              }`}
            >
              Chargement de l’éditeur...
            </div>
          }
          options={{
            readOnly,
            fontSize: 13,
            lineHeight: 20,
            fontFamily:
              'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
            lineNumbers,
            minimap: { enabled: minimap },
            wordWrap,
            automaticLayout: true,
            scrollBeyondLastLine: false,
            tabSize: 2,
            insertSpaces: true,
            autoIndent: 'full',
            autoClosingBrackets: 'always',
            autoClosingQuotes: 'always',
            bracketPairColorization: { enabled: true },
            folding: true,
            find: { addExtraSpaceOnTop: false, autoFindInSelection: 'multiline' },
            multiCursorModifier: 'alt',
            suggestOnTriggerCharacters: true,
            quickSuggestions: true,
            renderLineHighlight: 'all',
            padding: { top: 8, bottom: 8 },
            scrollbar: {
              verticalScrollbarSize: 10,
              horizontalScrollbarSize: 10,
            },
          }}
          beforeMount={() => {
            try {
              ensureCompletionProviders();
            } catch {
              setMountFailed(true);
            }
          }}
        />
      </div>
    );
  },
);

MonacoCodeEditor.displayName = 'MonacoCodeEditor';
