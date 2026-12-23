// The Kozu mark (same drawing as app/src/ui/Logo.tsx): a gold coin split by a Z on an ink tile.
const INK = "#17161B";
const HALF_A = "0,0 100,0 100,63 37,63 63,37 0,37";
const HALF_B = "0,37 63,37 37,63 100,63 100,100 0,100";
const S = 1.8;

export function Logo({ size = 40 }: { size?: number }) {
  const id = `kz${size}`;
  const tiny = size < 40;
  const cut = tiny ? 7.4 : 5.6;
  const coin = (gold: string) => (
    <>
      <circle cx="50" cy="50" r="33" fill={gold} />
      {tiny ? null : <circle cx="50" cy="50" r="28.4" stroke="#6B470C" strokeOpacity={0.34} strokeWidth={0.8} fill="none" />}
      <circle cx="50" cy="50" r="32.6" stroke="#FFF1C4" strokeOpacity={0.4} strokeWidth={0.9} fill="none" />
    </>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Kozu">
      <defs>
        <clipPath id={`${id}a`}><polygon points={HALF_A} /></clipPath>
        <clipPath id={`${id}b`}><polygon points={HALF_B} /></clipPath>
      </defs>
      <rect width="100" height="100" rx="28" fill={INK} />
      <g transform={`translate(${S} ${-S})`}><g clipPath={`url(#${id}a)`}>{coin("#F2C968")}</g></g>
      <g transform={`translate(${-S} ${S})`}><g clipPath={`url(#${id}b)`}>{coin("#C8922F")}</g></g>
      <path d="M8 37 H63 L37 63 H92" stroke={INK} strokeWidth={cut} strokeLinejoin="round" fill="none" />
    </svg>
  );
}
