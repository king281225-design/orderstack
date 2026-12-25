"use client";

import { useState } from "react";
import Link from "next/link";
import { NEWYEAR_COUPON_CODE, NEWYEAR_COUPON_DISCOUNT_CENTS } from "@/lib/plans";
import { formatINR } from "@/lib/money";

/**
 * Small banner that shows the NEWYEAR100 code with a one-tap Copy button, so a
 * visitor doesn't have to retype it. Display only — the code is validated on
 * the server when it is applied at checkout (src/lib/data/plan-orders.ts).
 * `cta` adds a "Start free trial" link for the public site; the dashboard
 * leaves it off since the owner is already signed in.
 */
export function CouponBanner({ cta = false, className = "" }: { cta?: boolean; className?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(NEWYEAR_COUPON_CODE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the code is still shown in plain text to type or select.
    }
  }

  return (
    <div
      data-testid="coupon-banner"
      className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-y border-green-200 bg-green-50 px-3 py-1.5 text-xs text-green-900 dark:border-green-900 dark:bg-green-950 dark:text-green-100 sm:text-sm ${className}`}
    >
      <span>
        🎁 Get <strong>{formatINR(NEWYEAR_COUPON_DISCOUNT_CENTS).replace(".00", "")} OFF</strong> any monthly plan — use code
      </span>
      <span className="inline-flex items-center overflow-hidden rounded-md border border-dashed border-green-600 bg-white dark:bg-green-900">
        <code className="select-all px-2 py-0.5 font-bold tracking-wider text-green-800 dark:text-green-100">
          {NEWYEAR_COUPON_CODE}
        </code>
        <button
          type="button"
          onClick={copy}
          className="border-l border-dashed border-green-600 bg-green-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-green-700"
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </span>
      {cta && (
        <Link href="/signup" className="font-semibold underline underline-offset-2">
          Start free trial
        </Link>
      )}
      <span aria-live="polite" className="sr-only">
        {copied ? "Coupon code copied" : ""}
      </span>
    </div>
  );
}
