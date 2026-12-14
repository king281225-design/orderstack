"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startPrepaidPurchaseAction, verifyDiscountedPlanPurchaseAction } from "@/app/dashboard/billing/actions";
import { loadRazorpayCheckout, openRazorpayCheckout, PREFER_UPI_METHOD } from "@/lib/razorpay-client";
import { PLAN_DEFINITIONS } from "@/lib/plans";
import type { PlanTier } from "@prisma/client";

/**
 * Pays for a prepaid 3/6/12-month term (a one-time Razorpay order, not a
 * subscription). The amount is decided by the server in
 * startPrepaidPurchaseAction — this component only passes the tier and the
 * number of months, and shows whatever amount the server answers with.
 */
export function PrepaidPurchaseButton({
  keyId,
  restaurantName,
  tier,
  months,
  label,
}: {
  keyId: string;
  restaurantName: string;
  tier: PlanTier;
  months: number;
  label: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handlePay() {
    setError(null);
    startTransition(async () => {
      const started = await startPrepaidPurchaseAction(tier, months);
      if (started.error || !started.orderId || started.amountCents == null) {
        setError(started.error ?? "Could not start this purchase.");
        return;
      }
      const { orderId, amountCents } = started;
      try {
        await loadRazorpayCheckout();
        openRazorpayCheckout({
          key: keyId,
          order_id: orderId,
          amount: amountCents,
          name: restaurantName,
          description: `BhojSetu ${PLAN_DEFINITIONS[tier].label} — ${months} months (prepaid)`,
          ...PREFER_UPI_METHOD,
          handler: (response) => {
            startTransition(async () => {
              await verifyDiscountedPlanPurchaseAction(
                orderId,
                response.razorpay_payment_id,
                response.razorpay_signature,
              );
              router.refresh();
            });
          },
        });
      } catch {
        setError("Could not open the payment window. Please try again.");
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        onClick={handlePay}
        disabled={isPending}
        className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {isPending ? "Starting…" : label}
      </button>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
