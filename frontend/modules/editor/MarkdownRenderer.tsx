import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Prism from 'prismjs';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-yaml';
import 'prismjs/components/prism-markup';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-markdown';
import { Check, Columns2, Copy, Eye, FileCode2 } from 'lucide-react';

interface MarkdownRendererProps {
  source: string;
  darkMode: boolean;
  emptyHint?: string;
  className?: string;
}

function isSafeUrl(url: string | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('#')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function resolvePrismLang(rawLang?: string): string {
  const norm = (rawLang || '').toLowerCase().trim();
  if (norm === 'py' || norm === 'python3' || norm === 'magic') return 'python';
  if (norm === 'sh' || norm === 'shell' || norm === 'zsh' || norm === 'console') return 'bash';
  if (norm === 'js') return 'javascript';
  if (norm === 'ts') return 'typescript';
  if (norm === 'yml') return 'yaml';
  if (norm === 'html' || norm === 'xml' || norm === 'svg') return 'markup';
  if (norm === 'md') return 'markdown';
  if (Prism.languages[norm]) return norm;
  return 'plaintext';
}

function tokenClassName(type: string, darkMode: boolean): string {
  switch (type) {
    case 'comment':
    case 'prolog':
    case 'doctype':
    case 'cdata':
      return darkMode ? 'text-slate-500 italic' : 'text-slate-400 italic';
    case 'punctuation':
      return darkMode ? 'text-slate-400' : 'text-slate-600';
    case 'property':
    case 'tag':
    case 'boolean':
    case 'number':
    case 'constant':
    case 'symbol':
      return darkMode ? 'text-amber-300' : 'text-amber-700';
    case 'selector':
    case 'attr-name':
    case 'string':
    case 'char':
    case 'builtin':
    case 'inserted':
      return darkMode ? 'text-emerald-300' : 'text-emerald-700';
    case 'operator':
    case 'entity':
    case 'url':
      return darkMode ? 'text-rose-300' : 'text-rose-600';
    case 'atrule':
    case 'attr-value':
    case 'keyword':
      return darkMode ? 'text-sky-400 font-semibold' : 'text-blue-600 font-semibold';
    case 'function':
    case 'class-name':
      return darkMode ? 'text-violet-300' : 'text-purple-700';
    case 'regex':
    case 'important':
    case 'variable':
      return darkMode ? 'text-cyan-300' : 'text-cyan-700';
    case 'deleted':
      return darkMode ? 'text-rose-400' : 'text-rose-700';
    default:
      return '';
  }
}

/**
 * Pure React rendering of Prism tokens — zero dangerouslySetInnerHTML.
 */
function renderPrismTokens(
  tokens: Array<string | Prism.Token>,
  darkMode: boolean,
  keyPrefix: string,
): React.ReactNode[] {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (typeof token === 'string') {
      return token;
    }
    const cls = tokenClassName(token.type, darkMode);
    if (typeof token.content === 'string') {
      return (
        <span key={key} className={cls}>
          {token.content}
        </span>
      );
    }
    if (Array.isArray(token.content)) {
      return (
        <span key={key} className={cls}>
          {renderPrismTokens(token.content as Array<string | Prism.Token>, darkMode, key)}
        </span>
      );
    }
    return (
      <span key={key} className={cls}>
        {renderPrismTokens([token.content], darkMode, key)}
      </span>
    );
  });
}

const CodeBlock: React.FC<{
  code: string;
  language?: string;
  darkMode: boolean;
}> = ({ code, language, darkMode }) => {
  const [copied, setCopied] = useState(false);
  const prismLang = resolvePrismLang(language);
  const displayLang = (language || 'text').toUpperCase();

  const rendered = useMemo(() => {
    const grammar = Prism.languages[prismLang];
    if (!grammar || prismLang === 'plaintext') return code;
    const tokens = Prism.tokenize(code, grammar);
    return renderPrismTokens(tokens, darkMode, 'tok');
  }, [code, prismLang, darkMode]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked in sandboxed iframe — silent fallback
    }
  };

  return (
    <div
      className={`my-2.5 rounded-lg border overflow-hidden ${
        darkMode ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-slate-900'
      }`}
    >
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800 bg-slate-900/95 text-[10px]">
        <span className="font-mono font-semibold tracking-wider text-slate-300">
          {displayLang}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span className="text-emerald-400">Copié</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copier</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto cb-scrollbar text-[12px] leading-5 font-mono text-slate-100 whitespace-pre">
        <code>{rendered}</code>
      </pre>
    </div>
  );
};

/**
 * VS Code-style safe GitHub Flavored Markdown renderer (react-markdown + remark-gfm + Prism).
 * Raw HTML is NOT parsed/injected. Links and images allow http:// and https:// only.
 */
