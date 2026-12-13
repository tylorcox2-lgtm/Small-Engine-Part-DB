import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";
import { GitFork, Sparkle, Warning, CheckCircle, Lightning, CaretDown } from "@phosphor-icons/react";

const SLOTS = [
  ["block", "Block", "01_Blocks"],
  ["crankshaft", "Crankshaft", "02_Crankshafts"],
  ["rod", "Connecting rod", "03_Rods"],
  ["piston", "Piston", "04_Pistons"],
  ["camshaft", "Camshaft", "05_Camshafts"],
  ["head", "Cylinder head", "06_Heads"],
  ["valves", "Valves", "07_Valves"],
  ["rockers", "Rockers", "08_Rockers"],
  ["valve_springs", "Valve springs", "09_Valve Springs"],
  ["pushrods", "Pushrods", "10_Pushrods"],
  ["ignition", "Ignition", "11_Ignition Coils"],
  ["flywheel", "Flywheel", "12_Flywheels"],
  ["clutch", "Clutch", "13_Clutches"],
  ["torque_converter", "Torque converter", "14_Torque Converters"],
  ["stage_kit", "Stage kit", "15_Stage Kit"],
  ["carburetor", "Carburetor", "preset"],
  ["exhaust", "Exhaust", "preset"],
  ["fuel", "Fuel", "preset"],
  ["use_case", "Use case", "preset"],
];

const RELIABILITY_CLS = {
  high: "border-emerald-500/50 text-emerald-300",
  medium: "border-yellow-500/50 text-yellow-300",
  low: "border-orange-500/50 text-orange-300",
  "race-only": "border-red-500/50 text-red-300",
};

