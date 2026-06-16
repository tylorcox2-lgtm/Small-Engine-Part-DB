import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { ShieldCheck, ArrowsClockwise } from "@phosphor-icons/react";
import { CONFIDENCE_TIERS, tierFromNum } from "@/lib/confidence";

export default function ConfidenceHeatmap() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.confidenceHeatmap();
      setData(r);
    } catch (e) {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Build sorted column union per tab
  const layout = useMemo(() => {
    if (!data) return null;
    const tabs = data.tabs || [];
    const out = tabs.map((tab) => {
      const cols = Object.keys((data.grid || {})[tab] || {});
      return { tab, cols, cells: (data.grid || {})[tab] || {} };
    });
    return out;
  }, [data]);

  const totalCells = layout ? layout.reduce((a, t) => a + Object.values(t.cells).reduce((s, c) => s + c.count, 0), 0) : 0;
  const tierCounts = useMemo(() => {
    const c = Object.fromEntries(CONFIDENCE_TIERS.map((t) => [t.label, 0]));
    if (!layout) return c;
    for (const t of layout) {
      for (const cell of Object.values(t.cells)) {
        if (cell.dominant && c[cell.dominant] !== undefined) c[cell.dominant] += cell.count;
      }
    }
    return c;
  }, [layout]);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3 sticky top-0 z-10">
        <ShieldCheck size={20} weight="fill" className="text-[#c5ff00]" />
        <div>
          <div className="data-label text-zinc-500">CONFIDENCE HEAT-MAP</div>
          <div className="text-xl font-bold tracking-tight">Database trust at a glance</div>
        </div>
        <div className="flex-1" />
        <button
          data-testid="heatmap-reload-btn"
          onClick={load}
          disabled={loading}
          className="text-zinc-500 hover:text-white p-1.5 border border-zinc-800 rounded-sm"
        >
          <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="overflow-auto p-6 flex-1">
        {/* Summary strip */}
        <div className="border border-zinc-800 bg-zinc-950 rounded-sm p-4 mb-6">
          <div className="data-label text-zinc-500 mb-3">DATABASE TRUST · {totalCells.toLocaleString()} tracked cells</div>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
            {CONFIDENCE_TIERS.map((t) => (
              <div key={t.label} className="border border-zinc-800 rounded-sm p-2" style={{ borderLeft: `4px solid ${t.border}` }}>
                <div className="data-label text-zinc-500">{t.short}</div>
                <div className={`text-2xl font-bold mono mt-1 ${t.text}`}>{tierCounts[t.label].toLocaleString()}</div>
              </div>
            ))}
          </div>
          {totalCells === 0 && (
            <div className="mt-4 text-center py-6 text-zinc-500 mono text-sm">
              no tracked cells yet — apply approvals (or run the Curator) to start building confidence data
            </div>
          )}
        </div>

        {layout && layout.some((t) => t.cols.length > 0) && (
          <div className="border border-zinc-800 bg-zinc-950 rounded-sm overflow-hidden">
            <div className="data-label text-zinc-500 px-4 py-3 border-b border-zinc-800">PER-COLUMN AVERAGE CONFIDENCE</div>
            <div className="space-y-0">
              {layout.map(({ tab, cols, cells }) => cols.length > 0 && (
                <div key={tab} className="grid grid-cols-[200px_1fr] border-b border-zinc-900 hover:bg-zinc-900/30">
                  <div className="px-4 py-3 mono text-xs text-zinc-200 border-r border-zinc-900 truncate">{tab}</div>
                  <div className="px-3 py-2 flex flex-wrap gap-1">
                    {cols.map((c) => {
                      const cell = cells[c];
                      const tier = tierFromNum(cell.avg_tier);
                      return (
                        <span
                          key={c}
                          title={`${c}\n${cell.count} cells · avg tier ${cell.avg_tier} · ${cell.dominant}`}
                          className="inline-flex items-center gap-1.5 px-2 py-1 border rounded-sm text-[10px] mono cursor-help"
                          style={tier ? { borderColor: tier.border, background: tier.bg } : { borderColor: "#3f3f46" }}
                        >
                          <span className={tier ? tier.text : "text-zinc-400"}>{c}</span>
                          <span className="text-zinc-500">{cell.count}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
