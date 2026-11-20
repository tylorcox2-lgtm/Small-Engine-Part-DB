import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Graph, ArrowsClockwise, Sparkle, CheckCircle, Warning, XCircle, Question, Funnel } from "@phosphor-icons/react";

const STATUS_META = {
  compatible: { icon: CheckCircle, cls: "border-emerald-500/60 text-emerald-300 bg-emerald-950/30", weight: "fill" },
  marginal: { icon: Warning, cls: "border-yellow-500/60 text-yellow-300 bg-yellow-950/30", weight: "fill" },
  incompatible: { icon: XCircle, cls: "border-red-500/60 text-red-300 bg-red-950/30", weight: "fill" },
  unknown: { icon: Question, cls: "border-zinc-500/60 text-zinc-400 bg-zinc-900/40", weight: "regular" },
};

const CATEGORY_LABEL = {
  block_piston: "Block ↔ Piston",
  block_head: "Block ↔ Head",
  crank_rod: "Crank ↔ Rod",
  rod_piston: "Rod ↔ Piston",
  piston_valve: "Piston ↔ Valve",
  cam_spring: "Cam ↔ Valve Spring",
  cam_lifter: "Cam ↔ Lifter",
  head_valve: "Head ↔ Valve",
};

export default function CompatibilityMatrix() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("all"); // all | issues_only

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.compatGet();
      setData(r);
    } catch (e) {
      setError(e?.response?.data?.detail || "Failed to load");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const build = async () => {
    setBuilding(true);
    setError(null);
    try {
      const r = await api.compatBuild();
      setData({ ...r, built: true });
    } catch (e) {
      setError(e?.response?.data?.detail || "Build failed");
    } finally {
      setBuilding(false);
    }
  };

  const grouped = useMemo(() => {
    if (!data?.checks) return {};
    const out = {};
    for (const c of data.checks) {
      let arr = (out[c.category] = out[c.category] || []);
      if (filter === "issues_only" && c.status === "compatible") continue;
      arr.push(c);
    }
    return out;
  }, [data, filter]);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="border-b border-zinc-800 bg-zinc-950 px-4 sm:px-6 py-4 flex flex-wrap items-center gap-3 sticky top-0 z-10">
        <Graph size={20} weight="fill" className="text-[#c5ff00]" />
        <div>
          <div className="data-label text-zinc-500">COMPATIBILITY MATRIX</div>
          <div className="text-lg sm:text-xl font-bold tracking-tight">Pairwise fitment & interference</div>
        </div>
        <div className="flex-1" />
        {data?.built && (
          <span className="data-label text-zinc-600 mr-2">
            built {data.built_at ? new Date(data.built_at).toLocaleString() : ""}
          </span>
        )}
        <select
          data-testid="compat-filter-select"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="bg-zinc-900 border border-zinc-800 px-2 py-1.5 text-xs mono uppercase outline-none rounded-sm"
        >
          <option value="all">all checks</option>
          <option value="issues_only">issues only</option>
        </select>
        {user?.role === "admin" && <button
          data-testid="compat-rebuild-btn"
          onClick={build}
          disabled={building}
          className="inline-flex items-center gap-2 bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-60 text-black px-4 py-2 rounded-sm text-sm font-medium"
        >
          {building ? (
            <><ArrowsClockwise size={14} className="animate-spin" /> <span className="ticker mono">BUILDING…</span></>
          ) : (
            <><Sparkle size={14} weight="fill" /> {data?.built ? "Rebuild" : "Build matrix"}</>
          )}
        </button>}
      </div>

      {error && (
        <div className="m-6 border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">{error}</div>
      )}

      <div className="flex-1 overflow-auto p-6">
        {loading && !data ? (
          <div className="text-zinc-500 mono text-sm">loading…</div>
        ) : !data?.built ? (
          <div className="text-center py-16 text-zinc-500">
            <Graph size={48} className="mx-auto mb-4 text-zinc-700" />
            <div className="data-label text-zinc-500 mb-2">NO MATRIX BUILT YET</div>
            <p className="text-sm max-w-md mx-auto px-4 break-words" data-testid="compat-empty-text">
              {user?.role === "admin"
                ? <>Hit "Build matrix" — the agent will read your blocks / cranks / rods / pistons / cams / heads / valves / springs tabs, run pairwise compatibility checks, and surface interference, clearance, and modification requirements.</>
                : <>The fitment matrix is being prepared. Check back soon for part-to-part compatibility checks.</>}
            </p>
          </div>
        ) : (
          <>
            {data.stats && (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
                <Stat label="TOTAL" value={data.stats.total} cls="text-white" />
                <Stat label="COMPATIBLE" value={data.stats.compatible} cls="text-emerald-300" />
                <Stat label="MARGINAL" value={data.stats.marginal} cls="text-yellow-300" />
                <Stat label="INCOMPATIBLE" value={data.stats.incompatible} cls="text-red-300" />
                <Stat label="UNKNOWN" value={data.stats.unknown} cls="text-zinc-400" />
              </div>
            )}
            {data.summary && (
              <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm mb-6">
                <div className="data-label text-zinc-500 mb-2">SUMMARY</div>
                <div className="text-sm text-zinc-200 leading-relaxed">{data.summary}</div>
              </div>
            )}

            {Object.entries(grouped).map(([cat, items]) => (
              <div key={cat} className="mb-6">
                <div className="data-label text-zinc-500 mb-2 flex items-center gap-2">
                  <Funnel size={12} />
                  {CATEGORY_LABEL[cat] || cat} · {items.length}
                </div>
                <div className="space-y-1.5">
                  {items.map((c, i) => <CheckCard key={i} check={c} />)}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function CheckCard({ check }) {
  const meta = STATUS_META[check.status] || STATUS_META.unknown;
  const Icon = meta.icon;
  return (
    <div className={`border rounded-sm p-3 flex items-start gap-3 ${meta.cls}`} data-testid={`compat-check-${check.category}`}>
      <Icon size={16} weight={meta.weight} className="flex-shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap text-xs mono">
          <span className="font-bold">{check.left?.label || "?"}</span>
          <span className="text-zinc-500">↔</span>
          <span className="font-bold">{check.right?.label || "?"}</span>
          <span className="text-[10px] uppercase tracking-wider text-zinc-500">[{check.status}]</span>
        </div>
        {check.rationale && (
          <div className="text-xs mt-1 leading-relaxed">{check.rationale}</div>
        )}
        {check.required_mods?.length > 0 && (
          <div className="text-[11px] mt-2 mono">
            <span className="data-label text-zinc-500 mr-2">REQUIRES</span>
            {check.required_mods.join(" · ")}
          </div>
        )}
        <div className="text-[10px] mono text-zinc-500 mt-1">
          {check.left?.tab}#{check.left?.row_index} · {check.right?.tab}#{check.right?.row_index}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, cls }) {
  return (
    <div className="border border-zinc-800 bg-zinc-950 p-3 rounded-sm">
      <div className="data-label text-zinc-500">{label}</div>
      <div className={`text-2xl font-bold mono mt-1 ${cls}`}>{value}</div>
    </div>
  );
}
