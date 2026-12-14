import { requireOwnerSession } from "@/lib/auth";
import { getTenantById, syncLapsedSubscription } from "@/lib/data/tenants";
import { hasRedeemedChrisCoupon } from "@/lib/data/plan-orders";
import { isRazorpayConfigured, getRazorpayKeyId } from "@/lib/payments/razorpay";
import { PLAN_DEFINITIONS, PREPAID_TERM_LABELS, getAnnualPricing, isPrepaidMonths, paidAccessEnd } from "@/lib/plans";
import { nowMs } from "@/lib/time";
import { formatINR } from "@/lib/money";
import { PlanCards } from "@/components/billing/plan-cards";
import { CouponBanner } from "@/components/shared/coupon-banner";
import { cancelSubscriptionAction } from "@/app/dashboard/billing/actions";

const STATUS_LABEL: Record<string, string> = {
  NONE: "No active subscription",
  ACTIVE: "Active",
  PAST_DUE: "Payment past due",
  CANCELLED: "Cancelled",
};

const STATUS_STYLE: Record<string, string> = {
  NONE: "bg-gray-200 text-gray-600",
  ACTIVE: "bg-green-100 text-green-700",
  PAST_DUE: "bg-yellow-100 text-yellow-700",
  CANCELLED: "bg-gray-200 text-gray-600",
};

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ trialExpired?: string }>;
}) {
  const session = await requireOwnerSession();
  await syncLapsedSubscription(session.tenantId);
  const tenant = await getTenantById(session.tenantId);
  if (!tenant) return null;

  const { trialExpired } = await searchParams;
  const plan = PLAN_DEFINITIONS[tenant.planTier];
  const razorpayReady = isRazorpayConfigured();
  const keyId = getRazorpayKeyId();
  const now = nowMs();
  const accessEnd = paidAccessEnd(tenant, now);
  const hasPaidTime = accessEnd !== undefined;
  const dateOver = Boolean(tenant.paidUntil && tenant.paidUntil.getTime() <= now);
  // A one-time payment doesn't renew itself, so offer the plans as soon as its date passes;
  // a running Razorpay subscription gets the grace days to charge first.
  const isActive =
    tenant.subscriptionStatus === "ACTIVE" && hasPaidTime && (!dateOver || Boolean(tenant.razorpaySubscriptionId));
  const paidUntilText = tenant.paidUntil?.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const chrisUsed = await hasRedeemedChrisCoupon(tenant.id);
  const couponAvailable = !isActive && (!tenant.welcomeCouponRedeemedAt || !chrisUsed);
  const prepaidLabel =
    tenant.prepaidMonths && isPrepaidMonths(tenant.prepaidMonths) ? PREPAID_TERM_LABELS[tenant.prepaidMonths].name : null;

  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-lg font-semibold text-gray-900">Billing</h2>

      {/* src/proxy.ts redirects here once the free trial (7 days since the
          tenant was created) or a paid period has run out. Checking
          hasPaidTime means an owner who resolves it mid-page-load, e.g. by paying in
          another tab, never sees a stale warning. */}
      {trialExpired === "1" && !hasPaidTime && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {paidUntilText && dateOver
            ? `Your paid period ended on ${paidUntilText}.`
            : "Your 7-day free trial has ended."}{" "}
          Subscribe to a plan below to keep using the dashboard.
        </div>
      )}

      <section className="rounded-lg border border-gray-200 bg-white dark:bg-[#241d17] p-4">
        <p className="text-sm text-gray-500">Current plan</p>
        <p className="mt-1 text-xl font-semibold text-gray-900">{plan.label}</p>
        <p className="text-sm text-gray-600">
          {prepaidLabel && tenant.prepaidPriceCents
            ? `${formatINR(tenant.prepaidPriceCents)} prepaid for ${prepaidLabel} (does not renew by itself)`
            : tenant.billingPeriod === "ANNUAL"
              ? `${formatINR(getAnnualPricing(tenant.planTier).renewalCents)} / year (renews${tenant.paidUntil ? ` ${tenant.paidUntil.toLocaleDateString("en-IN")}` : ""})`
              : `${formatINR(plan.priceCents)} / month`}
        </p>
        {/* Only a tenant with a Razorpay subscription is told it is billed automatically; an unpaid
            STARTER default is never implied to be a paid entitlement. */}
        <p className="mt-2 text-xs text-gray-400">
          {isActive
            ? tenant.razorpaySubscriptionId
              ? "Billed automatically via Razorpay."
              : paidUntilText
                ? `Paid until ${paidUntilText}.`
                : "Access given by the platform."
            : hasPaidTime && paidUntilText
              ? `Paid until ${paidUntilText}. Subscribe below to continue after that.`
              : "Not an active paid subscription — either the default for a new restaurant, or set manually by the platform. Subscribe below to pay for it yourself."}
        </p>
      </section>

      <section className="rounded-lg border border-gray-200 bg-white dark:bg-[#241d17] p-4">
        <div className="flex items-center gap-2">
          <p className="text-sm text-gray-500">Subscription status</p>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[tenant.subscriptionStatus]}`}
          >
            {STATUS_LABEL[tenant.subscriptionStatus]}
          </span>
        </div>

        {!razorpayReady && (
          <p className="mt-3 text-sm text-gray-500">
            Online recurring billing isn&apos;t set up yet — this restaurant&apos;s plan is
            tracked manually by the platform and there&apos;s nothing to pay here right now.
          </p>
        )}

        {razorpayReady && isActive && tenant.razorpaySubscriptionId && (
          <form action={cancelSubscriptionAction} className="mt-3">
            <button
              type="submit"
              className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
            >
              Cancel subscription
            </button>
          </form>
        )}
      </section>

      {/* Shown only while this restaurant can still use CHRIS100 (the server re-checks at checkout). */}
      {razorpayReady && !isActive && !chrisUsed && <CouponBanner className="rounded-lg border" />}

      {razorpayReady && !isActive && keyId && (
        <PlanCards
          keyId={keyId}
          restaurantName={tenant.name}
          couponAvailable={couponAvailable}
        />
      )}
    </div>
  );
}
