import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ChatTeardropDots, PaperPlaneRight, CheckCircle, X } from "@phosphor-icons/react";

export default function SuggestionBox() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);

  const submit = async () => {
    if (!text.trim()) return;
    setSending(true);
    setError(null);
    try {
      await api.submitSuggestion({ text: text.trim(), page: window.location.pathname });
      setSent(true);
      setText("");
      setTimeout(() => { setSent(false); setOpen(false); }, 2000);
    } catch (e) {
      setError(e?.response?.data?.detail || "Submit failed");
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <button
        data-testid="open-suggestion-btn"
        onClick={() => setOpen(true)}
        className="fixed bottom-20 lg:bottom-4 right-4 z-40 inline-flex items-center gap-2 px-4 py-2.5 bg-zinc-900 border border-zinc-700 hover:border-[#c5ff00] text-zinc-200 rounded-sm shadow-2xl text-sm transition-colors"
      >
        <ChatTeardropDots size={16} weight="fill" className="text-[#c5ff00]" />
        Send feedback
      </button>
    );
  }

  return (
    <div className="fixed bottom-20 lg:bottom-4 right-4 z-40 w-[360px] bg-zinc-950 border border-zinc-700 rounded-sm shadow-2xl">
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center gap-2">
        <ChatTeardropDots size={16} weight="fill" className="text-[#c5ff00]" />
        <div className="data-label text-zinc-400 flex-1">SUGGESTION · MAX 500 CHARS</div>
        <button onClick={() => setOpen(false)} className="text-zinc-500 hover:text-white" data-testid="close-suggestion-btn">
          <X size={14} />
        </button>
      </div>
      {sent ? (
        <div className="p-6 text-center">
          <CheckCircle size={28} weight="fill" className="text-emerald-400 mx-auto mb-2" />
          <div className="text-emerald-200 text-sm">Thanks — sent to admin.</div>
        </div>
      ) : (
        <div className="p-4 space-y-2">
          <textarea
            data-testid="suggestion-textarea"
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 500))}
            placeholder="Spotted something wrong, missing, or have an idea? Tell us…"
            rows={4}
            className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#c5ff00] px-3 py-2 text-sm outline-none rounded-sm resize-none"
          />
          <div className="flex items-center justify-between text-xs mono text-zinc-500">
            <span>{text.length} / 500</span>
            {error && <span className="text-red-300 truncate ml-2">{error}</span>}
          </div>
          <button
            data-testid="submit-suggestion-btn"
            onClick={submit}
            disabled={sending || !text.trim()}
            className="w-full bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-60 text-black py-2 rounded-sm text-sm font-medium inline-flex items-center justify-center gap-2"
          >
            <PaperPlaneRight size={14} weight="fill" />
            {sending ? <span className="ticker mono">SENDING…</span> : "Send to admin"}
          </button>
        </div>
      )}
    </div>
  );
}
