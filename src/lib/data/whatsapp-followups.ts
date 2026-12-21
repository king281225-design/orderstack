import "server-only";
import { prisma } from "@/lib/prisma";
import { DEMO_STOREFRONT_SLUG } from "@/lib/contact";
import { decideFollowUp } from "@/lib/trial-followup";
import { WA_FOLLOW_UP_STEPS, type WhatsAppFollowUpStepId } from "@/lib/whatsapp-followup";
import { createTrialUnsubscribeToken } from "@/lib/data/trial-followups";
import { demoLinkFor } from "@/lib/data/demo-bookings";
import {
  isWhatsAppConfigured,
  sendWhatsAppTemplateMessage,
  WHATSAPP_TEMPLATE_NAMES,
} from "@/lib/notifications/whatsapp";

/**
 * WhatsApp follow-ups for unpaid trial restaurants, driven by the same daily cron
 * as the email sequence (/api/cron/trial-followups). A restaurant is only ever
 * messaged when ALL of these hold:
 *   - it ticked the WhatsApp consent box at signup (Tenant.whatsappOptInAt),
 *   - its owner's number was verified by a code (User.phoneVerifiedAt),
 *   - it hasn't paid, and hasn't been stopped (unsubscribe link / super-admin).
 * Paying stops the sequence automatically (the query only selects unpaid tenants).
 */

const TEMPLATE_BY_STEP: Record<WhatsAppFollowUpStepId, string> = {
  setup_menu: WHATSAPP_TEMPLATE_NAMES.setupMenu,
  first_orders: WHATSAPP_TEMPLATE_NAMES.firstOrders,
  two_days_left: WHATSAPP_TEMPLATE_NAMES.twoDaysLeft,
  trial_ended: WHATSAPP_TEMPLATE_NAMES.trialEnded,
  welcome_offer: WHATSAPP_TEMPLATE_NAMES.welcomeOffer,
};

export type WhatsAppRunResult = {
  checked: number;
  sent: number;
  skipped: number;
  details: { tenant: string; step: WhatsAppFollowUpStepId; outcome: "would-send" | "sent" | "failed" | "skipped" }[];
};

export async function runWhatsAppFollowUps(opts: {
  origin: string;
  dryRun?: boolean;
  now?: Date;
}): Promise<WhatsAppRunResult> {
  const now = opts.now ?? new Date();
  const empty: WhatsAppRunResult = { checked: 0, sent: 0, skipped: 0, details: [] };
  // Dormant until the WhatsApp Cloud API credentials exist.
  if (!opts.dryRun && !isWhatsAppConfigured()) return empty;

  const candidates = await prisma.tenant.findMany({
    where: {
      status: "ACTIVE",
      subscriptionStatus: { not: "ACTIVE" },
      trialFollowUpsStoppedAt: null,
      whatsappOptInAt: { not: null },
      waFollowUpStep: { lt: WA_FOLLOW_UP_STEPS.length },
      slug: { not: DEMO_STOREFRONT_SLUG },
      users: { some: { role: "OWNER", phone: { not: null }, phoneVerifiedAt: { not: null } } },
    },
    select: {
      id: true,
      name: true,
      createdAt: true,
      trialDays: true,
      waFollowUpStep: true,
      welcomeCouponRedeemedAt: true,
      users: { where: { role: "OWNER" }, select: { phone: true }, take: 1 },
    },
  });

  const result: WhatsAppRunResult = { checked: candidates.length, sent: 0, skipped: 0, details: [] };

  for (const t of candidates) {
    const decision = decideFollowUp(t.createdAt, t.trialDays, t.waFollowUpStep, now, WA_FOLLOW_UP_STEPS);
    if (decision.action === "none") continue;

    if (decision.action === "skip") {
      result.skipped++;
      if (!opts.dryRun) await prisma.tenant.update({ where: { id: t.id }, data: { waFollowUpStep: decision.toStep } });
      continue;
    }

    const step = WA_FOLLOW_UP_STEPS[decision.stepIndex];
    const phone = t.users[0]?.phone;
    if (!phone) continue;

    // Messages that would be pointless right now are recorded as handled, not sent.
    let skipReason = false;
    if (step.id === "welcome_offer" && t.welcomeCouponRedeemedAt) skipReason = true;
    if (step.id === "setup_menu" || step.id === "first_orders") {
      const [items, openDemo] = await Promise.all([
        step.id === "setup_menu" ? prisma.item.count({ where: { tenantId: t.id } }) : Promise.resolve(0),
        // The team is already in touch about a demo — don't also nag them to book one.
        prisma.demoBooking.count({ where: { tenantId: t.id, status: { in: ["NEW", "CONTACTED", "SCHEDULED"] } } }),
      ]);
      if ((step.id === "setup_menu" && items > 0) || openDemo > 0) skipReason = true;
    }
    if (skipReason) {
      result.skipped++;
      result.details.push({ tenant: t.name, step: step.id, outcome: "skipped" });
      if (!opts.dryRun) await prisma.tenant.update({ where: { id: t.id }, data: { waFollowUpStep: decision.stepIndex + 1 } });
      continue;
    }

    if (opts.dryRun) {
      result.details.push({ tenant: t.name, step: step.id, outcome: "would-send" });
      continue;
    }

    const [demoUrl, unsub] = await Promise.all([demoLinkFor(opts.origin, t.id), createTrialUnsubscribeToken(t.id)]);
    const ok = await sendWhatsAppTemplateMessage(phone, TEMPLATE_BY_STEP[step.id], [
      t.name,
      demoUrl,
      `${opts.origin}/api/trial-unsubscribe?t=${encodeURIComponent(unsub)}`,
    ]);
    if (!ok) {
      // Not advanced — retried on the next run (until the staleness rule skips it).
      result.details.push({ tenant: t.name, step: step.id, outcome: "failed" });
      continue;
    }
    result.sent++;
    result.details.push({ tenant: t.name, step: step.id, outcome: "sent" });
    await prisma.tenant.update({
      where: { id: t.id },
      data: { waFollowUpStep: decision.stepIndex + 1, waFollowUpSentAt: now },
    });
  }
  return result;
}
