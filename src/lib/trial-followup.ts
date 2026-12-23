/**
 * Trial-to-paid email follow-up schedule. Pure (no DB, no email) so the
 * timing rules can be tested on their own — the cron route wires it up.
 *
 * Two emails a day (10:00 AM and 6:00 PM IST) for seven days, 14 in total,
 * sent in order. It stops the moment the restaurant pays (filtered out by the
 * query) or clicks the unsubscribe link, and ends by itself after email 14.
 * The position is a count of emails already sent, not a date, so a restaurant
 * that was missed (e.g. email was down) starts from the beginning instead of
 * silently skipping ahead.
 */
export const TRIAL_FOLLOW_UP_STEPS = [
  { id: "menu", label: "Set up your menu" },
  { id: "share_link", label: "Share your link" },
  { id: "first_order", label: "First order" },
  { id: "qr_tables", label: "QR table ordering" },
  { id: "billing", label: "Billing & invoices" },
  { id: "kot", label: "Kitchen tickets (KOT)" },
  { id: "inventory", label: "Inventory alerts" },
  { id: "coupons", label: "Repeat customers" },
  { id: "branding", label: "Your branding" },
  { id: "help", label: "Need help?" },
  { id: "pricing", label: "Plans & price" },
  { id: "welcome_offer", label: "₹100 welcome offer" },
  { id: "plans_recap", label: "Plans recap" },
  { id: "last_note", label: "Last note" },
] as const;

export type TrialFollowUpStepId = (typeof TRIAL_FOLLOW_UP_STEPS)[number]["id"];

/** Times the cron jobs call /api/cron/trial-followups, as [UTC hour, minute]. */
export const FOLLOW_UP_SLOTS_UTC = [
  [4, 30], // 10:00 AM IST
  [12, 30], // 6:00 PM IST
] as const;

/** Guards against two sends close together if the cron is triggered twice. */
const MIN_GAP_MS = 5 * 3_600_000;
/** A brand-new signup isn't emailed in its first couple of hours. */
const SIGNUP_DELAY_MS = 2 * 3_600_000;

function earliestSendAt(createdAt: Date, lastSentAt: Date | null): number {
  const afterSignup = createdAt.getTime() + SIGNUP_DELAY_MS;
  return lastSentAt ? Math.max(afterSignup, lastSentAt.getTime() + MIN_GAP_MS) : afterSignup;
}

/** Index of the email to send now, or null. Never more than one per run. */
export function dueFollowUpStep(
  createdAt: Date,
  sentSteps: number,
  lastSentAt: Date | null,
  now: Date,
): number | null {
  if (sentSteps >= TRIAL_FOLLOW_UP_STEPS.length) return null;
  return now.getTime() >= earliestSendAt(createdAt, lastSentAt) ? sentSteps : null;
}

/** The cron slot the next email should go out in (for the super-admin screen). */
export function nextFollowUpAt(createdAt: Date, lastSentAt: Date | null, now: Date): Date {
  const from = Math.max(now.getTime(), earliestSendAt(createdAt, lastSentAt));
  const day = new Date(from);
  for (let offset = 0; ; offset++) {
    for (const [hour, minute] of FOLLOW_UP_SLOTS_UTC) {
      const slot = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + offset, hour, minute);
      if (slot >= from) return new Date(slot);
    }
  }
}
