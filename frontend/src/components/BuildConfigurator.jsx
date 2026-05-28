import { useState } from "react";
import { api } from "@/lib/api";
import { GitFork, Sparkle, Warning, CheckCircle, Lightning } from "@phosphor-icons/react";

const FIELDS = [
  ["block", "Block (e.g. Predator 212 Hemi, GX390)"],
  ["crankshaft", "Crankshaft (stock / billet / stroke)"],
  ["rod", "Connecting rod (ARC 8350, billet 6.7\")"],
  ["piston", "Piston (Wiseco, dome cc, compression height)"],
  ["camshaft", "Camshaft (PZ 22 cam, 274/284 dur, 0.330 lift)"],
  ["head", "Cylinder head (stock GX200 / 1.30 valves)"],
  ["carburetor", "Carburetor (Mikuni VM22, Tillotson 24mm)"],
  ["exhaust", "Exhaust (header diameter, length)"],
  ["ignition", "Ignition (timing advance, coil type)"],
  ["fuel", "Fuel (pump gas 91, E85, methanol)"],
  ["use_case", "Use case (mini bike, drag, oval, kart)"],
  ["notes", "Additional notes"],
];

const RELIABILITY_CLS = {
  high: "border-emerald-500/50 text-emerald-300",
  medium: "border-yellow-500/50 text-yellow-300",
  low: "border-orange-500/50 text-orange-300",
  "race-only": "border-red-500/50 text-red-300",
};

export default function BuildConfigurator() {
  const [spec, setSpec] = useState({});
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const update = (k, v) => setSpec((s) => ({ ...s, [k]: v }));

  const run = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const cleaned = Object.fromEntries(Object.entries(spec).filter(([, v]) => v && v.trim()));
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
        <GitFork size={20} weight="fill" className="text-blue-400" />
        <div>
          <div className="data-label text-zinc-500">BUILD LAB · DYNO ESTIMATOR</div>
          <div className="text-xl font-bold tracking-tight">Compose &amp; predict</div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6 p-6 max-w-[1400px] mx-auto">
        {/* Form */}
        <div className="border border-zinc-800 bg-zinc-950 p-5 rounded-sm space-y-4">
          <div className="data-label text-zinc-500">BUILD SPEC</div>
          {FIELDS.map(([k, label]) => (
            <div key={k}>
              <label className="data-label text-zinc-600 block mb-1">{label}</label>
              {k === "notes" ? (
                <textarea
                  data-testid={`build-input-${k}`}
                  value={spec[k] || ""}
                  onChange={(e) => update(k, e.target.value)}
                  rows={3}
                  className="w-full bg-zinc-900 border border-zinc-800 focus:border-blue-500 px-3 py-2 text-sm mono outline-none rounded-sm"
                />
              ) : (
                <input
                  data-testid={`build-input-${k}`}
                  value={spec[k] || ""}
                  onChange={(e) => update(k, e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 focus:border-blue-500 px-3 py-2 text-sm mono outline-none rounded-sm"
                />
              )}
            </div>
          ))}
          <button
            data-testid="run-build-btn"
            onClick={run}
            disabled={loading || Object.keys(spec).length === 0}
            className="w-full inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white py-3 rounded-sm font-medium transition-colors"
          >
            {loading ? <span className="ticker mono">ESTIMATING DYNO…</span> : (<><Sparkle size={16} weight="fill" /> Estimate performance</>)}
          </button>
        </div>

        {/* Result */}
        <div className="space-y-4">
          {error && (
            <div className="border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">{error}</div>
          )}
          {!result && !loading && (
            <div className="border border-zinc-800 bg-zinc-950 p-8 rounded-sm text-center text-zinc-500">
              <Lightning size={36} className="mx-auto mb-3 text-zinc-700" />
              <div className="data-label text-zinc-600">FILL IN A BUILD AND HIT ESTIMATE</div>
            </div>
          )}
          {loading && (
            <div className="border border-zinc-800 bg-zinc-950 p-8 rounded-sm text-center">
              <div className="ticker mono text-blue-300">CALCULATING POWERBAND…</div>
            </div>
          )}
          {result && (
            <>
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

function Stat({ label, value, pillCls }) {
  return (
    <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
      <div className="data-label text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold mono ${pillCls || "text-white"}`}>{value || "—"}</div>
    </div>
  );
}
