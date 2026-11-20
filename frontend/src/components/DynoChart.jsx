import { useMemo } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { ChartLineUp } from "@phosphor-icons/react";

const RPM_RE = /\brpm\b/i;
const HP_RE = /\b(hp|horsepower)\b/i;
const TQ_RE = /\b(torque|tq|tq_ft.?lb|ftlb)\b/i;

function findColumn(headers, re) {
  return headers.findIndex((h) => h && re.test(h));
}

function toNum(v) {
  if (v == null) return NaN;
  const s = String(v).replace(/[^\d.\-]/g, "");
  const n = parseFloat(s);
  return isFinite(n) ? n : NaN;
}

export default function DynoChart({ headers = [], rows = [] }) {
  const series = useMemo(() => {
    if (!headers.length || !rows.length) return null;
    const rpmIdx = findColumn(headers, RPM_RE);
    const hpIdx = findColumn(headers, HP_RE);
    const tqIdx = findColumn(headers, TQ_RE);
    if (rpmIdx < 0 || (hpIdx < 0 && tqIdx < 0)) return null;

    const data = rows
      .map((r) => {
        const rpm = toNum(r[rpmIdx]);
        const hp = hpIdx >= 0 ? toNum(r[hpIdx]) : NaN;
        const tq = tqIdx >= 0 ? toNum(r[tqIdx]) : NaN;
        if (!isFinite(rpm)) return null;
        return { rpm, ...(isFinite(hp) ? { HP: hp } : {}), ...(isFinite(tq) ? { Torque: tq } : {}) };
      })
      .filter(Boolean)
      .sort((a, b) => a.rpm - b.rpm);

    if (data.length < 2) return null;

    const hpMax = isFinite(Math.max(...data.map((d) => d.HP ?? -Infinity)))
      ? Math.max(...data.map((d) => d.HP ?? 0)).toFixed(1)
      : null;
    const tqMax = isFinite(Math.max(...data.map((d) => d.Torque ?? -Infinity)))
      ? Math.max(...data.map((d) => d.Torque ?? 0)).toFixed(1)
      : null;
    const rpmAtHpPeak = hpMax
      ? data.reduce((a, b) => ((b.HP ?? -Infinity) > (a.HP ?? -Infinity) ? b : a), data[0]).rpm
      : null;
    return { data, hpMax, tqMax, rpmAtHpPeak };
  }, [headers, rows]);

  if (!series) return null;

  return (
    <div className="border-b border-zinc-800 bg-zinc-950/60 px-6 py-5">
      <div className="flex items-center gap-3 mb-3">
        <ChartLineUp size={18} weight="fill" className="text-[#c5ff00]" />
        <div className="data-label text-zinc-500">DYNO CURVE</div>
        <div className="flex-1" />
        <div className="flex items-center gap-3 mono text-xs text-zinc-400">
          {series.hpMax && (
            <span>
              <span className="text-zinc-500">peak HP</span>{" "}
              <span className="text-emerald-300 font-bold">{series.hpMax}</span>
              {series.rpmAtHpPeak && <span className="text-zinc-500"> @ {series.rpmAtHpPeak}</span>}
            </span>
          )}
          {series.tqMax && (
            <span>
              <span className="text-zinc-500">peak TQ</span>{" "}
              <span className="text-orange-300 font-bold">{series.tqMax}</span>
            </span>
          )}
        </div>
      </div>
      <div style={{ width: "100%", height: 220 }}>
        <ResponsiveContainer>
          <LineChart data={series.data} margin={{ top: 5, right: 30, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
            <XAxis dataKey="rpm" stroke="#71717a" fontSize={11} fontFamily="IBM Plex Mono" tickLine={false} />
            <YAxis stroke="#71717a" fontSize={11} fontFamily="IBM Plex Mono" tickLine={false} />
            <Tooltip
              contentStyle={{ background: "#09090b", border: "1px solid #3f3f46", borderRadius: 2, fontFamily: "IBM Plex Mono", fontSize: 11 }}
              labelFormatter={(v) => `${v} RPM`}
            />
            <Legend wrapperStyle={{ fontFamily: "IBM Plex Mono", fontSize: 11, color: "#a1a1aa" }} />
            <Line type="monotone" dataKey="HP" stroke="#34d399" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={false} />
            <Line type="monotone" dataKey="Torque" stroke="#fb923c" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
