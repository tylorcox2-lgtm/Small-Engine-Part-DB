import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { GoogleLogo, ShieldCheck, Envelope, Lock, At, UserPlus, SignIn, Warning, Lightning } from "@phosphor-icons/react";
import Logo from "@/components/Logo";

function formatError(detail) {
  if (!detail) return "Something went wrong.";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((e) => e?.msg || JSON.stringify(e)).join(" ");
  return detail.msg || String(detail);
}

export default function Landing() {
  const { signIn, refresh } = useAuth();
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState(null);
  const [success, setSuccess] = useState(null);

  const params = new URLSearchParams(window.location.search);
  const oauthError = params.get("error");
  const verified = params.get("verified");
  const verifyError = params.get("verify_error");

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true); setErr(null); setSuccess(null);
    try {
      if (mode === "register") {
        const r = await api.register({ email, password, name });
        setSuccess(`Account created for ${r.email}. Verification link will appear in admin inbox.`);
        setMode("login");
      } else {
        await api.passwordLogin({ email, password });
        await refresh();
        window.location.href = "/";
      }
    } catch (e) { setErr(formatError(e?.response?.data?.detail)); }
    finally { setLoading(false); }
  };

  const googleSignIn = async () => {
    setLoading(true);
    try { await signIn(); } catch { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-[#08090a] text-[#f1f3f4] relative overflow-hidden scanlines">
      {/* Top hazard stripe */}
      <div className="hazard h-1.5 w-full opacity-70" />

      <header className="border-b border-zinc-800/80 bg-black/70 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-6 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Logo size={38} />
            <div>
              <div className="display font-black text-2xl tracking-wide leading-none" style={{ color: "#c5ff00", textShadow: "0 0 18px rgba(197,255,0,0.55)" }}>THROTTLE LINK</div>
              <div className="data-label" style={{ fontSize: 9 }}>BUILDERS · RIDERS · RACERS</div>
            </div>
          </div>
          <div className="hidden sm:flex items-center gap-3 text-xs">
            <a href="/" data-testid="browse-guest-link" className="mono text-[11px] px-3 py-1.5 border border-zinc-700 hover:border-[#c5ff00] hover:text-[#c5ff00] transition-colors" style={{ color: "#9ca0a4" }}>← browse without an account</a>
            <span className="data-label" style={{ color: "#5b6064" }}>V 0.2</span>
            <span className="h-3 w-px bg-zinc-700" />
            <span className="data-label flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: "#c5ff00", boxShadow: "0 0 8px #c5ff00" }} />
              LIVE
            </span>
          </div>
        </div>
      </header>

      <section className="relative">
        {/* Background grid */}
        <div className="absolute inset-0 grain pointer-events-none" />
        <div className="absolute inset-0 opacity-30 pointer-events-none" style={{
          backgroundImage: "linear-gradient(to right, #1f2225 1px, transparent 1px), linear-gradient(to bottom, #1f2225 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }} />
        <div className="absolute -top-32 -right-32 h-96 w-96 rounded-full opacity-20" style={{ background: "radial-gradient(circle, #c5ff00 0%, transparent 70%)" }} />

        <div className="relative max-w-[1400px] mx-auto px-6 pt-20 pb-24 grid lg:grid-cols-[1.25fr_1fr] gap-12 items-center">
          <div>
            <div className="inline-flex items-center gap-2 mb-6 px-3 py-1.5 border" style={{ borderColor: "#c5ff00", background: "rgba(197,255,0,0.07)" }}>
              <Lightning size={12} weight="fill" style={{ color: "#ffd60a" }} />
              <span className="mono text-[10px] tracking-[0.25em] uppercase" style={{ color: "#c5ff00" }}>SINGLE-CYLINDER · 79–420CC</span>
            </div>
            <h1 className="display text-7xl sm:text-8xl lg:text-9xl font-black leading-[0.85] tracking-tight">
              <span className="block">BUILD IT.</span>
              <span className="block">RIDE IT.</span>
              <span className="block" style={{ color: "#c5ff00", textShadow: "0 0 32px rgba(197,255,0,0.6)" }}>CONNECT.</span>
            </h1>
            <p className="mt-8 text-zinc-400 text-lg max-w-xl leading-relaxed">
              The community platform for minibike, go-kart &amp; small-engine builders.<br />
              <span style={{ color: "#c5ff00" }}>Engineering-grade Build DB</span> · profiles · rides · AI build help.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 px-3 py-2 border border-zinc-800 bg-zinc-950/80">
                <ShieldCheck size={14} style={{ color: "#c5ff00" }} />
                <span className="mono text-[11px] text-zinc-400">admin-curated writes · open viewing</span>
              </div>
              <div className="flex items-center gap-2 px-3 py-2 border" style={{ borderColor: "#ffd60a40", background: "rgba(255,214,10,0.06)" }}>
                <span className="mono text-[11px]" style={{ color: "#ffd60a" }}>1 ADMIN · ∞ BUILDERS</span>
              </div>
            </div>
          </div>

          {/* Auth Card */}
          <div className="relative">
            <div className="absolute -inset-0.5 opacity-30" style={{ background: "linear-gradient(135deg, #c5ff00, transparent 50%, #ffd60a)" }} />
            <div className="relative bg-black/90 border border-zinc-800 p-7 backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3 mb-4">
                <div>
                  <div className="display text-2xl font-black" style={{ color: "#c5ff00" }}>{mode === "register" ? "CREATE" : "LOG IN"}</div>
                  <div className="data-label" style={{ fontSize: 9 }}>{mode === "register" ? "NEW BUILDER" : "RETURNING"}</div>
                </div>
                <button onClick={() => { setMode(mode === "login" ? "register" : "login"); setErr(null); setSuccess(null); }}
                  className="text-xs mono px-3 py-1.5 border hover:bg-zinc-900 transition-colors" style={{ borderColor: "#c5ff00", color: "#c5ff00" }} data-testid="toggle-auth-mode">
                  → {mode === "login" ? "register" : "sign in"}
                </button>
              </div>

              {verified && <div className="mb-3 border-l-4 px-3 py-2 text-sm mono" style={{ borderColor: "#c5ff00", background: "rgba(197,255,0,0.10)", color: "#c5ff00" }}>✓ Email verified — sign in below</div>}
              {verifyError && <div className="mb-3 border-l-4 border-orange-500 bg-orange-950/30 text-orange-200 px-3 py-2 rounded-sm text-sm">Verification: {verifyError.replace(/_/g, " ")}</div>}
              {oauthError && <div className="mb-3 border-l-4 border-red-500 bg-red-950/30 text-red-300 px-3 py-2 rounded-sm text-sm">Sign-in: {oauthError.replace(/_/g, " ")}</div>}

              <button data-testid="signin-google-btn" onClick={googleSignIn} disabled={loading}
                className="w-full inline-flex items-center justify-center gap-3 px-4 py-3 bg-zinc-900 border-2 border-zinc-700 hover:border-[#c5ff00] hover:bg-zinc-800 transition-all font-bold text-white text-sm tracking-wide disabled:opacity-60">
                <GoogleLogo size={18} weight="bold" />
                {loading ? <span className="ticker mono">…</span> : "CONTINUE WITH GOOGLE"}
              </button>

              <div className="my-4 flex items-center gap-3">
                <div className="flex-1 h-px bg-zinc-800" />
                <span className="mono text-[10px] tracking-[0.3em]" style={{ color: "#5b6064" }}>OR</span>
                <div className="flex-1 h-px bg-zinc-800" />
              </div>

              <form onSubmit={submit} className="space-y-2.5">
                {mode === "register" && (
                  <InputRow icon={At}>
                    <input data-testid="auth-name-input" type="text" placeholder="display name" value={name} onChange={(e) => setName(e.target.value)} className="bg-transparent py-2.5 text-sm mono outline-none w-full text-white placeholder:text-zinc-600" />
                  </InputRow>
                )}
                <InputRow icon={Envelope}>
                  <input data-testid="auth-email-input" type="email" required placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} className="bg-transparent py-2.5 text-sm mono outline-none w-full text-white placeholder:text-zinc-600" />
                </InputRow>
                <InputRow icon={Lock}>
                  <input data-testid="auth-password-input" type="password" required minLength={8} placeholder={mode === "register" ? "password (min 8)" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} className="bg-transparent py-2.5 text-sm mono outline-none w-full text-white placeholder:text-zinc-600" />
                </InputRow>
                {err && <div className="border-l-4 border-red-500 bg-red-950/30 text-red-300 px-3 py-2 text-xs mono">{err}</div>}
                {success && <div className="border-l-4 px-3 py-2 text-xs" style={{ borderColor: "#c5ff00", background: "rgba(197,255,0,0.10)", color: "#c5ff00" }}>{success}</div>}
                <button data-testid="auth-submit-btn" type="submit" disabled={loading || !email || password.length < 8}
                  className="btn-neon w-full inline-flex items-center justify-center gap-2 px-4 py-3 disabled:opacity-50 disabled:cursor-not-allowed text-sm">
                  {mode === "register" ? <UserPlus size={16} weight="bold" /> : <SignIn size={16} weight="bold" />}
                  {loading ? <span className="ticker mono">…</span> : (mode === "register" ? "CREATE ACCOUNT" : "ENGAGE")}
                </button>
              </form>

              <div className="mt-5 border-t border-zinc-800 pt-3 text-[10px] mono leading-relaxed flex items-start gap-2" style={{ color: "#5b6064" }}>
                <Warning size={12} style={{ color: "#ffd60a" }} className="flex-shrink-0 mt-0.5" />
                <span>Only the site admin edits engine data, runs audits, or controls the agent. Everyone can view, build, save, and share builds.</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Stats strip */}
      <section className="border-y border-zinc-800 bg-black/60 relative">
        <div className="hazard h-0.5 w-full opacity-50 absolute top-0" />
        <div className="max-w-[1400px] mx-auto px-6 py-10 grid grid-cols-2 md:grid-cols-4 gap-8">
          {[
            ["22+", "BUILD DB TABS", "#c5ff00"],
            ["79–420cc", "ENGINE SCOPE", "#c5ff00"],
            ["6", "CONFIDENCE TIERS", "#ffd60a"],
            ["LIVE", "AI CURATION", "#c5ff00"],
          ].map(([num, label, color]) => (
            <div key={label}>
              <div className="display text-5xl sm:text-6xl font-black tracking-tight" style={{ color }}>{num}</div>
              <div className="data-label mt-1" style={{ color: "#5b6064" }}>{label}</div>
            </div>
          ))}
        </div>
      </section>

      <footer className="max-w-[1400px] mx-auto px-6 py-8 flex justify-between items-center mono" style={{ color: "#5b6064" }}>
        <div className="flex items-center gap-3">
          <Logo size={20} />
          <span className="text-xs tracking-widest">THROTTLE LINK · BUILDERS · RIDERS · RACERS</span>
        </div>
        <span className="text-xs">{new Date().getFullYear()} · NOT AFFILIATED WITH MFRS</span>
      </footer>
    </div>
  );
}

function InputRow({ icon: Icon, children }) {
  return (
    <div className="flex items-center gap-2 bg-zinc-950 border border-zinc-800 focus-within:border-[#c5ff00] focus-within:bg-zinc-900 px-3 transition-colors">
      <Icon size={14} style={{ color: "#5b6064" }} />
      {children}
    </div>
  );
}
