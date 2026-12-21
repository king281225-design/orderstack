"use client";

import { useActionState } from "react";
import Link from "next/link";
import { bookDemoAction, type BookDemoState } from "@/app/(marketing)/book-demo/actions";
import { DEMO_SLOTS } from "@/lib/demo-slots";
import { buildWhatsAppUrl } from "@/lib/contact";

const initialState: BookDemoState = { error: null, booked: null };
const inputCls =
  "rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-indigo-600 focus:outline-none dark:border-gray-600 dark:bg-[#1a120c] dark:text-gray-100";

export function DemoBookingForm({
  days,
  token,
  defaults,
}: {
  days: { value: string; label: string }[];
  /** Signed link token (from the WhatsApp/email follow-up) — empty for an anonymous visitor. */
  token: string;
  defaults: { restaurant: string; phone: string; email: string };
}) {
  const [state, formAction, pending] = useActionState(bookDemoAction, initialState);

  if (state.booked) {
    const b = state.booked;
    return (
      <div className="flex flex-col gap-3 text-center" data-testid="demo-booked">
        <p className="text-3xl">✅</p>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">You&apos;re booked{b.name ? `, ${b.name.split(" ")[0]}` : ""}!</h2>
        {b.whenLabel && (
          <p className="text-sm">
            We&apos;ve requested <strong>{b.whenLabel}</strong> (IST). Our team will call or WhatsApp you on +{b.phone} to
            confirm.
          </p>
        )}
        <a
          href={buildWhatsAppUrl(`Hi, I just booked a BhojSetu demo${b.whenLabel ? ` for ${b.whenLabel}` : ""} (${b.restaurant}).`)}
          target="_blank"
          rel="noopener noreferrer"
          className="mx-auto rounded-md bg-[#25D366] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
        >
          Say hi on WhatsApp
        </a>
        <Link href={token ? "/dashboard" : "/signup"} className="text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300">
          {token ? "Back to my dashboard" : "Start your 7-day free trial while you wait →"}
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="t" value={token} />
      {/* Honeypot: hidden from people and screen readers, tempting to bots. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="name" className="text-sm font-medium text-gray-700 dark:text-gray-300">Your name</label>
          <input id="name" name="name" required maxLength={100} autoComplete="name" className={inputCls} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="restaurant" className="text-sm font-medium text-gray-700 dark:text-gray-300">Restaurant name</label>
          <input id="restaurant" name="restaurant" required maxLength={150} defaultValue={defaults.restaurant} className={inputCls} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="phone" className="text-sm font-medium text-gray-700 dark:text-gray-300">WhatsApp / mobile number</label>
          <div className="flex items-stretch gap-2">
            <span className="flex items-center rounded-md border border-gray-300 bg-gray-50 px-3 text-sm text-gray-600 dark:border-gray-600 dark:bg-[#1a120c]">+91</span>
            <input id="phone" name="phone" type="tel" inputMode="numeric" required maxLength={16} defaultValue={defaults.phone} autoComplete="tel-national" placeholder="98765 43210" className={`w-full ${inputCls}`} />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="email" className="text-sm font-medium text-gray-700 dark:text-gray-300">Email <span className="text-gray-400">(optional)</span></label>
          <input id="email" name="email" type="email" defaultValue={defaults.email} autoComplete="email" className={inputCls} />
        </div>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-gray-700 dark:text-gray-300">Pick a day (IST)</legend>
        <div className="flex flex-wrap gap-2">
          {days.map((d, i) => (
            <label key={d.value} className="cursor-pointer">
              <input type="radio" name="date" value={d.value} required defaultChecked={i === 1} className="peer sr-only" />
              <span className="inline-block rounded-full border border-gray-300 px-3 py-1.5 text-sm text-gray-700 peer-checked:border-indigo-600 peer-checked:bg-indigo-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 dark:border-gray-600 dark:text-gray-300">
                {d.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-gray-700 dark:text-gray-300">Best time</legend>
        <div className="flex flex-wrap gap-2">
          {DEMO_SLOTS.map((s, i) => (
            <label key={s.id} className="cursor-pointer">
              <input type="radio" name="slot" value={s.id} required defaultChecked={i === 1} className="peer sr-only" />
              <span className="inline-block rounded-full border border-gray-300 px-3 py-1.5 text-sm text-gray-700 peer-checked:border-indigo-600 peer-checked:bg-indigo-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 dark:border-gray-600 dark:text-gray-300">
                {s.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor="notes" className="text-sm font-medium text-gray-700 dark:text-gray-300">Anything you want to see? <span className="text-gray-400">(optional)</span></label>
        <textarea id="notes" name="notes" rows={2} maxLength={1000} placeholder="e.g. QR ordering for dine-in, GST billing, Swiggy/Zomato orders…" className={inputCls} />
      </div>

      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}

      <button
        type="submit"
        disabled={pending}
        data-ga-event="demo_booking_submit"
        className="rounded-md bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {pending ? "Booking…" : "Book my free demo"}
      </button>
    </form>
  );
}