export default function BuildConfigurator({ onRequireLogin }) {
  const { user } = useAuth();
  const [spec, setSpec] = useState({});
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [slots, setSlots] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const r = await api.partsOptions();
        setSlots(r.slots || {});
      } catch (e) {
        setError(e?.response?.data?.detail || "Failed to load parts catalog");
      } finally {
        setLoadingSlots(false);
      }
    })();
  }, []);

  const update = (k, v) => setSpec((s) => ({ ...s, [k]: v }));

  const run = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const cleaned = Object.fromEntries(Object.entries(spec).filter(([, v]) => v && v.trim()));
      if (notes.trim()) cleaned.notes = notes.trim();
      const r = await api.build(cleaned);
      setResult(r);
    } catch (e) {
      setError(e?.response?.data?.detail || "Build estimation failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3 sticky top-0 z-10">
        <GitFork size={20} weight="fill" className="text-[#c5ff00]" />
        <div>
          <div className="data-label text-zinc-500">BUILD LAB · DYNO ESTIMATOR</div>
          <div className="text-xl font-bold tracking-tight">Compose &amp; predict</div>
        </div>
        {loadingSlots && <span className="ml-auto ticker mono text-[#c5ff00] text-xs">LOADING CATALOG…</span>}
      </div>

      <div className="grid lg:grid-cols-2 gap-6 p-6 max-w-[1400px] mx-auto">
        <div className="border border-zinc-800 bg-zinc-950 p-5 rounded-sm space-y-4 max-h-[calc(100vh-180px)] overflow-y-auto">
          <div className="data-label text-zinc-500 sticky top-0 bg-zinc-950 -mt-1 pt-1 pb-2 z-10 border-b border-zinc-800">
            BUILD SPEC · PICK FROM YOUR SHEET
          </div>

          {SLOTS.map(([key, label, sourceTab]) => {
            const slot = slots?.[key];
            const options = slot?.options || [];
            const value = spec[key] || "";
            return (
              <SlotPicker
                key={key}
                slotKey={key}
                label={label}
                sourceTab={slot?.tab || sourceTab}
                options={options}
                value={value}
                onChange={(v) => update(key, v)}
                source={slot?.source}
              />
            );
          })}

          <div>
            <label className="data-label text-zinc-600 block mb-1">Additional notes (free text)</label>
            <textarea
              data-testid="build-input-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="timing advance, jetting, gearing, target RPM…"
              className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm"
            />
          </div>

          <button
            data-testid="run-build-btn"
            onClick={run}
            disabled={loading || Object.keys(spec).filter((k) => spec[k]).length === 0}
            className="w-full inline-flex items-center justify-center gap-2 bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-60 text-black py-3 rounded-sm font-medium transition-colors"
          >
            {loading ? <span className="ticker mono">ESTIMATING DYNO…</span> : (<><Sparkle size={16} weight="fill" /> Estimate performance</>)}
          </button>
        </div>

        <div className="space-y-4">
          {error && (
            <div className="border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">{error}</div>
          )}
          {!result && !loading && (
            <div className="border border-zinc-800 bg-zinc-950 p-8 rounded-sm text-center text-zinc-500">
              <Lightning size={36} className="mx-auto mb-3 text-zinc-700" />
              <div className="data-label text-zinc-600">PICK PARTS AND HIT ESTIMATE</div>
              {!user && (
                <button onClick={() => onRequireLogin?.()} data-testid="buildlab-guest-hint"
                  className="mt-4 inline-flex items-center gap-2 text-xs mono px-3 py-1.5 border border-[#c5ff00]/40 text-[#c5ff00] hover:bg-[#c5ff00]/10 rounded-sm transition-colors">
                  Sign in to save & publish your builds
                </button>
              )}
            </div>
          )}
          {loading && (
            <div className="border border-zinc-800 bg-zinc-950 p-8 rounded-sm text-center">
              <div className="ticker mono text-[#c5ff00]">CALCULATING POWERBAND…</div>
            </div>
          )}
          {result && (
            <>
              <SaveBuildBar spec={spec} notes={notes} result={result} onRequireLogin={onRequireLogin} />
              <div className="grid grid-cols-2 gap-3">
                <Stat label="HP" value={result.estimated_hp} />
                <Stat label="TORQUE" value={result.estimated_torque} />
                <Stat label="RPM RANGE" value={result.rpm_range} />
                <Stat label="RELIABILITY" value={result.reliability} pillCls={RELIABILITY_CLS[result.reliability] || ""} />
              </div>
              <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
                <div className="data-label text-zinc-500 mb-2">HEAT PROFILE</div>
                <div className="text-sm text-zinc-200">{result.heat_profile}</div>
              </div>
              <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
                <div className="data-label text-zinc-500 mb-2">ENGINEERING NOTES · {result.confidence}</div>
                <div className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">{result.notes}</div>
              </div>
              {result.compatibility_warnings?.length > 0 && (
                <div className="border border-orange-900/60 bg-orange-950/20 p-4 rounded-sm">
                  <div className="data-label text-orange-400 mb-2 flex items-center gap-2"><Warning size={14} weight="fill" /> COMPATIBILITY WARNINGS</div>
                  <ul className="text-sm text-orange-100 space-y-1.5 mono">
                    {result.compatibility_warnings.map((w, i) => <li key={i}>· {w}</li>)}
                  </ul>
                </div>
              )}
              {result.recommended_changes?.length > 0 && (
                <div className="border border-emerald-900/60 bg-emerald-950/20 p-4 rounded-sm">
                  <div className="data-label text-emerald-400 mb-2 flex items-center gap-2"><CheckCircle size={14} weight="fill" /> RECOMMENDED CHANGES</div>
                  <ul className="text-sm text-emerald-100 space-y-1.5 mono">
                    {result.recommended_changes.map((c, i) => <li key={i}>· {c}</li>)}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function SlotPicker({ slotKey, label, sourceTab, options, value, onChange, source }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const filtered = useMemo(() => {
    if (!filter) return options;
    const f = filter.toLowerCase();
    return options.filter((o) => o.value.toLowerCase().includes(f) || (o.details || "").toLowerCase().includes(f));
  }, [options, filter]);
  const selected = options.find((o) => o.value === value);

  return (
    <div className="relative">
      <div className="flex items-baseline justify-between mb-1">
        <label className="data-label text-zinc-600">{label}</label>
        <span className="text-[10px] mono text-zinc-600">
          {source === "sheet" ? `from ${sourceTab}` : "preset"}
        </span>
      </div>
      <button
        type="button"
        data-testid={`build-slot-${slotKey}`}
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between bg-zinc-900 border border-zinc-800 hover:border-zinc-700 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm text-left"
      >
        <div className="min-w-0 flex-1">
          <div className={`truncate ${value ? "text-white" : "text-zinc-500"}`}>
            {value || `Select ${label.toLowerCase()}…`}
          </div>
          {selected?.details && (
            <div className="truncate text-[10px] text-zinc-500 mt-0.5">{selected.details}</div>
          )}
        </div>
        <CaretDown size={12} className={`text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute z-30 left-0 right-0 mt-1 bg-zinc-950 border border-zinc-700 rounded-sm shadow-2xl max-h-72 overflow-hidden flex flex-col">
          {options.length > 6 && (
            <input
              autoFocus
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="filter…"
              className="bg-zinc-900 border-b border-zinc-800 px-3 py-2 text-xs mono outline-none focus:bg-zinc-900"
              data-testid={`build-slot-filter-${slotKey}`}
            />
          )}
          <div className="overflow-y-auto max-h-60">
            {value && (
              <button
                onClick={() => { onChange(""); setOpen(false); setFilter(""); }}
                className="w-full text-left px-3 py-2 text-xs text-zinc-500 hover:bg-zinc-900 border-b border-zinc-900 mono"
              >
                ✕ clear selection
              </button>
            )}
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs mono text-zinc-600">no options</div>
            ) : (
              filtered.map((o, i) => (
                <button
                  key={`${o.value}-${i}`}
                  data-testid={`build-option-${slotKey}-${i}`}
                  onClick={() => { onChange(o.value); setOpen(false); setFilter(""); }}
                  className={`w-full text-left px-3 py-2 text-sm hover:bg-zinc-900 border-b border-zinc-900 ${value === o.value ? "bg-[#c5ff00]/10 text-[#d8ff7a]" : "text-zinc-200"}`}
                >
                  <div className="mono truncate">{o.value}</div>
                  {o.details && <div className="text-[10px] text-zinc-500 truncate mt-0.5">{o.details}</div>}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, pillCls }) {
  return (
    <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
      <div className="data-label text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold mono ${pillCls || "text-white"}`}>{value || "—"}</div>
    </div>
  );
}

function SaveBuildBar({ spec, notes, result, onRequireLogin }) {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [makePublic, setMakePublic] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);

  const save = async () => {
    if (!user) { onRequireLogin?.(); return; }
    if (!name.trim()) return;
    setSaving(true);
    try {
      const cleanedSpec = Object.fromEntries(Object.entries(spec).filter(([, v]) => v && v.trim()));
      if (notes?.trim()) cleanedSpec.notes = notes.trim();
      const r = await api.saveBuild({ name: name.trim(), spec: cleanedSpec, estimate: result });
      if (makePublic || description) {
        await api.patchBuild(r.id, { public: makePublic, description: description.trim() || null });
      }
      setSaved(r.id);
      setTimeout(() => setSaved(null), 4000);
      setName(""); setDescription("");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Save failed");
    } finally { setSaving(false); }
  };

  if (saved) return (
    <div className="border border-emerald-700 bg-emerald-950/30 text-emerald-200 px-4 py-3 rounded-sm text-sm" data-testid="build-saved-banner">
      ✓ Saved! {makePublic ? "Published to community. " : ""}<span className="mono text-xs">id: {saved}</span>
    </div>
  );

  if (!user) return (
    <div className="border border-[#c5ff00]/40 bg-[#c5ff00]/[0.06] p-4 rounded-sm text-center" data-testid="save-build-guest-prompt">
      <div className="data-label text-zinc-500 mb-1">SAVE THIS BUILD</div>
      <p className="text-sm text-zinc-300 mb-3">Sign in to save this build and publish it to the community.</p>
      <button onClick={() => onRequireLogin?.()} data-testid="save-build-signin-btn"
        className="inline-flex items-center justify-center gap-2 bg-[#c5ff00] hover:bg-[#d4ff3a] text-black font-bold px-5 py-2 rounded-sm text-sm transition-colors">
        Sign in to save
      </button>
    </div>
  );

  return (
    <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm space-y-2">
      <div className="data-label text-zinc-500">SAVE THIS BUILD</div>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="build name (e.g. 'Race-spec 212 oval kart')"
        data-testid="build-name-input" className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm mono outline-none rounded-sm" />
      <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="describe the build (optional)" rows={2}
        data-testid="build-description-input" className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm outline-none rounded-sm resize-none" />
      <label className="flex items-center gap-2 text-xs text-zinc-300">
        <input type="checkbox" checked={makePublic} onChange={(e) => setMakePublic(e.target.checked)} className="accent-[#c5ff00]" data-testid="build-public-checkbox" />
        Publish to community
      </label>
      <button onClick={save} disabled={saving || !name.trim()} data-testid="save-build-btn"
        className="w-full bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-60 text-black py-2 rounded-sm text-sm font-medium">
        {saving ? <span className="ticker mono">SAVING…</span> : (makePublic ? "Save & Publish" : "Save privately")}
      </button>
    </div>
  );
}
