"use client";

import { useState, useTransition } from "react";
import { rupeesToCents } from "@/lib/money";
import { updateAutoWinBackSettingsAction } from "@/app/dashboard/customers/actions";

type Props = {
  initial: {
    autoWinBackEnabled: boolean;
    autoWinBackDays: number;
    autoWinBackDiscountType: "PERCENT" | "FIXED";
    autoWinBackDiscountValue: number;
    autoWinBackExpiryDays: number;
    autoWinBackMinOrderCents: number;
  };
};

/**
 * Opt-in toggle for the automatic win-back cron (src/lib/data/
 * winback-automation.ts) — off by default. Deliberately separate from
 * WinBackPanel's own per-click send: that stays a manual, one-customer-at-a-
 * time action; this is the "set it once and forget it" alternative for
 * owners who'd rather not click through the list every time.
 */
export function AutoWinBackSettings({ initial }: Props) {
  const [enabled, setEnabled] = useState(initial.autoWinBackEnabled);
  const [sinceDays, setSinceDays] = useState(String(initial.autoWinBackDays));
  const [discountMode, setDiscountMode] = useState<"PERCENT" | "FIXED">(initial.autoWinBackDiscountType);
  const [discountValue, setDiscountValue] = useState(
    initial.autoWinBackDiscountType === "FIXED"
      ? String(initial.autoWinBackDiscountValue / 100)
      : String(initial.autoWinBackDiscountValue),
  );
  const [expiryDays, setExpiryDays] = useState(String(initial.autoWinBackExpiryDays));
  const [minOrder, setMinOrder] = useState(
    initial.autoWinBackMinOrderCents > 0 ? String(initial.autoWinBackMinOrderCents / 100) : "",
  );
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save(nextEnabled: boolean) {
    setError(null);
    setStatus("idle");
    const value = Number(discountValue) || 0;
    startTransition(async () => {
      const result = await updateAutoWinBackSettingsAction({
        enabled: nextEnabled,
        sinceDays: Number(sinceDays) || 0,
        discountType: discountMode,
        discountValue: discountMode === "FIXED" ? rupeesToCents(value) : value,
        expiryDays: Number(expiryDays) || 0,
        minOrderCents: minOrder ? rupeesToCents(Number(minOrder) || 0) : 0,
      });
      if (!result.ok) {
        setError(result.error);
        setStatus("error");
        return;
      }
      setEnabled(nextEnabled);
      setStatus("saved");
    });
  }

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 dark:bg-[#241d17]">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900">Automatic win-back</h3>
        <label className="flex items-center gap-2 text-xs font-medium text-gray-700">
          <input
            type="checkbox"
            checked={enabled}
            disabled={pending}
            onChange={(e) => save(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300"
          />
          {enabled ? "On" : "Off"}
        </label>
      </div>
      <p className="mb-3 text-xs text-gray-500">
        When on, customers are sent this offer automatically once they go quiet — no need to click through the
        list below yourself. Each customer gets at most one automatic offer per inactivity window. Sent by email
        when a customer has one on file, and by WhatsApp once a WhatsApp Business number is connected.
      </p>

      <div className="flex flex-wrap items-end gap-3 rounded-md bg-gray-50 p-3 dark:bg-white/5">
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          Inactive for (days)
          <input
            type="number"
            min="1"
            max="365"
            step="1"
            value={sinceDays}
            onChange={(e) => setSinceDays(e.target.value)}
            className="w-24 rounded-md border border-gray-300 px-2 py-1 text-sm focus:border-indigo-600 focus:outline-none"
          />
        </label>
        <div className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          <span>Offer</span>
          <span className="flex overflow-hidden rounded-md border border-gray-300 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setDiscountMode("PERCENT")}
              className={`px-2 py-1 ${discountMode === "PERCENT" ? "bg-indigo-600 text-white" : "bg-white text-gray-600 dark:bg-transparent"}`}
            >
              %
            </button>
            <button
              type="button"
              onClick={() => setDiscountMode("FIXED")}
              className={`px-2 py-1 ${discountMode === "FIXED" ? "bg-indigo-600 text-white" : "bg-white text-gray-600 dark:bg-transparent"}`}
            >
              ₹
            </button>
          </span>
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          {discountMode === "PERCENT" ? "Percent off" : "₹ off"}
          <input
            type="number"
            min="1"
            max={discountMode === "PERCENT" ? 100 : undefined}
            step={discountMode === "PERCENT" ? "1" : "0.01"}
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
            className="w-24 rounded-md border border-gray-300 px-2 py-1 text-sm focus:border-indigo-600 focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          Valid for (days)
          <input
            type="number"
            min="1"
            max="90"
            step="1"
            value={expiryDays}
            onChange={(e) => setExpiryDays(e.target.value)}
            className="w-24 rounded-md border border-gray-300 px-2 py-1 text-sm focus:border-indigo-600 focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
          Minimum order ₹ (optional)
          <input
            type="number"
            min="0"
            step="0.01"
            placeholder="e.g. 299"
            value={minOrder}
            onChange={(e) => setMinOrder(e.target.value)}
            className="w-28 rounded-md border border-gray-300 px-2 py-1 text-sm focus:border-indigo-600 focus:outline-none"
          />
        </label>
        <button
          type="button"
          disabled={pending}
          onClick={() => save(enabled)}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          Save settings
        </button>
      </div>

      {status === "saved" && <p className="mt-2 text-xs font-medium text-green-700">Saved.</p>}
      {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
