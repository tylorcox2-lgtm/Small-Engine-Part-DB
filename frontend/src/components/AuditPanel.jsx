import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Brain, ShieldWarning, ListChecks, Sparkle, ArrowsClockwise, Stack } from "@phosphor-icons/react";

const SEV = {
  high: { label: "HIGH", cls: "border-red-500/60 text-red-300 bg-red-950/30" },
  medium: { label: "MED", cls: "border-yellow-500/60 text-yellow-300 bg-yellow-950/30" },
  low: { label: "LOW", cls: "border-zinc-500/60 text-zinc-300 bg-zinc-950/30" },
};

const CONF = {
  "OEM Verified": "border-emerald-500/50 text-emerald-300",
  "Manufacturer Verified": "border-emerald-500/50 text-emerald-300",
  "Dyno Verified": "border-[#c5ff00]/50 text-[#c5ff00]",
  "Community Verified": "border-yellow-500/50 text-yellow-300",
  Estimated: "border-orange-500/50 text-orange-300",
  Unverified: "border-red-500/50 text-red-300",
};

export default function AuditPanel({ tabName, onApprovalCreated }) {
  const [running, setRunning] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [hasCache, setHasCache] = useState(false);
  const [staging, setStaging] = useState({}); // issue index -> bool

  const ensureCache = async () => {
    try {
      await api.tabData(tabName);
      setHasCache(true);
    } catch (e) {
      // ignore
    }
  };

  useEffect(() => {
    setResult(null);
    setError(null);
    ensureCache();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabName]);

  const runAudit = async () => {
    setRunning(true);
    setError(null);
    try {
      await ensureCache();
      const r = await api.audit({ tab_name: tabName, max_rows: 80 });
      setResult(r);
    } catch (e) {
      setError(e?.response?.data?.detail || "Audit failed");
    } finally {
      setRunning(false);
    }
  };

  const stageFix = async (issue, idx) => {
    if (!issue.row_index || !issue.column || !issue.suggestion) return;
    setStaging((s) => ({ ...s, [idx]: true }));
    try {
      await api.createApproval({
        tab_name: tabName,
        row_index: issue.row_index,
        operation: "update",
        cell_updates: { [issue.column]: issue.suggestion },
        rationale: issue.description,
        source: "ai-audit",
        confidence: issue.confidence || "Estimated",
      });
      onApprovalCreated?.();
      setStaging((s) => ({ ...s, [idx]: "done" }));
    } catch (e) {
      setStaging((s) => ({ ...s, [idx]: false }));
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 flex items-center gap-4">
        <div className="flex items-center gap-3">
          <Brain size={20} weight="fill" className="text-[#c5ff00]" />
          <div>
            <div className="data-label text-zinc-500">AI AUDIT · CLAUDE SONNET 4.5</div>
            <div className="text-xl font-bold tracking-tight mono">{tabName}</div>
          </div>
        </div>
        <div className="flex-1" />
        <button
          data-testid="run-audit-btn"
          onClick={runAudit}
          disabled={running}
          className="inline-flex items-center gap-2 bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-60 px-4 py-2 rounded-sm text-sm font-medium"
        >
          {running ? (
            <><ArrowsClockwise size={14} className="animate-spin" /> <span className="ticker mono">AUDITING…</span></>
          ) : (
            <><Sparkle size={14} weight="fill" /> Run Audit</>
          )}
        </button>
      </div>

      {error && (
        <div className="m-6 border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">{error}</div>
      )}

      {bulkResult && (
        <div className="m-6 border border-purple-900/50 bg-purple-950/20 rounded-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-purple-900/40 flex items-center gap-3">
            <Stack size={16} weight="fill" className="text-purple-300" />
            <div>
              <div className="data-label text-purple-300">BULK AUDIT RESULTS</div>
              <div className="text-sm mono mt-0.5">
                {bulkResult.tabs_audited} tabs · <span className="text-red-300">{bulkResult.total_high} high</span> · <span className="text-yellow-300">{bulkResult.total_medium} med</span> · <span className="text-zinc-400">{bulkResult.total_low} low</span>
              </div>
            </div>
            <div className="flex-1" />
            <button onClick={() => setBulkResult(null)} className="text-zinc-500 hover:text-white text-xs mono">close ×</button>
          </div>
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-xs mono">
              <thead className="bg-zinc-950 sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 data-label text-zinc-500">TAB</th>
                  <th className="text-right px-3 py-2 data-label text-zinc-500">HIGH</th>
                  <th className="text-right px-3 py-2 data-label text-zinc-500">MED</th>
                  <th className="text-right px-3 py-2 data-label text-zinc-500">LOW</th>
                  <th className="text-left px-3 py-2 data-label text-zinc-500">SUMMARY</th>
                </tr>
              </thead>
              <tbody>
                {bulkResult.by_tab.map((t) => (
                  <tr key={t.tab} className="border-t border-zinc-900 hover:bg-zinc-900/40">
                    <td className="px-3 py-1.5 text-zinc-200">{t.tab}</td>
                    <td className="px-3 py-1.5 text-right text-red-300">{t.high ?? 0}</td>
                    <td className="px-3 py-1.5 text-right text-yellow-300">{t.medium ?? 0}</td>
                    <td className="px-3 py-1.5 text-right text-zinc-400">{t.low ?? 0}</td>
                    <td className="px-3 py-1.5 text-zinc-300 max-w-md truncate">
                      {t.error ? <span className="text-red-300">err: {t.error}</span> : t.summary || (t.skipped ? "(skipped)" : "")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!result && !running && (
        <div className="flex-1 flex items-center justify-center px-8">
          <div className="text-center max-w-md">
            <ShieldWarning size={48} className="mx-auto text-zinc-700 mb-4" />
            <div className="data-label text-zinc-500 mb-2">NO AUDIT YET</div>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Run an audit to detect missing critical specs, duplicates, inconsistent units,
              suspicious values, and weak provenance in <span className="mono text-zinc-200">{tabName}</span>.
              Suggested fixes can be staged into the Approval Queue.
            </p>
          </div>
        </div>
      )}

      {running && (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-zinc-500 text-center">
            <div className="ticker mono">SCANNING ROWS · COMPARING SCHEMA · CHECKING UNITS</div>
            <div className="data-label mt-3 text-zinc-600">CLAUDE SONNET 4.5 · ENGINEERING MODE</div>
          </div>
        </div>
      )}

      {result && (
        <div className="flex-1 overflow-auto p-6 space-y-6">
          {/* Stats */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              ["TOTAL ISSUES", result.stats.issues_total, "text-white"],
              ["HIGH", result.stats.high, "text-red-300"],
              ["MEDIUM", result.stats.medium, "text-yellow-300"],
              ["LOW", result.stats.low, "text-zinc-300"],
              ["ROWS · COLS", `${result.stats.row_count} · ${result.stats.col_count}`, "text-[#c5ff00]"],
            ].map(([label, val, cls]) => (
              <div key={label} className="border border-zinc-800 bg-zinc-950 p-3 rounded-sm">
                <div className="data-label text-zinc-500">{label}</div>
                <div className={`text-2xl font-bold mono mt-1 ${cls}`}>{val}</div>
              </div>
            ))}
          </div>

          {/* Summary */}
          {result.summary && (
            <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
              <div className="data-label text-zinc-500 mb-2">SUMMARY</div>
              <p className="text-sm text-zinc-200 leading-relaxed">{result.summary}</p>
            </div>
          )}

          {/* Issues list */}
          <div className="space-y-2">
            <div className="data-label text-zinc-500">ISSUES · {result.issues.length}</div>
            {result.issues.length === 0 && (
              <div className="border border-emerald-900/40 bg-emerald-950/20 text-emerald-300 px-4 py-3 rounded-sm text-sm">
                ✓ No issues detected — schema looks clean.
              </div>
            )}
            {result.issues.map((it, idx) => {
              const sev = SEV[it.severity] || SEV.low;
              const conf = CONF[it.confidence] || CONF.Estimated;
              const stagedState = staging[idx];
              const canStage = it.row_index && it.column && it.suggestion;
              return (
                <div
                  key={idx}
                  data-testid={`issue-${idx}`}
                  className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm flex items-start gap-4"
                >
                  <div className="flex flex-col gap-1.5 w-24 flex-shrink-0">
                    <span className={`mono text-[10px] px-2 py-0.5 border rounded-sm w-fit ${sev.cls}`}>{sev.label}</span>
                    <span className="mono text-[10px] text-zinc-500 uppercase">{it.category}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-zinc-100 leading-relaxed">{it.description}</div>
                    {(it.row_index || it.column) && (
                      <div className="mt-1 mono text-xs text-zinc-500">
                        {it.row_index && <span>row {it.row_index}</span>}
                        {it.row_index && it.column && <span> · </span>}
                        {it.column && <span>col {it.column}</span>}
                      </div>
                    )}
                    {it.suggestion && (
                      <div className="mt-2 border-l-2 border-[#c5ff00]/50 pl-3 text-sm text-zinc-300 leading-relaxed">
                        <span className="data-label text-[#c5ff00] mr-2">SUGGEST</span>
                        <span className="mono">{it.suggestion}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-2 flex-shrink-0">
                    <span className={`mono text-[10px] px-2 py-0.5 border rounded-sm ${conf}`}>{it.confidence}</span>
                    {canStage && (
                      stagedState === "done" ? (
                        <span className="text-xs mono text-emerald-400">✓ staged</span>
                      ) : (
                        <button
                          data-testid={`stage-fix-${idx}`}
                          onClick={() => stageFix(it, idx)}
                          disabled={stagedState === true}
                          className="text-xs px-3 py-1 bg-[#c5ff00] hover:bg-[#d4ff3a] disabled:opacity-50 rounded-sm"
                        >
                          {stagedState === true ? "…" : "Stage fix →"}
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
