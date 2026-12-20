import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import {
  GraduationCap,
  ArrowRight,
  ArrowLeft,
  Lightbulb,
  CheckCircle,
  Sparkle,
  Warning,
  CaretDown,
  CaretRight,
  Check,
  SkipForward,
} from "@phosphor-icons/react";

// Exact build order the user walks through, one part at a time.
const PART_STEPS = [
  { key: "block", label: "Block", hint: "Size / stock engine" },
  { key: "crankshaft", label: "Crankshaft", hint: "Stock, aftermarket, stroker…" },
  { key: "camshaft", label: "Camshaft", hint: "Duration & lift profile" },
  { key: "flywheel", label: "Flywheel", hint: "Weight & ignition timing" },
  { key: "ignition", label: "Ignition coil", hint: "Spark energy & timing curve" },
  { key: "rod", label: "Connecting rod", hint: "Length & strength" },
  { key: "piston", label: "Piston", hint: "Compression & wrist pin" },
  { key: "head", label: "Cylinder head", hint: "Chamber volume & ports" },
  { key: "valves", label: "Valves", hint: "Size & type" },
  { key: "valve_springs", label: "Valve springs", hint: "+ retainers, keepers, lash caps" },
  { key: "rockers", label: "Rockers", hint: "Ratio & strength" },
  { key: "pushrods", label: "Pushrods", hint: "Length & stiffness" },
  { key: "carburetor", label: "Carburetor", hint: "Venturi size" },
  { key: "exhaust", label: "Exhaust", hint: "Style & tuning" },
];

const COSMETIC_SLOTS = [
  { key: "side_cover", label: "Side cover" },
  { key: "valve_cover", label: "Valve cover" },
  { key: "intake_manifold", label: "Intake manifold" },
  { key: "exhaust_finish", label: "Exhaust style / finish" },
];

const LABELS = Object.fromEntries(
  [...PART_STEPS, ...COSMETIC_SLOTS].map((s) => [s.key, s.label])
);

const PART_ORDER = PART_STEPS.map((s) => s.key);

// screen 0 = intro, 1..PART_STEPS.length = part steps, then cosmetic, then results
const COSMETIC_SCREEN = PART_STEPS.length + 1;
const RESULT_SCREEN = PART_STEPS.length + 2;
const TOTAL_SCREENS = PART_STEPS.length + 3; // intro + parts + cosmetic + results

const RELIABILITY_CLS = {
  high: "border-emerald-500/50 text-emerald-300",
  medium: "border-yellow-500/50 text-yellow-300",
  low: "border-orange-500/50 text-orange-300",
  "race-only": "border-red-500/50 text-red-300",
};

