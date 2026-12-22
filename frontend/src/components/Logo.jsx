// TorqueTutor logo (originally drawn for the "Throttle Link" name): a stylized throttle/sprocket fused with a chain link
// Inline SVG. Three sizes via the `size` prop. Use `mono` for single-color variant.

export default function TorqueTutorLogo({ size = 40, mono = false, className = "" }) {
  const neon = mono ? "currentColor" : "#39ff14";
  const dark = mono ? "currentColor" : "#08090a";
  const yellow = mono ? "currentColor" : "#ffd60a";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="TorqueTutor"
    >
      {/* outer hex frame — sprocket-inspired */}
      <path
        d="M32 2 L58 17 L58 47 L32 62 L6 47 L6 17 Z"
        fill={dark}
        stroke={neon}
        strokeWidth="2"
      />
      {/* inner sprocket teeth */}
      <g stroke={neon} strokeWidth="1.5">
        <line x1="32" y1="6" x2="32" y2="11" />
        <line x1="32" y1="53" x2="32" y2="58" />
        <line x1="10" y1="20" x2="14.5" y2="22.5" />
        <line x1="49.5" y1="41.5" x2="54" y2="44" />
        <line x1="10" y1="44" x2="14.5" y2="41.5" />
        <line x1="49.5" y1="22.5" x2="54" y2="20" />
      </g>
      {/* throttle "T" cut — bold geometric */}
      <path
        d="M20 22 H44 V28 H35 V44 H29 V28 H20 Z"
        fill={neon}
      />
      {/* spark/dot accent (yellow) */}
      <circle cx="46" cy="20" r="2.5" fill={yellow} />
      {/* chain link rivet on bottom */}
      <circle cx="32" cy="48" r="2" fill={neon} stroke={dark} strokeWidth="0.8" />
    </svg>
  );
}
