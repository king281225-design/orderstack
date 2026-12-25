import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { PlanTier } from "@prisma/client";
import {
  NEWYEAR_COUPON_CODE,
  NEWYEAR_COUPON_DISCOUNT_CENTS,
  RETIRED_COUPON_CODE,
  PLAN_DEFINITIONS,
  PLAN_TIERS,
  getPrepaidPricing,
  isPrepaidMonths,
  paidAccessEnd,
} from "@/lib/plans";
import { createRazorpayOrder, verifyCheckoutSignature } from "@/lib/payments/razorpay";

/**
 * One-time plan payments (see the PlanOrder model): a prepaid 3/6/12-month
 * term for Advanced/Business, or a single month bought with NEWYEAR100. The
 * price and term are decided here on the server before Razorpay's checkout
 * opens and are never taken from the client again afterwards — the browser
 * only reports "this Razorpay order was paid", and the amount credited is
 * whatever the stored PlanOrder says.
 */

/** A message that is safe to show the owner as-is. */
export class PlanOrderError extends Error {}

export type PlanQuote = {
  tier: PlanTier;
  /** 1 = a single month (NEWYEAR100 purchases only); 3/6/12 = prepaid terms. */
  months: number;
  couponCode: string | null;
  originalPriceCents: number;
  discountCents: number;
  finalPriceCents: number;
};

/** from + n calendar months, clamped to the target month's last day (31 Jan + 1 month = 28/29 Feb, not 3 Mar). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

export async function hasRedeemedChrisCoupon(tenantId: string): Promise<boolean> {
  const used = await prisma.subscriptionPurchase.count({ where: { tenantId, couponCode: { in: [NEWYEAR_COUPON_CODE, RETIRED_COUPON_CODE] } } });
  return used > 0;
}

/**
 * Works out exactly what a purchase would cost and whether this restaurant may
 * make it — re-run from scratch at every step (preview, start), never cached
 * from an earlier call.
 */
export async function quotePlanOrder(
  tenantId: string,
  tier: PlanTier,
  months: number,
  rawCode?: string | null,
): Promise<PlanQuote> {
  if (!PLAN_TIERS.includes(tier)) throw new PlanOrderError("Not a valid plan.");
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new PlanOrderError("Restaurant not found.");
  if (tenant.status === "SUSPENDED") throw new PlanOrderError("This restaurant is suspended.");

  // A live auto-renewing subscription would keep charging on top of a prepaid term.
  const liveSubscription =
    Boolean(tenant.razorpaySubscriptionId) &&
    (tenant.subscriptionStatus === "ACTIVE" || tenant.subscriptionStatus === "PAST_DUE") &&
    paidAccessEnd(tenant, Date.now()) !== undefined;
  if (liveSubscription) {
    throw new PlanOrderError("You already have an auto-renewing subscription. Cancel it first to buy a prepaid term.");
  }
  if (tenant.subscriptionStatus === "ACTIVE" && !tenant.paidUntil) {
    throw new PlanOrderError("This restaurant already has full access with no end date.");
  }

  const code = (rawCode ?? "").trim().toUpperCase();

  if (months === 1) {
    if (code !== NEWYEAR_COUPON_CODE) throw new PlanOrderError("That coupon code isn't valid.");
    if (await hasRedeemedChrisCoupon(tenantId)) {
      throw new PlanOrderError(`${NEWYEAR_COUPON_CODE} has already been used on this account.`);
    }
    const originalPriceCents = PLAN_DEFINITIONS[tier].priceCents;
    const discountCents = Math.min(NEWYEAR_COUPON_DISCOUNT_CENTS, originalPriceCents);
    return {
      tier,
      months: 1,
      couponCode: NEWYEAR_COUPON_CODE,
      originalPriceCents,
      discountCents,
      finalPriceCents: originalPriceCents - discountCents,
    };
  }

  if (!isPrepaidMonths(months)) throw new PlanOrderError("Not a valid plan length.");
  const pricing = getPrepaidPricing(tier, months);
  if (!pricing) throw new PlanOrderError(`${PLAN_DEFINITIONS[tier].label} has no ${months}-month plan.`);
  if (code) throw new PlanOrderError("Coupon codes apply to monthly plans only — multi-month prices already include the saving.");
  return {
    tier,
    months,
    couponCode: null,
    originalPriceCents: pricing.regularCents,
    discountCents: pricing.savingsCents,
    finalPriceCents: pricing.offerCents,
  };
}

