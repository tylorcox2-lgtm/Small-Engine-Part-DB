import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";
import { ArrowsClockwise, MagnifyingGlass, FloppyDisk, X, PencilSimple, FunnelSimple, Plus, MagicWand, Globe, Image as ImageIcon, ShieldCheck } from "@phosphor-icons/react";
import DynoChart from "@/components/DynoChart";
import { confidenceStyle, CONFIDENCE_TIERS } from "@/lib/confidence";

const IMAGE_COL_RE = /(image|photo|picture|img|pic)\b/i;
const URL_RE = /^https?:\/\//i;

function isImageColumn(name) {
  return name && IMAGE_COL_RE.test(name);
}

function ImageCell({ url, onOpen, onDrop, uploading }) {
  const [dragging, setDragging] = useState(false);
  const [imgError, setImgError] = useState(false);
  const valid = url && URL_RE.test(url);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) onDrop?.(file);
      }}
      className={`relative border rounded-sm overflow-hidden transition-colors ${
        dragging ? "border-emerald-500 bg-emerald-950/30" : valid ? "border-zinc-800" : "border-dashed border-zinc-800"
      }`}
      style={{ width: 56, height: 56 }}
    >
      {valid && !imgError ? (
        <button onClick={() => onOpen(url)} className="block w-full h-full">
          <img
            src={url}
            alt="part"
            className="h-full w-full object-cover"
            loading="lazy"
            onError={() => setImgError(true)}
          />
        </button>
      ) : valid && imgError ? (
        <span className="mono text-[9px] text-zinc-500 flex items-center justify-center w-full h-full">broken</span>
      ) : (
        <div className="flex items-center justify-center w-full h-full text-zinc-700">
          <span className="text-[10px] mono">drop img</span>
        </div>
      )}
      {uploading && (
        <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
          <span className="ticker mono text-[9px] text-[#c5ff00]">UP</span>
        </div>
      )}
    </div>
  );
}

