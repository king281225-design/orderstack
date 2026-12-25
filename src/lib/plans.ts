import type { BillingPeriod, PlanTier } from "@prisma/client";
import { currentSeason, type Season } from "@/lib/seasonal";

/** Free dashboard trial length — measured from the tenant's createdAt (see src/proxy.ts). */
export const TRIAL_DAYS = 7;
export const TRIAL_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;
/** Bounds for the super-admin's per-tenant trial-length override (Tenant.trialDays). */
export const TRIAL_DAYS_MIN = 1;
export const TRIAL_DAYS_MAX = 365;

/**
 * Trial length in ms for one tenant — TRIAL_DAYS unless the super-admin has
 * set a per-tenant override (Tenant.trialDays, null = platform default).
 */
export function trialMsFor(trialDays: number | null | undefined): number {
  const days = trialDays && trialDays > 0 ? trialDays : TRIAL_DAYS;
  return days * 24 * 60 * 60 * 1000;
}

export type AccessFields = {
  createdAt: Date;
  subscriptionStatus: string;
  paidUntil: Date | null;
  trialDays?: number | null;
};

/**
 * When a tenant's paid access ends: null = paid with no end date (ACTIVE and no
 * paidUntil — a manual "Full access"), undefined = no paid access at all.
 * Access ends exactly at paidUntil for every status — no extra days (the
 * owner's decision, 2026-12-21). NONE ignores paidUntil, so the super-admin's
 * "Normal" still removes access.
 */
export function paidAccessEnd(
  { subscriptionStatus, paidUntil }: Pick<AccessFields, "subscriptionStatus" | "paidUntil">,
  now: number,
): Date | null | undefined {
  if (subscriptionStatus === "NONE") return undefined;
  if (!paidUntil) return subscriptionStatus === "ACTIVE" ? null : undefined;
  return paidUntil.getTime() > now ? paidUntil : undefined;
}

/**
 * The one dashboard access rule, used by src/proxy.ts, the owner dashboard and
 * super-admin: paid access (see paidAccessEnd), else the free trial counted
 * from createdAt, else locked.
 */
export function trialState(
  tenant: AccessFields,
  now: number,
): { kind: "full"; endsAt: Date | null } | { kind: "trial"; daysLeft: number } | { kind: "ended" } {
  const endsAt = paidAccessEnd(tenant, now);
  if (endsAt !== undefined) return { kind: "full", endsAt };
  const msLeft = tenant.createdAt.getTime() + trialMsFor(tenant.trialDays) - now;
  return msLeft > 0 ? { kind: "trial", daysLeft: Math.ceil(msLeft / 86_400_000) } : { kind: "ended" };
}

/**
 * Pricing updated 2026-09-16 at the user's direct request: Starter ₹499/mo
 * (unchanged) + ₹4999/yr, Advanced ₹699/mo (was ₹999) + ₹7999/yr, Business
 * ₹999/mo (was ₹1999) + ₹9999/yr. This is what a restaurant pays *us* to use
 * the platform — a separate concern from a restaurant's own menu prices.
 *
 * `priceCents` is kept as the monthly price (unchanged field name/meaning,
 * so every existing "priceCents" call site — super-admin's plan table,
 * WELCOME100's one-time-discount math — still means what it always meant)
 * with `annualPriceCents` added alongside it for the new annual billing
 * option (see startTenantSubscription's `period` param).
 *
 * Feature lists here double as the actual gate (see FEATURES_BY_TIER below,
 * updated 2026-09-13 at the user's request) — keep this copy and that map
 * in sync when either changes. As of 2026-10-03 Advanced and Business include real
 * multi-store support (the "multiStore" feature: a Business account with a
 * store switcher and a central dashboard, src/lib/data/business.ts); the
 * "no device limit" behaviour (src/lib/data/sessions.ts — Advanced and Business) is separate.
 */
export const PLAN_DEFINITIONS: Record<
  PlanTier,
  {
    label: string;
    /** Monthly price. */
    priceCents: number;
    /** Annual list price — also what the plan renews at after the first year. */
    annualPriceCents: number;
    /** Off the FIRST annual payment only (0 = no promo). Renewal is back at annualPriceCents. */
    annualFirstYearDiscountCents: number;
    features: string[];
    status: "ACTIVE" | "RETIRED";
  }
