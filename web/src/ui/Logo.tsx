// The Kozu mark (same drawing as app/src/ui/Logo.tsx): a gold coin split by a Z on an ink tile.
const INK = "#121116";
const HALF_A = "0,0 100,0 100,63 37,63 63,37 0,37";
const HALF_B = "0,37 63,37 37,63 100,63 100,100 0,100";
const S = 1.8;

export function Logo({ size = 40 }: { size?: number }) {
  const id = `kz${size}`;
  const coin = (
    <>
      <circle cx="50" cy="50" r="33" fill={`url(#${id}g)`} />
      <circle cx="50" cy="50" r="33" fill={`url(#${id}l)`} />
      <circle cx="50" cy="50" r="28.6" stroke="#5E400B" strokeOpacity={0.12} strokeWidth={0.9} fill="none" />
    </>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Kozu">
      <defs>
        <linearGradient id={`${id}g`} x1="0.15" y1="0.1" x2="0.85" y2="0.95">
          <stop offset="0" stopColor="#FBE7B0" />
          <stop offset="0.5" stopColor="#D9A945" />
          <stop offset="1" stopColor="#A87418" />
        </linearGradient>
        <radialGradient id={`${id}l`} cx="0.35" cy="0.28" r="0.6">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.35" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}a`}><polygon points={HALF_A} /></clipPath>
        <clipPath id={`${id}b`}><polygon points={HALF_B} /></clipPath>
      </defs>
      <rect width="100" height="100" rx="28" fill={INK} />
      <g transform={`translate(${S} ${-S})`}><g clipPath={`url(#${id}a)`}>{coin}</g></g>
      <g transform={`translate(${-S} ${S})`}><g clipPath={`url(#${id}b)`}>{coin}</g></g>
      <path d="M8 37 H63 L37 63 H92" stroke={INK} strokeWidth={5.4} strokeLinejoin="round" fill="none" />
    </svg>
  );
}
