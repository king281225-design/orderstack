const PIECE_COUNT = 30;
const COLORS = ["#e8b64a", "#fff1c2", "#a78bfa", "#38bdf8", "#f472b6"];

/**
 * Falling confetti — the New Year counterpart of <Snowfall />: a fixed,
 * pointer-events-none, CSS-only overlay. Spread is computed from the index so
 * server and client render the same markup.
 */
export function Confetti() {
  return (
    <div className="christmas-snowfall-layer" aria-hidden="true">
      {Array.from({ length: PIECE_COUNT }, (_, i) => {
        const seed = (i * 73) % 100;
        return (
          <span
            key={i}
            className="ny-confetti"
            style={{
              left: `${(seed + i * 11) % 100}%`,
              width: 5 + (seed % 4),
              height: 9 + (seed % 5),
              background: COLORS[i % COLORS.length],
              animationDuration: `${7 + (seed % 7)}s`,
              animationDelay: `-${seed % 10}s`,
            }}
          />
        );
      })}
    </div>
  );
}
