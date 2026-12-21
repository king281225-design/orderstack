import "server-only";

/**
 * Best-effort, per-instance sliding-window limiter for public endpoints and
 * server actions (same trade-off as /api/public/slug-check: it only exists so
 * a single client can't hammer us; real guarantees — uniqueness, code attempt
 * caps — live in the database).
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function allowRequest(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 10_000) buckets.clear();
    return true;
  }
  entry.count += 1;
  return entry.count <= max;
}
