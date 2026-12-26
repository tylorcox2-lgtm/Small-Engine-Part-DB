import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";

// Opened from the sign-up email: /verify#token=...
// Asks for the sign-up password so that clicking a link for an account a stranger made does nothing.
export default function Verify() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token") || "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState(token ? null : "This link is incomplete. Open the full link from your email.");

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true); setErr(null);
    try {
      await api.verifyEmail({ token, password });
      setDone(true);
    } catch (e) {
      const detail = e?.response?.data?.detail;
      setErr(typeof detail === "string" ? detail : "Something went wrong. Please try again.");
    } finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-[#08090a] text-[#f1f3f4] flex items-center justify-center px-6">
      <div className="w-full max-w-md bg-black/90 border border-zinc-800 p-7">
        <h1 className="display text-2xl font-black mb-3" style={{ color: "#39ff14" }}>CONFIRM YOUR EMAIL</h1>
        {done ? (
          <p className="text-sm text-zinc-300" data-testid="verify-done">Your email is confirmed. You can sign in now.</p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <label htmlFor="verify-password" className="block text-sm text-zinc-400">Enter the password you chose when you signed up.</label>
            <input id="verify-password" data-testid="verify-password-input" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-800 focus:border-[#39ff14] px-3 py-2.5 text-sm mono outline-none text-white" />
            {err && <div role="alert" className="border-l-4 border-red-500 bg-red-950/30 text-red-300 px-3 py-2 text-xs mono">{err}</div>}
            <button data-testid="verify-submit-btn" type="submit" disabled={loading || !token || !password}
              className="btn-neon w-full px-4 py-3 text-sm disabled:opacity-50 disabled:cursor-not-allowed">
              {loading ? "…" : "CONFIRM"}
            </button>
          </form>
        )}
        <Link to="/" className="inline-block mt-5 text-xs mono" style={{ color: "#39ff14" }}>→ sign in</Link>
      </div>
    </div>
  );
}