export default function SheetViewer({ tabName, onCreateApproval }) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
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
  const [researchRow, setResearchRow] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [findingImages, setFindingImages] = useState(false);
  const [uploadingCell, setUploadingCell] = useState(null);
  const [metadata, setMetadata] = useState({});  // key: `${row}-${col}` → meta
  const [confidenceFilter, setConfidenceFilter] = useState("all"); // all | unverified | low_only
  const PAGE_SIZE = 50;

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await api.tabData(tabName);
      setData(d);
      setPage(0);
      // Load metadata in parallel
      try {
        const meta = await api.cellMetadata(tabName);
        const map = {};
        for (const m of meta.items || []) {
          map[`${m.row_index - 1}-${m.column}`] = m;
        }
        setMetadata(map);
      } catch (e) {
        setMetadata({});
      }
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
    let result = all;
    if (query) {
      const q = query.toLowerCase();
      result = result.filter(({ row }) => row.some((c) => String(c).toLowerCase().includes(q)));
    }
    if (confidenceFilter !== "all") {
      result = result.filter(({ i }) => {
        // Check if any cell in row has the matching confidence
        return data.headers.some((h) => {
          const meta = metadata[`${i}-${h}`];
          if (confidenceFilter === "unverified") return !meta || meta.confidence === "Unverified";
          if (confidenceFilter === "low_only") return meta && ["Estimated", "Unverified"].includes(meta.confidence);
          return false;
        });
      });
    }
    return result;
  }, [data, query, confidenceFilter, metadata]);

  const paged = useMemo(() => {
    return filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  }, [filtered, page]);

  const beginEdit = (row, col, value) => {
    if (!isAdmin) return;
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
      <div className="border-b border-zinc-800 bg-zinc-950/80 px-4 sm:px-6 py-3 sm:py-4 flex flex-wrap items-center gap-3 sm:gap-4 sticky top-0 z-20">
        <div className="min-w-0 w-full sm:w-auto">
          <div className="data-label text-zinc-500">CURRENT TAB</div>
          <div className="text-lg sm:text-xl font-bold tracking-tight mono text-white break-all" style={{ fontFamily: "IBM Plex Mono" }}>
            {tabName}
          </div>
        </div>
        <div className="w-full sm:w-auto sm:flex-1 flex flex-wrap items-center justify-start sm:justify-end gap-2 sm:gap-3 min-w-0">
          <div className="text-xs mono text-zinc-500">
            {data ? `${filtered.length} / ${data.row_count} rows · ${data.headers.length} cols` : ""}
          </div>
          <div className="flex items-center gap-2 border border-zinc-800 bg-zinc-900/40 px-2 py-1.5 rounded-sm w-full sm:w-72">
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
          <select
            data-testid="confidence-filter-select"
            value={confidenceFilter}
            onChange={(e) => { setConfidenceFilter(e.target.value); setPage(0); }}
            className="bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-xs mono uppercase outline-none rounded-sm hover:border-zinc-700"
            title="Confidence filter"
          >
            <option value="all">all rows</option>
            <option value="low_only">weak only</option>
            <option value="unverified">unverified only</option>
          </select>
          {isAdmin && <><button
            data-testid="find-images-btn"
            onClick={async () => {
              setFindingImages(true);
              try {
                const r = await api.findImages({ tab: tabName, max_rows: 25, only_empty: true });
                onCreateApproval?.();
                await load();
                toast.success(r.summary, { description: `Image column: ${r.image_column}` });
              } catch (e) {
                toast.error(e?.response?.data?.detail || "Find images failed");
              } finally {
                setFindingImages(false);
              }
            }}
            disabled={findingImages}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-emerald-700 bg-emerald-900/30 hover:bg-emerald-900/60 disabled:opacity-60 text-emerald-200 rounded-sm text-sm transition-colors"
          >
            <ImageIcon size={14} weight="fill" /> {findingImages ? <span className="ticker mono">FINDING…</span> : "Find images"}
          </button>
          <button
            data-testid="add-row-btn"
            onClick={() => {
              setStagingRow(true);
              setNewRow(Array(data?.headers.length || 0).fill(""));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-700 hover:bg-zinc-800 rounded-sm text-sm transition-colors"
          >
            <Plus size={14} /> New row
          </button></>}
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
        <>
          {Object.keys(metadata).length > 0 && (
            <div className="border-b border-zinc-800 bg-zinc-950/60 px-4 sm:px-6 py-2 flex flex-wrap items-center gap-3 text-xs">
              <ShieldCheck size={12} className="text-[#c5ff00]" />
              <span className="data-label text-zinc-500">CONFIDENCE LEGEND</span>
              {CONFIDENCE_TIERS.map((t) => {
                const count = Object.values(metadata).filter((m) => m.confidence === t.label).length;
                if (count === 0) return null;
                return (
                  <span key={t.label} className="flex items-center gap-1.5 mono">
                    <span className="inline-block h-3 w-1" style={{ background: t.border }} />
                    <span className={`${t.text}`}>{t.short}</span>
                    <span className="text-zinc-500">{count}</span>
                  </span>
                );
              })}
              <span className="text-zinc-700 ml-auto">tracked: {Object.keys(metadata).length} cells</span>
            </div>
          )}
          <DynoChart headers={data.headers} rows={data.rows} />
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
                <th className="px-3 py-2.5 border-b border-zinc-800 w-10"></th>
              </tr>
            </thead>
            <tbody>
              {stagingRow && (
                <tr className="bg-[#c5ff00]/10 border-b border-[#c5ff00]/30">
                  <td className="px-3 py-2 text-[#c5ff00] mono text-xs">NEW</td>
                  {data.headers.map((h, j) => (
                    <td key={j} className="px-1 py-1 border-r border-zinc-900">
                      <input
                        data-testid={`new-row-input-${j}`}
                        className="w-full bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-sm mono outline-none focus:border-[#c5ff00]"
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
                      <button onClick={stageNewRow} className="px-2 py-1 bg-[#c5ff00] hover:bg-[#d4ff3a] rounded-sm text-xs" data-testid="confirm-new-row-btn">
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
                      const meta = metadata[`${i}-${data.headers[j]}`];
                      const tier = meta ? confidenceStyle(meta.confidence) : null;
                      const borderStyle = tier
                        ? { borderLeft: `3px solid ${tier.border}` }
                        : { borderLeft: "3px solid transparent" };
                      const tooltipParts = meta
                        ? [
                            `${data.headers[j]}: ${cell}`,
                            `${meta.confidence}`,
                            meta.source_url ? `source: ${meta.source_url}` : null,
                            meta.set_by ? `set by: ${meta.set_by}` : null,
                            meta.set_at ? `set at: ${new Date(meta.set_at).toLocaleString()}` : null,
                          ].filter(Boolean).join("\n")
                        : "";
                      return (
                        <td
                          key={j}
                          onDoubleClick={() => beginEdit(i, j, cell)}
                          title={tooltipParts}
                          style={borderStyle}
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
                                className="flex-1 bg-zinc-900 border border-[#c5ff00] px-2 py-1 text-xs mono outline-none"
                                data-testid={`edit-input-${i}-${j}`}
                              />
                              <button onClick={stageEdit} className="text-[#c5ff00] hover:text-white" data-testid={`save-cell-${i}-${j}`}>
                                <FloppyDisk size={14} />
                              </button>
                              <button onClick={() => setEditing(null)} className="text-zinc-500 hover:text-white">
                                <X size={14} />
                              </button>
                            </div>
                          ) : isImageColumn(data.headers[j]) ? (
                            <ImageCell
                              url={cell}
                              onOpen={setImagePreview}
                              uploading={uploadingCell === `${i}-${j}`}
                              onDrop={async (file) => {
                                try {
                                  setUploadingCell(`${i}-${j}`);
                                  const up = await api.uploadImage(file);
                                  await api.createApproval({
                                    tab_name: tabName,
                                    row_index: i + 1,
                                    operation: "update",
                                    cell_updates: { [data.headers[j]]: up.url },
                                    rationale: `Uploaded photo (${file.name}, ${(up.size / 1024).toFixed(0)} KB)`,
                                    source: "user-upload",
                                    confidence: "OEM Verified",
                                  });
                                  onCreateApproval?.();
                                } catch (e) {
                                  toast.error(e?.response?.data?.detail || "Upload failed");
                                } finally {
                                  setUploadingCell(null);
                                }
                              }}
                            />
                          ) : (
                            <div className="flex items-center justify-between group">
                              <span className="truncate text-xs whitespace-pre-wrap break-words">
                                {cell || <span className="text-zinc-700">—</span>}
                              </span>
                              {isAdmin && <PencilSimple
                                size={11}
                                className="opacity-0 group-hover:opacity-60 text-zinc-500"
                              />}
                              {isBusy && <span className="ticker mono text-xs text-[#c5ff00] ml-2">SAVING</span>}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-2 py-1 border-r border-zinc-900 align-top">
                      {isAdmin && <button
                        onClick={() => setResearchRow({ row, i, headers: data.headers })}
                        title="Deep research this row with the Curator"
                        className="text-zinc-600 hover:text-emerald-400 transition-colors"
                        data-testid={`research-row-${i}`}
                      >
                        <MagicWand size={14} weight="bold" />
                      </button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="text-center py-12 text-zinc-600 mono text-sm">no rows match filter</div>
          )}
        </div>
        </>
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

      {researchRow && (
        <ResearchRowModal
          tabName={tabName}
          rowInfo={researchRow}
          onClose={() => setResearchRow(null)}
          onStaged={() => {
            onCreateApproval?.();
            setResearchRow(null);
          }}
        />
      )}

      {imagePreview && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-8 cursor-zoom-out"
          onClick={() => setImagePreview(null)}
        >
          <img
            src={imagePreview}
            alt="enlarged part"
            className="max-h-[90vh] max-w-[90vw] object-contain border border-zinc-700"
          />
          <a
            href={imagePreview}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-6 left-1/2 -translate-x-1/2 mono text-xs text-[#c5ff00] hover:text-[#d4ff3a] underline px-3 py-1 bg-zinc-900/80 border border-zinc-700 rounded-sm"
          >
            open original ↗
          </a>
        </div>
      )}
    </div>
  );
}

function ResearchRowModal({ tabName, rowInfo, onClose, onStaged }) {
  const [extraQuery, setExtraQuery] = useState("");
  const [urls, setUrls] = useState([""]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const cleaned = urls.map((u) => u.trim()).filter(Boolean);
      const r = await api.agentResearchRow({
        tab_name: tabName,
        row_index: rowInfo.i + 1,
        extra_query: extraQuery.trim() || null,
        specific_urls: cleaned,
      });
      setResult(r);
    } catch (e) {
      setError(e?.response?.data?.detail || "Research failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" onClick={onClose}>
      <div className="bg-zinc-950 border border-zinc-700 rounded-sm max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-zinc-800 px-5 py-4 flex items-center gap-3 sticky top-0 bg-zinc-950">
          <Globe size={18} className="text-emerald-400" weight="fill" />
          <div className="flex-1 min-w-0">
            <div className="data-label text-emerald-400">DEEP-RESEARCH ROW</div>
            <div className="mono text-sm truncate">{tabName} · row {rowInfo.i + 1}</div>
          </div>
          <button onClick={onClose} className="text-zinc-500 hover:text-white" data-testid="research-modal-close-btn">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="border border-zinc-800 bg-zinc-900/40 p-3 rounded-sm">
            <div className="data-label text-zinc-500 mb-2">CURRENT ROW</div>
            <div className="space-y-0.5 max-h-32 overflow-y-auto">
              {rowInfo.headers.map((h, k) => (
                rowInfo.row[k] ? (
                  <div key={k} className="text-xs mono">
                    <span className="text-zinc-500">{h}:</span>{" "}
                    <span className="text-zinc-200">{rowInfo.row[k]}</span>
                  </div>
                ) : null
              ))}
            </div>
          </div>

          <div>
            <label className="data-label text-zinc-500 block mb-1">EXTRA SEARCH QUERY (OPTIONAL)</label>
            <input
              value={extraQuery}
              onChange={(e) => setExtraQuery(e.target.value)}
              placeholder="e.g. ARC 8350 connecting rod specifications"
              className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm"
              data-testid="research-extra-query-input"
            />
            <div className="text-[10px] text-zinc-600 mt-1">
              Leave blank to use the row data as the query. Agent will search your Trusted Sources first.
            </div>
          </div>

          <div>
            <label className="data-label text-zinc-500 block mb-1">SPECIFIC PRODUCT URLS (OPTIONAL · UP TO 5)</label>
            <div className="space-y-1.5">
              {urls.map((u, i) => (
                <div key={i} className="flex gap-1">
                  <input
                    value={u}
                    onChange={(e) => {
                      const next = [...urls];
                      next[i] = e.target.value;
                      setUrls(next);
                    }}
                    placeholder="https://arcracing.com/products/..."
                    className="flex-1 bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm"
                    data-testid={`research-url-input-${i}`}
                  />
                  {urls.length > 1 && (
                    <button onClick={() => setUrls(urls.filter((_, j) => j !== i))} className="px-2 text-zinc-500 hover:text-red-400">
                      <X size={14} />
                    </button>
                  )}
                </div>
              ))}
              {urls.length < 5 && (
                <button
                  onClick={() => setUrls([...urls, ""])}
                  className="text-xs text-[#c5ff00] hover:text-[#d4ff3a] mono"
                  data-testid="research-add-url-btn"
                >
                  + add another url
                </button>
              )}
            </div>
            <div className="text-[10px] text-zinc-600 mt-1">
              These get scraped first and treated as Manufacturer-Verified evidence.
            </div>
          </div>

          {error && (
            <div className="border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">{error}</div>
          )}

          {!result ? (
            <button
              onClick={submit}
              disabled={busy}
              className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white py-3 rounded-sm font-medium transition-colors inline-flex items-center justify-center gap-2"
              data-testid="research-row-submit-btn"
            >
              {busy ? <span className="ticker mono">RESEARCHING…</span> : (<><MagicWand size={16} weight="bold" /> Research &amp; stage updates</>)}
            </button>
          ) : (
            <div className="space-y-3">
              <div className="border border-emerald-900/40 bg-emerald-950/20 p-3 rounded-sm">
                <div className="data-label text-emerald-400">RESULT</div>
                <div className="text-sm mt-1 text-emerald-100">{result.summary}</div>
              </div>
              {result.staged?.length > 0 && (
                <div className="border border-zinc-800 bg-zinc-900/40 p-3 rounded-sm">
                  <div className="data-label text-zinc-500 mb-2">STAGED UPDATES · {result.staged.length}</div>
                  <div className="space-y-1.5 mono text-xs">
                    {result.staged.map((s, i) => (
                      <div key={i}>
                        <span className="text-zinc-500">{s.column}:</span>{" "}
                        <span className="text-zinc-300">{s.old || "(empty)"}</span> →{" "}
                        <span className="text-[#c5ff00]">{s.new}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {result.sources_used?.length > 0 && (
                <div className="border border-zinc-800 bg-zinc-900/40 p-3 rounded-sm">
                  <div className="data-label text-zinc-500 mb-2">SOURCES USED · {result.sources_used.length}</div>
                  <div className="space-y-1">
                    {result.sources_used.map((s, i) => (
                      <a key={i} href={s.url} target="_blank" rel="noreferrer" className="block text-xs text-[#c5ff00] hover:text-[#d4ff3a] truncate mono">
                        [{s.tier?.toUpperCase()}] {s.title || s.url}
                      </a>
                    ))}
                  </div>
                </div>
              )}
              <button
                onClick={() => { onStaged(); }}
                className="w-full bg-[#c5ff00] hover:bg-[#d4ff3a] text-black py-2.5 rounded-sm font-medium"
                data-testid="research-modal-done-btn"
              >
                Done — open Approval Queue
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
