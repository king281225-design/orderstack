import "server-only";
import crypto from "crypto";
import Razorpay from "razorpay";

/**
 * Razorpay integration — built now, dormant until real credentials are set.
 * With RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET unset (the default), the checkout
 * page simply doesn't show the "pay online" option (see
 * src/app/r/[slug]/checkout/page.tsx) — no broken button, no silent failure.
 * Once real test or live keys are added to .env, it appears automatically;
 * nothing else needs to change.
 */
export function isRazorpayConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

/**
 * Deliberate off-switch for "Pay online" on the customer-facing storefront
 * checkout ONLY (src/app/r/[slug]/checkout, src/app/r/[slug]/actions.ts) —
 * turned off 2026-09-13 at the user's request after testing checkout with
 * real live Razorpay keys, to keep the storefront to UPI QR / Cash on
 * Delivery for launch. Deliberately separate from isRazorpayConfigured()
 * above, which still gates the platform's own subscription billing
 * (/dashboard/billing, WELCOME100) — those are unaffected by this flag.
 * Flip back to `isRazorpayConfigured()` to re-enable customer online
 * payment; nothing else needs to change, the integration itself is untouched.
 */
export function isCustomerCheckoutRazorpayEnabled(): boolean {
  return false;
}

/** Safe to expose to the client — Razorpay's checkout widget requires the key id client-side. */
export function getRazorpayKeyId(): string | null {
  return process.env.RAZORPAY_KEY_ID ?? null;
}

/**
 * The `razorpay` SDK's API layer (node_modules/razorpay/dist/api.js,
 * normalizeError) does `throw { statusCode, error: err.response.data.error }`
 * on any failed HTTP request — a plain object, never a real `Error` — where
 * `error` is Razorpay's own documented REST error shape
 * (`{ code, description, source, step, reason, metadata }`). Every
 * `catch (err) { err instanceof Error ? err.message : "<generic fallback>" }`
 * in this codebase was therefore always taking the generic-fallback branch
 * for a Razorpay-thrown failure, silently hiding Razorpay's actual reason
 * (e.g. "Authentication failed", or whatever's really blocking a
 * subscription) behind a message like "Could not start a subscription."
 * Use this instead of a bare `instanceof Error` check anywhere a Razorpay
 * SDK call is in the try block.
 *
 * Confirmed against the installed SDK's own source (node_modules/razorpay/
 * dist/api.js), not guessed. One gap inherent to the SDK itself, not fixable
 * from here: if the request never got an HTTP response at all (e.g. a
 * network-level failure), `normalizeError` crashes trying to read
 * `err.response.status` on `undefined` — that surfaces as a real `Error`
 * (`"Cannot read properties of undefined (reading 'status')"`), which the
 * first branch below already returns as-is rather than a Razorpay
 * description, since none exists to extract in that case.
 */
export function extractRazorpayErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) return err.message;
  if (
    typeof err === "object" &&
    err !== null &&
    "error" in err &&
    typeof (err as { error?: unknown }).error === "object" &&
    (err as { error?: unknown }).error !== null &&
    "description" in (err as { error: object }).error
  ) {
    const description = (err as { error: { description?: unknown } }).error.description;
    if (typeof description === "string" && description) return description;
  }
  return fallback;
}

function getClient(): Razorpay {
  const key_id = process.env.RAZORPAY_KEY_ID;
  const key_secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key_id || !key_secret) {
    throw new Error("RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set.");
  }
  return new Razorpay({ key_id, key_secret });
}

/** amountCents is paise, same unit Razorpay expects — no conversion needed. */
export async function createRazorpayOrder(amountCents: number, receipt: string) {
  const client = getClient();
  return client.orders.create({
    amount: amountCents,
    currency: "INR",
    receipt,
  });
}

/**
 * Subscription billing (src/lib/data/tenants.ts) — a Razorpay Plan is a
 * shared, reusable resource (one per BhojSetu plan tier), not created per
 * subscription. amountCents is paise, same as createRazorpayOrder.
 */
export async function createRazorpayPlan(input: {
  name: string;
  amountCents: number;
  period: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
}) {
  const client = getClient();
  return client.plans.create({
    item: { name: input.name, amount: input.amountCents, currency: "INR" },
    period: input.period,
    interval: input.interval,
  });
}

/** Throws if planId doesn't exist under the currently configured account — used to detect a stale cached plan id (see getOrCreateRazorpayPlanId). */
export async function fetchRazorpayPlan(planId: string) {
  const client = getClient();
  return client.plans.fetch(planId);
}

export async function createRazorpaySubscription(planId: string, totalCount: number) {
  const client = getClient();
  return client.subscriptions.create({
    plan_id: planId,
    total_count: totalCount,
    customer_notify: 1,
  });
}

/** The subscription's current state as Razorpay holds it (status, current_end in unix seconds). */
export async function fetchRazorpaySubscription(subscriptionId: string) {
  return getClient().subscriptions.fetch(subscriptionId);
}

/** The plan id a subscription is currently on (server-to-server fact, never client-supplied). */
export async function fetchRazorpaySubscriptionPlanId(subscriptionId: string): Promise<string> {
  const client = getClient();
  const sub = await client.subscriptions.fetch(subscriptionId);
  return sub.plan_id;
}

/**
 * Moves an existing subscription onto another plan once its current billing
 * cycle ends (Razorpay "Update a Subscription", schedule_change_at
 * "cycle_end"). Used to put a store on the full-price annual plan after its
 * discounted first year.
 */
export async function scheduleRazorpaySubscriptionPlanChange(subscriptionId: string, planId: string) {
  const client = getClient();
  return client.subscriptions.update(subscriptionId, { plan_id: planId, schedule_change_at: "cycle_end" });
}

export async function cancelRazorpaySubscription(subscriptionId: string, cancelAtCycleEnd = false) {
  const client = getClient();
  return client.subscriptions.cancel(subscriptionId, cancelAtCycleEnd);
}

/**
 * Same HMAC scheme as verifyCheckoutSignature, but Razorpay's subscription
 * checkout signs "paymentId|subscriptionId" instead of "orderId|paymentId" —
 * see Razorpay's subscription-verification docs.
 */
export function verifySubscriptionSignature(
  razorpaySubscriptionId: string,
  razorpayPaymentId: string,
  signature: string,
): boolean {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${razorpayPaymentId}|${razorpaySubscriptionId}`)
    .digest("hex");
  return safeHexEqual(expected, signature);
}

/**
 * Verifies the signature Razorpay's checkout widget hands back to the
 * client on successful payment (HMAC-SHA256 of "orderId|paymentId", keyed by
 * the account's key secret — see Razorpay's payment-verification docs).
 * This is the fast path for immediate UX; the webhook below is the
 * authoritative one in case the browser never calls back.
 */
export function verifyCheckoutSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  signature: string,
): boolean {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");
  return safeHexEqual(expected, signature);
}

/** Verifies the `X-Razorpay-Signature` header on an incoming webhook request against the raw body. */
export function verifyWebhookSignature(rawBody: string, signature: string): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeHexEqual(expected, signature);
}

function safeHexEqual(expectedHex: string, givenHex: string): boolean {
  try {
    const a = Buffer.from(expectedHex, "hex");
    const b = Buffer.from(givenHex, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
