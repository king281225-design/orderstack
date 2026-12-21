import "server-only";
import { prisma } from "@/lib/prisma";
import { createCoupon, CouponCodeTakenError } from "@/lib/data/coupons";
import { listAutoWinBackCandidates, markAutoWinBackSent } from "@/lib/data/customers";
import { tenantHasFeature } from "@/lib/plans";
import { formatINR } from "@/lib/money";
import { sendCustomerWinBackEmail } from "@/lib/notifications/email";
import { sendWinBackWhatsApp } from "@/lib/notifications/whatsapp";

/**
 * Daily cron target (see src/app/api/cron/winback-automation/route.ts).
 * Opt-in only — Tenant.autoWinBackEnabled defaults to false, matching this
 * codebase's standing "explicit owner action, not invisible automation" rule
 * for anything that contacts a customer (see sendWinBackOfferAction's own
 * comment). Owners who want this off their plate turn the toggle on once
 * (src/app/dashboard/customers/actions.ts updateAutoWinBackSettingsAction);
 * from then on, every customer who crosses autoWinBackDays of inactivity
 * gets the tenant's configured offer automatically, at most once per
 * cooldown (see listAutoWinBackCandidates).
 *
 * Gated the same way the manual flow is: Advanced+ tenants only
 * (tenantHasFeature "loyalty") — a tenant that's downgraded since enabling
 * this is silently skipped rather than erroring, same spirit as the
 * action-level re-checks elsewhere in this codebase.
 */
export async function runAutoWinBack(options: { dryRun?: boolean } = {}): Promise<{
  tenantsChecked: number;
  sent: { tenantId: string; tenantName: string; phone: string; couponCode: string }[];
  skipped: { tenantId: string; reason: string }[];
}> {
  const dryRun = Boolean(options.dryRun);
  const tenants = await prisma.tenant.findMany({
    where: { autoWinBackEnabled: true, status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      autoWinBackDays: true,
      autoWinBackDiscountType: true,
      autoWinBackDiscountValue: true,
      autoWinBackExpiryDays: true,
      autoWinBackMinOrderCents: true,
      planTier: true,
      featureOverrides: true,
    },
  });

  const sent: { tenantId: string; tenantName: string; phone: string; couponCode: string }[] = [];
  const skipped: { tenantId: string; reason: string }[] = [];

  for (const tenant of tenants) {
    if (!tenantHasFeature(tenant, "loyalty")) {
      skipped.push({ tenantId: tenant.id, reason: "Plan no longer includes loyalty/win-back" });
      continue;
    }

    const candidates = await listAutoWinBackCandidates(tenant.id, tenant.autoWinBackDays);
    for (const customer of candidates) {
      if (dryRun) {
        sent.push({ tenantId: tenant.id, tenantName: tenant.name, phone: customer.phone, couponCode: "(dry run)" });
        continue;
      }

      const code = `WINBACK-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const expiresAt = new Date(Date.now() + tenant.autoWinBackExpiryDays * 86_400_000);
      try {
        await createCoupon(tenant.id, {
          code,
          discountType: tenant.autoWinBackDiscountType,
          discountValue: tenant.autoWinBackDiscountValue,
          minOrderCents: tenant.autoWinBackMinOrderCents,
          maxRedemptions: 1,
          expiresAt,
        });
      } catch (err) {
        // An extremely unlikely random-code collision — skip this customer
        // for today's run rather than fail the whole tenant; tomorrow's run
        // will generate a fresh code and try again (lastWinBackSentAt is
        // only set on success, so this customer stays a candidate).
        if (!(err instanceof CouponCodeTakenError)) throw err;
        continue;
      }

      const discountSummary =
        tenant.autoWinBackDiscountType === "PERCENT"
          ? `${tenant.autoWinBackDiscountValue}% off`
          : `${formatINR(tenant.autoWinBackDiscountValue)} off`;
      const minOrderSummary =
        tenant.autoWinBackMinOrderCents > 0 ? ` on orders above ${formatINR(tenant.autoWinBackMinOrderCents)}` : "";

      if (customer.email) {
        void sendCustomerWinBackEmail(
          customer.email,
          tenant.name,
          code,
          discountSummary,
          minOrderSummary,
          tenant.autoWinBackExpiryDays,
        );
      }
      void sendWinBackWhatsApp(customer.phone, tenant.name, code, discountSummary);

      await markAutoWinBackSent(tenant.id, customer.phone);
      sent.push({ tenantId: tenant.id, tenantName: tenant.name, phone: customer.phone, couponCode: code });
    }
  }

  return { tenantsChecked: tenants.length, sent, skipped };
}
