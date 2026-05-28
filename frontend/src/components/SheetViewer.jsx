import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { ArrowsClockwise, MagnifyingGlass, FloppyDisk, X, PencilSimple, FunnelSimple, Plus } from "@phosphor-icons/react";

export default function SheetViewer({ tabName, onCreateApproval }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(null); // { row, col }
  const [editValue, setEditValue] = useState("");
  const [busyCell, setBusyCell] = useState(null);
  const [stagingRow, setStagingRow] = useState(false);
  const [newRow, setNewRow] = useState([]);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 50;

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await api.tabData(tabName);
      setData(d);
      setPage(0);
    } catch (e) {
      setError(e?.response?.data?.detail || "Failed to load tab");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setQuery("");
    setEditing(null);
    setStagingRow(false);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabName]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const all = data.rows.map((row, i) => ({ row, i }));
    if (!query) return all;
    const q = query.toLowerCase();
    return all.filter(({ row }) => row.some((c) => String(c).toLowerCase().includes(q)));
  }, [data, query]);

  const paged = useMemo(() => {
    return filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  }, [filtered, page]);

  const beginEdit = (row, col, value) => {
    setEditing({ row, col });
    setEditValue(value ?? "");
  };

  const stageEdit = async () => {
    if (!editing || !data) return;
    const header = data.headers[editing.col];
    const oldValue = data.rows[editing.row][editing.col];
    if (oldValue === editValue) {
      setEditing(null);
      return;
    }
    try {
      setBusyCell(`${editing.row}-${editing.col}`);
      await api.createApproval({
        tab_name: tabName,
        row_index: editing.row + 1, // 1-based data row
        operation: "update",
        cell_updates: { [header]: editValue },
        rationale: "Manual edit",
        source: "user",
        confidence: "OEM Verified",
      });
      // Optimistically reflect locally
      const next = { ...data };
      next.rows = data.rows.map((r, i) =>
        i === editing.row ? r.map((c, j) => (j === editing.col ? editValue : c)) : r
      );
      setData(next);
      onCreateApproval?.();
      setEditing(null);
    } catch (e) {
      setError(e?.response?.data?.detail || "Failed to stage edit");
    } finally {
      setBusyCell(null);
    }
  };

  const stageNewRow = async () => {
    try {
      await api.createApproval({
        tab_name: tabName,
        row_index: 0,
        operation: "append",
        new_row: newRow.map((v) => v ?? ""),
        rationale: "Manual new row",
        source: "user",
        confidence: "OEM Verified",
      });
      onCreateApproval?.();
      setStagingRow(false);
      setNewRow([]);
    } catch (e) {
      setError(e?.response?.data?.detail || "Failed to stage row");
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Header bar */}
      <div className="border-b border-zinc-800 bg-zinc-950/80 px-6 py-4 flex items-center gap-4 sticky top-0 z-20">
        <div className="min-w-0">
          <div className="data-label text-zinc-500">CURRENT TAB</div>
          <div className="text-xl font-bold tracking-tight mono text-white" style={{ fontFamily: "IBM Plex Mono" }}>
            {tabName}
          </div>
        </div>
        <div className="flex-1 flex items-center justify-end gap-3">
          <div className="text-xs mono text-zinc-500">
            {data ? `${filtered.length} / ${data.row_count} rows · ${data.headers.length} cols` : ""}
          </div>
          <div className="flex items-center gap-2 border border-zinc-800 bg-zinc-900/40 px-2 py-1.5 rounded-sm w-72">
            <MagnifyingGlass size={14} className="text-zinc-500" />
            <input
              data-testid="row-search-input"
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="filter rows…"
              className="bg-transparent text-sm flex-1 outline-none placeholder:text-zinc-600 mono"
            />
          </div>
          <button
            data-testid="add-row-btn"
            onClick={() => {
              setStagingRow(true);
              setNewRow(Array(data?.headers.length || 0).fill(""));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-700 hover:bg-zinc-800 rounded-sm text-sm transition-colors"
          >
            <Plus size={14} /> New row
          </button>
          <button
            data-testid="reload-tab-btn"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-700 hover:bg-zinc-800 rounded-sm text-sm transition-colors"
          >
            <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} /> Reload
          </button>
        </div>
      </div>

      {error && (
        <div className="m-6 border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">{error}</div>
      )}

      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-zinc-500">
          <span className="ticker mono">FETCHING SHEET…</span>
        </div>
      ) : !data ? null : (
        <div className="flex-1 overflow-auto">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 bg-zinc-950 z-10">
              <tr>
                <th className="px-3 py-2.5 text-left border-b border-zinc-800 text-zinc-500 mono w-12">#</th>
                {data.headers.map((h, i) => (
                  <th
                    key={`${h}-${i}`}
                    className="px-3 py-2.5 text-left border-b border-zinc-800 text-zinc-400 data-label whitespace-nowrap"
                  >
                    {h || `col_${i + 1}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stagingRow && (
                <tr className="bg-blue-950/20 border-b border-blue-900/40">
                  <td className="px-3 py-2 text-blue-400 mono text-xs">NEW</td>
                  {data.headers.map((h, j) => (
                    <td key={j} className="px-1 py-1 border-r border-zinc-900">
                      <input
                        data-testid={`new-row-input-${j}`}
                        className="w-full bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-sm mono outline-none focus:border-blue-500"
                        value={newRow[j] ?? ""}
                        onChange={(e) => {
                          const next = [...newRow];
                          next[j] = e.target.value;
                          setNewRow(next);
                        }}
                      />
                    </td>
                  ))}
                  <td className="px-2">
                    <div className="flex gap-1">
                      <button onClick={stageNewRow} className="px-2 py-1 bg-blue-600 hover:bg-blue-500 rounded-sm text-xs" data-testid="confirm-new-row-btn">
                        Stage
                      </button>
                      <button onClick={() => setStagingRow(false)} className="px-2 py-1 border border-zinc-700 hover:bg-zinc-800 rounded-sm text-xs">
                        Cancel
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              {paged.map(({ row, i }, idx) => {
                return (
                  <tr key={`r-${i}`} className="border-b border-zinc-900 hover:bg-zinc-900/40">
                    <td className="px-3 py-2 text-zinc-500 mono text-xs w-12">{i + 1}</td>
                    {data.headers.map((h, j) => {
                      const cell = row[j] ?? "";
                      const isEditing = editing && editing.row === i && editing.col === j;
                      const isBusy = busyCell === `${i}-${j}`;
                      return (
                        <td
                          key={j}
                          onDoubleClick={() => beginEdit(i, j, cell)}
                          className={`px-3 py-1.5 border-r border-zinc-900 cell-edit mono align-top text-zinc-200 max-w-[280px]`}
                        >
                          {isEditing ? (
                            <div className="flex items-center gap-1">
                              <input
                                autoFocus
                                value={editValue}
                                onChange={(e) => setEditValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") stageEdit();
                                  if (e.key === "Escape") setEditing(null);
                                }}
                                className="flex-1 bg-zinc-900 border border-blue-500 px-2 py-1 text-xs mono outline-none"
                                data-testid={`edit-input-${i}-${j}`}
                              />
                              <button onClick={stageEdit} className="text-blue-400 hover:text-white" data-testid={`save-cell-${i}-${j}`}>
                                <FloppyDisk size={14} />
                              </button>
                              <button onClick={() => setEditing(null)} className="text-zinc-500 hover:text-white">
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between group">
                              <span className="truncate text-xs whitespace-pre-wrap break-words">
                                {cell || <span className="text-zinc-700">—</span>}
                              </span>
                              <PencilSimple
                                size={11}
                                className="opacity-0 group-hover:opacity-60 text-zinc-500"
                              />
                              {isBusy && <span className="ticker mono text-xs text-blue-400 ml-2">SAVING</span>}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="text-center py-12 text-zinc-600 mono text-sm">no rows match filter</div>
          )}
        </div>
      )}

      {/* Pagination */}
      {data && filtered.length > PAGE_SIZE && (
        <div className="border-t border-zinc-800 bg-zinc-950 px-6 py-2 flex items-center justify-between text-xs mono text-zinc-500">
          <div>
            page {page + 1} / {Math.ceil(filtered.length / PAGE_SIZE)}
          </div>
          <div className="flex gap-2">
            <button
              data-testid="prev-page-btn"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-3 py-1 border border-zinc-700 hover:bg-zinc-800 rounded-sm disabled:opacity-30"
            >
              ← prev
            </button>
            <button
              data-testid="next-page-btn"
              onClick={() => setPage((p) => Math.min(Math.ceil(filtered.length / PAGE_SIZE) - 1, p + 1))}
              disabled={(page + 1) * PAGE_SIZE >= filtered.length}
              className="px-3 py-1 border border-zinc-700 hover:bg-zinc-800 rounded-sm disabled:opacity-30"
            >
              next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
