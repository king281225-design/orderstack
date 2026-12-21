import type { Metadata } from "next";
import { DemoBookingForm } from "@/components/marketing/demo-booking-form";
import { getDemoPrefill, verifyDemoLinkToken } from "@/lib/data/demo-bookings";
import { DEMO_MAX_DAYS_AHEAD, istDateString } from "@/lib/demo-slots";
import { WhatsAppIcon } from "@/components/marketing/whatsapp-icon";
import { PHONE_DISPLAY, buildWhatsAppUrl } from "@/lib/contact";

export const metadata: Metadata = {
  title: "Book a free demo",
  description:
    "Book a free 15-minute BhojSetu demo — see QR ordering, billing, KOT and inventory for your restaurant, live, in Hindi or English.",
  alternates: { canonical: "/book-demo" },
};

// Dates are computed per request (IST), so this can never be statically cached.
export const dynamic = "force-dynamic";

function dayLabel(offset: number, date: string): string {
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export default async function BookDemoPage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const tenantId = t ? await verifyDemoLinkToken(t) : null;
  const prefill = tenantId ? await getDemoPrefill(tenantId) : null;

  const days = Array.from({ length: DEMO_MAX_DAYS_AHEAD + 1 }, (_, i) => {
    const value = istDateString(i);
    return { value, label: dayLabel(i, value) };
  });

  return (
    <div className="mx-auto max-w-xl px-4 py-12 text-gray-700 dark:text-gray-300">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Book a free demo</h1>
      <p className="mt-2 text-sm">
        15 minutes, on a call or WhatsApp video — we&apos;ll set up a sample menu with you and show how your customers
        will order. No pressure, no card needed.
      </p>

      <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-[#241d17]">
        <DemoBookingForm
          days={days}
          token={prefill ? (t ?? "") : ""}
          defaults={{
            restaurant: prefill?.restaurant ?? "",
            phone: prefill?.phone ? prefill.phone.replace(/^91/, "") : "",
            email: prefill?.email ?? "",
          }}
        />
      </div>

      <p className="mt-6 text-center text-sm">
        Prefer to talk right now?{" "}
        <a
          href={buildWhatsAppUrl("Hi, I'd like to book a demo of BhojSetu for my restaurant.")}
          target="_blank"
          rel="noopener noreferrer"
          data-ga-event="whatsapp_demo_click"
          data-ga-params='{"location":"book_demo_page"}'
          className="inline-flex items-center gap-1.5 font-medium text-indigo-700 hover:underline dark:text-indigo-300"
        >
          <WhatsAppIcon className="inline-flex h-5 w-5 items-center justify-center rounded-full" />
          WhatsApp {PHONE_DISPLAY}
        </a>
      </p>
    </div>
  );
}
