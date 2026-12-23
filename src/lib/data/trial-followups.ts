import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import { DEMO_STOREFRONT_SLUG } from "@/lib/contact";
import {
  dueFollowUpStep,
  nextFollowUpAt,
  TRIAL_FOLLOW_UP_STEPS,
  type TrialFollowUpStepId,
} from "@/lib/trial-followup";
import { trialState } from "@/lib/plans";
import { getOwnerEmail } from "@/lib/data/tenants";
import { isEmailConfigured } from "@/lib/notifications/email";
import { sendTrialFollowUpEmail } from "@/lib/notifications/trial-email";

/**
 * Trial-to-paid follow-up runner, driven twice a day by
 * /api/cron/trial-followups. "Converted" = subscriptionStatus ACTIVE (paid,
 * or activated by the super-admin) — such tenants are never selected, so the
 * emails stop the moment a restaurant pays.
 */

function unsubKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) throw new Error("JWT_SECRET is missing or too short.");
  return new TextEncoder().encode(secret);
}

export async function createTrialUnsubscribeToken(tenantId: string): Promise<string> {
  return new SignJWT({ purpose: "trial-unsub" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(tenantId)
    .sign(unsubKey());
}

/** Returns the tenant id, or null for a bad/forged token. */
export async function verifyTrialUnsubscribeToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, unsubKey());
    if (payload.purpose !== "trial-unsub" || typeof payload.sub !== "string") return null;
    return payload.sub;
  } catch {
    return null;
  }
}

export async function stopTrialFollowUps(tenantId: string): Promise<boolean> {
  const res = await prisma.tenant.updateMany({
    where: { id: tenantId, trialFollowUpsStoppedAt: null },
    data: { trialFollowUpsStoppedAt: new Date() },
  });
  return res.count > 0;
}

export type FollowUpRunResult = {
  checked: number;
  sent: number;
  /** Sends the mail server refused; retried on the next run. */
  failed: number;
  /** Populated on dry runs (and always cheap to return): what went / would go to whom. */
  details: { tenant: string; email: string | null; step: TrialFollowUpStepId }[];
};

export async function runTrialFollowUps(opts: {
  origin: string;
  dryRun?: boolean;
  now?: Date;
}): Promise<FollowUpRunResult> {
  const now = opts.now ?? new Date();
  // Dormant (touches nothing) until SMTP/Resend credentials exist, so the
  // sequence can't be consumed without ever reaching an inbox.
  if (!opts.dryRun && !isEmailConfigured()) {
    return { checked: 0, sent: 0, failed: 0, details: [] };
  }
  const candidates = await prisma.tenant.findMany({
    where: {
      status: "ACTIVE",
      subscriptionStatus: { not: "ACTIVE" },
      trialFollowUpsStoppedAt: null,
      trialFollowUpStep: { lt: TRIAL_FOLLOW_UP_STEPS.length },
      slug: { not: DEMO_STOREFRONT_SLUG },
    },
    select: {
      id: true,
      slug: true,
      name: true,
      createdAt: true,
      trialDays: true,
      trialFollowUpStep: true,
      trialFollowUpSentAt: true,
      welcomeCouponRedeemedAt: true,
    },
  });

  const result: FollowUpRunResult = { checked: candidates.length, sent: 0, failed: 0, details: [] };

  for (const t of candidates) {
    const stepIndex = dueFollowUpStep(t.createdAt, t.trialFollowUpStep, t.trialFollowUpSentAt, now);
    if (stepIndex === null) continue;

    const step = TRIAL_FOLLOW_UP_STEPS[stepIndex];
    const ownerEmail = await getOwnerEmail(t.id);
    result.details.push({ tenant: t.name, email: ownerEmail, step: step.id });
    if (opts.dryRun) continue;

    if (ownerEmail) {
      // Only advance the tenant's step on a confirmed send — a failed/unconfigured
      // send is retried on the next run instead of silently burning a step.
      const [menuItemCount, orderCount, token] = await Promise.all([
        prisma.item.count({ where: { tenantId: t.id } }),
        prisma.order.count({ where: { tenantId: t.id } }),
        createTrialUnsubscribeToken(t.id),
      ]);
      const state = trialState({ ...t, subscriptionStatus: "NONE", paidUntil: null }, now.getTime());
      const ok = await sendTrialFollowUpEmail({
        to: ownerEmail,
        step: step.id,
        restaurantName: t.name,
        slug: t.slug,
        origin: opts.origin,
        menuItemCount,
        orderCount,
        trialDaysLeft: state.kind === "trial" ? state.daysLeft : 0,
        welcomeOfferAvailable: !t.welcomeCouponRedeemedAt,
        unsubscribeUrl: `${opts.origin}/api/trial-unsubscribe?t=${encodeURIComponent(token)}`,
      });
      if (!ok) {
        result.failed++;
        continue;
      }
      result.sent++;
    }
    // A tenant with no owner email on file also advances, so it isn't re-evaluated daily forever.
    await prisma.tenant.update({
      where: { id: t.id },
      data: { trialFollowUpStep: stepIndex + 1, trialFollowUpSentAt: now },
    });
  }

  return result;
}

