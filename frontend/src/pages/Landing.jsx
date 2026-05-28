import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { Engine, GoogleLogo, ShieldCheck, ChartLine, Sparkle } from "@phosphor-icons/react";

const HERO = "https://static.prod-images.emergentagent.com/jobs/a38fcae0-7358-41c7-a497-db45e5ce6559/images/de6635750677e4d6aecfb623fc0e0df66e2308c305dbce06d53cbd0d10389197.png";

export default function Landing() {
  const { signIn } = useAuth();
  const [loading, setLoading] = useState(false);

  const onSignIn = async () => {
    setLoading(true);
    try {
      await signIn();
    } catch (e) {
      setLoading(false);
    }
  };

  const params = new URLSearchParams(window.location.search);
  const error = params.get("error");

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f8fafc] relative overflow-hidden">
      {/* Top bar */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 bg-blue-600 flex items-center justify-center rounded-sm">
              <Engine size={20} weight="fill" className="text-white" />
            </div>
            <div>
              <div className="font-black text-sm tracking-tight" style={{ fontFamily: "Chivo" }}>
                ENGINE.DB
              </div>
              <div className="data-label" style={{ fontSize: 9, letterSpacing: "0.25em" }}>
                ENGINEERING AGENT
              </div>
            </div>
          </div>
          <div className="data-label hidden sm:block">v0.1 / CLAUDE SONNET 4.5</div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative">
        <div
          className="absolute inset-0 bg-cover bg-center grain"
          style={{ backgroundImage: `url(${HERO})`, opacity: 0.35 }}
          aria-hidden
        />
        <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/40 via-zinc-950/70 to-[#09090b]" />
        <div className="relative max-w-[1400px] mx-auto px-6 pt-16 pb-24 grid lg:grid-cols-[1.3fr_1fr] gap-12 items-center">
          <div>
            <div className="data-label mb-4 text-blue-400">SINGLE-CYLINDER · 79CC — 420CC</div>
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-black tracking-[-0.03em] leading-[0.95]">
              Build, validate &<br />
              <span className="text-blue-500">measure every spec.</span>
            </h1>
            <p className="mt-6 text-zinc-400 text-lg max-w-xl leading-relaxed">
              An engineering-grade agent that audits, corrects, and expands your engine parts
              database. Cylinder heads, cams, valvetrain, dyno logs, build combos — all linked,
              all sourced, all confidence-rated.
            </p>

            <div className="mt-10 flex flex-col sm:flex-row gap-3">
              <button
                data-testid="signin-google-btn"
                onClick={onSignIn}
                disabled={loading}
                className="inline-flex items-center gap-3 px-6 py-3.5 bg-white text-zinc-900 hover:bg-zinc-200 transition-colors duration-150 rounded-sm font-medium disabled:opacity-60"
              >
                <GoogleLogo size={20} weight="bold" />
                {loading ? <span className="ticker mono">CONNECTING…</span> : "Connect Google Sheet"}
              </button>
              <div className="flex items-center gap-2 px-3 py-2 border border-zinc-800 rounded-sm text-zinc-400 text-sm">
                <ShieldCheck size={16} className="text-emerald-400" />
                <span className="mono">spreadsheets.read+write · only your sheet</span>
              </div>
            </div>

            {error && (
              <div className="mt-6 border border-red-900/70 bg-red-950/40 text-red-300 px-4 py-3 rounded-sm text-sm">
                Sign-in error: {error.replace(/_/g, " ")}
              </div>
            )}
          </div>

          {/* Glass card with feature panel */}
          <div className="relative">
            <div className="backdrop-blur-xl bg-black/55 border border-white/10 p-6 rounded-sm">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div className="data-label">SYSTEM STATUS</div>
                <div className="flex items-center gap-2">
                  <span className="inline-block h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="mono text-xs text-emerald-300">READY</span>
                </div>
              </div>
              <ul className="mt-5 space-y-4 text-sm">
                {[
                  { icon: ChartLine, label: "22 SHEET TABS · CYLINDER HEADS · CAMS · DYNO" },
                  { icon: Sparkle, label: "AI AUDIT · DUPLICATE · MISSING · SUSPICIOUS" },
                  { icon: ShieldCheck, label: "APPROVAL QUEUE · CONFIDENCE-RATED WRITES" },
                ].map(({ icon: Icon, label }) => (
                  <li key={label} className="flex items-start gap-3">
                    <Icon size={18} className="text-blue-400 mt-0.5" weight="bold" />
                    <span className="text-zinc-300 leading-relaxed">{label}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-6 border-t border-zinc-800 pt-4">
                <div className="data-label text-zinc-500 mb-2">CONFIDENCE TAXONOMY</div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    ["OEM", "text-emerald-300 border-emerald-500/40"],
                    ["MFR", "text-emerald-300 border-emerald-500/40"],
                    ["DYNO", "text-blue-300 border-blue-500/40"],
                    ["COMM", "text-yellow-300 border-yellow-500/40"],
                    ["EST", "text-orange-300 border-orange-500/40"],
                    ["UNV", "text-red-300 border-red-500/40"],
                  ].map(([k, cls]) => (
                    <span
                      key={k}
                      className={`mono text-[10px] tracking-wider px-2 py-1 border rounded-sm bg-zinc-900/50 ${cls}`}
                    >
                      {k}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature strip */}
      <section className="border-y border-zinc-900 bg-zinc-950/60">
        <div className="max-w-[1400px] mx-auto px-6 py-10 grid grid-cols-2 md:grid-cols-4 gap-8">
          {[
            ["20+", "DATA CATEGORIES"],
            ["79—420cc", "ENGINE SCOPE"],
            ["6", "CONFIDENCE LEVELS"],
            ["LIVE", "DUAL-WAY SYNC"],
          ].map(([num, label]) => (
            <div key={label}>
              <div className="text-3xl sm:text-4xl font-black tracking-tighter" style={{ fontFamily: "Chivo" }}>
                {num}
              </div>
              <div className="data-label mt-1 text-zinc-500">{label}</div>
            </div>
          ))}
        </div>
      </section>

      <footer className="max-w-[1400px] mx-auto px-6 py-8 text-zinc-600 text-xs flex justify-between items-center mono">
        <span>ENGINE.DB · ENGINEERING AGENT</span>
        <span>{new Date().getFullYear()} · NOT AFFILIATED WITH MFRS</span>
      </footer>
    </div>
  );
}
