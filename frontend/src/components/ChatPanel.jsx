import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PaperPlaneRight, ChatCircleDots, Sparkle, Compass, Wrench, CheckCircle, X } from "@phosphor-icons/react";

const SUGGESTIONS_CHAT = [
  "What cam should I run for a 212cc Predator on methanol, targeting 7500 RPM?",
  "Compare GX200 vs Predator 212 cylinder head flow at 0.350\" lift.",
  "Best valve spring upgrade path for stage 3+ cams on a stock GX390 head?",
  "What's the safe RPM ceiling for a stock 5/8\" connecting rod?",
];

const SUGGESTIONS_ARCHITECT = [
  "Add an image_url column to every parts tab and fill it from trusted sources",
  "Create a new tab called 22_Dyno_Logs with columns RPM, HP, Torque, Notes",
  "For every row in 04_Pistons_Wiseco, find a product image from Wiseco's site",
  "Add a Confidence column to 05_Camshafts and 06_Heads",
  "Find product images for the first 20 rows of 03_Rods ARC Master",
];

export default function ChatPanel({ currentTab, onChange }) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [mode, setMode] = useState("chat"); // chat | architect
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [sessionId] = useState(() => `chat-${Math.random().toString(36).slice(2)}`);
  const [pendingPlan, setPendingPlan] = useState(null);
  const [executing, setExecuting] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending, pendingPlan]);

  const send = async (text) => {
    const msg = (text ?? input).trim();
    if (!msg) return;
    setMessages((m) => [...m, { role: "user", content: msg, mode }]);
    setInput("");
    setSending(true);
    try {
      if (mode === "architect") {
        const plan = await api.architectPlan(msg);
        setMessages((m) => [...m, { role: "assistant", content: plan.summary || "(no summary)", mode: "architect", plan }]);
        setPendingPlan(plan);
      } else {
        const res = await api.chat({
          session_id: sessionId,
          message: msg,
          context: currentTab ? { tab: currentTab } : null,
        });
        setMessages((m) => [...m, { role: "assistant", content: res.reply, mode: "chat" }]);
      }
    } catch (e) {
      setMessages((m) => [...m, { role: "assistant", content: `[error] ${e?.response?.data?.detail || "request failed"}`, error: true }]);
    } finally {
      setSending(false);
    }
  };

  const executePlan = async (plan) => {
    if (!plan?.plan_id) return;
    setExecuting(true);
    try {
      const res = await api.architectExecute(plan.plan_id);
      setMessages((m) => [...m, {
        role: "assistant",
        mode: "architect",
        content: `Executed ${res.results.length} operation(s).`,
        results: res.results,
      }]);
      setPendingPlan(null);
      onChange?.();
    } catch (e) {
      setMessages((m) => [...m, { role: "assistant", content: `[exec error] ${e?.response?.data?.detail || "request failed"}`, error: true }]);
    } finally {
      setExecuting(false);
    }
  };

  const suggestions = mode === "architect" ? SUGGESTIONS_ARCHITECT : SUGGESTIONS_CHAT;

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3">
        <ChatCircleDots size={20} weight="fill" className="text-[#c5ff00]" />
        <div className="flex-1 min-w-0">
          <div className="data-label text-zinc-500">
            {mode === "architect" ? "ARCHITECT MODE · DATABASE COMMANDS" : "ENGINEERING ASSISTANT"}
          </div>
          <div className="text-xl font-bold tracking-tight mono truncate">
            Claude · Sonnet 4.5
            {currentTab && mode === "chat" && <span className="text-zinc-500 text-base"> · ctx: {currentTab}</span>}
          </div>
        </div>
        <div className={`flex items-center border border-zinc-800 rounded-sm overflow-hidden ${isAdmin ? "" : "hidden"}`}>
          <button
            data-testid="mode-chat-btn"
            onClick={() => { setMode("chat"); setPendingPlan(null); }}
            className={`px-3 py-1.5 text-xs mono uppercase flex items-center gap-1.5 transition-colors ${
              mode === "chat" ? "bg-[#c5ff00] text-black" : "bg-zinc-950 text-zinc-400 hover:bg-zinc-900"
            }`}
          >
            <Compass size={12} weight={mode === "chat" ? "fill" : "regular"} /> Ask
          </button>
          <button
            data-testid="mode-architect-btn"
            onClick={() => { setMode("architect"); }}
            className={`px-3 py-1.5 text-xs mono uppercase flex items-center gap-1.5 transition-colors ${
              mode === "architect" ? "bg-emerald-600 text-white" : "bg-zinc-950 text-zinc-400 hover:bg-zinc-900"
            }`}
          >
            <Wrench size={12} weight={mode === "architect" ? "fill" : "regular"} /> Architect
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-6 space-y-4 max-w-4xl w-full mx-auto">
        {messages.length === 0 && (
          <div className="space-y-4">
            {mode === "architect" ? (
              <div className="border border-emerald-900/50 bg-emerald-950/20 px-4 py-3 rounded-sm text-emerald-100 text-sm leading-relaxed">
                <div className="font-bold mb-1 flex items-center gap-2">
                  <Wrench size={14} weight="fill" /> Architect mode
                </div>
                <p>Give natural-language commands. I'll plan an execution (add columns, create tabs, find images, deep-research rows) and you approve before anything happens.</p>
              </div>
            ) : (
              <p className="text-base text-zinc-300 leading-relaxed">
                Ask me anything about your engine database, build combos, dyno curves, valve geometry,
                jetting, or compatibility. I'll cite confidence levels and reference the active tab when relevant.
              </p>
            )}
            <div className="data-label text-zinc-500">QUICK STARTS</div>
            <div className="grid sm:grid-cols-2 gap-2">
              {suggestions.map((s, i) => (
                <button
                  key={i}
                  data-testid={`quick-start-${mode}-${i}`}
                  onClick={() => send(s)}
                  className={`text-left border bg-zinc-950 hover:bg-zinc-900/70 px-3 py-2.5 rounded-sm text-sm transition-colors text-zinc-300 ${
                    mode === "architect" ? "border-emerald-900/50 hover:border-emerald-700" : "border-zinc-800 hover:border-zinc-600"
                  }`}
                >
                  <Sparkle size={12} className={`inline-block mr-2 ${mode === "architect" ? "text-emerald-400" : "text-[#c5ff00]"}`} weight="fill" />
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] px-4 py-3 rounded-sm border text-sm leading-relaxed whitespace-pre-wrap ${
                m.role === "user"
                  ? m.mode === "architect"
                    ? "bg-emerald-600 border-emerald-500 text-white"
                    : "bg-[#c5ff00] border-[#c5ff00] text-black"
                  : m.error
                  ? "bg-red-950/40 border-red-900 text-red-300"
                  : "bg-zinc-950 border-zinc-800 text-zinc-100"
              }`}
            >
              {m.content}
              {m.plan && (
                <ArchitectPlanCard
                  plan={m.plan}
                  onExecute={executePlan}
                  executing={executing}
                  isCurrent={pendingPlan?.plan_id === m.plan.plan_id}
                />
              )}
              {m.results && <ResultsList results={m.results} />}
            </div>
          </div>
        ))}

        {sending && (
          <div className="flex justify-start">
            <div className="px-4 py-3 bg-zinc-950 border border-zinc-800 rounded-sm">
              <span className={`ticker mono text-sm ${mode === "architect" ? "text-emerald-300" : "text-[#c5ff00]"}`}>
                {mode === "architect" ? "PLANNING…" : "THINKING…"}
              </span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className={`border-t border-zinc-800 bg-zinc-950 px-6 py-4 ${mode === "architect" ? "border-t-emerald-900/40" : ""}`}>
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
            placeholder={mode === "architect"
              ? "Tell the agent what to build or change…"
              : "Ask the engineering agent…"}
            rows={1}
            className={`flex-1 resize-none bg-zinc-900 border focus:border-[#c5ff00] px-3 py-2.5 rounded-sm text-sm outline-none mono ${
              mode === "architect" ? "border-emerald-900/50 focus:border-emerald-500" : "border-zinc-800"
            }`}
          />
          <button
            data-testid="chat-send-btn"
            onClick={() => send()}
            disabled={sending || !input.trim()}
            className={`disabled:opacity-50 px-3 py-2.5 rounded-sm transition-colors ${
              mode === "architect" ? "bg-emerald-600 hover:bg-emerald-500" : "bg-[#c5ff00] hover:bg-[#d4ff3a]"
            }`}
          >
            <PaperPlaneRight size={18} weight="fill" />
          </button>
        </div>
      </div>
    </div>
  );
}

function ArchitectPlanCard({ plan, onExecute, executing, isCurrent }) {
  const ops = plan.operations || [];
  if (!ops.length && plan.needs_clarification) {
    return (
      <div className="mt-3 border border-yellow-900/50 bg-yellow-950/20 px-3 py-2 rounded-sm text-yellow-200 text-xs">
        <span className="data-label text-yellow-400 block mb-1">QUESTION</span>
        {plan.needs_clarification}
      </div>
    );
  }
  if (!ops.length) {
    return (
      <div className="mt-3 text-xs text-zinc-500 mono">no actionable operations planned</div>
    );
  }
  return (
    <div className="mt-3 space-y-2">
      <div className="data-label text-zinc-500">PLANNED OPERATIONS · {ops.length}</div>
      <div className="space-y-1.5">
        {ops.map((op, i) => (
          <div key={i} className="border border-zinc-800 bg-zinc-900/40 px-3 py-2 rounded-sm text-xs mono">
            <span className="text-emerald-400 uppercase mr-2">{op.op}</span>
            <span className="text-zinc-200">
              {Object.entries(op).filter(([k]) => k !== "op").map(([k, v]) => (
                <span key={k} className="mr-3">
                  <span className="text-zinc-500">{k}:</span> {Array.isArray(v) ? `[${v.join(", ")}]` : String(v)}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
      {plan.notes && (
        <div className="text-[11px] text-zinc-400 mono italic">note: {plan.notes}</div>
      )}
      {isCurrent && (
        <div className="flex gap-2 pt-1">
          <button
            data-testid="execute-plan-btn"
            onClick={() => onExecute(plan)}
            disabled={executing}
            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white px-3 py-1.5 rounded-sm text-xs font-medium"
          >
            <CheckCircle size={14} weight="fill" /> {executing ? <span className="ticker">EXECUTING…</span> : "Execute plan"}
          </button>
        </div>
      )}
    </div>
  );
}

function ResultsList({ results }) {
  return (
    <div className="mt-3 space-y-1.5">
      <div className="data-label text-zinc-500">RESULTS</div>
      {results.map((r, i) => (
        <div
          key={i}
          className={`border px-3 py-2 rounded-sm text-xs mono flex items-start gap-2 ${
            r.ok ? "border-emerald-900/40 bg-emerald-950/20 text-emerald-100" : "border-red-900/40 bg-red-950/20 text-red-200"
          }`}
        >
          {r.ok ? <CheckCircle size={12} weight="fill" className="mt-0.5 flex-shrink-0" /> : <X size={12} className="mt-0.5 flex-shrink-0" />}
          <div className="min-w-0 flex-1">
            <div className="font-bold uppercase">{r.op}</div>
            <div className="break-all">{r.ok ? (r.result?.summary || JSON.stringify(r.result).slice(0, 200)) : r.error}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
