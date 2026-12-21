"use server";

import { z } from "zod";
import { getTenantBySlug, getOwnerEmail } from "@/lib/data/tenants";
import {
  attachRazorpayOrder,
  createOrder,
  EmptyCartError,
  InvalidItemsError,
  markPaymentStatus,
} from "@/lib/data/orders";
import { sendOwnerNewOrderEmail, sendCustomerOrderConfirmationEmail } from "@/lib/notifications/email";
import { createWaiterCall } from "@/lib/data/waiter-calls";
import { tenantHasFeature } from "@/lib/plans";
import {
  validateCoupon,
  CouponNotFoundError,
  CouponInactiveError,
  CouponExpiredError,
  CouponRedemptionLimitError,
  CouponMinOrderError,
} from "@/lib/data/coupons";
import { getCustomerLoyaltySnapshot, loyaltyPointsFor } from "@/lib/data/customers";
import { formatINR } from "@/lib/money";
import {
  createRazorpayOrder,
  getRazorpayKeyId,
  isRazorpayConfigured,
  isCustomerCheckoutRazorpayEnabled,
  verifyCheckoutSignature,
} from "@/lib/payments/razorpay";

const cartLineSchema = z.object({
  itemId: z.string().min(1),
  quantity: z.number().int().positive(),
  // Re-resolved server-side against the item's own real Item.variants/
  // ItemAddOn rows — see resolveLinePrice in src/lib/data/orders.ts. Never
  // trust a price here.
  variantLabel: z.string().nullable().optional(),
  addOnIds: z.array(z.string().min(1)).nullable().optional(),
});

const checkoutSchema = z.object({
  customerName: z.string().min(1, "Name is required."),
  customerPhone: z.string().min(6, "Enter a valid phone number."),
  customerEmail: z.string().email("Enter a valid email, or leave it blank.").optional().or(z.literal("")),
  fulfillmentType: z.enum(["DELIVERY", "TAKEAWAY", "DINE_IN"]),
  deliveryAddress: z.string().optional(),
  // The customer's browser-reported distance from the restaurant, if the
  // owner has a delivery radius configured and the browser shared location
  // — see checkout-form.tsx. Purely informational (shown to the owner on
  // the order card), never used to accept/reject here.
  deliveryDistanceKm: z.number().nonnegative().nullable().optional(),
  tableLabel: z.string().optional(),
  paymentMethod: z.enum(["UPI", "COD", "RAZORPAY"]),
  notes: z.string().optional(),
  couponCode: z.string().optional(),
  // Loyalty points the customer asked to redeem — a live preview only, same
  // "never trust the client" rule as couponCode; createOrder reclamps this
  // against the customer's real balance.
  redeemPoints: z.number().int().nonnegative().optional(),
});

export type PlaceOrderResult = {
  error?: string;
  orderId?: string;
  /** Present only for paymentMethod RAZORPAY — the client opens Razorpay's checkout with these. */
  razorpay?: { keyId: string; razorpayOrderId: string; amountCents: number };
};

export type PreviewCouponResult = { error?: string; discountCents?: number; code?: string };

export type PreviewLoyaltyResult = { pointsBalance: number; rupeesPerPoint: number; totalSpentCents: number } | null;

/**
 * Live preview only, called when the customer asks to check their points
 * balance at checkout — never trusted for the actual charge. createOrder
 * reclamps whatever points are "used" here against the customer's real,
 * current balance at order time.
 */
export async function previewLoyaltyAction(slug: string, phone: string): Promise<PreviewLoyaltyResult> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant) return null;
  return getCustomerLoyaltySnapshot(tenant.id, phone);
}

function couponErrorMessage(err: unknown): string {
  if (err instanceof CouponNotFoundError) return "That coupon code doesn't exist.";
  if (err instanceof CouponInactiveError) return "That coupon isn't active anymore.";
  if (err instanceof CouponExpiredError) return "That coupon has expired.";
  if (err instanceof CouponRedemptionLimitError) return "That coupon has reached its redemption limit.";
  if (err instanceof CouponMinOrderError) {
    return `That coupon needs a minimum order of ${formatINR(err.minOrderCents)}.`;
  }
  return "Could not apply that coupon.";
}

/**
 * Live preview only, called as the customer types a code in — never trusted
 * for the actual charge. placeOrderAction/createOrder recompute the
 * discount from scratch when the order is actually placed.
 */
export async function previewCouponAction(
  slug: string,
  code: string,
  subtotalCents: number,
): Promise<PreviewCouponResult> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant) return { error: "Restaurant not found." };

  try {
    const { coupon, discountCents } = await validateCoupon(tenant.id, code, subtotalCents);
    return { discountCents, code: coupon.code };
  } catch (err) {
    return { error: couponErrorMessage(err) };
  }
}

/**
 * Called directly from the client checkout form (not a <form action>), so
 * both the cart and the customer-entered fields are untrusted input — cart
 * item ids/quantities are re-validated shape-wise here, then prices are
 * re-derived from the database inside createOrder(). Never trust a price
 * from the client.
 */
