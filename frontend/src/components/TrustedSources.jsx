import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { toast } from "sonner";
import { Globe, Plus, Trash, Lightning, Star, Storefront, Wrench, ChatsCircle, Spinner } from "@phosphor-icons/react";

const TIERS = [
  { key: "oem", label: "OEM", icon: Star, cls: "border-emerald-500/60 text-emerald-300 bg-emerald-950/30", desc: "Original equipment manufacturer (Honda, Predator OEM)" },
  { key: "manufacturer", label: "MFR", icon: Wrench, cls: "border-[#c5ff00]/50 text-[#c5ff00] bg-[#c5ff00]/10", desc: "Part manufacturers (ARC, Wiseco, Mikuni…)" },
  { key: "vendor", label: "VENDOR", icon: Storefront, cls: "border-yellow-500/60 text-yellow-300 bg-yellow-950/30", desc: "Retailers/race shops with detailed product pages" },
  { key: "community", label: "COMM", icon: ChatsCircle, cls: "border-zinc-500/60 text-zinc-300 bg-zinc-900/30", desc: "Forums and community knowledge" },
];

export default function TrustedSources() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState({ domain: "", name: "", tier: "vendor" });
  const [busy, setBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.listSources();
      setItems(r.items || []);
    } catch (e) {
      setError(e?.response?.data?.detail || "Failed to load sources");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!draft.domain.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.addSource({
        domain: draft.domain.trim(),
        name: draft.name.trim() || draft.domain.trim(),
        tier: draft.tier,
        enabled: true,
      });
      setDraft({ domain: "", name: "", tier: "vendor" });
      load();
    } catch (e) {
      setError(e?.response?.data?.detail || "Add failed");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm("Remove this source?")) return;
    await api.deleteSource(id);
    load();
  };

  const toggle = async (s) => {
    await api.updateSource(s.id, { enabled: !s.enabled });
    load();
  };

  const changeTier = async (s, tier) => {
    await api.updateSource(s.id, { tier });
    load();
  };

  const seedDefaults = async () => {
    setSeeding(true);
    setError(null);
    try {
      const r = await api.seedDefaultSources();
      await load();
      toast.success(`Added ${r.inserted} default trusted sources.`);
    } catch (e) {
      setError(e?.response?.data?.detail || "Seed failed");
    } finally {
      setSeeding(false);
    }
  };

  // Group by tier
  const grouped = TIERS.map((t) => ({
    ...t,
    items: items.filter((s) => s.tier === t.key),
  }));

  return (
    <div className="border border-zinc-800 bg-zinc-950 p-5 rounded-sm">
      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="data-label text-zinc-500 flex items-center gap-2">
            <Globe size={12} /> TRUSTED RESEARCH SOURCES
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">
            Agent searches these domains first — higher tier → higher confidence stamp.
          </div>
        </div>
        <button
          data-testid="seed-default-sources-btn"
          onClick={seedDefaults}
          disabled={seeding}
          className="inline-flex items-center gap-1.5 px-2 py-1 border border-[#c5ff00]/40 bg-[#c5ff00]/10 hover:bg-[#c5ff00]/10 text-[#d8ff7a] rounded-sm text-xs"
        >
          {seeding ? <Spinner size={12} className="animate-spin" /> : <Lightning size={12} weight="fill" />}
          Seed defaults
        </button>
      </div>

      {error && (
        <div className="mb-3 border border-red-900 bg-red-950/40 text-red-300 px-2 py-1.5 rounded-sm text-xs">{error}</div>
      )}

      {/* Add form */}
      <div className="border border-zinc-800 bg-zinc-900/40 rounded-sm p-3 mb-3 space-y-2">
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input
            data-testid="source-domain-input"
            placeholder="domain.com (e.g. arcracing.com)"
            value={draft.domain}
            onChange={(e) => setDraft({ ...draft, domain: e.target.value })}
            className="bg-zinc-950 border border-zinc-800 focus:border-[#c5ff00] px-2 py-1.5 text-sm mono outline-none rounded-sm"
          />
          <select
            data-testid="source-tier-select"
            value={draft.tier}
            onChange={(e) => setDraft({ ...draft, tier: e.target.value })}
            className="bg-zinc-950 border border-zinc-800 px-2 py-1.5 text-xs mono uppercase outline-none rounded-sm"
          >
            {TIERS.map((t) => (
              <option key={t.key} value={t.key}>{t.label}</option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input
            data-testid="source-name-input"
            placeholder="display name (optional)"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="bg-zinc-950 border border-zinc-800 focus:border-[#c5ff00] px-2 py-1.5 text-sm mono outline-none rounded-sm"
          />
          <button
            data-testid="add-source-btn"
            onClick={add}
            disabled={busy || !draft.domain.trim()}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-sm rounded-sm"
          >
            <Plus size={14} /> Add
          </button>
        </div>
      </div>

      {/* Tier groups */}
      {loading && items.length === 0 && (
        <div className="text-zinc-500 mono text-xs">loading…</div>
      )}
      {!loading && items.length === 0 && (
        <div className="text-center py-4 text-zinc-600 text-xs">
          No trusted sources yet. Hit <strong>"Seed defaults"</strong> for a curated starter list.
        </div>
      )}
      <div className="space-y-3">
        {grouped.map((g) => g.items.length > 0 && (
          <div key={g.key}>
            <div className="flex items-center gap-1.5 mb-1.5">
              <g.icon size={12} weight="fill" />
              <span className={`mono text-[10px] px-1.5 py-0.5 border rounded-sm ${g.cls}`}>{g.label}</span>
              <span className="text-[10px] text-zinc-600">{g.items.length} · {g.desc}</span>
            </div>
            <div className="space-y-1">
              {g.items.map((s) => (
                <div
                  key={s.id}
                  data-testid={`source-${s.domain}`}
                  className={`flex items-center gap-2 px-2 py-1.5 border rounded-sm ${
                    s.enabled ? "border-zinc-800 bg-zinc-900/30" : "border-zinc-900 bg-zinc-950 opacity-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={s.enabled}
                    onChange={() => toggle(s)}
                    className="accent-emerald-500"
                    data-testid={`source-toggle-${s.domain}`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="mono text-xs truncate text-zinc-200">{s.domain}</div>
                    {s.name && s.name !== s.domain && (
                      <div className="text-[10px] text-zinc-500 truncate">{s.name}</div>
                    )}
                  </div>
                  <select
                    value={s.tier}
                    onChange={(e) => changeTier(s, e.target.value)}
                    className="bg-zinc-950 border border-zinc-800 px-1 py-0.5 text-[10px] mono uppercase outline-none rounded-sm"
                    data-testid={`source-tier-${s.domain}`}
                  >
                    {TIERS.map((t) => (
                      <option key={t.key} value={t.key}>{t.label}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => remove(s.id)}
                    className="text-zinc-500 hover:text-red-400 transition-colors"
                    title="Remove"
                    data-testid={`source-remove-${s.domain}`}
                  >
                    <Trash size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
