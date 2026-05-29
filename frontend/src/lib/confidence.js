// Confidence tier styling — shared across components

export const CONFIDENCE_TIERS = [
  { label: "OEM Verified", short: "OEM", border: "#10b981", bg: "rgba(16,185,129,0.10)", text: "text-emerald-300", num: 6 },
  { label: "Manufacturer Verified", short: "MFR", border: "#22c55e", bg: "rgba(34,197,94,0.10)", text: "text-emerald-200", num: 5 },
  { label: "Dyno Verified", short: "DYNO", border: "#3b82f6", bg: "rgba(59,130,246,0.10)", text: "text-blue-300", num: 4 },
  { label: "Community Verified", short: "COMM", border: "#eab308", bg: "rgba(234,179,8,0.10)", text: "text-yellow-300", num: 3 },
  { label: "Estimated", short: "EST", border: "#fb923c", bg: "rgba(251,146,60,0.10)", text: "text-orange-300", num: 2 },
  { label: "Unverified", short: "UNV", border: "#ef4444", bg: "rgba(239,68,68,0.10)", text: "text-red-300", num: 1 },
];

export const CONFIDENCE_BY_LABEL = Object.fromEntries(CONFIDENCE_TIERS.map((t) => [t.label, t]));

export function confidenceStyle(label) {
  return CONFIDENCE_BY_LABEL[label] || { border: "#3f3f46", bg: "transparent", text: "text-zinc-500", short: "?", num: 0, label: label || "Unknown" };
}

export function tierFromNum(n) {
  if (n >= 5.5) return CONFIDENCE_BY_LABEL["OEM Verified"];
  if (n >= 4.5) return CONFIDENCE_BY_LABEL["Manufacturer Verified"];
  if (n >= 3.5) return CONFIDENCE_BY_LABEL["Dyno Verified"];
  if (n >= 2.5) return CONFIDENCE_BY_LABEL["Community Verified"];
  if (n >= 1.5) return CONFIDENCE_BY_LABEL["Estimated"];
  if (n >= 0.5) return CONFIDENCE_BY_LABEL["Unverified"];
  return null;
}