export async function resumeTrialFollowUps(tenantId: string): Promise<void> {
  await prisma.tenant.update({ where: { id: tenantId }, data: { trialFollowUpsStoppedAt: null } });
}

export type FollowUpRow = {
  id: string;
  name: string;
  slug: string;
  ownerEmail: string | null;
  ownerPhone: string | null;
  createdAt: Date;
  trial: { kind: "trial"; daysLeft: number } | { kind: "ended" };
  stepsSent: number;
  lastSentAt: Date | null;
  /** Next email still to go out, or null if the sequence is finished/stopped. */
  next: { id: TrialFollowUpStepId; dueAt: Date } | null;
  state: "ACTIVE" | "STOPPED" | "COMPLETED";
};

/** Super-admin overview: every unpaid restaurant and where it is in the sequence. */
export async function listFollowUpOverview(): Promise<{ rows: FollowUpRow[]; paidCount: number }> {
  const [tenants, paidCount] = await Promise.all([
    prisma.tenant.findMany({
      where: { status: "ACTIVE", subscriptionStatus: { not: "ACTIVE" }, slug: { not: DEMO_STOREFRONT_SLUG } },
      orderBy: { createdAt: "desc" },
      take: 300,
      select: {
        id: true, name: true, slug: true, createdAt: true, trialDays: true, ownerPhone: true,
        trialFollowUpStep: true, trialFollowUpSentAt: true, trialFollowUpsStoppedAt: true,
      },
    }),
    prisma.tenant.count({ where: { subscriptionStatus: "ACTIVE", slug: { not: DEMO_STOREFRONT_SLUG } } }),
  ]);
  const owners = await prisma.user.findMany({
    where: { role: "OWNER", tenantId: { in: tenants.map((t) => t.id) } },
    select: { tenantId: true, email: true },
  });
  const ownerByTenant = new Map(owners.map((o) => [o.tenantId, o.email]));
  const nowMs = Date.now();

  const rows = tenants.map((t): FollowUpRow => {
    const st = trialState({ ...t, subscriptionStatus: "NONE", paidUntil: null }, nowMs);
    const done = t.trialFollowUpStep >= TRIAL_FOLLOW_UP_STEPS.length;
    const state: FollowUpRow["state"] = t.trialFollowUpsStoppedAt ? "STOPPED" : done ? "COMPLETED" : "ACTIVE";
    return {
      id: t.id,
      name: t.name,
      slug: t.slug,
      ownerEmail: ownerByTenant.get(t.id) ?? null,
      ownerPhone: t.ownerPhone,
      createdAt: t.createdAt,
      trial: st.kind === "trial" ? st : { kind: "ended" },
      stepsSent: t.trialFollowUpStep,
      lastSentAt: t.trialFollowUpSentAt,
      next:
        done || t.trialFollowUpsStoppedAt
          ? null
          : { id: TRIAL_FOLLOW_UP_STEPS[t.trialFollowUpStep].id, dueAt: nextFollowUpAt(t.createdAt, t.trialFollowUpSentAt, new Date(nowMs)) },
      state,
    };
  });
  return { rows, paidCount };
}