export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  source,
  darkMode,
  emptyHint = 'Aucun contenu Markdown à afficher.',
  className = '',
}) => {
  if (!source.trim()) {
    return <p className="text-xs italic text-slate-400">{emptyHint}</p>;
  }

  const borderCls = darkMode ? 'border-slate-700' : 'border-slate-300';
  const textCls = darkMode ? 'text-slate-200' : 'text-slate-800';
  const headingCls = darkMode ? 'text-slate-50' : 'text-slate-900';

  return (
    <div className={`text-[13px] leading-relaxed break-words ${textCls} ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          h1: ({ children }) => (
            <h1 className={`text-xl font-bold mt-4 mb-2 pb-1.5 border-b ${borderCls} ${headingCls}`}>
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className={`text-lg font-bold mt-3.5 mb-2 pb-1 border-b ${borderCls} ${headingCls}`}>
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className={`text-base font-semibold mt-3 mb-1.5 ${headingCls}`}>{children}</h3>
          ),
          h4: ({ children }) => (
            <h4 className={`text-sm font-semibold mt-2.5 mb-1 ${headingCls}`}>{children}</h4>
          ),
          h5: ({ children }) => (
            <h5 className={`text-xs font-bold uppercase tracking-wide mt-2 mb-1 ${headingCls}`}>
              {children}
            </h5>
          ),
          h6: ({ children }) => (
            <h6 className="text-xs font-semibold text-slate-400 mt-2 mb-1">{children}</h6>
          ),
          p: ({ children }) => <p className="my-2 leading-6">{children}</p>,
          ul: ({ children, className: ulClass }) => (
            <ul
              className={`my-2 pl-5 space-y-1 ${
                ulClass?.includes('contains-task-list') ? 'list-none pl-1' : 'list-disc'
              }`}
            >
              {children}
            </ul>
          ),
          ol: ({ children }) => <ol className="my-2 pl-5 list-decimal space-y-1">{children}</ol>,
          li: ({ children, className: liClass }) => (
            <li className={liClass?.includes('task-list-item') ? 'flex items-start gap-2' : ''}>
              {children}
            </li>
          ),
          input: ({ type, checked }) => {
            if (type === 'checkbox') {
              return (
                <input
                  type="checkbox"
                  checked={Boolean(checked)}
                  readOnly
                  className="mt-1 accent-sky-500 rounded cursor-default"
                />
              );
            }
            return null;
          },
          blockquote: ({ children }) => (
            <blockquote
              className={`my-2.5 pl-3.5 pr-2 py-1.5 border-l-4 rounded-r ${
                darkMode
                  ? 'border-sky-500/70 bg-slate-900/70 text-slate-300'
                  : 'border-sky-500 bg-sky-50/70 text-slate-700'
              }`}
            >
              {children}
            </blockquote>
          ),
          hr: () => <hr className={`my-4 border-t ${borderCls}`} />,
          a: ({ href, children }) => {
            const safe = isSafeUrl(href);
            if (!safe) return <span>{children}</span>;
            return (
              <a
                href={safe}
                target={safe.startsWith('#') ? undefined : '_blank'}
                rel={safe.startsWith('#') ? undefined : 'noopener noreferrer'}
                className="text-sky-600 dark:text-sky-400 underline hover:text-sky-500"
              >
                {children}
              </a>
            );
          },
          img: ({ src, alt }) => {
            const safe = isSafeUrl(src);
            if (!safe || safe.startsWith('#')) return null;
            return (
              <img
                src={safe}
                alt={alt || ''}
                loading="lazy"
                className={`my-2 max-w-full rounded-md border ${borderCls}`}
              />
            );
          },
          table: ({ children }) => (
            <div className={`my-2.5 overflow-x-auto cb-scrollbar rounded-md border ${borderCls}`}>
              <table className="w-full text-xs border-collapse">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className={darkMode ? 'bg-slate-800 text-slate-100' : 'bg-slate-100 text-slate-800'}>
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className={`px-3 py-1.5 text-left font-semibold border-b border-r last:border-r-0 ${borderCls}`}>
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className={`px-3 py-1.5 border-b border-r last:border-r-0 align-top ${borderCls}`}>
              {children}
            </td>
          ),
          pre: ({ children }) => <>{children}</>,
          code: ({ className: codeClass, children }) => {
            const raw = String(children ?? '').replace(/\n$/, '');
            const langMatch = /language-([\w+-]+)/.exec(codeClass || '');
            const isBlock = Boolean(langMatch) || raw.includes('\n');
            if (isBlock) {
              return <CodeBlock code={raw} language={langMatch?.[1]} darkMode={true} />;
            }
            return (
              <code
                className={`px-1.5 py-0.5 rounded font-mono text-[12px] ${
                  darkMode
                    ? 'bg-slate-800 text-sky-300 border border-slate-700'
                    : 'bg-slate-100 text-sky-800 border border-slate-200'
                }`}
              >
                {raw}
              </code>
            );
          },
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
};

export type MarkdownViewMode = 'source' | 'preview' | 'split';

interface MarkdownViewToggleProps {
  mode: MarkdownViewMode;
  onChange: (mode: MarkdownViewMode) => void;
  darkMode: boolean;
}

export const MarkdownViewToggle: React.FC<MarkdownViewToggleProps> = ({
  mode,
  onChange,
  darkMode,
}) => {
  const items: Array<{ id: MarkdownViewMode; label: string; icon: React.ReactNode }> = [
    { id: 'source', label: 'Source', icon: <FileCode2 className="w-3 h-3" /> },
    { id: 'split', label: 'Split', icon: <Columns2 className="w-3 h-3" /> },
    { id: 'preview', label: 'Aperçu', icon: <Eye className="w-3 h-3" /> },
  ];

  return (
    <div
      className={`inline-flex items-center rounded border overflow-hidden text-[11px] ${
        darkMode ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'
      }`}
    >
      {items.map((item) => {
        const active = mode === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 font-medium cursor-pointer transition-colors ${
              active
                ? 'bg-sky-600 text-white'
                : darkMode
                  ? 'text-slate-300 hover:bg-slate-800'
                  : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
};
