/** Client-safe constants for the /book-demo form (also used by the data layer to validate it). */
export const DEMO_SLOTS = [
  { id: "morning", label: "Morning (10 am – 12 pm)" },
  { id: "afternoon", label: "Afternoon (12 – 3 pm)" },
  { id: "evening", label: "Evening (4 – 7 pm)" },
] as const;

export type DemoSlotId = (typeof DEMO_SLOTS)[number]["id"];

export function demoSlotLabel(id: string): string {
  return DEMO_SLOTS.find((s) => s.id === id)?.label ?? id;
}

/** How far ahead a demo can be booked, in days (today counts as day 0). */
export const DEMO_MAX_DAYS_AHEAD = 7;

/** Today's date in India (yyyy-mm-dd) — demos are run by an India-based team, so "today" is IST regardless of server TZ. */
export function istDateString(offsetDays = 0, from: Date = new Date()): string {
  const ist = new Date(from.getTime() + 5.5 * 3_600_000 + offsetDays * 86_400_000);
  return ist.toISOString().slice(0, 10);
}

/** "Fri, 20 Dec, Afternoon (12 – 3 pm)" for a yyyy-mm-dd date and slot id. */
export function formatDemoWhen(date: string, slot: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return `${day}, ${demoSlotLabel(slot)}`;
}
