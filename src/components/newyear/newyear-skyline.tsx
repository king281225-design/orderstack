// [x, width, height]
const TOWERS: [number, number, number][] = [
  [0, 60, 46], [66, 40, 70], [112, 54, 38], [172, 34, 84], [212, 66, 52], [284, 44, 66], [334, 58, 40],
  [398, 36, 90], [440, 62, 50], [508, 46, 74], [560, 56, 42], [622, 38, 80], [666, 60, 54], [732, 68, 62],
];

/** A night city with lit windows — the New Year counterpart of <XmasSkyline />. Inline SVG, decorative. */
export function NewYearSkyline() {
  return (
    <svg viewBox="0 0 800 110" preserveAspectRatio="none" className="block h-20 w-full" aria-hidden="true">
      {TOWERS.map(([x, w, h]) => (
        <g key={x}>
          <rect x={x} y={110 - h} width={w} height={h} fill="var(--xmas-navy, #070b1f)" />
          {Array.from({ length: Math.floor((h - 10) / 14) }, (_, row) =>
            Array.from({ length: Math.floor((w - 8) / 14) }, (_, col) =>
              (row + col + x) % 3 === 0 ? null : (
                <rect key={`${row}-${col}`} x={x + 7 + col * 14} y={118 - h + row * 14} width="5" height="6" fill="var(--xmas-gold, #e8b64a)" opacity="0.8" />
              ),
            ),
          )}
        </g>
      ))}
    </svg>
  );
}
