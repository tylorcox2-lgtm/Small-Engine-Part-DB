import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Check, X, ListChecks, ArrowsClockwise } from "@phosphor-icons/react";

const CONF = {
  "OEM Verified": "border-emerald-500/50 text-emerald-300",
  "Manufacturer Verified": "border-emerald-500/50 text-emerald-300",
  "Dyno Verified": "border-[#c5ff00]/50 text-[#c5ff00]",
  "Community Verified": "border-yellow-500/50 text-yellow-300",
  Estimated: "border-orange-500/50 text-orange-300",
  Unverified: "border-red-500/50 text-red-300",
};

const STATUS_CLS = {
  pending: "border-[#c5ff00]/40 text-[#c5ff00]",
  applied: "border-emerald-500/40 text-emerald-300",
  rejected: "border-zinc-500/40 text-zinc-300",
};

export default function ApprovalQueue({ onChange }) {
  const [filter, setFilter] = useState("pending");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState({});
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.approvals(filter);
      setItems(r.items || []);
    } catch (e) {
      setError(e?.response?.data?.detail || "Failed to load");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const act = async (id, action) => {
    setBusy((b) => ({ ...b, [id]: action }));
    setError(null);
    try {
      if (action === "approve") await api.approve(id);
      else await api.reject(id);
      await load();
      onChange?.();
    } catch (e) {
      setError(e?.response?.data?.detail || "Action failed");
    } finally {
      setBusy((b) => ({ ...b, [id]: null }));
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3">
        <ListChecks size={20} weight="fill" className="text-[#c5ff00]" />
        <div>
          <div className="data-label text-zinc-500">APPROVAL QUEUE</div>
          <div className="text-xl font-bold tracking-tight mono">staged changes</div>
        </div>
        <div className="flex-1" />
        <div className="flex border border-zinc-800 rounded-sm overflow-hidden">
          {["pending", "applied", "rejected"].map((s) => (
            <button
              key={s}
              data-testid={`approval-filter-${s}`}
              onClick={() => setFilter(s)}
              className={`px-3 py-1.5 text-xs mono uppercase transition-colors ${
                filter === s ? "bg-[#c5ff00] text-black" : "bg-zinc-950 text-zinc-400 hover:bg-zinc-900"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <button onClick={load} className="text-zinc-500 hover:text-white p-1.5 border border-zinc-800 rounded-sm" data-testid="reload-approvals-btn">
          <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {error && (
        <div className="m-6 border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">{error}</div>
      )}

      <div className="flex-1 overflow-y-auto p-6 space-y-3">
        {loading && items.length === 0 && (
          <div className="text-zinc-500 mono text-sm">loading…</div>
        )}
        {!loading && items.length === 0 && (
          <div className="text-center py-16 text-zinc-600">
            <div className="data-label text-zinc-700 mb-2">NO {filter.toUpperCase()} ITEMS</div>
            <div className="text-sm">Edits in the data viewer and AI audit fixes appear here.</div>
          </div>
        )}
        {items.map((it) => {
          const confCls = CONF[it.confidence] || CONF.Estimated;
          const statusCls = STATUS_CLS[it.status] || STATUS_CLS.pending;
          return (
            <div key={it.id} data-testid={`approval-${it.id}`} className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
              <div className="flex items-start justify-between gap-4 mb-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="mono text-xs text-zinc-400">{it.tab_name}</span>
                    <span className="text-zinc-700">·</span>
                    <span className="mono text-xs text-zinc-500 uppercase">{it.operation}</span>
                    {it.row_index > 0 && (
                      <>
                        <span className="text-zinc-700">·</span>
                        <span className="mono text-xs text-zinc-500">row {it.row_index}</span>
                      </>
                    )}
                    <span className={`mono text-[10px] px-2 py-0.5 border rounded-sm ${statusCls}`}>{it.status}</span>
                    <span className={`mono text-[10px] px-2 py-0.5 border rounded-sm ${confCls}`}>{it.confidence}</span>
                  </div>
                  <div className="mt-2 text-sm text-zinc-200">{it.rationale}</div>
                  {it.source && (
                    <div className="mt-1 mono text-xs text-zinc-500">source: {it.source}</div>
                  )}

                  {it.cell_updates && (
                    <div className="mt-3 border border-zinc-800 rounded-sm overflow-hidden">
                      <table className="w-full text-xs mono">
                        <thead>
                          <tr className="bg-zinc-900">
                            <th className="text-left px-3 py-1.5 data-label text-zinc-500">COLUMN</th>
                            <th className="text-left px-3 py-1.5 data-label text-zinc-500">NEW VALUE</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.entries(it.cell_updates).map(([k, v]) => (
                            <tr key={k} className="border-t border-zinc-800">
                              <td className="px-3 py-1.5 text-zinc-300">{k}</td>
                              <td className="px-3 py-1.5 text-[#c5ff00]">{v}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {it.new_row && it.new_row.length > 0 && (
                    <div className="mt-3 mono text-xs text-zinc-300 border border-zinc-800 p-2 rounded-sm bg-zinc-900/40 break-all">
                      {it.new_row.join(" | ")}
                    </div>
                  )}
                </div>

                {it.status === "pending" && (
                  <div className="flex flex-col gap-2 flex-shrink-0">
                    <button
                      data-testid={`approve-${it.id}`}
                      onClick={() => act(it.id, "approve")}
                      disabled={busy[it.id]}
                      className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white px-3 py-1.5 rounded-sm text-xs"
                    >
                      {busy[it.id] === "approve" ? <span className="ticker mono">APPLY…</span> : (<><Check size={14} weight="bold" /> Approve</>)}
                    </button>
                    <button
                      data-testid={`reject-${it.id}`}
                      onClick={() => act(it.id, "reject")}
                      disabled={busy[it.id]}
                      className="inline-flex items-center gap-1.5 border border-zinc-700 hover:bg-zinc-800 disabled:opacity-60 text-zinc-300 px-3 py-1.5 rounded-sm text-xs"
                    >
                      <X size={14} /> Reject
                    </button>
                  </div>
                )}
              </div>

              <div className="data-label text-zinc-600 mt-2">
                {new Date(it.created_at).toLocaleString()}
                {it.decided_at && ` · decided ${new Date(it.decided_at).toLocaleString()}`}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
