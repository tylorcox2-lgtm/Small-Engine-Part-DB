import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { Engine, GoogleLogo, ShieldCheck, ChartLine, Sparkle, Envelope, Lock, At, UserPlus, SignIn, Warning } from "@phosphor-icons/react";

const HERO = "https://static.prod-images.emergentagent.com/jobs/a38fcae0-7358-41c7-a497-db45e5ce6559/images/de6635750677e4d6aecfb623fc0e0df66e2308c305dbce06d53cbd0d10389197.png";

function formatError(detail) {
  if (!detail) return "Something went wrong.";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((e) => e?.msg || JSON.stringify(e)).join(" ");
  return detail.msg || String(detail);
}

export default function Landing() {
  const { signIn, refresh } = useAuth();
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState("login"); // login | register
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
    setLoading(true);
    setErr(null);
    setSuccess(null);
    try {
      if (mode === "register") {
        const r = await api.register({ email, password, name });
        setSuccess(`Account created for ${r.email}. Please verify your email — your verification link will appear in the admin inbox momentarily (auto-email coming soon).`);
        setMode("login");
      } else {
        await api.passwordLogin({ email, password });
        await refresh();
        window.location.href = "/dashboard";
      }
    } catch (e) {
      setErr(formatError(e?.response?.data?.detail));
    } finally {
      setLoading(false);
    }
  };

  const googleSignIn = async () => {
    setLoading(true);
    try { await signIn(); }
    catch { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f8fafc] relative overflow-hidden">
      <header className="border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 bg-blue-600 flex items-center justify-center rounded-sm">
              <Engine size={20} weight="fill" className="text-white" />
            </div>
            <div>
              <div className="font-black text-sm tracking-tight" style={{ fontFamily: "Chivo" }}>THROTTLE LINK</div>
              <div className="data-label" style={{ fontSize: 9, letterSpacing: "0.25em" }}>BUILDERS · RIDERS · RACERS</div>
            </div>
          </div>
          <div className="data-label hidden sm:block">v0.2 / CLAUDE SONNET 4.5</div>
        </div>
      </header>

      <section className="relative">
        <div className="absolute inset-0 bg-cover bg-center grain" style={{ backgroundImage: `url(${HERO})`, opacity: 0.3 }} aria-hidden />
        <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/40 via-zinc-950/70 to-[#09090b]" />
        <div className="relative max-w-[1400px] mx-auto px-6 pt-16 pb-24 grid lg:grid-cols-[1.2fr_1fr] gap-12 items-center">
          <div>
            <div className="data-label mb-4 text-blue-400">SINGLE-CYLINDER · 79CC — 420CC</div>
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-black tracking-[-0.03em] leading-[0.95]">
              Build it.<br />
              <span className="text-blue-500">Ride it. Connect.</span>
            </h1>
            <p className="mt-6 text-zinc-400 text-lg max-w-xl leading-relaxed">
              The community platform for minibike, go-kart &amp; small-engine builders. Engineering-grade Build DB, profiles, rides &amp; AI build help — all in one place.
            </p>
            <div className="mt-8 flex items-center gap-3 text-xs">
              <ShieldCheck size={16} className="text-emerald-400" />
              <span className="text-zinc-500 mono">admin-controlled writes · open viewing</span>
            </div>
          </div>

          {/* Auth card */}
          <div className="relative">
            <div className="backdrop-blur-xl bg-black/65 border border-white/10 p-6 rounded-sm">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div className="data-label">{mode === "register" ? "CREATE ACCOUNT" : "SIGN IN"}</div>
                <button
                  onClick={() => { setMode(mode === "login" ? "register" : "login"); setErr(null); setSuccess(null); }}
                  className="text-xs mono text-blue-400 hover:text-blue-300"
                  data-testid="toggle-auth-mode"
                >
                  {mode === "login" ? "→ register" : "→ sign in"}
                </button>
              </div>

              {verified && (
                <div className="mt-4 border border-emerald-900/50 bg-emerald-950/30 text-emerald-200 px-3 py-2 rounded-sm text-sm">
                  ✓ Email verified! You can sign in.
                </div>
              )}
              {verifyError && (
                <div className="mt-4 border border-orange-900/50 bg-orange-950/30 text-orange-200 px-3 py-2 rounded-sm text-sm">
                  Verification problem: {verifyError.replace(/_/g, " ")}
                </div>
              )}
              {oauthError && (
                <div className="mt-4 border border-red-900/70 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">
                  Sign-in error: {oauthError.replace(/_/g, " ")}
                </div>
              )}

              <button
                data-testid="signin-google-btn"
                onClick={googleSignIn}
                disabled={loading}
                className="mt-5 w-full inline-flex items-center justify-center gap-3 px-4 py-2.5 bg-white text-zinc-900 hover:bg-zinc-200 transition-colors duration-150 rounded-sm font-medium disabled:opacity-60"
              >
                <GoogleLogo size={18} weight="bold" />
                {loading ? <span className="ticker mono">…</span> : "Continue with Google"}
              </button>

              <div className="my-4 flex items-center gap-3">
                <div className="flex-1 h-px bg-zinc-800" />
                <span className="text-xs mono text-zinc-600">or</span>
                <div className="flex-1 h-px bg-zinc-800" />
              </div>

              <form onSubmit={submit} className="space-y-2.5">
                {mode === "register" && (
                  <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 focus-within:border-blue-500 px-3 rounded-sm">
                    <At size={14} className="text-zinc-500" />
                    <input
                      data-testid="auth-name-input"
                      type="text"
                      placeholder="display name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="flex-1 bg-transparent py-2 text-sm mono outline-none"
                    />
                  </div>
                )}
                <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 focus-within:border-blue-500 px-3 rounded-sm">
                  <Envelope size={14} className="text-zinc-500" />
                  <input
                    data-testid="auth-email-input"
                    type="email"
                    required
                    placeholder="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="flex-1 bg-transparent py-2 text-sm mono outline-none"
                  />
                </div>
                <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 focus-within:border-blue-500 px-3 rounded-sm">
                  <Lock size={14} className="text-zinc-500" />
                  <input
                    data-testid="auth-password-input"
                    type="password"
                    required
                    minLength={8}
                    placeholder={mode === "register" ? "password (min 8 chars)" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="flex-1 bg-transparent py-2 text-sm mono outline-none"
                  />
                </div>
                {err && (
                  <div className="border border-red-900/60 bg-red-950/30 text-red-300 px-3 py-2 rounded-sm text-xs mono">
                    {err}
                  </div>
                )}
                {success && (
                  <div className="border border-emerald-900/60 bg-emerald-950/30 text-emerald-200 px-3 py-2 rounded-sm text-xs">
                    {success}
                  </div>
                )}
                <button
                  data-testid="auth-submit-btn"
                  type="submit"
                  disabled={loading || !email || password.length < 8}
                  className="w-full inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white px-4 py-2.5 rounded-sm font-medium"
                >
                  {mode === "register" ? <UserPlus size={16} /> : <SignIn size={16} />}
                  {loading ? <span className="ticker mono">…</span> : (mode === "register" ? "Create account" : "Sign in")}
                </button>
              </form>

              <div className="mt-4 border-t border-zinc-800 pt-3 text-[10px] mono text-zinc-500 leading-relaxed flex items-start gap-2">
                <Warning size={12} className="text-yellow-400 flex-shrink-0 mt-0.5" />
                <span>Only the site admin can edit data, run audits, or control the agent. All users may view the database, build & save engine combos, submit suggestions, and report incorrect info.</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="max-w-[1400px] mx-auto px-6 py-8 text-zinc-600 text-xs flex justify-between items-center mono">
        <span>THROTTLE LINK · BUILDERS · RIDERS · RACERS</span>
        <span>{new Date().getFullYear()} · NOT AFFILIATED WITH MFRS</span>
      </footer>
    </div>
  );
}
