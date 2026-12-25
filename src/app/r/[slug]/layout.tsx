import { notFound } from "next/navigation";
import Link from "next/link";
import { getTenantBySlug } from "@/lib/data/tenants";
import { getActivePromotableCoupons } from "@/lib/data/coupons";
import { getSpinPool } from "@/lib/data/christmas";
import { CartProvider } from "@/lib/cart";
import { CartBar } from "@/components/storefront/cart-bar";
import { PromoBar } from "@/components/storefront/promo-bar";
import { WaiterCallButton } from "@/components/storefront/waiter-call-button";
import { StorefrontFooter } from "@/components/storefront/storefront-footer";
import { tenantHasFeature, tenantSeason } from "@/lib/plans";
import { Confetti } from "@/components/newyear/confetti";
import { NewYearSkyline } from "@/components/newyear/newyear-skyline";
import { Snowfall } from "@/components/storefront/christmas/snowfall";
import { AfterInteraction } from "@/components/christmas/after-interaction";
import { SpinEntryPoint } from "@/components/storefront/christmas/spin-entry-point";
import { SantaLoader } from "@/components/storefront/christmas/santa-loader";
import { XmasDivider } from "@/components/christmas/xmas-divider";
import { XmasSkyline } from "@/components/christmas/xmas-skyline";

// Always render at request time — this reads live tenant/menu/order data
// from Postgres, which build-time static generation has no access to.
export const dynamic = "force-dynamic";

export default async function StorefrontLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenant = await getTenantBySlug(slug);
  if (!tenant || tenant.status === "SUSPENDED") notFound();

  const activeCoupons = await getActivePromotableCoupons(tenant.id);
  // On for every restaurant during a season unless a super-admin forced it
  // off — see src/lib/seasonal.ts.
  const season = tenantSeason(tenant);
  // Spin & Win is offered only once the owner has picked prize coupons, so a
  // restaurant that never set it up doesn't show a wheel with nothing to win.
  const hasSpinPrizes = season !== null && (await getSpinPool(tenant.id)).length > 0;

  const themeVars = {
    "--brand-primary": tenant.colorPrimary,
    "--brand-secondary": tenant.colorSecondary,
    "--brand-accent": tenant.colorAccent,
    "--brand-header-text": tenant.colorHeaderText,
    "--brand-card-bg": tenant.colorCardBackground,
  } as React.CSSProperties;

  return (
    <CartProvider slug={slug}>
      <div
        style={{
          ...themeVars,
          ...(tenant.backgroundImageUrl
            ? {
                backgroundImage: `linear-gradient(color-mix(in srgb, var(--brand-accent) 88%, transparent), color-mix(in srgb, var(--brand-accent) 88%, transparent)), url(${tenant.backgroundImageUrl})`,
                backgroundSize: "cover",
                backgroundPosition: "top center",
                backgroundRepeat: "no-repeat",
                backgroundAttachment: "fixed",
              }
            : {}),
        }}
        className={`flex min-h-screen flex-col bg-[var(--brand-accent)] ${season ? `${season}-theme` : ""}`}
      >
        {season && <AfterInteraction>{season === "christmas" ? <Snowfall /> : <Confetti />}</AfterInteraction>}
        {season === "christmas" && <SantaLoader />}
        {/* Depth via a gradient + shadow derived from the tenant's own colorPrimary
            (color-mix, not a hardcoded color) rather than a flat fill — richer
            without overriding what the owner actually picked in branding. */}
        <header
          className="flex items-center gap-3 px-4 py-5 shadow-md"
          style={{
            background:
              "linear-gradient(135deg, color-mix(in srgb, var(--brand-primary) 85%, white), var(--brand-primary) 55%, color-mix(in srgb, var(--brand-primary) 75%, black))",
            color: "var(--brand-header-text)",
          }}
        >
          <Link href={`/r/${slug}`} className="flex items-center gap-3">
            {tenant.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={tenant.logoUrl} alt={tenant.name} className="h-10 w-10 rounded-full object-cover" />
            ) : (
              <div className="h-10 w-10 rounded-full bg-white/20" />
            )}
            <div>
              <p className="font-semibold leading-tight">{tenant.name}</p>
              {tenant.tagline && (
                <p className="text-xs" style={{ color: "color-mix(in srgb, var(--brand-header-text) 80%, transparent)" }}>
                  {tenant.tagline}
                </p>
              )}
            </div>
          </Link>
          <span
            className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${
              tenant.isOpen ? "bg-white/20" : "bg-black/30"
            }`}
          >
            {tenant.isOpen ? "Open now" : "Closed"}
          </span>
        </header>
        {season && <XmasDivider />}

        <PromoBar coupons={activeCoupons} />

        <main className="flex-1 pb-20">{children}</main>
        {season === "christmas" && <XmasSkyline />}
        {season === "newyear" && <NewYearSkyline />}
        <StorefrontFooter
          name={tenant.name}
          tagline={tenant.tagline}
          businessAddress={tenant.businessAddress}
          instagramUrl={tenant.instagramUrl}
          facebookUrl={tenant.facebookUrl}
          googleReviewUrl={tenant.googleReviewUrl}
        />

        {/* Hidden for a restaurant whose "waiterCall" feature a super-admin switched off. */}
        {tenantHasFeature(tenant, "waiterCall") && <WaiterCallButton slug={slug} />}
        {hasSpinPrizes && <SpinEntryPoint slug={slug} />}
        <CartBar slug={slug} isOpen={tenant.isOpen} />
      </div>
    </CartProvider>
  );
}
