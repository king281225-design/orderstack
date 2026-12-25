"use server";

import { revalidatePath } from "next/cache";
import { requireOwnerSession } from "@/lib/auth";
import {
  startTenantSubscription,
  verifyAndActivateSubscription,
  cancelTenantSubscription,
  validateWelcomeCoupon,
  startDiscountedPlanPurchase,
  verifyAndActivateDiscountedPlanPurchase,
} from "@/lib/data/tenants";
import {
  PlanOrderError,
  isPlanOrder,
  quotePlanOrder,
  startPlanOrder,
  verifyAndActivatePlanOrder,
} from "@/lib/data/plan-orders";
import { isRazorpayConfigured, extractRazorpayErrorMessage } from "@/lib/payments/razorpay";
import { NEWYEAR_COUPON_CODE, PLAN_TIERS, tierHasPrepaidTerms } from "@/lib/plans";
import type { BillingPeriod, PlanTier } from "@prisma/client";

export type StartSubscriptionResult = { error: string | null; subscriptionId: string | null };

/** tier/period are whichever plan card + toggle the owner picked — never trusted further than "is this a real value". */
export async function startSubscriptionAction(
  tier: PlanTier,
  period: BillingPeriod = "MONTHLY",
): Promise<StartSubscriptionResult> {
  const session = await requireOwnerSession();
  if (!isRazorpayConfigured()) {
    return { error: "Online billing isn't set up yet.", subscriptionId: null };
  }
  if (!PLAN_TIERS.includes(tier)) {
    return { error: "Not a valid plan.", subscriptionId: null };
  }
  if (period !== "MONTHLY" && period !== "ANNUAL") {
    return { error: "Not a valid billing period.", subscriptionId: null };
  }
  // A year is bought as the prepaid 12-month term instead (see PREPAID_OFFER_CENTS).
  if (period === "ANNUAL" && tierHasPrepaidTerms(tier)) {
    return { error: "Choose the 12-month plan instead.", subscriptionId: null };
  }
  try {
    const subscription = await startTenantSubscription(session.tenantId, tier, period);
    return { error: null, subscriptionId: subscription.id };
  } catch (err) {
    return {
      error: extractRazorpayErrorMessage(err, "Could not start a subscription."),
      subscriptionId: null,
    };
  }
}

export async function verifySubscriptionAction(
  razorpaySubscriptionId: string,
  razorpayPaymentId: string,
  signature: string,
): Promise<void> {
  const session = await requireOwnerSession();
  try {
    await verifyAndActivateSubscription(session.tenantId, razorpaySubscriptionId, razorpayPaymentId, signature);
  } catch {
    // Verification failing here just means the badge stays as-is — the
    // webhook (once wired up post-deployment) is the authoritative path
    // regardless, same as one-time payments.
  }
  revalidatePath("/dashboard/billing");
}

export async function cancelSubscriptionAction(): Promise<void> {
  const session = await requireOwnerSession();
  await cancelTenantSubscription(session.tenantId);
  revalidatePath("/dashboard/billing");
}

export type WelcomeCouponPreviewResult =
  | { error: string; couponCode?: undefined; originalPriceCents?: undefined; discountCents?: undefined; finalPriceCents?: undefined }
  | { error: null; couponCode: string; originalPriceCents: number; discountCents: number; finalPriceCents: number };

function isChrisCode(code: string): boolean {
  return code.trim().toUpperCase() === NEWYEAR_COUPON_CODE;
}

function planErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof PlanOrderError) return err.message;
  return extractRazorpayErrorMessage(err, fallback);
}

/**
 * Live preview as the owner types a code (WELCOME100 or NEWYEAR100) — never
 * trusted for the actual charge, see startDiscountedPlanPurchaseAction. tier is
 * whichever plan card the "have a code?" box lives on. Both codes are for one
 * monthly purchase, and each is its own server-side rule.
 */
export async function previewWelcomeCouponAction(
  code: string,
  tier: PlanTier,
): Promise<WelcomeCouponPreviewResult> {
  const session = await requireOwnerSession();
  try {
    if (isChrisCode(code)) {
      const quote = await quotePlanOrder(session.tenantId, tier, 1, code);
      return {
        error: null,
        couponCode: NEWYEAR_COUPON_CODE,
        originalPriceCents: quote.originalPriceCents,
        discountCents: quote.discountCents,
        finalPriceCents: quote.finalPriceCents,
      };
    }
    const preview = await validateWelcomeCoupon(session.tenantId, code, tier);
    return { error: null, couponCode: "WELCOME100", ...preview };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Invalid coupon." };
  }
}

export type StartDiscountedPurchaseResult = { error: string | null; orderId: string | null; amountCents: number | null };

export async function startDiscountedPlanPurchaseAction(
  code: string,
  tier: PlanTier,
): Promise<StartDiscountedPurchaseResult> {
  const session = await requireOwnerSession();
  if (!isRazorpayConfigured()) {
    return { error: "Online billing isn't set up yet.", orderId: null, amountCents: null };
  }
  try {
    if (isChrisCode(code)) {
      const { quote, razorpayOrderId } = await startPlanOrder(session.tenantId, tier, 1, code);
      return { error: null, orderId: razorpayOrderId, amountCents: quote.finalPriceCents };
    }
    const { order, finalPriceCents } = await startDiscountedPlanPurchase(session.tenantId, code, tier);
    return { error: null, orderId: order.id, amountCents: finalPriceCents };
  } catch (err) {
    return {
      error: planErrorMessage(err, "Could not start this purchase."),
      orderId: null,
      amountCents: null,
    };
  }
}

/** Opens a prepaid 3/6/12-month purchase. The price comes from the server's own price list, never from the client. */
export async function startPrepaidPurchaseAction(
  tier: PlanTier,
  months: number,
): Promise<StartDiscountedPurchaseResult> {
  const session = await requireOwnerSession();
  if (!isRazorpayConfigured()) {
    return { error: "Online billing isn't set up yet.", orderId: null, amountCents: null };
  }
  try {
    const { quote, razorpayOrderId } = await startPlanOrder(session.tenantId, tier, months, null);
    return { error: null, orderId: razorpayOrderId, amountCents: quote.finalPriceCents };
  } catch (err) {
    return { error: planErrorMessage(err, "Could not start this purchase."), orderId: null, amountCents: null };
  }
}

/** Confirms any one-time plan payment — a PlanOrder (prepaid / NEWYEAR100) or the legacy WELCOME100 purchase. */
export async function verifyDiscountedPlanPurchaseAction(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  signature: string,
): Promise<void> {
  const session = await requireOwnerSession();
  try {
    if (await isPlanOrder(razorpayOrderId)) {
      await verifyAndActivatePlanOrder(session.tenantId, razorpayOrderId, razorpayPaymentId, signature);
    } else {
      await verifyAndActivateDiscountedPlanPurchase(session.tenantId, razorpayOrderId, razorpayPaymentId, signature);
    }
  } catch {
    // Same fallback stance as verifySubscriptionAction — the webhook is the
    // authoritative path regardless.
  }
  revalidatePath("/dashboard/billing");
}
