import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Robot, Power, Sparkle, ArrowsClockwise, Clock, Lightbulb, Eye, Brain } from "@phosphor-icons/react";
import TrustedSources from "@/components/TrustedSources";

export default function CuratorAgent({ tabs = [], onApprovalCreated }) {
  const [status, setStatus] = useState(null);
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState({
    enabled: false,
    interval_minutes: 30,
    max_approvals_per_run: 3,
    target_tabs: [],
    do_research: true,
  });

  const load = async () => {
    try {
      const [s, r] = await Promise.all([api.agentStatus(), api.agentRuns(15)]);
      setStatus(s);
      setDraft({
        enabled: s.enabled,
        interval_minutes: s.interval_minutes,
        max_approvals_per_run: s.max_approvals_per_run,
        target_tabs: s.target_tabs || [],
        do_research: s.do_research,
      });
      setRuns(r.items || []);
    } catch (e) {
      setError(e?.response?.data?.detail || "Failed to load agent status");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const iv = setInterval(load, 15000);
    return () => clearInterval(iv);
    // eslint-disable-next-line
  }, []);

  const save = async (patch) => {
    setError(null);
    try {
      const next = { ...draft, ...patch };
      setDraft(next);
      await api.agentSettings(next);
      await load();
    } catch (e) {
      setError(e?.response?.data?.detail || "Save failed");
    }
  };

  const runOnce = async () => {
    setRunning(true);
    setError(null);
    try {
      await api.agentRunOnce();
      await load();
      onApprovalCreated?.();
    } catch (e) {
      setError(e?.response?.data?.detail || "Run failed");
    } finally {
      setRunning(false);
    }
  };

  const toggleTab = (name) => {
    const next = draft.target_tabs.includes(name)
      ? draft.target_tabs.filter((t) => t !== name)
      : [...draft.target_tabs, name];
    save({ target_tabs: next });
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-3 sticky top-0 z-10">
        <Robot size={22} weight="fill" className="text-emerald-400" />
        <div>
          <div className="data-label text-zinc-500">AUTONOMOUS CURATOR · CLAUDE SONNET 4.5</div>
          <div className="text-xl font-bold tracking-tight">Always-on research &amp; correction agent</div>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {status?.enabled ? (
            <span className="mono text-xs flex items-center gap-2 text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" /> ACTIVE
            </span>
          ) : (
            <span className="mono text-xs text-zinc-500">DISABLED</span>
          )}
          <button
            data-testid="agent-run-once-btn"
            onClick={runOnce}
            disabled={running}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-emerald-700 bg-emerald-900/30 hover:bg-emerald-900/60 disabled:opacity-60 text-emerald-200 rounded-sm text-sm"
          >
            {running ? <span className="ticker mono">RUNNING…</span> : (<><Sparkle size={14} weight="fill" /> Run now</>)}
          </button>
        </div>
      </div>

      {error && (
        <div className="m-6 border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">{error}</div>
      )}

      <div className="grid lg:grid-cols-[400px_1fr] gap-6 p-6 max-w-[1500px] mx-auto">
        {/* Settings */}
        <div className="space-y-4">
          <div className="border border-zinc-800 bg-zinc-950 p-5 rounded-sm">
            <div className="data-label text-zinc-500 mb-3">AGENT SETTINGS</div>

            <label className="flex items-center justify-between py-2 cursor-pointer">
              <div>
                <div className="text-sm font-medium flex items-center gap-2"><Power size={14} weight="fill" className={draft.enabled ? "text-emerald-400" : "text-zinc-500"} /> Enable autonomous mode</div>
                <div className="text-xs text-zinc-500 mt-0.5">Run on schedule even when you're away</div>
              </div>
              <Toggle
                checked={draft.enabled}
                onChange={(v) => save({ enabled: v })}
                testid="agent-toggle"
              />
            </label>

            <div className="border-t border-zinc-800 my-3" />

            <div className="py-2">
              <label className="data-label text-zinc-500 block mb-1">RUN EVERY</label>
              <div className="flex items-center gap-2">
                <input
                  data-testid="agent-interval-input"
                  type="number"
                  min={5}
                  max={1440}
                  value={draft.interval_minutes}
                  onChange={(e) => setDraft({ ...draft, interval_minutes: parseInt(e.target.value) || 30 })}
                  onBlur={() => save({ interval_minutes: draft.interval_minutes })}
                  className="bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-sm text-sm mono w-24 outline-none focus:border-[#c5ff00]"
                />
                <span className="text-sm text-zinc-400">minutes</span>
              </div>
            </div>

            <div className="py-2">
              <label className="data-label text-zinc-500 block mb-1">MAX APPROVALS / RUN</label>
              <input
                data-testid="agent-max-approvals-input"
                type="number"
                min={1}
                max={20}
                value={draft.max_approvals_per_run}
                onChange={(e) => setDraft({ ...draft, max_approvals_per_run: parseInt(e.target.value) || 3 })}
                onBlur={() => save({ max_approvals_per_run: draft.max_approvals_per_run })}
                className="bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-sm text-sm mono w-24 outline-none focus:border-[#c5ff00]"
              />
            </div>

            <label className="flex items-center justify-between py-2 cursor-pointer mt-2">
              <div>
                <div className="text-sm font-medium flex items-center gap-2"><Eye size={14} weight="fill" /> Web research per proposal</div>
                <div className="text-xs text-zinc-500 mt-0.5">Cross-check sources before staging</div>
              </div>
              <Toggle
                checked={draft.do_research}
                onChange={(v) => save({ do_research: v })}
                testid="agent-research-toggle"
              />
            </label>
          </div>

          {/* Target tabs */}
          <div className="border border-zinc-800 bg-zinc-950 p-5 rounded-sm">
            <div className="data-label text-zinc-500 mb-1">TARGET TABS</div>
            <div className="text-xs text-zinc-600 mb-3">Empty = curate all tabs in rotation</div>
            <div className="grid grid-cols-1 gap-1 max-h-72 overflow-y-auto pr-1">
              {tabs.map((t) => {
                const checked = draft.target_tabs.includes(t.name);
                return (
                  <label
                    key={t.name}
                    className="flex items-center gap-2 px-2 py-1.5 hover:bg-zinc-900 cursor-pointer rounded-sm"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTab(t.name)}
                      data-testid={`agent-target-${t.name}`}
                      className="accent-emerald-500"
                    />
                    <span className="mono text-xs flex-1 truncate">{t.name}</span>
                    <span className="text-[10px] text-zinc-600">{t.rows}r</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="border border-[#c5ff00]/30 bg-[#c5ff00]/10 p-4 rounded-sm flex gap-3">
            <Lightbulb size={18} weight="fill" className="text-[#c5ff00] flex-shrink-0 mt-0.5" />
            <div className="text-xs text-[#e8ffb0] leading-relaxed">
              The Curator NEVER writes directly to your sheet. Every proposed correction lands in the
              Approval Queue with engineering rationale, confidence rating, and source URLs. You stay in
              control.
            </div>
          </div>

          <TrustedSources />
        </div>

        {/* Runs feed */}
        <div className="space-y-4">
          {status && (
            <div className="grid grid-cols-3 gap-3">
              <div className="border border-zinc-800 bg-zinc-950 p-3 rounded-sm">
                <div className="data-label text-zinc-500">LAST RUN</div>
                <div className="mono text-sm mt-1">
                  {status.last_run_at ? new Date(status.last_run_at).toLocaleString() : "—"}
                </div>
              </div>
              <div className="border border-zinc-800 bg-zinc-950 p-3 rounded-sm">
                <div className="data-label text-zinc-500">NEXT RUN</div>
                <div className="mono text-sm mt-1">
                  {status.enabled
                    ? status.next_run_at
                      ? new Date(status.next_run_at).toLocaleString()
                      : "queued"
                    : "agent off"}
                </div>
              </div>
              <div className="border border-zinc-800 bg-zinc-950 p-3 rounded-sm">
                <div className="data-label text-zinc-500">STATUS</div>
                <div className={`mono text-sm mt-1 ${
                  status.last_run_status === "completed" ? "text-emerald-300"
                  : status.last_run_status === "failed" ? "text-red-300"
                  : "text-zinc-300"
                }`}>
                  {status.last_run_status || "never run"}
                </div>
              </div>
            </div>
          )}

          {status?.last_run_summary && (
            <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
              <div className="data-label text-zinc-500 mb-1">LATEST SUMMARY</div>
              <div className="text-sm text-zinc-200">{status.last_run_summary}</div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Brain size={16} className="text-[#c5ff00]" />
            <div className="data-label text-zinc-500">RUN HISTORY · {runs.length}</div>
            <button onClick={load} className="ml-auto text-zinc-500 hover:text-white">
              <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} />
            </button>
          </div>

          {runs.length === 0 && !loading && (
            <div className="text-center py-12 text-zinc-600">
              <Clock size={32} className="mx-auto mb-2 text-zinc-700" />
              <div className="data-label">NO RUNS YET</div>
              <div className="text-xs mt-1">Hit "Run now" to trigger the agent immediately.</div>
            </div>
          )}

          <div className="space-y-3">
            {runs.map((r) => (
              <RunCard key={r.id} run={r} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function RunCard({ run }) {
  const [open, setOpen] = useState(false);
  const ok = run.status === "completed";
  const fail = run.status === "failed";
  return (
    <div className="border border-zinc-800 bg-zinc-950 rounded-sm">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-zinc-900/50"
      >
        <span className={`h-2 w-2 rounded-full ${ok ? "bg-emerald-400" : fail ? "bg-red-400" : "bg-yellow-400"}`} />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium truncate text-zinc-100">{run.summary || run.status}</div>
          <div className="mono text-[10px] text-zinc-500 mt-0.5">
            {new Date(run.started_at).toLocaleString()} · {(run.actions || []).length} actions
          </div>
        </div>
        <span className="mono text-[10px] uppercase text-zinc-500">{run.status}</span>
      </button>
      {open && (
        <div className="border-t border-zinc-800 px-4 py-3 space-y-2">
          {(run.actions || []).length === 0 && (
            <div className="text-xs text-zinc-500 mono">no detailed actions</div>
          )}
          {(run.actions || []).map((a, i) => (
            <div key={i} className="border border-zinc-900 bg-zinc-900/40 p-3 rounded-sm">
              <div className="data-label text-zinc-500">{a.step}</div>
              {a.step === "approval_created" ? (
                <div className="mt-1.5 text-xs space-y-1">
                  <div className="mono">
                    <span className="text-zinc-500">tab</span> {a.tab} <span className="text-zinc-700">·</span>{" "}
                    <span className="text-zinc-500">row</span> {a.row} <span className="text-zinc-700">·</span>{" "}
                    <span className="text-zinc-500">col</span> {a.column}
                  </div>
                  <div className="mono">
                    <span className="text-zinc-500">from</span> <span className="text-zinc-300">{String(a.old || "")}</span> →{" "}
                    <span className="text-[#c5ff00]">{String(a.new || "")}</span>
                  </div>
                  {a.research_sources?.length > 0 && (
                    <div className="mono text-[10px] text-zinc-500 mt-1">
                      sources: {a.research_sources.map((u, j) => (
                        <a key={j} href={u} target="_blank" rel="noreferrer" className="text-[#c5ff00] hover:text-[#d4ff3a] mr-1.5 underline">
                          [{j + 1}]
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <pre className="mt-1 text-[11px] text-zinc-400 mono whitespace-pre-wrap break-all">
                  {JSON.stringify(a, null, 0)}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Toggle({ checked, onChange, testid }) {
  return (
    <button
      type="button"
      data-testid={testid}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 rounded-full transition-colors ${checked ? "bg-emerald-500" : "bg-zinc-700"}`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}
