"use client";

import { useState } from "react";
import { PLAN_DEFINITIONS, PLAN_TIERS } from "@/lib/plans";
import {
  PLAN_TERMS,
  PlanTermPrice,
  offerKindFor,
  termToggleLabel,
  type PlanTerm,
} from "@/components/billing/plan-term-price";
import { PrepaidPurchaseButton } from "@/components/billing/prepaid-purchase-button";
import { SubscribeButton } from "@/components/billing/subscribe-button";
import { WelcomeCouponForm } from "@/components/billing/welcome-coupon-form";

/**
 * Owns the Monthly / 3 / 6 / 12-month switcher for the "Choose a plan"
 * section — a client component since the selected term is pure UI state, not
 * anything that needs a server round-trip until a buy button is clicked.
 *
 * Every plan sells 3/6/12 months as prepaid one-time payments (see
 * src/lib/data/plan-orders.ts); the old recurring Annual is no longer sold.
 * Coupon codes (WELCOME100 / NEWYEAR100) only ever
 * discount a single monthly purchase, so the box shows on Monthly alone and
 * never beside a multi-month price.
 */
export function PlanCards({
  keyId,
  restaurantName,
  couponAvailable,
}: {
  keyId: string;
  restaurantName: string;
  /** True while at least one of WELCOME100 / NEWYEAR100 can still be used by this restaurant. */
  couponAvailable: boolean;
}) {
  const [term, setTerm] = useState<PlanTerm>(1);

  return (
    <section>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900">Choose a plan</h3>
        <div className="flex rounded-md border border-gray-300 p-0.5 text-xs font-medium" role="group" aria-label="Plan length">
          {PLAN_TERMS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTerm(t)}
              aria-pressed={term === t}
              className={`rounded px-3 py-1 ${term === t ? "bg-indigo-600 text-white" : "text-gray-600"}`}
            >
              {termToggleLabel(t)}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-3 text-xs text-gray-500">
        {term === 1
          ? "Billed automatically via Razorpay every month."
          : "Pay once for the whole period — it does not renew by itself, and we email you before it ends."}{" "}
        Your plan only changes once payment actually goes through — picking one here doesn&apos;t charge anything
        until you complete the checkout.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {PLAN_TIERS.map((tier) => {
          const def = PLAN_DEFINITIONS[tier];
          const kind = offerKindFor(tier, term);
          return (
            <div
              key={tier}
              className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white dark:bg-[#241d17] p-4"
            >
              <p className="text-sm font-semibold text-gray-900">{def.label}</p>
              <PlanTermPrice tier={tier} term={term} />
              <ul className="mb-1 flex-1 text-xs text-gray-500">
                {def.features.map((f) => (
                  <li key={f}>• {f}</li>
                ))}
              </ul>
              {kind === "prepaid" ? (
                <PrepaidPurchaseButton
                  keyId={keyId}
                  restaurantName={restaurantName}
                  tier={tier}
                  months={term}
                  label={`Pay for ${term} months — ${def.label}`}
                />
              ) : (
                <SubscribeButton
                  keyId={keyId}
                  restaurantName={restaurantName}
                  tier={tier}
                  period="MONTHLY"
                  label={`Subscribe to ${def.label} (Monthly)`}
                />
              )}
              {couponAvailable && term === 1 && (
                <WelcomeCouponForm keyId={keyId} restaurantName={restaurantName} tier={tier} />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