export async function placeOrderAction(
  slug: string,
  cart: unknown,
  fields: unknown,
): Promise<PlaceOrderResult> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant || tenant.status === "SUSPENDED") return { error: "Restaurant not found." };
  if (!tenant.isOpen) return { error: "This restaurant is currently closed." };

  const cartParsed = z.array(cartLineSchema).min(1, "Your cart is empty.").safeParse(cart);
  if (!cartParsed.success) {
    return { error: cartParsed.error.issues[0]?.message ?? "Invalid cart." };
  }

  const fieldsParsed = checkoutSchema.safeParse(fields);
  if (!fieldsParsed.success) {
    return { error: fieldsParsed.error.issues[0]?.message ?? "Invalid order details." };
  }
  const data = fieldsParsed.data;

  if (data.fulfillmentType === "DELIVERY" && !data.deliveryAddress?.trim()) {
    return { error: "Delivery address is required for delivery orders." };
  }
  if (data.fulfillmentType === "DINE_IN" && !data.tableLabel?.trim()) {
    return { error: "Table is required for dine-in orders." };
  }
  if (data.paymentMethod === "RAZORPAY" && (!isCustomerCheckoutRazorpayEnabled() || !isRazorpayConfigured())) {
    // Shouldn't normally happen — the UI hides this option — but a stale
    // client-side cache or a direct call shouldn't silently create a
    // Razorpay order anyway. isCustomerCheckoutRazorpayEnabled() is the
    // deliberate 2026-09-13 off-switch for storefront online payment; see
    // its own comment in src/lib/payments/razorpay.ts.
    return { error: "Online payment isn't available right now. Please choose UPI or Cash on Delivery." };
  }

  try {
    const order = await createOrder(tenant.id, {
      cart: cartParsed.data,
      customerName: data.customerName,
      customerPhone: data.customerPhone,
      customerEmail: data.customerEmail || null,
      fulfillmentType: data.fulfillmentType,
      deliveryAddress: data.deliveryAddress?.trim() || null,
      deliveryDistanceKm: data.deliveryDistanceKm ?? null,
      tableLabel: data.tableLabel?.trim() || null,
      paymentMethod: data.paymentMethod,
      notes: data.notes?.trim() || null,
      couponCode: data.couponCode?.trim() || null,
      redeemPoints: data.redeemPoints ?? 0,
    });

    // Fire-and-forget: never let an email problem block or fail the order
    // itself (both functions already swallow their own errors, but the
    // await here is intentionally not awaited-and-checked further).
    getOwnerEmail(tenant.id).then((ownerEmail) => {
      if (ownerEmail) void sendOwnerNewOrderEmail(ownerEmail, tenant.name, order);
    });
    if (order.customerEmail) {
      // The Customer row is already upserted inside createOrder, so this
      // balance already reflects THIS order's points — never a stale
      // pre-order figure. getCustomerLoyaltySnapshot returns null once the
      // balance is 0 (e.g. fully redeemed this same order), in which case
      // the email just omits the loyalty line rather than showing "0 points".
      void getCustomerLoyaltySnapshot(tenant.id, order.customerPhone).then((snapshot) => {
        void sendCustomerOrderConfirmationEmail(order.customerEmail!, tenant.name, order, {
          earnedPoints: loyaltyPointsFor(order.totalCents, snapshot?.rupeesPerPoint ?? null),
          pointsBalance: snapshot?.pointsBalance ?? 0,
          rupeesPerPoint: snapshot?.rupeesPerPoint ?? 10,
        });
      });
    }

    if (data.paymentMethod === "RAZORPAY") {
      const razorpayOrder = await createRazorpayOrder(order.totalCents, order.id);
      await attachRazorpayOrder(tenant.id, order.id, razorpayOrder.id);
      return {
        orderId: order.id,
        razorpay: {
          keyId: getRazorpayKeyId()!,
          razorpayOrderId: razorpayOrder.id,
          amountCents: order.totalCents,
        },
      };
    }

    return { orderId: order.id };
  } catch (err) {
    if (err instanceof EmptyCartError) return { error: "Your cart is empty." };
    if (err instanceof InvalidItemsError) return { error: err.message };
    if (
      err instanceof CouponNotFoundError ||
      err instanceof CouponInactiveError ||
      err instanceof CouponExpiredError ||
      err instanceof CouponRedemptionLimitError ||
      err instanceof CouponMinOrderError
    ) {
      return { error: couponErrorMessage(err) };
    }
    return { error: "Could not place order. Please try again." };
  }
}

export type VerifyPaymentResult = { ok: boolean };

/**
 * Called from the client right after Razorpay's checkout widget reports
 * success. Verifies the signature server-side before trusting it — the
 * webhook (src/app/api/webhooks/razorpay/route.ts) is the authoritative
 * confirmation in case this call never happens (closed tab, network drop).
 */
export async function verifyRazorpayPaymentAction(
  slug: string,
  orderId: string,
  razorpayOrderId: string,
  razorpayPaymentId: string,
  razorpaySignature: string,
): Promise<VerifyPaymentResult> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant) return { ok: false };

  const valid = verifyCheckoutSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
  if (!valid) return { ok: false };

  await markPaymentStatus(tenant.id, orderId, "PAID", razorpayPaymentId);
  return { ok: true };
}

export type CallWaiterResult = { ok: boolean; error?: string };

/**
 * A dine-in customer pressing "Call waiter" (src/components/storefront/
 * waiter-call-button.tsx) — the table label comes from the cart context,
 * which only ever gets it from a real table QR scan (see
 * CaptureTableParam), never typed in freely, so no length/format
 * validation beyond "non-empty" is needed here.
 */
export async function callWaiterAction(slug: string, tableLabel: string): Promise<CallWaiterResult> {
  const tenant = await getTenantBySlug(slug);
  if (!tenant || tenant.status === "SUSPENDED") return { ok: false, error: "Restaurant not found." };
  // Same switch as the button itself, so a stale page can't still ring a restaurant that turned this off.
  if (!tenantHasFeature(tenant, "waiterCall")) return { ok: false, error: "Waiter calls are not available here." };

  const trimmed = tableLabel.trim();
  if (!trimmed) return { ok: false, error: "No table found — please rescan the table's QR code." };

  await createWaiterCall(tenant.id, trimmed);
  return { ok: true };
}
