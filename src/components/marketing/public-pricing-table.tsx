"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { NEWYEAR_COUPON_CODE, NEWYEAR_COUPON_DISCOUNT_CENTS, PLAN_DEFINITIONS, PLAN_TIERS } from "@/lib/plans";
import { PLAN_TERMS, PlanTermPrice, termToggleLabel, type PlanTerm } from "@/components/billing/plan-term-price";
import { formatINR } from "@/lib/money";
import { useScrollReveal } from "@/components/landing/use-scroll-reveal";
import { trackEvent } from "@/lib/analytics/track-event";

/**
 * A public, read-only pricing table for the homepage — reuses the same
 * PLAN_DEFINITIONS data as src/components/billing/plan-cards.tsx (the
 * post-login /dashboard/billing page), but deliberately doesn't reuse that
 * component's SubscribeButton/WelcomeCouponForm, since those trigger real
 * Razorpay checkout and need a logged-in tenant. Every CTA here just links
 * to /signup — a visitor picks a plan by creating an account first, exactly
 * how signup already works (it's free; no payment happens at signup).
 */
export function PublicPricingTable() {
  const { ref, visible } = useScrollReveal<HTMLDivElement>();
  const [term, setTerm] = useState<PlanTerm>(1);

  // Fires once per page load the first time the pricing section scrolls
  // into view — reuses the same ref useScrollReveal already attaches to
  // the section below, via its own independent IntersectionObserver.
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          trackEvent("pricing_view");
          observer.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);

  return (
    <section ref={ref} id="pricing" className="mx-auto max-w-5xl px-4 pb-16">
      <div className={`reveal text-center ${visible ? "is-visible" : ""}`}>
        <h2 className="text-xl font-semibold text-gray-900">Grow Your Restaurant. Save More. Manage Everything with BhojSetu.</h2>
        <p className="mt-1 text-sm text-gray-500">Start your 7-day free trial. Choose a plan that grows with your business — no card required, no commission on orders.</p>
        <div className="mt-4 inline-flex flex-wrap justify-center rounded-md border border-gray-300 p-0.5 text-xs font-medium" role="group" aria-label="Plan length">
          {PLAN_TERMS.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={term === t}
              onClick={() => {
                setTerm(t);
                trackEvent("pricing_toggle", { billing_period: t === 1 ? "MONTHLY" : `${t}_MONTHS` });
              }}
              className={`rounded px-3 py-1 ${term === t ? "bg-indigo-700 text-white" : "text-gray-600"}`}
            >
              {termToggleLabel(t)}
            </button>
          ))}
        </div>
        {term === 1 ? (
          <p className="mt-3 text-sm font-medium text-green-700" data-testid="chris-promo">
            Use code {NEWYEAR_COUPON_CODE} for {formatINR(NEWYEAR_COUPON_DISCOUNT_CENTS)} off any monthly plan — apply it when you subscribe.
          </p>
        ) : (
          <p className="mt-3 text-xs text-gray-500">Pay once for the whole period, no auto-renewal.</p>
        )}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {PLAN_TIERS.map((tier, i) => {
          const def = PLAN_DEFINITIONS[tier];
          return (
            <div
              key={tier}
              className={`reveal flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-5 shadow-sm hover:-translate-y-0.5 hover:border-indigo-400 hover:shadow-md dark:bg-[#241d17] ${visible ? "is-visible" : ""}`}
              style={{ "--reveal-delay": `${i * 100}ms` } as CSSProperties}
            >
              <p className="text-sm font-semibold text-gray-900">{def.label}</p>
              <PlanTermPrice tier={tier} term={term} large />
              <ul className="mb-1 flex-1 text-xs text-gray-500">
                {def.features.map((f) => (
                  <li key={f}>• {f}</li>
                ))}
              </ul>
              <Link
                href="/signup"
                data-ga-event="trial_cta_click"
                data-ga-params={JSON.stringify({ location: "pricing", plan: tier })}
                className="mt-2 rounded-md bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-center text-sm font-semibold text-white transition-transform hover:-translate-y-0.5"
              >
                Start 7-day free trial
              </Link>
            </div>
          );
        })}
      </div>
    </section>
  );
}