export default function EngineBuilderAssistant({ onSwitchToBuildLab }) {
  const [screen, setScreen] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [spec, setSpec] = useState({});
  const [notes, setNotes] = useState("");

  const [slots, setSlots] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(true);

  const [explanation, setExplanation] = useState("");
  const [explSource, setExplSource] = useState("ai");
  const [explLoading, setExplLoading] = useState(false);

  const [result, setResult] = useState(null);
  const [resultLoading, setResultLoading] = useState(false);
  const [resultError, setResultError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const r = await api.partsOptions();
        setSlots(r.slots || {});
      } catch (e) {
        setSlots({});
      } finally {
        setLoadingSlots(false);
      }
    })();
  }, []);

  const currentPartStep =
    screen >= 1 && screen <= PART_STEPS.length ? PART_STEPS[screen - 1] : null;
  const isIntro = screen === 0;
  const isCosmetic = screen === COSMETIC_SCREEN;
  const isResult = screen === RESULT_SCREEN;

  const priorSpecFor = useCallback(
    (stepKey) => {
      const idx = PART_ORDER.indexOf(stepKey);
      const priorKeys = idx === -1 ? PART_ORDER : PART_ORDER.slice(0, idx);
      const out = {};
      priorKeys.forEach((k) => {
        if (spec[k]) out[LABELS[k] || k] = spec[k];
      });
      return out;
    },
    [spec]
  );

  const fetchExplanation = useCallback(async (stepKey, stepLabel, selectedValue, specSoFar) => {
    setExplLoading(true);
    try {
      const r = await api.builderExplain({
        step_key: stepKey,
        step_label: stepLabel,
        selected_value: selectedValue || null,
        spec_so_far: specSoFar,
      });
      setExplanation(r.explanation);
      setExplSource(r.source || "ai");
    } catch (e) {
      setExplanation("");
      setExplSource("fallback");
    } finally {
      setExplLoading(false);
    }
  }, []);

  // Load the teaching explanation whenever we land on a new step.
  useEffect(() => {
    if (currentPartStep) {
      fetchExplanation(
        currentPartStep.key,
        currentPartStep.label,
        spec[currentPartStep.key],
        priorSpecFor(currentPartStep.key)
      );
    } else if (isCosmetic) {
      fetchExplanation("cosmetic", "Cosmetic finish", null, priorSpecFor("cosmetic"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  const updatePart = (key, value) => {
    setSpec((s) => ({ ...s, [key]: value }));
    // Any change to the spec invalidates a previously-computed estimate so Results re-runs.
    setResult(null);
    setResultError(null);
    if (currentPartStep && currentPartStep.key === key) {
      fetchExplanation(currentPartStep.key, currentPartStep.label, value, priorSpecFor(key));
    }
  };

  const goTo = (n) => {
    const clamped = Math.max(0, Math.min(TOTAL_SCREENS - 1, n));
    setScreen(clamped);
    setMaxReached((m) => Math.max(m, clamped));
  };
  const next = () => goTo(screen + 1);
  const back = () => goTo(screen - 1);

  const runEstimate = async () => {
    setResultLoading(true);
    setResultError(null);
    try {
      const cosmeticSummary = COSMETIC_SLOTS.map((c) => spec[c.key] && `${c.label}: ${spec[c.key]}`)
        .filter(Boolean)
        .join("; ");
      const cleaned = Object.fromEntries(
        PART_ORDER.filter((k) => spec[k]).map((k) => [k, spec[k]])
      );
      const combinedNotes = [notes.trim(), cosmeticSummary && `Cosmetic finish — ${cosmeticSummary}`]
        .filter(Boolean)
        .join(". ");
      if (combinedNotes) cleaned.notes = combinedNotes;
      const r = await api.build(cleaned);
      setResult(r);
    } catch (e) {
      setResultError(e?.response?.data?.detail || "Build estimation failed");
    } finally {
      setResultLoading(false);
    }
  };

  useEffect(() => {
    if (isResult && !result && !resultLoading) {
      runEstimate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isResult]);

  const startOver = () => {
    setSpec({});
    setNotes("");
    setResult(null);
    setResultError(null);
    goTo(0);
  };

  const railItems = useMemo(() => {
    const items = [{ idx: 0, label: "How this works" }];
    PART_STEPS.forEach((s, i) => items.push({ idx: i + 1, label: s.label }));
    items.push({ idx: COSMETIC_SCREEN, label: "Cosmetic finish" });
    items.push({ idx: RESULT_SCREEN, label: "Your build" });
    return items;
  }, []);

  return (
    <div className="flex-1 overflow-y-auto flex">
      {/* Left rail */}
      <aside className="w-64 shrink-0 border-r border-zinc-800 bg-zinc-950 flex flex-col">
        <div className="border-b border-zinc-800 px-4 py-4 flex items-center gap-3">
          <GraduationCap size={20} weight="fill" className="text-blue-400" />
          <div>
            <div className="data-label text-zinc-500">BUILDER ASSISTANT</div>
            <div className="text-sm font-bold tracking-tight">Learn &amp; build</div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto py-2">
          {railItems.map((item) => {
            const reachable = item.idx <= maxReached;
            const active = item.idx === screen;
            const done = item.idx < maxReached;
            return (
              <button
                key={item.idx}
                data-testid={`builder-rail-${item.idx}`}
                disabled={!reachable}
                onClick={() => reachable && goTo(item.idx)}
                className={`w-full flex items-center gap-2 px-4 py-1.5 text-left text-xs transition-colors ${
                  active
                    ? "bg-zinc-900 border-l-2 border-blue-500 text-blue-300"
                    : reachable
                    ? "border-l-2 border-transparent text-zinc-400 hover:text-white hover:bg-zinc-900/60"
                    : "border-l-2 border-transparent text-zinc-700 cursor-not-allowed"
                }`}
              >
                {done ? (
                  <Check size={12} weight="bold" className="text-emerald-500 shrink-0" />
                ) : (
                  <CaretRight size={10} className="shrink-0" />
                )}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="border-b border-zinc-800 bg-zinc-950 px-6 py-4 sticky top-0 z-10">
          <div className="flex items-center justify-between">
            <div className="data-label text-zinc-500">
              {isIntro
                ? "WELCOME"
                : isResult
                ? "BUILD COMPLETE"
                : `STEP ${screen} OF ${PART_STEPS.length + 1}`}
            </div>
            {loadingSlots && <span className="ticker mono text-blue-300 text-xs">LOADING CATALOG…</span>}
          </div>
          {!isIntro && !isResult && (
            <div className="mt-2 h-1 bg-zinc-900 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-300"
                style={{ width: `${(screen / (PART_STEPS.length + 1)) * 100}%` }}
              />
            </div>
          )}
        </div>

        <div className="flex-1 p-6 max-w-[1100px] w-full mx-auto">
          {isIntro && <IntroScreen onStart={next} />}

          {currentPartStep && (
            <PartStepScreen
              step={currentPartStep}
              value={spec[currentPartStep.key] || ""}
              onChange={(v) => updatePart(currentPartStep.key, v)}
              options={slots?.[currentPartStep.key]?.options || []}
              sourceTab={slots?.[currentPartStep.key]?.tab}
              source={slots?.[currentPartStep.key]?.source}
              explanation={explanation}
              explLoading={explLoading}
              explSource={explSource}
              onBack={back}
              onNext={next}
            />
          )}

          {isCosmetic && (
            <CosmeticScreen
              spec={spec}
              slots={slots}
              onChange={updatePart}
              explanation={explanation}
              explLoading={explLoading}
              explSource={explSource}
              notes={notes}
              setNotes={(v) => {
                setNotes(v);
                setResult(null);
                setResultError(null);
              }}
              onBack={back}
              onNext={next}
            />
          )}

          {isResult && (
            <ResultScreen
              spec={spec}
              result={result}
              loading={resultLoading}
              error={resultError}
              onBack={back}
              onStartOver={startOver}
              onSwitchToBuildLab={onSwitchToBuildLab}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function IntroScreen({ onStart }) {
  return (
    <div className="max-w-2xl">
      <div className="data-label text-blue-400 mb-2">ENGINE BUILDER ASSISTANT</div>
      <h1 className="text-3xl font-bold tracking-tight mb-4" style={{ fontFamily: "Chivo" }}>
        Let's build your engine, one part at a time
      </h1>
      <p className="text-zinc-300 leading-relaxed mb-4">
        You don't need to be a mechanic to use this. We'll walk through the build in the exact
        order a real engine comes together — starting with the block and ending with the cosmetic
        finish — and at every step an AI assistant explains what that part does, why it has to be
        chosen right then, and how it works together with everything you've already picked.
      </p>
      <p className="text-zinc-300 leading-relaxed mb-6">
        By the time you reach the end, you'll have a real build spec pulled from the verified parts
        database, a plain-English understanding of how each piece fits together, and a performance
        estimate for the whole combination.
      </p>
      <div className="border border-zinc-800 bg-zinc-950 rounded-sm p-4 mb-6">
        <div className="data-label text-zinc-500 mb-3">THE BUILD ORDER</div>
        <div className="flex flex-wrap gap-1.5">
          {PART_STEPS.map((s, i) => (
            <span
              key={s.key}
              className="mono text-[11px] px-2 py-1 rounded-sm bg-zinc-900 border border-zinc-800 text-zinc-300"
            >
              {i + 1}. {s.label}
            </span>
          ))}
          <span className="mono text-[11px] px-2 py-1 rounded-sm bg-zinc-900 border border-zinc-800 text-zinc-300">
            {PART_STEPS.length + 1}. Cosmetic finish
          </span>
        </div>
        <p className="text-xs text-zinc-500 mt-3">
          Order matters: each part depends on what came before it and sets limits for what comes
          next — that's exactly why we go in this order instead of jumping around.
        </p>
      </div>
      <button
        data-testid="builder-start-btn"
        onClick={onStart}
        className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-5 py-3 rounded-sm font-medium transition-colors"
      >
        Start building <ArrowRight size={16} weight="bold" />
      </button>
    </div>
  );
}

function ExplanationPanel({ explanation, loading, source }) {
  return (
    <div className="border border-blue-900/50 bg-blue-950/10 rounded-sm p-4">
      <div className="data-label text-blue-400 mb-2 flex items-center gap-2">
        <Lightbulb size={14} weight="fill" /> AI ASSISTANT
        {source === "fallback" && !loading && (
          <span className="text-[9px] text-zinc-600 normal-case">(basic explanation)</span>
        )}
      </div>
      {loading ? (
        <div className="ticker mono text-blue-300 text-xs">THINKING…</div>
      ) : (
        <div className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
          {explanation}
        </div>
      )}
    </div>
  );
}

function PartStepScreen({
  step,
  value,
  onChange,
  options,
  sourceTab,
  source,
  explanation,
  explLoading,
  explSource,
  onBack,
  onNext,
}) {
  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <div className="space-y-4">
        <div>
          <div className="data-label text-zinc-500 mb-1">{step.hint}</div>
          <h2 className="text-2xl font-bold tracking-tight" style={{ fontFamily: "Chivo" }}>
            {step.label}
          </h2>
        </div>

        <SlotPicker
          slotKey={step.key}
          label={step.label}
          sourceTab={sourceTab}
          source={source}
          options={options}
          value={value}
          onChange={onChange}
        />

        <div className="flex items-center justify-between pt-2">
          <button
            data-testid="builder-back-btn"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-zinc-400 hover:text-white px-3 py-2 text-sm"
          >
            <ArrowLeft size={14} /> Back
          </button>
          <div className="flex items-center gap-3">
            {!value && (
              <span className="text-xs text-zinc-600 flex items-center gap-1">
                <SkipForward size={12} /> you can skip and decide later
              </span>
            )}
            <button
              data-testid="builder-next-btn"
              onClick={onNext}
              className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-sm text-sm font-medium transition-colors"
            >
              {value ? "Next" : "Skip for now"} <ArrowRight size={14} weight="bold" />
            </button>
          </div>
        </div>
      </div>

      <ExplanationPanel explanation={explanation} loading={explLoading} source={explSource} />
    </div>
  );
}

function CosmeticScreen({ spec, slots, onChange, explanation, explLoading, explSource, notes, setNotes, onBack, onNext }) {
  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <div className="space-y-4">
        <div>
          <div className="data-label text-zinc-500 mb-1">LOOKS, NOT PERFORMANCE</div>
          <h2 className="text-2xl font-bold tracking-tight" style={{ fontFamily: "Chivo" }}>
            Cosmetic finish
          </h2>
        </div>

        {COSMETIC_SLOTS.map((c) => (
          <SlotPicker
            key={c.key}
            slotKey={c.key}
            label={c.label}
            sourceTab={slots?.[c.key]?.tab}
            source={slots?.[c.key]?.source || "preset"}
            options={slots?.[c.key]?.options || []}
            value={spec[c.key] || ""}
            onChange={(v) => onChange(c.key, v)}
          />
        ))}

        <div>
          <label className="data-label text-zinc-600 block mb-1">Additional notes (free text)</label>
          <textarea
            data-testid="builder-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="timing advance, jetting, gearing, target RPM…"
            className="w-full bg-zinc-900 border border-zinc-800 focus:border-blue-500 px-3 py-2 text-sm mono outline-none rounded-sm"
          />
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            onClick={onBack}
            data-testid="builder-back-btn"
            className="inline-flex items-center gap-2 text-zinc-400 hover:text-white px-3 py-2 text-sm"
          >
            <ArrowLeft size={14} /> Back
          </button>
          <button
            data-testid="builder-finish-btn"
            onClick={onNext}
            className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-5 py-3 rounded-sm font-medium transition-colors"
          >
            <Sparkle size={16} weight="fill" /> Finish &amp; estimate performance
          </button>
        </div>
      </div>

      <ExplanationPanel explanation={explanation} loading={explLoading} source={explSource} />
    </div>
  );
}

function ResultScreen({ spec, result, loading, error, onBack, onStartOver, onSwitchToBuildLab }) {
  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center gap-3 mb-2">
        <CheckCircle size={24} weight="fill" className="text-emerald-400" />
        <h2 className="text-2xl font-bold tracking-tight" style={{ fontFamily: "Chivo" }}>
          Your build, start to finish
        </h2>
      </div>

      <div className="border border-zinc-800 bg-zinc-950 rounded-sm p-4">
        <div className="data-label text-zinc-500 mb-2">THE SPEC YOU BUILT</div>
        <div className="flex flex-wrap gap-1.5">
          {[...PART_STEPS, ...COSMETIC_SLOTS].map((s) =>
            spec[s.key] ? (
              <span
                key={s.key}
                className="mono text-[11px] px-2 py-1 rounded-sm bg-zinc-900 border border-zinc-800 text-zinc-300"
                title={s.label}
              >
                {s.label}: <span className="text-blue-300">{spec[s.key]}</span>
              </span>
            ) : null
          )}
        </div>
      </div>

      {error && (
        <div className="border border-red-900 bg-red-950/40 text-red-300 px-3 py-2 rounded-sm text-sm">
          {error}
        </div>
      )}
      {loading && (
        <div className="border border-zinc-800 bg-zinc-950 p-8 rounded-sm text-center">
          <div className="ticker mono text-blue-300">CALCULATING POWERBAND…</div>
        </div>
      )}
      {result && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="HP" value={result.estimated_hp} />
            <Stat label="TORQUE" value={result.estimated_torque} />
            <Stat label="RPM RANGE" value={result.rpm_range} />
            <Stat
              label="RELIABILITY"
              value={result.reliability}
              pillCls={RELIABILITY_CLS[result.reliability] || ""}
            />
          </div>
          <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
            <div className="data-label text-zinc-500 mb-2">HEAT PROFILE</div>
            <div className="text-sm text-zinc-200">{result.heat_profile}</div>
          </div>
          <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
            <div className="data-label text-zinc-500 mb-2">ENGINEERING NOTES · {result.confidence}</div>
            <div className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
              {result.notes}
            </div>
          </div>
          {result.compatibility_warnings?.length > 0 && (
            <div className="border border-orange-900/60 bg-orange-950/20 p-4 rounded-sm">
              <div className="data-label text-orange-400 mb-2 flex items-center gap-2">
                <Warning size={14} weight="fill" /> COMPATIBILITY WARNINGS
              </div>
              <ul className="text-sm text-orange-100 space-y-1.5 mono">
                {result.compatibility_warnings.map((w, i) => (
                  <li key={i}>· {w}</li>
                ))}
              </ul>
            </div>
          )}
          {result.recommended_changes?.length > 0 && (
            <div className="border border-emerald-900/60 bg-emerald-950/20 p-4 rounded-sm">
              <div className="data-label text-emerald-400 mb-2 flex items-center gap-2">
                <CheckCircle size={14} weight="fill" /> RECOMMENDED CHANGES
              </div>
              <ul className="text-sm text-emerald-100 space-y-1.5 mono">
                {result.recommended_changes.map((c, i) => (
                  <li key={i}>· {c}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <div className="flex items-center justify-between pt-2">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-zinc-400 hover:text-white px-3 py-2 text-sm"
        >
          <ArrowLeft size={14} /> Back
        </button>
        <div className="flex items-center gap-3">
          {onSwitchToBuildLab && (
            <button
              data-testid="builder-to-buildlab-btn"
              onClick={onSwitchToBuildLab}
              className="inline-flex items-center gap-2 border border-zinc-700 hover:border-zinc-500 text-zinc-200 px-4 py-2 rounded-sm text-sm font-medium transition-colors"
            >
              Fine-tune &amp; save in Build Lab
            </button>
          )}
          <button
            data-testid="builder-startover-btn"
            onClick={onStartOver}
            className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-sm text-sm font-medium transition-colors"
          >
            Start a new build
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, pillCls }) {
  return (
    <div className="border border-zinc-800 bg-zinc-950 p-4 rounded-sm">
      <div className="data-label text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold mono ${pillCls || "text-white"}`}>{value || "—"}</div>
    </div>
  );
}

function SlotPicker({ slotKey, label, sourceTab, options, value, onChange, source }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const filtered = useMemo(() => {
    if (!filter) return options;
    const f = filter.toLowerCase();
    return options.filter(
      (o) => o.value.toLowerCase().includes(f) || (o.details || "").toLowerCase().includes(f)
    );
  }, [options, filter]);
  const selected = options.find((o) => o.value === value);

  return (
    <div className="relative">
      <div className="flex items-baseline justify-between mb-1">
        <label className="data-label text-zinc-600">{label}</label>
        <span className="text-[10px] mono text-zinc-600">
          {source === "sheet" ? `from ${sourceTab}` : "preset"}
        </span>
      </div>
      <button
        type="button"
        data-testid={`builder-slot-${slotKey}`}
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between bg-zinc-900 border border-zinc-800 hover:border-zinc-700 focus:border-blue-500 px-3 py-2 text-sm mono outline-none rounded-sm text-left"
      >
        <div className="min-w-0 flex-1">
          <div className={`truncate ${value ? "text-white" : "text-zinc-500"}`}>
            {value || `Select ${label.toLowerCase()}…`}
          </div>
          {selected?.details && (
            <div className="truncate text-[10px] text-zinc-500 mt-0.5">{selected.details}</div>
          )}
        </div>
        <CaretDown size={12} className={`text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute z-30 left-0 right-0 mt-1 bg-zinc-950 border border-zinc-700 rounded-sm shadow-2xl max-h-72 overflow-hidden flex flex-col">
          {options.length > 6 && (
            <input
              autoFocus
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="filter…"
              className="bg-zinc-900 border-b border-zinc-800 px-3 py-2 text-xs mono outline-none focus:bg-zinc-900"
              data-testid={`builder-slot-filter-${slotKey}`}
            />
          )}
          <div className="overflow-y-auto max-h-60">
            {value && (
              <button
                onClick={() => {
                  onChange("");
                  setOpen(false);
                  setFilter("");
                }}
                className="w-full text-left px-3 py-2 text-xs text-zinc-500 hover:bg-zinc-900 border-b border-zinc-900 mono"
              >
                ✕ clear selection
              </button>
            )}
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs mono text-zinc-600">no options</div>
            ) : (
              filtered.map((o, i) => (
                <button
                  key={`${o.value}-${i}`}
                  data-testid={`builder-option-${slotKey}-${i}`}
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                    setFilter("");
                  }}
                  className={`w-full text-left px-3 py-2 text-sm hover:bg-zinc-900 border-b border-zinc-900 ${
                    value === o.value ? "bg-blue-950/40 text-blue-200" : "text-zinc-200"
                  }`}
                >
                  <div className="mono truncate">{o.value}</div>
                  {o.details && <div className="text-[10px] text-zinc-500 truncate mt-0.5">{o.details}</div>}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
