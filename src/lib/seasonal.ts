/**
 * The season calendar. Every seasonal surface (marketing site, storefronts,
 * dashboard) asks this what to show, so the themes change over and switch off
 * by themselves — times are India time, whatever the server's clock zone is.
 *
 *   until 25 Dec 2026 midnight  → Christmas
 *   26 Dec → 3 Jan 2027         → New Year 2027
 *   from 4 Jan 2027             → no seasonal theme
 *
 * Call it at request time, never once at module load: a long-running server
 * would otherwise stay in whatever season it booted in.
 */
export type Season = "christmas" | "newyear";

export const NEW_YEAR_FROM = Date.parse("2026-12-26T00:00:00+05:30");
export const SEASON_END = Date.parse("2027-01-04T00:00:00+05:30");
export const NEW_YEAR_MIDNIGHT = Date.parse("2027-01-01T00:00:00+05:30");

export function currentSeason(now: number = Date.now()): Season | null {
  if (now < NEW_YEAR_FROM) return "christmas";
  if (now < SEASON_END) return "newyear";
  return null;
}

export const SEASON_EMOJI: Record<Season, string> = { christmas: "🎄", newyear: "🎉" };
