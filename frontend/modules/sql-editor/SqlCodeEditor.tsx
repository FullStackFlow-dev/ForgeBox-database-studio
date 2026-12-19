import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Columns3, Code2, FunctionSquare, Sparkles, Table2 } from 'lucide-react';
import type { NavigatorSchema } from '../../services/api/client';

interface SqlCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onExecute: () => void;
  schemas: NavigatorSchema[];
  darkMode: boolean;
}

interface CompletionItem {
  label: string;
  insertText: string;
  kind: 'KEYWORD' | 'SYNTAX' | 'FUNCTION' | 'TABLE' | 'COLUMN';
  detail?: string;
}

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'OUTER', 'CROSS', 'ON',
  'GROUP', 'BY', 'ORDER', 'ASC', 'DESC', 'LIMIT', 'OFFSET', 'INSERT', 'INTO', 'VALUES',
  'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'DROP', 'ALTER', 'ADD', 'IF', 'NOT',
  'EXISTS', 'PRIMARY', 'KEY', 'NULL', 'IS', 'AND', 'OR', 'IN', 'LIKE', 'ILIKE',
  'BETWEEN', 'AS', 'DISTINCT', 'SHOW', 'TABLES', 'DATABASES', 'DESCRIBE', 'EXPLAIN',
  'TRUE', 'FALSE', 'AUTO_INCREMENT', 'SERIAL', 'IDENTITY', 'DEFAULT', 'HAVING',
  'UNION', 'ALL', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'INTEGER', 'INT', 'BIGINT',
  'SMALLINT', 'VARCHAR', 'CHAR', 'TEXT', 'DECIMAL', 'NUMERIC', 'FLOAT', 'DOUBLE',
  'BOOLEAN', 'BOOL', 'DATE', 'TIME', 'TIMESTAMP',
]);

const SQL_FUNCTIONS = new Set([
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'NOW', 'CURRENT_TIMESTAMP', 'VERSION',
  'COALESCE', 'LOWER', 'UPPER', 'LENGTH', 'SUBSTRING', 'TRIM', 'ROUND',
]);

const SYNTAX_TEMPLATES: CompletionItem[] = [
  {
    label: 'SELECT ... FROM ... WHERE ...',
    insertText: 'SELECT *\nFROM \nWHERE ;',
    kind: 'SYNTAX',
    detail: 'Query template',
  },
  {
    label: 'SELECT ... JOIN ... ON ...',
    insertText: 'SELECT a.*, b.*\nFROM  a\nJOIN  b ON a.id = b.id;',
    kind: 'SYNTAX',
    detail: 'Join query',
  },
  {
    label: 'GROUP BY ... ORDER BY ...',
    insertText: 'GROUP BY \nORDER BY  DESC',
    kind: 'SYNTAX',
    detail: 'Aggregation clause',
  },
  {
    label: 'INSERT INTO ... VALUES (...)',
    insertText: 'INSERT INTO  () VALUES ();',
    kind: 'SYNTAX',
    detail: 'Insert statement',
  },
  {
    label: 'UPDATE ... SET ... WHERE ...',
    insertText: 'UPDATE \nSET  = \nWHERE ;',
    kind: 'SYNTAX',
    detail: 'Update statement',
  },
  {
    label: 'CREATE TABLE ... (...)',
    insertText: 'CREATE TABLE  (\n  id INTEGER PRIMARY KEY AUTO_INCREMENT,\n  name VARCHAR(120) NOT NULL\n);',
    kind: 'SYNTAX',
    detail: 'DDL table creation',
  },
];

interface Token {
  text: string;
  type: 'comment' | 'string' | 'identifier' | 'number' | 'keyword' | 'function' | 'schemaObj' | 'operator' | 'plain';
}