> = {
  STARTER: {
    label: "Starter",
    priceCents: 49900,
    annualPriceCents: 499900,
    annualFirstYearDiscountCents: 0,
    status: "ACTIVE",
    features: [
      "Menu management",
      "Order management & billing (invoices, printable bills)",
      "QR table ordering",
      "Inventory & stock tracking with low-stock alerts",
      "KOT (Kitchen Order Ticket) screen & printing, by kitchen station",
      "UPI QR / Cash on delivery checkout",
      "1 device logged in at a time",
    ],
  },
  ADVANCED: {
    label: "Advanced",
    priceCents: 69900,
    annualPriceCents: 799900,
    // 2026-10-03: ₹999 off the first year (₹7,999 → ₹7,000); renews at ₹7,999.
    annualFirstYearDiscountCents: 99900,
    status: "ACTIVE",
    features: [
      "Everything in Starter",
      "Coupons",
      "Loyalty points & WhatsApp win-back offers",
      "Analytics dashboard",
      "Multi-store: manage several outlets from one account with a central dashboard",
      "Log in from as many devices as you need",
    ],
  },
  BUSINESS: {
    label: "Business",
    priceCents: 99900,
    annualPriceCents: 999900,
    annualFirstYearDiscountCents: 0,
    status: "ACTIVE",
    features: [
      "Everything in Advanced",
      "Kitchen display system",
      "Staff logins",
      "Log in from as many devices as you need",
      "Zomato / Swiggy order integration",
    ],
  },
};

export const PLAN_TIERS: PlanTier[] = ["STARTER", "ADVANCED", "BUSINESS"];

export function getPlanPriceCents(tier: PlanTier, period: BillingPeriod): number {
  return period === "ANNUAL" ? PLAN_DEFINITIONS[tier].annualPriceCents : PLAN_DEFINITIONS[tier].priceCents;
}

/**
 * Annual pricing in one place. `firstYearCents` is what is charged on the
 * first annual payment; `renewalCents` what every later year charges. Every
 * display (pricing page, billing page, super-admin) and the Razorpay plan
 * creation read this — never hard-code these figures elsewhere.
 */
export function getAnnualPricing(tier: PlanTier) {
  const def = PLAN_DEFINITIONS[tier];
  const discountCents = Math.min(def.annualFirstYearDiscountCents, def.annualPriceCents);
  return {
    originalCents: def.annualPriceCents,
    discountCents,
    firstYearCents: def.annualPriceCents - discountCents,
    renewalCents: def.annualPriceCents,
    hasFirstYearDiscount: discountCents > 0,
  };
}

/**
 * Prepaid multi-month terms (added 2026-12-14 from the pricing proposal):
 * every tier can be paid for up front for 3, 6 or 12 months at a fixed offer
 * price. They are one-time payments (see PlanOrder), not recurring
 * subscriptions, so nothing renews on its own. The 12-month term replaces the
 * old auto-renewing Annual option for new purchases on every tier. "Regular total" is always
 * monthly price x months and savings are derived from it, so the figures shown
 * can never drift from PLAN_DEFINITIONS.priceCents.
 */
export type PrepaidMonths = 3 | 6 | 12;
export const PREPAID_MONTHS: readonly PrepaidMonths[] = [3, 6, 12];

const PREPAID_OFFER_CENTS: Partial<Record<PlanTier, Record<PrepaidMonths, number>>> = {
  // Starter: Rs 297 / 495 / 1,489 off the regular total (user's figures, 2026-12-14).
  STARTER: { 3: 120000, 6: 249900, 12: 449900 },
  ADVANCED: { 3: 199900, 6: 379900, 12: 699900 },
  BUSINESS: { 3: 284900, 6: 539900, 12: 999900 },
};

export const PREPAID_TERM_LABELS: Record<PrepaidMonths, { name: string; badge: string }> = {
  3: { name: "3 months", badge: "Starter Savings Deal" },
  6: { name: "6 months", badge: "Best Value — Smart Restaurant Deal" },
  12: { name: "12 months", badge: "Best Savings — Annual Business Growth Deal" },
};

export function isPrepaidMonths(value: number): value is PrepaidMonths {
  return (PREPAID_MONTHS as readonly number[]).includes(value);
}

/** Null when this tier has no prepaid term of that length (Starter). */
export function getPrepaidPricing(tier: PlanTier, months: PrepaidMonths) {
  const offerCents = PREPAID_OFFER_CENTS[tier]?.[months];
  if (offerCents === undefined) return null;
  const regularCents = PLAN_DEFINITIONS[tier].priceCents * months;
  return {
    months,
    regularCents,
    offerCents,
    savingsCents: Math.max(0, regularCents - offerCents),
    // Whole rupees: this is a display figure ("about Rs 633/month"), not something charged.
    perMonthCents: Math.round(offerCents / months / 100) * 100,
  };
}

export function tierHasPrepaidTerms(tier: PlanTier): boolean {
  return PREPAID_OFFER_CENTS[tier] !== undefined;
}

/** NEWYEAR100 — Rs 100 off one monthly plan purchase, once per restaurant, never on multi-month terms. */
export const NEWYEAR_COUPON_CODE = "NEWYEAR100";
/** The code NEWYEAR100 replaced. No longer accepted, but a past use still counts as this restaurant's one use. */
export const RETIRED_COUPON_CODE = "CHRIS100";
export const NEWYEAR_COUPON_DISCOUNT_CENTS = 10_000;

