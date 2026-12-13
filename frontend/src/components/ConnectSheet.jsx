import { useState } from "react";
import { api } from "@/lib/api";
import { LinkSimple, Spinner, CheckCircle } from "@phosphor-icons/react";

export default function ConnectSheet({ defaultId, onConnected }) {
  const [value, setValue] = useState(defaultId ? `https://docs.google.com/spreadsheets/d/${defaultId}/edit` : "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);

  const submit = async () => {
    setLoading(true);
    setError(null);
    try {
      await api.connectSheet(value);
      setSuccess(true);
      setTimeout(() => onConnected?.(), 600);
    } catch (e) {
      setError(e?.response?.data?.detail || "Could not connect to that sheet");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f8fafc] flex items-center justify-center px-6">
      <div className="w-full max-w-xl border border-zinc-800 bg-zinc-950 p-8 rounded-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-10 w-10 bg-[#c5ff00] flex items-center justify-center rounded-sm">
            <LinkSimple size={20} weight="bold" className="text-white" />
          </div>
          <div>
            <div className="data-label text-[#c5ff00]">STEP 2 OF 2</div>
            <h2 className="text-2xl font-bold tracking-tight" style={{ fontFamily: "Chivo" }}>
              Connect your sheet
            </h2>
          </div>
        </div>
        <p className="text-sm text-zinc-400 leading-relaxed mb-6">
          Paste the Google Sheets URL or just the Sheet ID. The agent will load all tabs and begin auditing.
        </p>

        <label className="data-label block mb-2 text-zinc-500">SPREADSHEET URL OR ID</label>
        <input
          data-testid="connect-sheet-input"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="https://docs.google.com/spreadsheets/d/..."
          className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] focus:ring-1 focus:ring-[#c5ff00] outline-none px-3 py-2.5 rounded-sm text-sm mono"
        />

        {defaultId && (
          <button
            type="button"
            onClick={() => setValue(`https://docs.google.com/spreadsheets/d/${defaultId}/edit`)}
            className="mt-2 text-xs mono text-[#c5ff00] hover:text-[#d4ff3a]"
            data-testid="use-default-sheet-btn"
          >
            → use the original "mini bike parts" sheet
          </button>
        )}

        {error && (
          <div className="mt-4 border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">
            {error}
          </div>
        )}

        <button
          data-testid="connect-sheet-btn"
          onClick={submit}
          disabled={loading || !value.trim() || success}
          className="mt-6 w-full inline-flex items-center justify-center gap-2 bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-50 text-black font-medium px-4 py-3 rounded-sm transition-colors"
        >
          {success ? (
            <><CheckCircle size={18} weight="fill" /> Connected</>
          ) : loading ? (
            <><Spinner size={18} className="animate-spin" /> <span className="ticker mono">CONNECTING…</span></>
          ) : (
            "Connect Sheet"
          )}
        </button>
      </div>
    </div>
  );
}
