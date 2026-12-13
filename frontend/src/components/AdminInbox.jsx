import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { TrayArrowDown, Star, ChatTeardropDots, WarningCircle, ArrowsClockwise, CheckCircle, X } from "@phosphor-icons/react";

export default function AdminInbox() {
  const [tab, setTab] = useState("suggestions");
  const [data, setData] = useState({ suggestions: [], ratings: { items: [], average: 0, count: 0 }, corrections: [] });
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [s, r, c] = await Promise.all([
        api.listSuggestions(),
        api.listRatings(),
        api.listCorrections(),
      ]);
      setData({ suggestions: s.items || [], ratings: r, corrections: c.items || [] });
    } catch (e) {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const markS = async (id, status) => { await api.markSuggestion(id, status); load(); };
  const markC = async (id, status) => { await api.markCorrection(id, status); load(); };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3 sticky top-0 z-10">
        <TrayArrowDown size={22} weight="fill" className="text-[#c5ff00]" />
        <div>
          <div className="data-label text-zinc-500">ADMIN INBOX</div>
          <div className="text-xl font-bold tracking-tight">User feedback & reports</div>
        </div>
        <div className="flex-1" />
        <button onClick={load} className="text-zinc-500 hover:text-white p-1.5 border border-zinc-800 rounded-sm" data-testid="inbox-reload-btn">
          <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="border-b border-zinc-800 bg-zinc-950/60 px-6 py-2 flex items-center gap-1">
        {[
          ["suggestions", `Suggestions · ${data.suggestions.length}`, ChatTeardropDots],
          ["ratings", `Ratings · ${data.ratings.count} (${data.ratings.average}/5)`, Star],
          ["corrections", `Corrections · ${data.corrections.length}`, WarningCircle],
        ].map(([k, label, Icon]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            data-testid={`inbox-tab-${k}`}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs mono rounded-sm transition-colors ${
              tab === k ? "bg-[#c5ff00] text-black" : "text-zinc-400 hover:bg-zinc-900"
            }`}
          >
            <Icon size={12} weight={tab === k ? "fill" : "regular"} />
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-3">
        {tab === "suggestions" && data.suggestions.map((s) => (
          <div key={s.id} className="border border-zinc-800 bg-zinc-950 rounded-sm p-4" data-testid={`suggestion-${s.id}`}>
            <div className="flex items-start gap-3">
              <ChatTeardropDots size={16} weight="fill" className="text-[#c5ff00] mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="text-sm text-zinc-100 leading-relaxed">{s.text}</div>
                <div className="mt-2 flex items-center gap-3 text-[10px] mono text-zinc-500">
                  <span>{s.email}</span>
                  <span>·</span>
                  <span>{new Date(s.created_at).toLocaleString()}</span>
                  {s.page && <><span>·</span><span>page: {s.page}</span></>}
                </div>
              </div>
              <select
                value={s.status}
                onChange={(e) => markS(s.id, e.target.value)}
                className="bg-zinc-900 border border-zinc-800 px-2 py-1 text-[10px] mono uppercase rounded-sm outline-none"
              >
                <option>new</option>
                <option>reviewed</option>
                <option>actioned</option>
                <option>dismissed</option>
              </select>
            </div>
          </div>
        ))}

        {tab === "ratings" && (
          <>
            {data.ratings.count > 0 && (
              <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm flex items-center gap-3">
                <Star size={28} weight="fill" className="text-yellow-400" />
                <div>
                  <div className="text-2xl font-bold mono">{data.ratings.average} / 5</div>
                  <div className="data-label text-zinc-500">{data.ratings.count} REVIEWS</div>
                </div>
              </div>
            )}
            {data.ratings.items.map((r) => (
              <div key={r.id} className="border border-zinc-800 bg-zinc-950 rounded-sm p-4">
                <div className="flex items-center gap-1 mb-1">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} size={14} weight={i < r.stars ? "fill" : "regular"} className={i < r.stars ? "text-yellow-400" : "text-zinc-700"} />
                  ))}
                </div>
                {r.review && <div className="text-sm text-zinc-100 mt-1">{r.review}</div>}
                <div className="mt-2 text-[10px] mono text-zinc-500">{r.email} · {new Date(r.created_at).toLocaleString()}</div>
              </div>
            ))}
          </>
        )}

        {tab === "corrections" && data.corrections.map((c) => (
          <div key={c.id} className="border border-zinc-800 bg-zinc-950 rounded-sm p-4">
            <div className="flex items-start gap-3">
              <WarningCircle size={16} weight="fill" className="text-orange-400 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="text-sm text-zinc-100">{c.description}</div>
                {(c.tab || c.column) && (
                  <div className="mt-1 mono text-xs text-zinc-400">
                    {c.tab && <span>tab: {c.tab}</span>}
                    {c.row_index && <span> · row {c.row_index}</span>}
                    {c.column && <span> · col {c.column}</span>}
                  </div>
                )}
                {c.proposed_value && <div className="mt-1 mono text-xs text-[#c5ff00]">proposed: {c.proposed_value}</div>}
                {c.source_url && <a href={c.source_url} target="_blank" rel="noreferrer" className="mt-1 block text-xs text-[#c5ff00] hover:text-[#d4ff3a] truncate">source: {c.source_url}</a>}
                <div className="mt-2 text-[10px] mono text-zinc-500">{c.email} · {new Date(c.created_at).toLocaleString()}</div>
              </div>
              <select
                value={c.status}
                onChange={(e) => markC(c.id, e.target.value)}
                className="bg-zinc-900 border border-zinc-800 px-2 py-1 text-[10px] mono uppercase rounded-sm outline-none"
              >
                <option>new</option>
                <option>reviewed</option>
                <option>fixed</option>
                <option>dismissed</option>
              </select>
            </div>
          </div>
        ))}

        {!loading && data[tab === "ratings" ? "ratings" : tab].length === 0 && tab !== "ratings" && (
          <div className="text-center py-12 text-zinc-600">
            <div className="data-label">EMPTY</div>
            <div className="text-xs mt-2">No {tab} yet</div>
          </div>
        )}
        {tab === "ratings" && data.ratings.count === 0 && (
          <div className="text-center py-12 text-zinc-600">
            <div className="data-label">NO RATINGS YET</div>
          </div>
        )}
      </div>
    </div>
  );
}