function tokenizeSql(
  code: string,
  knownTables: Set<string>,
  knownColumns: Set<string>,
): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = code.length;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // Line comment --
    if (ch === '-' && next === '-') {
      const end = code.indexOf('\n', i);
      const sliceEnd = end === -1 ? len : end;
      tokens.push({ text: code.slice(i, sliceEnd), type: 'comment' });
      i = sliceEnd;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      const sliceEnd = end === -1 ? len : end + 2;
      tokens.push({ text: code.slice(i, sliceEnd), type: 'comment' });
      i = sliceEnd;
      continue;
    }

    // Single-quoted string
    if (ch === "'") {
      let j = i + 1;
      while (j < len) {
        if (code[j] === "'" && code[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (code[j] === "'") {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ text: code.slice(i, j), type: 'string' });
      i = j;
      continue;
    }

    // Double-quoted or backtick identifier
    if (ch === '"' || ch === '`') {
      const quote = ch;
      let j = i + 1;
      while (j < len && code[j] !== quote) j++;
      if (j < len) j++;
      tokens.push({ text: code.slice(i, j), type: 'identifier' });
      i = j;
      continue;
    }

    // Numbers
    if (/\d/.test(ch)) {
      let j = i;
      while (j < len && /[\d.]/.test(code[j])) j++;
      tokens.push({ text: code.slice(i, j), type: 'number' });
      i = j;
      continue;
    }

    // Words (keywords / functions / tables / columns)
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < len && /[a-zA-Z0-9_$]/.test(code[j])) j++;
      const word = code.slice(i, j);
      const upper = word.toUpperCase();
      const lower = word.toLowerCase();

      if (SQL_KEYWORDS.has(upper)) {
        tokens.push({ text: word, type: 'keyword' });
      } else if (SQL_FUNCTIONS.has(upper)) {
        tokens.push({ text: word, type: 'function' });
      } else if (knownTables.has(lower) || knownColumns.has(lower)) {
        tokens.push({ text: word, type: 'schemaObj' });
      } else {
        tokens.push({ text: word, type: 'plain' });
      }
      i = j;
      continue;
    }

    // Operators / punctuation
    if (/[=<>!+\-*/(),;.]/.test(ch)) {
      tokens.push({ text: ch, type: 'operator' });
      i++;
      continue;
    }

    // Whitespace / other
    let j = i;
    while (j < len && !/[-/'`"\d\w=<>!+*(),;.]/.test(code[j])) j++;
    if (j === i) j = i + 1;
    tokens.push({ text: code.slice(i, j), type: 'plain' });
    i = j;
  }

  return tokens;
}