/**
 * Actual plan-tier gating (added 2026-09-13 at the user's request — nothing
 * was gated before this). "menu"/"orders"/"tables"/"billing" cover the
 * ₹499 Starter set the user asked for explicitly: menu management, order
 * management, QR table ordering, and the billing/invoice module built the
 * same day. Coupons/analytics move up to Advanced, kitchen/staff to
 * Business — matching PLAN_DEFINITIONS' feature copy above.
 */
export type Feature =
  | "menu"
  | "orders"
  | "tables"
  | "billing"
  | "inventory"
  | "kot"
  | "coupons"
  | "loyalty"
  | "analytics"
  | "kitchen"
  | "staff"
  | "deliveryAggregator"
  | "multiStore"
  | "waiterCall"
  | "christmasCampaign";

/** Every gateable feature, in the order the super-admin's per-tenant override panel shows them. */
export const ALL_FEATURES: Feature[] = [
  "menu",
  "orders",
  "tables",
  "billing",
  "inventory",
  "kot",
  "coupons",
  "loyalty",
  "analytics",
  "kitchen",
  "staff",
  "deliveryAggregator",
  "multiStore",
  "waiterCall",
  "christmasCampaign",
];

export const FEATURE_LABELS: Record<Feature, string> = {
  menu: "Menu management",
  orders: "Order management & billing",
  tables: "QR table ordering",
  billing: "Billing / printable invoices",
  inventory: "Inventory & stock tracking",
  kot: "KOT (kitchen ticket) screen",
  coupons: "Coupons",
  loyalty: "Loyalty points & win-back offers",
  analytics: "Analytics dashboard",
  kitchen: "Kitchen display system",
  staff: "Staff logins",
  deliveryAggregator: "Zomato / Swiggy integration",
  multiStore: "Multi-store (several outlets, one account)",
  waiterCall: "Call-waiter button on the menu page",
  christmasCampaign: "Seasonal campaign (Christmas / New Year — Spin & Win, festive theme)",
};

const FEATURES_BY_TIER: Record<PlanTier, ReadonlySet<Feature>> = {
  STARTER: new Set(["menu", "orders", "tables", "billing", "inventory", "kot", "waiterCall"]),
  ADVANCED: new Set(["menu", "orders", "tables", "billing", "inventory", "kot", "coupons", "loyalty", "analytics", "multiStore", "waiterCall"]),
  BUSINESS: new Set([
    "menu",
    "orders",
    "tables",
    "billing",
    "inventory",
    "kot",
    "coupons",
    "loyalty",
    "analytics",
    "kitchen",
    "staff",
    "deliveryAggregator",
    "multiStore",
    "waiterCall",
  ]),
};

export function tierHasFeature(tier: PlanTier, feature: Feature): boolean {
  // The seasonal layer is on for every plan while a season is running (a
  // super-admin "Force off" still removes it from one restaurant). The key
  // keeps its original name because saved overrides use it.
  if (feature === "christmasCampaign") return currentSeason() !== null;
  return FEATURES_BY_TIER[tier].has(feature);
}

/** Lowest tier that normally includes a feature — shown in the super-admin override panel as a hint (e.g. "Advanced+"). */
export function defaultTierFor(feature: Feature): PlanTier {
  return PLAN_TIERS.find((tier) => FEATURES_BY_TIER[tier].has(feature)) ?? "BUSINESS";
}

/** Tenant.featureOverrides' shape once parsed: Feature -> explicit grant (true) or revoke (false). */
export type FeatureOverrides = Partial<Record<Feature, boolean>>;

/** Safely coerces Tenant.featureOverrides' raw JSON (untrusted — came back from the database) into a typed partial record, dropping anything unrecognized. */
export function parseFeatureOverrides(value: unknown): FeatureOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: FeatureOverrides = {};
  for (const feature of ALL_FEATURES) {
    const v = (value as Record<string, unknown>)[feature];
    if (typeof v === "boolean") out[feature] = v;
  }
  return out;
}

/**
 * The real, per-tenant gate — used everywhere tierHasFeature used to be
 * called directly. An explicit super-admin override (Tenant.featureOverrides,
 * set from /super-admin) always wins; otherwise falls back to the plan
 * tier's normal set.
 */
export function tenantHasFeature(
  tenant: { planTier: PlanTier; featureOverrides?: unknown },
  feature: Feature,
): boolean {
  const overrides = parseFeatureOverrides(tenant.featureOverrides);
  if (feature in overrides) return Boolean(overrides[feature]);
  return tierHasFeature(tenant.planTier, feature);
}

/** The seasonal theme this restaurant should show right now, or null. */
export function tenantSeason(tenant: { planTier: PlanTier; featureOverrides?: unknown }): Season | null {
  return tenantHasFeature(tenant, "christmasCampaign") ? currentSeason() : null;
}
