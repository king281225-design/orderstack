import type { PlanTier } from "@prisma/client";
import { PREPAID_TERM_LABELS, getPrepaidPricing, isPrepaidMonths } from "@/lib/plans";
import { formatINR } from "@/lib/money";
import { PlanPrice } from "@/components/billing/plan-price";

/** What the Monthly / 3 / 6 / 12-month toggle selects. 1 = a normal monthly plan. */
export type PlanTerm = 1 | 3 | 6 | 12;
export const PLAN_TERMS: readonly PlanTerm[] = [1, 3, 6, 12];

export function termToggleLabel(term: PlanTerm): string {
  return term === 1 ? "Monthly" : PREPAID_TERM_LABELS[term].name;
}

/** How a tier is sold at a given term: a prepaid one-time payment (3/6/12 months) or the plain monthly subscription. */
export function offerKindFor(tier: PlanTier, term: PlanTerm): "prepaid" | "monthly" {
  return term !== 1 && isPrepaidMonths(term) && getPrepaidPricing(tier, term) ? "prepaid" : "monthly";
}

/**
 * The price block for one plan card at one term, showing the regular price,
 * the offer price and the saving. Every number comes from src/lib/plans.ts.
 */
export function PlanTermPrice({
  tier,
  term,
  large = false,
}: {
  tier: PlanTier;
  term: PlanTerm;
  large?: boolean;
}) {
  const kind = offerKindFor(tier, term);

  if (kind === "prepaid") {
    const pricing = getPrepaidPricing(tier, term as 3 | 6 | 12)!;
    const label = PREPAID_TERM_LABELS[term as 3 | 6 | 12];
    return (
      <div data-testid={`price-${tier}-${term}m`}>
        <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
          {label.badge}
        </span>
        <p className="mt-1 text-sm text-gray-400 line-through">{formatINR(pricing.regularCents)}</p>
        <p className={`${large ? "text-2xl" : "text-lg"} font-semibold text-gray-900`}>
          {formatINR(pricing.offerCents)}
          <span className="text-xs font-normal text-gray-500"> for {label.name}</span>
        </p>
        <p className="text-xs font-semibold text-green-700">
          Save {formatINR(pricing.savingsCents)} · {formatINR(pricing.perMonthCents)}/month
        </p>
      </div>
    );
  }

  return <PlanPrice tier={tier} period="MONTHLY" large={large} />;
}
