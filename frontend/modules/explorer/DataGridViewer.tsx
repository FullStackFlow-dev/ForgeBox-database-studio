import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  KeyRound,
  Lock,
  Plus,
  Search,
  Send,
} from 'lucide-react';
import type { SQLResultSet } from '../../shared/types';
import { api } from '../../services/api/client';
import { useI18n } from '../../shared/i18n';

interface DataGridViewerProps {
  connectionId: string;
  resultSet: SQLResultSet;
  darkMode: boolean;
  onRefreshData?: () => void;
}

export const DataGridViewer: React.FC<DataGridViewerProps> = ({
  connectionId,
  resultSet,
  darkMode,
  onRefreshData,
}) => {
  const { t } = useI18n();
  const [filterText, setFilterText] = useState('');
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [editValue, setEditValue] = useState('');
  const [addingRow, setAddingRow] = useState(false);
  const [newRowValues, setNewRowValues] = useState<Record<string, string>>({});
  const [localRows, setLocalRows] = useState<unknown[][]>(resultSet.rows);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [pushingMirah, setPushingMirah] = useState(false);
  const [colWidths, setColWidths] = useState<Record<number, number>>({});
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState<number>(1);
  const resizingRef = useRef<{ colIdx: number; startX: number; startWidth: number } | null>(null);

  // Sync if resultSet changes
  React.useEffect(() => {
    setLocalRows(resultSet.rows);
    setEditingCell(null);
    setSortCol(null);
    setPage(1);
    setColWidths({});
  }, [resultSet]);

  React.useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const r = resizingRef.current;
      if (!r) return;
      const next = Math.max(80, Math.min(640, r.startWidth + (e.clientX - r.startX)));
      setColWidths((prev) => ({ ...prev, [r.colIdx]: next }));
    };
    const onUp = () => {
      if (resizingRef.current) {
        resizingRef.current = null;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  const indexedRows = useMemo(() => {
    let items = localRows.map((row, originalIndex) => ({ row, originalIndex }));

    if (filterText.trim()) {
      const q = filterText.trim().toLowerCase();
      items = items.filter(({ row }) =>
        row.some((cell) => String(cell ?? 'null').toLowerCase().includes(q)),
      );
    }

    if (sortCol !== null) {
      items = [...items].sort((a, b) => {
        const va = a.row[sortCol];
        const vb = b.row[sortCol];
        if (va === vb) return 0;
        if (va === null || va === undefined) return sortAsc ? -1 : 1;
        if (vb === null || vb === undefined) return sortAsc ? 1 : -1;
        if (typeof va === 'number' && typeof vb === 'number') {
          return sortAsc ? va - vb : vb - va;
        }
        return sortAsc
          ? String(va).localeCompare(String(vb))
          : String(vb).localeCompare(String(va));
      });
    }
    return items;
  }, [localRows, filterText, sortCol, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(indexedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return indexedRows.slice(start, start + pageSize);
  }, [indexedRows, safePage, pageSize]);

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setStatusNote(label);
      setTimeout(() => setStatusNote(null), 1800);
    } catch {
      setStatusNote('Copie impossible');
      setTimeout(() => setStatusNote(null), 1800);
    }
  }

  function startResize(e: React.PointerEvent, colIdx: number) {
    e.stopPropagation();
    e.preventDefault();
    const th = (e.currentTarget.parentElement as HTMLElement | null);
    const startWidth = colWidths[colIdx] ?? th?.getBoundingClientRect().width ?? 160;
    resizingRef.current = { colIdx, startX: e.clientX, startWidth };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }

  function handleSort(colIdx: number) {
    if (sortCol === colIdx) {
      if (sortAsc) setSortAsc(false);
      else setSortCol(null);
    } else {
      setSortCol(colIdx);
      setSortAsc(true);
    }
  }

  function startEdit(rowIdx: number, colIdx: number, currentVal: unknown) {
    if (resultSet.readOnly || !resultSet.tableName) return;
    setEditingCell({ rowIdx, colIdx });
    setEditValue(currentVal === null || currentVal === undefined ? '' : String(currentVal));
  }

  async function commitEdit(originalIndex: number, colIdx: number) {
    if (!resultSet.tableName) return;
    const col = resultSet.columns[colIdx];
    try {
      const res = await api.updateCell({
        connectionId,
        schemaName: resultSet.schemaName,
        tableName: resultSet.tableName,
        rowIndex: originalIndex,
        columnName: col.name,
        value: editValue === '' && !col.required ? null : editValue,
      });
      setLocalRows((prev) =>
        prev.map((r, idx) =>
          idx === originalIndex ? r.map((c, cIdx) => (cIdx === colIdx ? res.updatedValue : c)) : r,
        ),
      );
      setStatusNote(`Updated ${col.name} in row #${originalIndex + 1}`);
      setTimeout(() => setStatusNote(null), 2500);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setEditingCell(null);
    }
  }

  async function handleInsertRow(e: React.FormEvent) {
    e.preventDefault();
    if (!resultSet.tableName) return;
    try {
      await api.addRow({
        connectionId,
        schemaName: resultSet.schemaName,
        tableName: resultSet.tableName,
        values: newRowValues,
      });
      setAddingRow(false);
      setNewRowValues({});
      onRefreshData?.();
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Failed to insert row');
    }
  }

  function downloadBlob(content: string, mime: string, ext: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${resultSet.tableName || 'query_result'}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportCsv() {
    const header = resultSet.columns.map((c) => `"${c.name.replace(/"/g, '""')}"`).join(',');
    const body = indexedRows
      .map(({ row }) =>
        row
          .map((cell) => {
            if (cell === null || cell === undefined) return '';
            return `"${String(cell).replace(/"/g, '""')}"`;
          })
          .join(','),
      )
      .join('\n');
    downloadBlob(`${header}\n${body}`, 'text/csv;charset=utf-8;', 'csv');
  }

  function exportExcel() {
    const header = resultSet.columns.map((c) => c.name).join('\t');
    const body = indexedRows
      .map(({ row }) =>
        row.map((cell) => (cell === null || cell === undefined ? '' : String(cell).replace(/\t/g, ' '))).join('\t'),
      )
      .join('\n');
    downloadBlob(`${header}\n${body}`, 'application/vnd.ms-excel;charset=utf-8;', 'xls');
  }

  function exportJson() {
    const objs = indexedRows.map(({ row }) => {
      const obj: Record<string, unknown> = {};
      resultSet.columns.forEach((c, idx) => {
        obj[c.name] = row[idx];
      });
      return obj;
    });
    downloadBlob(JSON.stringify(objs, null, 2), 'application/json', 'json');
  }

  function exportXml() {
    const rowsXml = indexedRows
      .map(({ row }) => {
        const fields = resultSet.columns
          .map((c, idx) => {
            const val = row[idx] === null || row[idx] === undefined ? '' : String(row[idx]);
            const escaped = val.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            return `    <${c.name}>${escaped}</${c.name}>`;
          })
          .join('\n');
        return `  <row>\n${fields}\n  </row>`;
      })
      .join('\n');
    downloadBlob(`<?xml version="1.0" encoding="UTF-8"?>\n<dataset>\n${rowsXml}\n</dataset>`, 'application/xml', 'xml');
  }

  function exportParquetBundle() {
    const bundle = {
      format: 'parquet-columnar-manifest-v1',
      table: resultSet.tableName || 'query_result',
      schema: resultSet.columns.map((c) => ({ name: c.name, type: c.typeName, nullable: !c.required })),
      rowCount: indexedRows.length,
      columns: Object.fromEntries(
        resultSet.columns.map((c, idx) => [c.name, indexedRows.map(({ row }) => row[idx])]),
      ),
    };
    downloadBlob(JSON.stringify(bundle, null, 2), 'application/octet-stream', 'parquet.json');
  }

  function exportPdfPrint() {
    window.print();
  }

  async function handlePushRest() {
    setPushingMirah(true);
    try {
      const res = await api.pushToMirah({
        connectionId,
        tableName: resultSet.tableName,
        columns: resultSet.columns,
        rows: indexedRows.map((i) => i.row),
      });
      const log = res.log;
      setStatusNote(
        log.ok
          ? `REST Push: ${log.rowCount} rows sent (HTTP ${log.httpStatus})`
          : `REST HTTP ${log.httpStatus}: ${log.responsePreview.slice(0, 60)}`,
      );
      setTimeout(() => setStatusNote(null), 4500);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Push failed');
    } finally {
      setPushingMirah(false);
    }
  }

  const borderCls = darkMode ? 'border-slate-700' : 'border-slate-200';
  const headerBg = darkMode ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700';

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Data toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b text-xs ${borderCls} ${
          darkMode ? 'bg-slate-900 text-slate-300' : 'bg-white text-slate-600'
        }`}
      >
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
                setPage(1);
              }}
              placeholder={t('grid.filter')}
              className={`pl-7 pr-2.5 py-1 rounded border text-xs outline-none w-48 ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-100 focus:border-sky-500'
                  : 'bg-slate-50 border-slate-300 text-slate-800 focus:border-sky-600'
              }`}
            />
          </div>
          <span className="text-slate-400 tabular-nums">
            {indexedRows.length} / {localRows.length} {t('grid.rows_unit')}
          </span>
          {!resultSet.readOnly && resultSet.tableName && (
            <span className="text-[11px] text-sky-600 dark:text-sky-400">
              {t('grid.double_click')}
            </span>
          )}
          {statusNote && (
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium">
              {statusNote}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!resultSet.readOnly && resultSet.tableName && onRefreshData && (
            <button
              onClick={() => setAddingRow((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-sky-600/40 text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('grid.add_row')}
            </button>
          )}
          <button
            onClick={handlePushRest}
            disabled={pushingMirah || indexedRows.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-medium cursor-pointer"
            title={t('grid.push_tip')}
          >
            <Send className="w-3 h-3" />
            {pushingMirah ? t('grid.sending') : t('grid.push_rest')}
          </button>
          <select
            aria-label={t('grid.export')}
            defaultValue=""
            onChange={(e) => {
              const fmt = e.target.value;
              e.target.value = '';
              if (fmt === 'csv') exportCsv();
              else if (fmt === 'excel') exportExcel();
              else if (fmt === 'json') exportJson();
              else if (fmt === 'xml') exportXml();
              else if (fmt === 'parquet') exportParquetBundle();
              else if (fmt === 'pdf') exportPdfPrint();
            }}
            className={`px-2 py-1 rounded border text-xs cursor-pointer outline-none ${
              darkMode
                ? 'bg-slate-800 border-slate-700 text-slate-200'
                : 'bg-white border-slate-300 text-slate-700'
            }`}
          >
            <option value="" disabled>
              {t('grid.export')}
            </option>
            <option value="csv">{t('grid.export_csv')}</option>
            <option value="excel">{t('grid.export_excel')}</option>
            <option value="json">{t('grid.export_json')}</option>
            <option value="xml">{t('grid.export_xml')}</option>
            <option value="parquet">{t('grid.export_parquet')}</option>
            <option value="pdf">{t('grid.export_pdf')}</option>
          </select>
        </div>
      </div>

      {/* Add Row form */}
      {addingRow && (
        <form
          onSubmit={handleInsertRow}
          className={`p-2.5 border-b flex flex-wrap items-end gap-2 text-xs ${borderCls} ${
            darkMode ? 'bg-slate-800/80' : 'bg-sky-50/60'
          }`}
        >
          {resultSet.columns.map((col) => (
            <label key={col.name} className="flex flex-col gap-0.5">
              <span className="text-[11px] font-medium text-slate-500">
                {col.name} ({col.typeName})
              </span>
              <input
                type="text"
                placeholder={col.primaryKey ? 'auto' : 'value'}
                value={newRowValues[col.name] ?? ''}
                onChange={(e) =>
                  setNewRowValues((prev) => ({ ...prev, [col.name]: e.target.value }))
                }
                className={`px-2 py-1 rounded border text-xs w-32 ${
                  darkMode
                    ? 'bg-slate-900 border-slate-700 text-slate-100'
                    : 'bg-white border-slate-300 text-slate-800'
                }`}
              />
            </label>
          ))}
          <button
            type="submit"
            className="px-3 py-1 rounded bg-sky-600 text-white font-medium hover:bg-sky-700 cursor-pointer"
          >
            {t('grid.insert')}
          </button>
          <button
            type="button"
            onClick={() => setAddingRow(false)}
            className="px-2.5 py-1 rounded border border-slate-400/40 hover:bg-slate-500/10 cursor-pointer"
          >
            {t('grid.cancel')}
          </button>
        </form>
      )}

      {/* Grid Table */}
      <div className="flex-1 overflow-auto cb-scrollbar">
        <table className="w-full border-collapse text-xs font-mono">
          <thead className="sticky top-0 z-10">
            <tr>
              <th
                className={`w-10 px-2 py-1.5 text-right border-b border-r select-none font-sans font-semibold ${borderCls} ${headerBg}`}
              >
                #
              </th>
              {resultSet.columns.map((col, idx) => {
                const colWidth = colWidths[idx];
                return (
                  <th
                    key={`${col.name}-${idx}`}
                    onClick={() => handleSort(idx)}
                    style={colWidth ? { width: colWidth, minWidth: colWidth, maxWidth: colWidth } : undefined}
                    className={`relative px-2.5 py-1.5 text-left border-b border-r select-none cursor-pointer whitespace-nowrap group ${borderCls} ${headerBg}`}
                  >
                    <div className="flex items-center justify-between gap-2 pr-1.5">
                      <div className="flex items-center gap-1.5 font-sans min-w-0 truncate">
                        {col.primaryKey && <KeyRound className="w-3 h-3 text-amber-500 shrink-0" />}
                        {col.masked && (
                          <span title="Masked by Dynamic RBAC PII Policy">
                            <Lock className="w-3 h-3 text-rose-500 shrink-0" />
                          </span>
                        )}
                        <span className="font-semibold truncate">{col.label || col.name}</span>
                        <span className="text-[10px] font-normal text-slate-400 shrink-0">
                          {col.typeName}
                        </span>
                      </div>
                      {sortCol === idx ? (
                        sortAsc ? (
                          <ArrowUp className="w-3 h-3 text-sky-500 shrink-0" />
                        ) : (
                          <ArrowDown className="w-3 h-3 text-sky-500 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-0 group-hover:opacity-40 shrink-0" />
                      )}
                    </div>
                    <div
                      onPointerDown={(e) => startResize(e, idx)}
                      onClick={(e) => e.stopPropagation()}
                      title="Redimensionner la colonne"
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-sky-500/60"
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {indexedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={resultSet.columns.length + 1}
                  className="px-4 py-8 text-center font-sans text-slate-400"
                >
                  {t('grid.no_rows')}
                </td>
              </tr>
            ) : (
              pagedRows.map(({ row, originalIndex }, displayIdx) => {
                const absIdx = (safePage - 1) * pageSize + displayIdx;
                const copyRowJson = () => {
                  const obj: Record<string, unknown> = {};
                  resultSet.columns.forEach((c, ci) => {
                    obj[c.name] = row[ci];
                  });
                  copyText(JSON.stringify(obj, null, 2), `Ligne #${absIdx + 1} copiée (JSON)`);
                };
                return (
                  <tr
                    key={originalIndex}
                    className={`group/row ${
                      darkMode
                        ? displayIdx % 2 === 0
                          ? 'bg-slate-900'
                          : 'bg-slate-900/60'
                        : displayIdx % 2 === 0
                          ? 'bg-white'
                          : 'bg-slate-50/70'
                    } hover:bg-sky-500/10`}
                  >
                    <td
                      className={`px-2 py-1 text-right border-b border-r text-slate-400 select-none whitespace-nowrap ${borderCls}`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={copyRowJson}
                          title="Copier la ligne (JSON)"
                          className="opacity-0 group-hover/row:opacity-100 p-0.5 rounded hover:bg-sky-500/20 text-slate-400 hover:text-sky-500 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <span>{absIdx + 1}</span>
                      </span>
                    </td>
                    {resultSet.columns.map((col, colIdx) => {
                      const val = row[colIdx];
                      const isEditing =
                        editingCell?.rowIdx === originalIndex && editingCell?.colIdx === colIdx;
                      const isNum = col.dataKind === 'NUMERIC';
                      const isBool = col.dataKind === 'BOOLEAN';
                      const colWidth = colWidths[colIdx];

                      return (
                        <td
                          key={colIdx}
                          onDoubleClick={() => startEdit(originalIndex, colIdx, val)}
                          style={colWidth ? { width: colWidth, minWidth: colWidth, maxWidth: colWidth } : undefined}
                          className={`group/cell relative px-2.5 py-1 border-b border-r max-w-xs truncate ${borderCls} ${
                            isNum ? 'text-right' : 'text-left'
                          } ${!resultSet.readOnly ? 'cursor-text' : ''}`}
                          title={val === null || val === undefined ? 'NULL' : String(val)}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              onBlur={() => commitEdit(originalIndex, colIdx)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitEdit(originalIndex, colIdx);
                                if (e.key === 'Escape') setEditingCell(null);
                              }}
                              className={`w-full px-1 py-0.5 rounded border outline-none ${
                                darkMode
                                  ? 'bg-slate-800 border-sky-500 text-white'
                                  : 'bg-white border-sky-600 text-slate-900'
                              }`}
                            />
                          ) : (
                            <div className="flex items-center justify-between gap-1 min-w-0">
                              <span className="truncate flex-1">
                                {val === null || val === undefined ? (
                                  <span className="italic text-slate-400">[NULL]</span>
                                ) : isBool ? (
                                  <span
                                    className={`inline-block px-1.5 py-0.2 rounded text-[11px] font-sans font-medium ${
                                      val
                                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                        : 'bg-slate-500/15 text-slate-500'
                                    }`}
                                  >
                                    {String(val)}
                                  </span>
                                ) : (
                                  String(val)
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  copyText(
                                    val === null || val === undefined ? '' : String(val),
                                    `Cellule copiée`,
                                  );
                                }}
                                title="Copier la cellule"
                                className="opacity-0 group-hover/cell:opacity-100 p-0.5 rounded hover:bg-sky-500/20 text-slate-400 hover:text-sky-500 shrink-0 cursor-pointer"
                              >
                                <Copy className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {indexedRows.length > 0 && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1 border-t text-[11px] shrink-0 ${borderCls} ${
            darkMode ? 'bg-slate-900 text-slate-400' : 'bg-slate-50 text-slate-600'
          }`}
        >
          <div className="flex items-center gap-2 tabular-nums">
            <span>
              {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, indexedRows.length)} sur{' '}
              {indexedRows.length}
            </span>
            <select
              aria-label="Lignes par page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className={`px-1.5 py-0.5 rounded border text-[11px] outline-none ${
                darkMode
                  ? 'bg-slate-800 border-slate-700 text-slate-200'
                  : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
              <option value={250}>250 / page</option>
            </select>
          </div>

          <div className="flex items-center gap-1 tabular-nums">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1 rounded hover:bg-slate-500/15 disabled:opacity-30 cursor-pointer"
              title="Page précédente"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 font-mono">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1 rounded hover:bg-slate-500/15 disabled:opacity-30 cursor-pointer"
              title="Page suivante"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