export const SqlCodeEditor: React.FC<SqlCodeEditorProps> = ({
  value,
  onChange,
  onExecute,
  schemas,
  darkMode,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const [cursorPos, setCursorPos] = useState(0);
  const [popupOpen, setPopupOpen] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);

  // Build schema lookup sets & completion items
  const { knownTables, knownColumns, tableItems, columnItems } = useMemo(() => {
    const tSet = new Set<string>();
    const cSet = new Set<string>();
    const tItems: CompletionItem[] = [];
    const cItems: CompletionItem[] = [];
    const seenCols = new Set<string>();

    for (const schema of schemas) {
      tSet.add(schema.name.toLowerCase());
      for (const tbl of schema.tables) {
        tSet.add(tbl.name.toLowerCase());
        tItems.push({
          label: `${schema.name}.${tbl.name}`,
          insertText: `${schema.name}.${tbl.name}`,
          kind: 'TABLE',
          detail: `${tbl.rowCount} rows`,
        });
        for (const col of tbl.columns) {
          cSet.add(col.name.toLowerCase());
          const colKey = `${tbl.name}.${col.name}`;
          if (!seenCols.has(col.name.toLowerCase())) {
            seenCols.add(col.name.toLowerCase());
            cItems.push({
              label: col.name,
              insertText: col.name,
              kind: 'COLUMN',
              detail: `${tbl.name} · ${col.typeName}`,
            });
          } else {
            cItems.push({
              label: colKey,
              insertText: col.name,
              kind: 'COLUMN',
              detail: col.typeName,
            });
          }
        }
      }
    }
    return { knownTables: tSet, knownColumns: cSet, tableItems: tItems, columnItems: cItems };
  }, [schemas]);

  const tokens = useMemo(
    () => tokenizeSql(value, knownTables, knownColumns),
    [value, knownTables, knownColumns],
  );

  // Extract current word & preceding context for live syntax proposals
  const { prefix, dotPrefix, proposals, replaceStart } = useMemo(() => {
    const before = value.slice(0, cursorPos);
    const wordMatch = before.match(/([a-zA-Z0-9_."`]*)$/);
    const fullToken = wordMatch ? wordMatch[1] : '';
    const start = cursorPos - fullToken.length;

    const dotIdx = fullToken.lastIndexOf('.');
    const dPrefix = dotIdx !== -1 ? fullToken.slice(0, dotIdx).replace(/["`]/g, '') : '';
    const wPrefix = (dotIdx !== -1 ? fullToken.slice(dotIdx + 1) : fullToken).replace(/["`]/g, '');

    const textBeforeToken = before.slice(0, start).trimEnd();
    const lastKeywordsMatch = textBeforeToken.match(/([a-zA-Z]+(?:\s+[a-zA-Z]+)?)\s*$/);
    const contextPhrase = lastKeywordsMatch ? lastKeywordsMatch[1].toUpperCase() : '';

    const expectTable = /\b(FROM|JOIN|INTO|UPDATE|DESCRIBE|DESC|DROP\s+TABLE|CREATE\s+TABLE)$/i.test(
      contextPhrase,
    );
    const expectColumn = /\b(SELECT|WHERE|ON|SET|AND|OR|GROUP\s+BY|ORDER\s+BY|HAVING)$/i.test(
      contextPhrase,
    );

    const allCandidates: CompletionItem[] = [];

    if (dPrefix) {
      const dParts = dPrefix.split('.');
      const targetSchema = dParts.length >= 2 ? dParts[0].toLowerCase() : undefined;
      const targetObj = (dParts.length >= 2 ? dParts[1] : dParts[0]).toLowerCase();

      if (!targetSchema) {
        // User typed "SCHEMA." -> list tables in that schema
        const matchingTables = tableItems.filter((t) =>
          t.label.toLowerCase().startsWith(`${targetObj}.`),
        );
        for (const t of matchingTables) {
          const shortName = t.label.split('.')[1];
          allCandidates.push({
            ...t,
            label: shortName,
            insertText: shortName,
          });
        }
      }

      // User typed "TABLE." or "SCHEMA.TABLE." -> list matching columns
      for (const schema of schemas) {
        if (!targetSchema && schema.name.toLowerCase() === targetObj) {
          for (const tbl of schema.tables) {
            if (!allCandidates.some((m) => m.label.toLowerCase() === tbl.name.toLowerCase())) {
              allCandidates.push({
                label: tbl.name,
                insertText: tbl.name,
                kind: 'TABLE',
                detail: `${tbl.rowCount} rows`,
              });
            }
          }
        }
        if (targetSchema && schema.name.toLowerCase() !== targetSchema) continue;
        for (const tbl of schema.tables) {
          if (tbl.name.toLowerCase() === targetObj) {
            for (const col of tbl.columns) {
              allCandidates.push({
                label: col.name,
                insertText: col.name,
                kind: 'COLUMN',
                detail: col.typeName,
              });
            }
          }
        }
      }
      // Fallback: if alias like "a.", show all columns
      if (allCandidates.length === 0) {
        allCandidates.push(...columnItems);
      }
    } else if (expectTable) {
      allCandidates.push(...tableItems);
      for (const kw of ['WHERE', 'JOIN', 'LEFT JOIN', 'ORDER BY', 'GROUP BY', 'LIMIT']) {
        allCandidates.push({ label: kw, insertText: kw, kind: 'KEYWORD', detail: 'SQL clause' });
      }
    } else if (expectColumn) {
      allCandidates.push(...columnItems);
      for (const fn of SQL_FUNCTIONS) {
        allCandidates.push({ label: `${fn}()`, insertText: `${fn}(`, kind: 'FUNCTION', detail: 'Aggregate / scalar' });
      }
      allCandidates.push(...tableItems);
      for (const kw of SQL_KEYWORDS) {
        allCandidates.push({ label: kw, insertText: kw, kind: 'KEYWORD' });
      }
    } else {
      allCandidates.push(...SYNTAX_TEMPLATES);
      for (const kw of SQL_KEYWORDS) {
        allCandidates.push({ label: kw, insertText: kw, kind: 'KEYWORD' });
      }
      for (const fn of SQL_FUNCTIONS) {
        allCandidates.push({ label: `${fn}()`, insertText: `${fn}(`, kind: 'FUNCTION', detail: 'SQL function' });
      }
      allCandidates.push(...tableItems, ...columnItems);
    }

    const q = wPrefix.toLowerCase();
    const filtered = allCandidates.filter((item) => {
      if (!q) return true;
      return item.label.toLowerCase().includes(q) || item.insertText.toLowerCase().includes(q);
    });

    // Prioritize startsWith matches
    filtered.sort((a, b) => {
      const aStarts = a.label.toLowerCase().startsWith(q) ? 0 : 1;
      const bStarts = b.label.toLowerCase().startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return 0;
    });

    const deduped: CompletionItem[] = [];
    const seen = new Set<string>();
    for (const item of filtered) {
      const key = `${item.kind}:${item.label}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(item);
      }
      if (deduped.length >= 12) break;
    }

    return {
      prefix: wPrefix,
      dotPrefix: dPrefix,
      proposals: deduped,
      replaceStart: dotIdx !== -1 ? start + dotIdx + 1 : start,
    };
  }, [value, cursorPos, tableItems, columnItems, schemas]);

  // Calculate popup position near caret
  const caretCoords = useMemo(() => {
    const before = value.slice(0, cursorPos);
    const lines = before.split('\n');
    const rowIdx = lines.length - 1;
    const colIdx = lines[rowIdx].length;
    const scrollTop = textareaRef.current?.scrollTop ?? 0;
    const scrollLeft = textareaRef.current?.scrollLeft ?? 0;
    return {
      top: Math.max(24, (rowIdx + 1) * 20 + 12 - scrollTop),
      left: Math.min(480, Math.max(12, colIdx * 7.2 + 12 - scrollLeft)),
    };
  }, [value, cursorPos]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [prefix, dotPrefix, proposals.length]);

  function syncScroll() {
    if (!textareaRef.current) return;
    if (preRef.current) {
      preRef.current.scrollTop = textareaRef.current.scrollTop;
      preRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  }

  function applyCompletion(item: CompletionItem) {
    const before = value.slice(0, replaceStart);
    const after = value.slice(cursorPos);
    const spacer =
      item.kind === 'KEYWORD' && !after.startsWith(' ') && !after.startsWith('\n') ? ' ' : '';
    const next = `${before}${item.insertText}${spacer}${after}`;
    const nextCursor = before.length + item.insertText.length + spacer.length;
    onChange(next);
    setPopupOpen(false);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCursor, nextCursor);
        setCursorPos(nextCursor);
      }
    });
  }

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const nextVal = e.target.value;
    const pos = e.target.selectionStart ?? nextVal.length;
    onChange(nextVal);
    setCursorPos(pos);

    const before = nextVal.slice(0, pos);
    const typingWord = /[a-zA-Z0-9_.]$/.test(before);
    setPopupOpen(typingWord);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      setPopupOpen(false);
      onExecute();
      return;
    }

    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      setCursorPos(e.currentTarget.selectionStart ?? value.length);
      setPopupOpen(true);
      return;
    }

    if (popupOpen && proposals.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (i + 1) % proposals.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (i - 1 + proposals.length) % proposals.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        applyCompletion(proposals[selectedIdx] || proposals[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setPopupOpen(false);
        return;
      }
    }

    // Indent on Tab when popup is closed
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = e.currentTarget.selectionStart;
      const end = e.currentTarget.selectionEnd;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.setSelectionRange(start + 2, start + 2);
          setCursorPos(start + 2);
        }
      });
    }
  }

  function tokenClass(type: Token['type']): string {
    switch (type) {
      case 'keyword':
        return darkMode ? 'text-sky-400 font-semibold' : 'text-blue-600 font-semibold';
      case 'function':
        return darkMode ? 'text-violet-400 font-medium' : 'text-purple-600 font-medium';
      case 'string':
        return darkMode ? 'text-emerald-400' : 'text-emerald-700';
      case 'identifier':
        return darkMode ? 'text-teal-300' : 'text-teal-700';
      case 'number':
        return darkMode ? 'text-amber-400' : 'text-amber-700';
      case 'comment':
        return darkMode ? 'text-slate-500 italic' : 'text-slate-400 italic';
      case 'schemaObj':
        return darkMode ? 'text-cyan-300 font-medium' : 'text-cyan-700 font-medium';
      case 'operator':
        return darkMode ? 'text-rose-300' : 'text-rose-600';
      default:
        return darkMode ? 'text-slate-100' : 'text-slate-900';
    }
  }

  function proposalIcon(kind: CompletionItem['kind']) {
    switch (kind) {
      case 'TABLE':
        return <Table2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
      case 'COLUMN':
        return <Columns3 className="w-3.5 h-3.5 text-cyan-500 shrink-0" />;
      case 'FUNCTION':
        return <FunctionSquare className="w-3.5 h-3.5 text-violet-500 shrink-0" />;
      case 'SYNTAX':
        return <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
      default:
        return <Code2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />;
    }
  }

  const borderCls = darkMode ? 'border-slate-700' : 'border-slate-200';
  const lineCount = Math.max(1, value.split('\n').length);

  return (
    <div
      className={`relative h-full w-full flex ${
        darkMode ? 'bg-slate-950' : 'bg-white'
      }`}
    >
      {/* Line numbers gutter */}
      <div
        ref={gutterRef}
        className={`py-3 px-2.5 text-right font-mono text-xs leading-5 select-none border-r overflow-hidden ${borderCls} ${
          darkMode ? 'bg-slate-900/80 text-slate-500' : 'bg-slate-50 text-slate-400'
        }`}
      >
        {Array.from({ length: lineCount }, (_, i) => (
          <div key={i}>{i + 1}</div>
        ))}
      </div>

      {/* Synchronized Highlighting + Editable Textarea */}
      <div className="relative flex-1 min-w-0">
        <pre
          ref={preRef}
          aria-hidden="true"
          className="absolute inset-0 m-0 p-3 font-mono text-xs leading-5 whitespace-pre-wrap break-words overflow-auto pointer-events-none cb-scrollbar"
        >
          {tokens.map((tok, idx) => (
            <span key={idx} className={tokenClass(tok.type)}>
              {tok.text}
            </span>
          ))}
          {value.endsWith('\n') ? ' ' : ''}
        </pre>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onScroll={syncScroll}
          onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? 0)}
          onBlur={() => {
            setTimeout(() => setPopupOpen(false), 150);
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          placeholder="Saisissez une requête SQL SELECT, DDL ou DML... (Ctrl+Espace : suggestions, Ctrl+Entrée : exécuter)"
          style={{ caretColor: darkMode ? '#38bdf8' : '#0284c7' }}
          className="relative z-10 w-full h-full p-3 font-mono text-xs leading-5 bg-transparent text-transparent selection:bg-sky-500/25 outline-none resize-none overflow-auto cb-scrollbar whitespace-pre-wrap break-words"
        />

        {/* Live SQL Autocomplete / Syntax Proposals Popup */}
        {popupOpen && proposals.length > 0 && (
          <div
            style={{ top: caretCoords.top, left: caretCoords.left }}
            className={`absolute z-30 w-80 max-h-60 overflow-y-auto cb-scrollbar rounded-lg border shadow-xl text-xs ${
              darkMode
                ? 'bg-slate-900 border-slate-700 text-slate-100'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            <div
              className={`px-2.5 py-1 border-b text-[10px] font-semibold uppercase tracking-wider flex items-center justify-between ${
                darkMode
                  ? 'border-slate-800 bg-slate-950/60 text-slate-400'
                  : 'border-slate-100 bg-slate-50 text-slate-500'
              }`}
            >
              <span>SQL Syntax Proposals</span>
              <span>Tab / Enter</span>
            </div>
            {proposals.map((item, idx) => {
              const active = idx === selectedIdx;
              return (
                <button
                  key={`${item.kind}-${item.label}-${idx}`}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyCompletion(item);
                  }}
                  className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer ${
                    active
                      ? darkMode
                        ? 'bg-sky-600/30 text-sky-200'
                        : 'bg-sky-50 text-sky-900'
                      : darkMode
                        ? 'hover:bg-slate-800'
                        : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {proposalIcon(item.kind)}
                    <span className="font-mono truncate">{item.label}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    {item.detail || item.kind}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
