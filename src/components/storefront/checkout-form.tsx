"use client";

import { SEASON_EMOJI, type Season } from "@/lib/seasonal";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCart, cartLineKey } from "@/lib/cart";
import { formatINR } from "@/lib/money";
import {
  placeOrderAction,
  previewCouponAction,
  previewLoyaltyAction,
  verifyRazorpayPaymentAction,
} from "@/app/r/[slug]/actions";
import { loadRazorpayCheckout, openRazorpayCheckout, PREFER_UPI_METHOD } from "@/lib/razorpay-client";
import { haversineDistanceKm } from "@/lib/geo";
import { loyaltyTierLabel } from "@/lib/loyalty-tiers";

type DeliveryZone = { latitude: number; longitude: number; radiusKm: number };
type ZoneCheck =
  | { status: "idle" | "unavailable"; distanceKm: null }
  | { status: "in" | "out"; distanceKm: number };

export function CheckoutForm({
  slug,
  restaurantName,
  hasUpi,
  hasRazorpay,
  gstRate,
  businessState,
  deliveryZone,
  season,
}: {
  slug: string;
  restaurantName: string;
  hasUpi: boolean;
  hasRazorpay: boolean;
  /** Null means no tax is added — matches how createOrder itself decides whether to charge GST. */
  gstRate: number | null;
  /** When set alongside gstRate, the tax preview below splits into CGST+SGST — same rule as the printed manual-bill invoice. */
  businessState: string | null;
  /** Null if the owner hasn't set a delivery radius — the whole zone check is then a no-op. */
  deliveryZone: DeliveryZone | null;
  /** The running seasonal theme, if any — gates the Spin & Win prize auto-apply and the festive loyalty-tier label below. */
  season?: Season | null;
}) {
  const { lines, totalCents, clear, tableLabel } = useCart();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Lazy initializer, not a hardcoded default: by the time this page mounts,
  // CartProvider (which persists across the client-side nav from the
  // storefront page — same layout, not remounted) has usually already
  // hydrated tableLabel from localStorage, so this needs to check it at
  // mount rather than always start at Takeaway and rely solely on the
  // render-time adjustment below to correct it after the fact.
  const [fulfillmentType, setFulfillmentType] = useState<"DELIVERY" | "TAKEAWAY" | "DINE_IN">(
    () => (tableLabel ? "DINE_IN" : "TAKEAWAY"),
  );
  const [manualTable, setManualTable] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"UPI" | "COD" | "RAZORPAY">(
    hasRazorpay ? "RAZORPAY" : hasUpi ? "UPI" : "COD",
  );
  const formRef = useRef<HTMLFormElement>(null);

  // tableLabel hydrates from localStorage asynchronously (see CartProvider),
  // so it's often still null on the very first render even when a QR scan
  // set it a moment ago. Switching to Dine-in once it shows up is "adjusting
  // state during render" — React's documented alternative to a
  // setState-in-effect for exactly this case (comparing against a second
  // state variable holding the last-seen value, not a ref — refs can't be
  // read or written during render either).
  const [prevTableLabel, setPrevTableLabel] = useState(tableLabel);
  if (tableLabel !== prevTableLabel) {
    setPrevTableLabel(tableLabel);
    if (tableLabel) setFulfillmentType("DINE_IN");
  }

  // Whether this browser can even try — a static capability check, safe to
  // read during render (unlike Date.now()/Math.random(), it's not a value
  // that changes from one render to the next). Kept out of the effect below
  // so the "no geolocation support" case is a plain derived render value
  // instead of a synchronous setState call with nothing async following it.
  const geoSupported = typeof navigator !== "undefined" && "geolocation" in navigator;

  // Checks the customer's browser-reported location against the owner's
  // delivery radius the moment they pick Delivery. Soft warning only — see
  // the render below and Order.deliveryDistanceKm's schema comment — a
  // denied/unavailable location never blocks placing the order.
  const [zoneCheck, setZoneCheck] = useState<ZoneCheck>({ status: "idle", distanceKm: null });
  useEffect(() => {
    if (fulfillmentType !== "DELIVERY" || !deliveryZone || !geoSupported) return;
    // Both setState calls below happen inside getCurrentPosition's own
    // success/error callbacks — genuinely async (the browser invokes them
    // later, possibly after showing its own permission prompt, which is
    // the user-visible "in progress" signal here), not a synchronous call
    // in the effect body itself (react-hooks/set-state-in-effect).
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const distanceKm = haversineDistanceKm(
          deliveryZone.latitude,
          deliveryZone.longitude,
          pos.coords.latitude,
          pos.coords.longitude,
        );
        setZoneCheck({ status: distanceKm <= deliveryZone.radiusKm ? "in" : "out", distanceKm });
      },
      () => setZoneCheck({ status: "unavailable", distanceKm: null }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }, [fulfillmentType, deliveryZone, geoSupported]);

  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountCents: number } | null>(
    null,
  );
  const [couponError, setCouponError] = useState<string | null>(null);
  const [isApplyingCoupon, startCouponTransition] = useTransition();

  // A Christmas Spin & Win prize (src/components/storefront/christmas/
  // spin-and-win-modal.tsx) stashes its code in localStorage right after a
  // win — pre-fill and auto-apply it here, once, so the customer doesn't
  // have to retype what they just won. Still goes through the exact same
  // previewCouponAction/validateCoupon path as any manually typed code — no
  // second discount mechanism, this only pre-types a real one into the box
  // that already exists. Waits for a non-zero total: on a direct load of
  // /checkout the cart hydrates after this component mounts, and previewing
  // against a zero subtotal showed the prize as ₹0 off.
  const prizeAppliedRef = useRef(false);
  useEffect(() => {
    if (!season || totalCents <= 0 || prizeAppliedRef.current) return;
    prizeAppliedRef.current = true;
    let stashedCode: string | null = null;
    try {
      stashedCode = window.localStorage.getItem(`bhojsetu_christmas_prize_${slug}`);
    } catch {
      // ignore blocked storage
    }
    if (!stashedCode) return;
    // One-time hydration from an external store (localStorage) — window isn't
    // available during SSR, so this can't be a lazy useState initializer
    // instead. Same exception as CartProvider's own hydration effect
    // (src/lib/cart.tsx).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCouponInput(stashedCode);
    startCouponTransition(async () => {
      const result = await previewCouponAction(slug, stashedCode!, totalCents);
      if (result.error) {
        setCouponError(result.error);
        return;
      }
      setAppliedCoupon({ code: result.code!, discountCents: result.discountCents! });
    });
  }, [slug, season, totalCents]);

  // Loyalty points — checked on demand (not auto-looked-up as the customer
  // types) so a stray keystroke in the phone field never fires a lookup.
  const phoneRef = useRef<HTMLInputElement>(null);
  const [loyalty, setLoyalty] = useState<{
    pointsBalance: number;
    rupeesPerPoint: number;
    totalSpentCents: number;
  } | null>(null);
  const [loyaltyChecked, setLoyaltyChecked] = useState(false);
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);
  const [isCheckingLoyalty, startLoyaltyTransition] = useTransition();

  function handleCheckLoyalty() {
    const phone = phoneRef.current?.value.trim();
    if (!phone) return;
    startLoyaltyTransition(async () => {
      const result = await previewLoyaltyAction(slug, phone);
      setLoyalty(result);
      setLoyaltyChecked(true);
      setUseLoyaltyPoints(Boolean(result));
    });
  }


  function handleApplyCoupon() {
    setCouponError(null);
    if (!couponInput.trim()) return;
    startCouponTransition(async () => {
      const result = await previewCouponAction(slug, couponInput, totalCents);
      if (result.error) {
        setCouponError(result.error);
        setAppliedCoupon(null);
        return;
      }
      setAppliedCoupon({ code: result.code!, discountCents: result.discountCents! });
    });
  }

  function handleRemoveCoupon() {
    setAppliedCoupon(null);
    setCouponInput("");
    setCouponError(null);
  }

  const discountCents = appliedCoupon?.discountCents ?? 0;
  const loyaltyDiscountCents =
    useLoyaltyPoints && loyalty
      ? Math.min(loyalty.pointsBalance * loyalty.rupeesPerPoint * 100, Math.max(0, totalCents - discountCents))
      : 0;
  const taxableCents = Math.max(0, totalCents - discountCents - loyaltyDiscountCents);
  // Preview only, for the customer's own benefit before they submit — the
  // actual charge is always recomputed from the tenant's live gstRate
  // inside createOrder itself, same "never trust the client" rule as the
  // cart's item prices and the coupon discount above.
  const taxCents = gstRate && gstRate > 0 ? Math.round((taxableCents * gstRate) / 100) : 0;
  const showGstSplit = taxCents > 0 && Boolean(businessState);
  const halfGstRate = showGstSplit ? gstRate! / 2 : 0;
  const sgstCents = showGstSplit ? Math.floor(taxCents / 2) : 0;
  const cgstCents = showGstSplit ? taxCents - sgstCents : 0;
  const payableCents = taxableCents + taxCents;
  const showTotalRow = Boolean(appliedCoupon) || loyaltyDiscountCents > 0 || taxCents > 0;

  if (lines.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">
        Your cart is empty.{" "}
        <Link href={`/r/${slug}`} className="font-medium underline">
          Browse the menu
        </Link>
        .
      </div>
    );
  }

  function handleSubmit(formData: FormData) {
    setError(null);
    const fields = {
      customerName: String(formData.get("customerName") ?? ""),
      customerPhone: String(formData.get("customerPhone") ?? ""),
      customerEmail: String(formData.get("customerEmail") ?? ""),
      fulfillmentType,
      deliveryAddress: String(formData.get("deliveryAddress") ?? ""),
      deliveryDistanceKm:
        fulfillmentType === "DELIVERY" && zoneCheck.distanceKm != null ? zoneCheck.distanceKm : null,
      tableLabel: tableLabel ?? manualTable,
      paymentMethod,
      notes: String(formData.get("notes") ?? ""),
      couponCode: appliedCoupon?.code ?? "",
      redeemPoints: useLoyaltyPoints && loyalty ? loyalty.pointsBalance : 0,
    };
    const cart = lines.map((l) => ({
      itemId: l.itemId,
      quantity: l.quantity,
      variantLabel: l.variantLabel ?? null,
      addOnIds: l.addOnIds ?? null,
    }));

    startTransition(async () => {
      const result = await placeOrderAction(slug, cart, fields);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (!result.orderId) return;

      // Cash on delivery / UPI QR: the order's placed, nothing left to do here.
      if (!result.razorpay) {
        clear();
        router.push(`/r/${slug}/order/${result.orderId}`);
        return;
      }

      // Razorpay: the order exists (payment PENDING) — open the checkout
      // widget. Whatever happens next (paid, dismissed, closed tab), the
      // order-status page can pick up from there, so it's always safe to
      // land the customer there once the order itself is created.
      const orderId = result.orderId;
      const { keyId, razorpayOrderId, amountCents } = result.razorpay;
      try {
        await loadRazorpayCheckout();
        openRazorpayCheckout({
          key: keyId,
          amount: amountCents,
          currency: "INR",
          order_id: razorpayOrderId,
          name: restaurantName,
          ...PREFER_UPI_METHOD,
          prefill: { ...PREFER_UPI_METHOD.prefill, name: fields.customerName, contact: fields.customerPhone },
          theme: {
            color:
              (formRef.current && getComputedStyle(formRef.current).getPropertyValue("--brand-primary").trim()) ||
              undefined,
          },
          handler: (response) => {
            // order_id checkout always returns razorpay_order_id — see the
            // matching comment in razorpay-pay-now-button.tsx.
            if (!response.razorpay_order_id) return;
            const razorpayOrderIdFromResponse = response.razorpay_order_id;
            startTransition(async () => {
              await verifyRazorpayPaymentAction(
                slug,
                orderId,
                razorpayOrderIdFromResponse,
                response.razorpay_payment_id,
                response.razorpay_signature,
              );
              clear();
              router.push(`/r/${slug}/order/${orderId}`);
            });
          },
          modal: {
            ondismiss: () => {
              clear();
              router.push(`/r/${slug}/order/${orderId}`);
            },
          },
        });
      } catch {
        setError("Could not open the payment window. Please try again.");
      }
    });
  }

  return (
    <form ref={formRef} action={handleSubmit} className="flex flex-col gap-5">
      <section className="rounded-lg border border-gray-200 bg-white p-3">
        <h2 className="mb-2 text-sm font-semibold text-gray-900">Your order</h2>
        <ul className="flex flex-col divide-y divide-gray-100 text-sm">
          {lines.map((l) => (
            <li key={cartLineKey(l)} className="flex justify-between py-1.5">
              <span>
                {l.quantity} × {l.name}
              </span>
              <span>{formatINR(l.priceCents * l.quantity)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-2 border-t border-gray-100 pt-2 text-sm">
          <div className="flex justify-between">
            <span className={showTotalRow ? "text-gray-500" : "font-semibold"}>Subtotal</span>
            <span className={showTotalRow ? "text-gray-500" : "font-semibold"}>
              {formatINR(totalCents)}
            </span>
          </div>
          {appliedCoupon && (
            <div className="flex justify-between text-green-700">
              <span>Coupon {appliedCoupon.code}</span>
              <span>−{formatINR(discountCents)}</span>
            </div>
          )}
          {loyaltyDiscountCents > 0 && (
            <div className="flex justify-between text-amber-700">
              <span>Loyalty points</span>
              <span>−{formatINR(loyaltyDiscountCents)}</span>
            </div>
          )}
          {taxCents > 0 && !showGstSplit && (
            <div className="flex justify-between text-gray-500">
              <span>Tax / GST</span>
              <span>+ {formatINR(taxCents)}</span>
            </div>
          )}
          {showGstSplit && (
            <>
              <div className="flex justify-between text-gray-500">
                <span>CGST @ {halfGstRate}%</span>
                <span>+ {formatINR(cgstCents)}</span>
              </div>
              <div className="flex justify-between text-gray-500">
                <span>SGST @ {halfGstRate}%</span>
                <span>+ {formatINR(sgstCents)}</span>
              </div>
            </>
          )}
          {showTotalRow && (
            <div className="mt-1 flex justify-between border-t border-gray-100 pt-1 font-semibold">
              <span>Total</span>
              <span>{formatINR(payableCents)}</span>
            </div>
          )}
        </div>
      </section>

      <div className="flex flex-col gap-1">
        {appliedCoupon ? (
          <div className="flex items-center justify-between rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
            <span>
              <strong>{appliedCoupon.code}</strong> applied — you saved {formatINR(discountCents)}
            </span>
            <button
              type="button"
              onClick={handleRemoveCoupon}
              className="font-medium text-green-800 underline"
            >
              Remove
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <input
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
              placeholder="Have a coupon code?"
              className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm uppercase focus:border-gray-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleApplyCoupon}
              disabled={isApplyingCoupon || !couponInput.trim()}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 disabled:opacity-50"
            >
              {isApplyingCoupon ? "Checking…" : "Apply"}
            </button>
          </div>
        )}
        {couponError && <p className="text-sm text-red-600">{couponError}</p>}
      </div>

      <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
        Your name
        <input
          name="customerName"
          required
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 focus:outline-none"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
        Phone number
        <input
          ref={phoneRef}
          name="customerPhone"
          type="tel"
          required
          onChange={() => {
            if (loyaltyChecked) {
              setLoyaltyChecked(false);
              setLoyalty(null);
              setUseLoyaltyPoints(false);
            }
          }}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 focus:outline-none"
        />
      </label>

      {loyaltyChecked ? (
        loyalty ? (
          <label className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <input
              type="checkbox"
              checked={useLoyaltyPoints}
              onChange={(e) => setUseLoyaltyPoints(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              {season && (
                <>
                  {SEASON_EMOJI[season]} You&apos;re a <strong>{loyaltyTierLabel(loyalty.totalSpentCents)} member</strong>!{" "}
                </>
              )}
              You have <strong>{loyalty.pointsBalance} points</strong> (worth{" "}
              {formatINR(loyalty.pointsBalance * loyalty.rupeesPerPoint * 100)}) — redeem them for a discount on
              this order?
            </span>
          </label>
        ) : (
          <p className="-mt-1 text-xs text-gray-400">No loyalty points on this number yet — they add up as you order.</p>
        )
      ) : (
        <button
          type="button"
          onClick={handleCheckLoyalty}
          disabled={isCheckingLoyalty}
          className="-mt-1 w-fit text-xs font-medium text-gray-600 underline disabled:opacity-50"
        >
          {isCheckingLoyalty ? "Checking…" : "Have loyalty points? Check your balance"}
        </button>
      )}

      <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
        Email (optional — for an order confirmation)
        <input
          name="customerEmail"
          type="email"
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 focus:outline-none"
        />
      </label>

      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium text-gray-700">Fulfillment</legend>
        <div className="flex flex-wrap gap-3">
          {(["DINE_IN", "TAKEAWAY", "DELIVERY"] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setFulfillmentType(opt)}
              className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                fulfillmentType === opt
                  ? "border-gray-900 bg-gray-900 text-white"
                  : "border-gray-300 text-gray-700"
              }`}
            >
              {opt === "TAKEAWAY" ? "Takeaway" : opt === "DELIVERY" ? "Delivery" : "Dine-in"}
            </button>
          ))}
        </div>
      </fieldset>

      {fulfillmentType === "DELIVERY" && (
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
            Delivery address
            <textarea
              name="deliveryAddress"
              required
              rows={2}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 focus:outline-none"
            />
          </label>
          {zoneCheck.status === "in" && (
            <p className="text-xs font-medium text-green-700">
              ✅ You&apos;re within our {deliveryZone!.radiusKm}km delivery zone ({zoneCheck.distanceKm.toFixed(1)}km
              away).
            </p>
          )}
          {zoneCheck.status === "out" && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-800">
              ⚠️ You&apos;re about {zoneCheck.distanceKm.toFixed(1)}km away — outside our {deliveryZone!.radiusKm}km
              delivery zone. We may not be able to deliver here — consider Takeaway, or place your order and
              we&apos;ll confirm by phone.
            </p>
          )}
          {deliveryZone && (zoneCheck.status === "unavailable" || !geoSupported) && (
            <p className="text-xs text-gray-400">
              Couldn&apos;t check your delivery distance — we&apos;ll confirm by phone if needed.
            </p>
          )}
        </div>
      )}

      {fulfillmentType === "DINE_IN" &&
        (tableLabel ? (
          <p className="text-sm text-gray-700">
            Table: <span className="font-semibold">{tableLabel}</span>
          </p>
        ) : (
          <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
            Table number
            <input
              value={manualTable}
              onChange={(e) => setManualTable(e.target.value)}
              required
              placeholder="e.g. 5"
              className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 focus:outline-none"
            />
          </label>
        ))}

      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium text-gray-700">Payment</legend>
        <div className="flex flex-wrap gap-3">
          {hasRazorpay && (
            <button
              type="button"
              onClick={() => setPaymentMethod("RAZORPAY")}
              className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                paymentMethod === "RAZORPAY"
                  ? "border-gray-900 bg-gray-900 text-white"
                  : "border-gray-300 text-gray-700"
              }`}
            >
              Pay online (Card/UPI/Netbanking)
            </button>
          )}
          {hasUpi && (
            <button
              type="button"
              onClick={() => setPaymentMethod("UPI")}
              className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                paymentMethod === "UPI"
                  ? "border-gray-900 bg-gray-900 text-white"
                  : "border-gray-300 text-gray-700"
              }`}
            >
              UPI (QR code)
            </button>
          )}
          <button
            type="button"
            onClick={() => setPaymentMethod("COD")}
            className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
              paymentMethod === "COD"
                ? "border-gray-900 bg-gray-900 text-white"
                : "border-gray-300 text-gray-700"
            }`}
          >
            Cash on delivery
          </button>
        </div>
      </fieldset>

      <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
        Notes (optional)
        <textarea
          name="notes"
          rows={2}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 focus:outline-none"
        />
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={isPending}
        className="rounded-md px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        style={{ backgroundColor: "var(--brand-primary)" }}
      >
        {isPending ? "Placing order…" : `Place order · ${formatINR(payableCents)}`}
      </button>
    </form>
  );
}
