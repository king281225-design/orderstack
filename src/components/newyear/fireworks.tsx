const SPARKS = 14;
// [left%, top%, radiusPx, delaySeconds, color]
const BURSTS: [number, number, number, number, string][] = [
  [14, 24, 58, 0, "#e8b64a"],
  [84, 18, 66, 0.9, "#f472b6"],
  [30, 10, 40, 1.8, "#38bdf8"],
  [70, 34, 44, 2.5, "#a78bfa"],
  [52, 14, 52, 3.3, "#fff1c2"],
];

/** CSS-only firework bursts, positioned inside the nearest `relative` parent. Transform/opacity animation only. */
export function Fireworks() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {BURSTS.map(([x, y, radius, delay, color], b) => (
        <span key={b} className="absolute" style={{ left: `${x}%`, top: `${y}%` }}>
          {Array.from({ length: SPARKS }, (_, i) => (
            <span
              key={i}
              className="ny-spark"
              style={
                {
                  background: color,
                  boxShadow: `0 0 6px 1px ${color}`,
                  animationDelay: `${delay}s`,
                  "--ny-angle": `${(360 / SPARKS) * i}deg`,
                  "--ny-radius": `${radius}px`,
                } as React.CSSProperties
              }
            />
          ))}
        </span>
      ))}
    </div>
  );
}
