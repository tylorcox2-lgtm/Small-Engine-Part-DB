import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { PaperPlaneRight, ChatCircleDots, Sparkle } from "@phosphor-icons/react";

const SUGGESTIONS = [
  "What cam should I run for a 212cc Predator on methanol, targeting 7500 RPM?",
  "Compare GX200 vs Predator 212 cylinder head flow at 0.350\" lift.",
  "Best valve spring upgrade path for stage 3+ cams on a stock GX390 head?",
  "What's the safe RPM ceiling for a stock 5/8\" connecting rod?",
];

export default function ChatPanel({ currentTab }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [sessionId] = useState(() => `chat-${Math.random().toString(36).slice(2)}`);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const send = async (text) => {
    const msg = (text ?? input).trim();
    if (!msg) return;
    setMessages((m) => [...m, { role: "user", content: msg }]);
    setInput("");
    setSending(true);
    try {
      const res = await api.chat({
        session_id: sessionId,
        message: msg,
        context: currentTab ? { tab: currentTab } : null,
      });
      setMessages((m) => [...m, { role: "assistant", content: res.reply }]);
    } catch (e) {
      setMessages((m) => [...m, { role: "assistant", content: `[error] ${e?.response?.data?.detail || "request failed"}`, error: true }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3">
        <ChatCircleDots size={20} weight="fill" className="text-blue-400" />
        <div>
          <div className="data-label text-zinc-500">ENGINEERING ASSISTANT</div>
          <div className="text-xl font-bold tracking-tight mono">
            Claude · Sonnet 4.5
            {currentTab && <span className="text-zinc-500 text-base"> · ctx: {currentTab}</span>}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-6 space-y-4 max-w-4xl w-full mx-auto">
        {messages.length === 0 && (
          <div className="space-y-4">
            <div className="text-zinc-300 leading-relaxed">
              <p className="text-base">
                Ask me anything about your engine database, build combos, dyno curves, valve geometry,
                jetting, or compatibility. I'll cite confidence levels and reference the active tab when relevant.
              </p>
            </div>
            <div className="data-label text-zinc-500">QUICK STARTS</div>
            <div className="grid sm:grid-cols-2 gap-2">
              {SUGGESTIONS.map((s, i) => (
                <button
                  key={i}
                  data-testid={`quick-start-${i}`}
                  onClick={() => send(s)}
                  className="text-left border border-zinc-800 hover:border-zinc-600 bg-zinc-950 hover:bg-zinc-900/70 px-3 py-2.5 rounded-sm text-sm transition-colors text-zinc-300"
                >
                  <Sparkle size={12} className="inline-block mr-2 text-blue-400" weight="fill" />
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] px-4 py-3 rounded-sm border text-sm leading-relaxed whitespace-pre-wrap ${
                m.role === "user"
                  ? "bg-blue-600 border-blue-500 text-white"
                  : m.error
                  ? "bg-red-950/40 border-red-900 text-red-300"
                  : "bg-zinc-950 border-zinc-800 text-zinc-100"
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}

        {sending && (
          <div className="flex justify-start">
            <div className="px-4 py-3 bg-zinc-950 border border-zinc-800 rounded-sm">
              <span className="ticker mono text-blue-300 text-sm">THINKING…</span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-zinc-800 bg-zinc-950 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-end gap-2">
          <textarea
            data-testid="chat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Ask the engineering agent…"
            rows={1}
            className="flex-1 resize-none bg-zinc-900 border border-zinc-800 focus:border-blue-500 px-3 py-2.5 rounded-sm text-sm outline-none mono"
          />
          <button
            data-testid="chat-send-btn"
            onClick={() => send()}
            disabled={sending || !input.trim()}
            className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-3 py-2.5 rounded-sm transition-colors"
          >
            <PaperPlaneRight size={18} weight="fill" />
          </button>
        </div>
      </div>
    </div>
  );
}
