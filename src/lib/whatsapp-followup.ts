import type { FollowUpStepDef } from "@/lib/trial-followup";

/**
 * WhatsApp leg of the trial-to-paid sequence. Deliberately shorter and gentler
 * than the email sequence (five messages, none after day trial-end+3): a
 * WhatsApp message lands on a phone's lock screen, so a restaurant owner who
 * hasn't converted by then is better left to email than chased here.
 *
 * Timing reuses decideFollowUp/followUpDueAt from trial-followup.ts, so it
 * honours each tenant's own trial length and never bursts several messages at
 * once. The *welcome* message (with the demo link) is not part of this schedule
 * — it goes out the moment signup verification completes.
 *
 * Every step has the same demo-booking call to action; what changes is the
 * reason to act now:
 *   day 1       → "your menu isn't set up yet" (skipped if it already is)
 *   day 3       → "get your first order — book a walkthrough"
 *   end − 2     → "2 days left"
 *   end         → "trial ended — keep your page live"
 *   end + 3     → ₹100 WELCOME100 offer (skipped once redeemed)
 */
export type WhatsAppFollowUpStepId =
  | "setup_menu"
  | "first_orders"
  | "two_days_left"
  | "trial_ended"
  | "welcome_offer";

export const WA_FOLLOW_UP_STEPS: (FollowUpStepDef & { id: WhatsAppFollowUpStepId })[] = [
  { id: "setup_menu", anchor: "start", offsetDays: 1 },
  { id: "first_orders", anchor: "start", offsetDays: 3 },
  { id: "two_days_left", anchor: "end", offsetDays: -2 },
  { id: "trial_ended", anchor: "end", offsetDays: 0 },
  { id: "welcome_offer", anchor: "end", offsetDays: 3 },
];

export const WA_FOLLOW_UP_LABELS: Record<WhatsAppFollowUpStepId, string> = {
  setup_menu: "Set up your menu",
  first_orders: "Get your first order",
  two_days_left: "2 days left",
  trial_ended: "Trial ended",
  welcome_offer: "₹100 welcome offer",
};