/** Creates the Razorpay order and the PENDING PlanOrder the webhook / verification step later activates. */
export async function startPlanOrder(tenantId: string, tier: PlanTier, months: number, rawCode?: string | null) {
  const quote = await quotePlanOrder(tenantId, tier, months, rawCode);
  // Razorpay caps a receipt at 40 characters.
  const order = await createRazorpayOrder(quote.finalPriceCents, `plan_${randomUUID().replace(/-/g, "").slice(0, 24)}`);
  await prisma.planOrder.create({
    data: {
      tenantId,
      tier: quote.tier,
      months: quote.months,
      couponCode: quote.couponCode,
      originalPriceCents: quote.originalPriceCents,
      discountCents: quote.discountCents,
      finalPriceCents: quote.finalPriceCents,
      razorpayOrderId: order.id,
    },
  });
  return { quote, razorpayOrderId: order.id };
}

export async function isPlanOrder(razorpayOrderId: string): Promise<boolean> {
  return (await prisma.planOrder.count({ where: { razorpayOrderId } })) > 0;
}

/**
 * Marks a PlanOrder paid and gives the restaurant its time, exactly once. The
 * browser callback and the Razorpay webhook both call this and either may go
 * first (or twice): the PENDING -> PAID claim, the tenant update and the
 * ledger row share one transaction, so a retry finds nothing left to claim.
 * Returns true only for the call that did the activation.
 */
export async function activatePlanOrder(razorpayOrderId: string, razorpayPaymentId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.planOrder.updateMany({
      where: { razorpayOrderId, status: "PENDING" },
      data: { status: "PAID", paidAt: new Date(), razorpayPaymentId },
    });
    if (claimed.count === 0) return false;

    const order = await tx.planOrder.findUniqueOrThrow({ where: { razorpayOrderId } });
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: order.tenantId } });

    // Time still left on an earlier payment is kept; a lapsed or unpaid tenant starts from now.
    const now = new Date();
    const stillPaid = tenant.subscriptionStatus !== "NONE" && tenant.paidUntil && tenant.paidUntil.getTime() > now.getTime();
    const start = stillPaid ? tenant.paidUntil! : now;
    const prepaid = order.months > 1;

    await tx.tenant.update({
      where: { id: tenant.id },
      data: {
        planTier: order.tier,
        subscriptionStatus: "ACTIVE",
        pendingPlanTier: null,
        pendingBillingPeriod: null,
        billingPeriod: order.months === 12 ? "ANNUAL" : "MONTHLY",
        prepaidMonths: prepaid ? order.months : null,
        prepaidPriceCents: prepaid ? order.finalPriceCents : null,
        paidUntil: addMonths(start, order.months),
        renewalReminderSentAt: null,
        // Nothing renews itself after a one-time payment; a leftover (cancelled)
        // subscription id would only hide this tenant from renewal reminders.
        razorpaySubscriptionId: null,
      },
    });
    await tx.subscriptionPurchase.create({
      data: {
        tenantId: tenant.id,
        tier: order.tier,
        originalPriceCents: order.originalPriceCents,
        discountCents: order.discountCents,
        couponCode: order.couponCode ?? `PREPAID_${order.months}M`,
        finalPriceCents: order.finalPriceCents,
        razorpayOrderId,
        razorpayPaymentId,
      },
    });
    return true;
  });
}

/** Client-side confirmation after the checkout widget succeeds — checks the signature and that the order is this restaurant's. */
export async function verifyAndActivatePlanOrder(
  tenantId: string,
  razorpayOrderId: string,
  razorpayPaymentId: string,
  signature: string,
): Promise<void> {
  if (!verifyCheckoutSignature(razorpayOrderId, razorpayPaymentId, signature)) {
    throw new PlanOrderError("Could not verify the payment signature.");
  }
  const order = await prisma.planOrder.findUnique({ where: { razorpayOrderId } });
  if (!order || order.tenantId !== tenantId) throw new PlanOrderError("Order mismatch — refusing to activate.");
  await activatePlanOrder(razorpayOrderId, razorpayPaymentId);
}
