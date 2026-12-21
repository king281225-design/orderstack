import Link from "next/link";
import { listDemoBookings, DEMO_STATUS_LABEL } from "@/lib/data/demo-bookings";
import { updateDemoBookingAction } from "@/app/super-admin/demos/actions";
import { demoSlotLabel } from "@/lib/demo-slots";
import { formatPhoneDisplay } from "@/lib/phone";
import type { DemoBookingStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

const FILTERS: { key: string; label: string }[] = [
  { key: "OPEN", label: "To follow up" },
  { key: "DONE", label: "Demo done" },
  { key: "WON", label: "Became customers" },
  { key: "LOST", label: "Not interested" },
  { key: "ALL", label: "All" },
];
const OPEN_STATUSES: DemoBookingStatus[] = ["NEW", "CONTACTED", "SCHEDULED"];

export default async function DemosPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { filter: raw } = await searchParams;
  const filter = FILTERS.some((f) => f.key === raw) ? (raw as string) : "OPEN";
  const all = await listDemoBookings();
  const rows = all
    .filter((b) => (filter === "ALL" ? true : filter === "OPEN" ? OPEN_STATUSES.includes(b.status) : b.status === filter))
    // Soonest requested demo first while working the open queue; newest first elsewhere.
    .sort((a, b) =>
      filter === "OPEN"
        ? a.preferredDate.getTime() - b.preferredDate.getTime() || a.createdAt.getTime() - b.createdAt.getTime()
        : b.createdAt.getTime() - a.createdAt.getTime(),
    );

  return (
    <div className="flex flex-col gap-5">
      <h2 className="text-lg font-semibold text-gray-900">Demo bookings</h2>
      <nav className="flex flex-wrap gap-2" aria-label="Filter">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={`/super-admin/demos?filter=${f.key}`}
            className={`rounded-full border px-3 py-1 text-sm ${f.key === filter ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:border-indigo-400 dark:bg-[#241d17]"}`}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 && <p className="text-sm text-gray-500">Nothing here.</p>}

      <ul className="flex flex-col gap-3">
        {rows.map((b) => {
          const when = `${b.preferredDate.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}, ${demoSlotLabel(b.preferredSlot)}`;
          return (
            <li key={b.id} className="rounded-lg border border-gray-200 bg-white p-4 dark:bg-[#241d17]">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-gray-900">
                    {b.restaurant} <span className="font-normal text-gray-500">· {b.name}</span>
                  </p>
                  <p className="text-sm text-gray-600">
                    Wants: <strong>{when}</strong> (IST)
                  </p>
                </div>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-800">
                  {DEMO_STATUS_LABEL[b.status]}
                </span>
              </div>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <a className="font-medium text-indigo-700 hover:underline" href={`tel:+${b.phone}`}>
                  Call {formatPhoneDisplay(b.phone)}
                </a>
                <a className="font-medium text-green-700 hover:underline" href={`https://wa.me/${b.phone}`} target="_blank" rel="noopener noreferrer">
                  WhatsApp
                </a>
                {b.email && (
                  <a className="text-gray-600 hover:underline" href={`mailto:${b.email}`}>
                    {b.email}
                  </a>
                )}
                {b.tenant && (
                  <span className="text-gray-600">
                    Trial user: <Link href={`/r/${b.tenant.slug}`} className="underline">{b.tenant.slug}</Link>
                    {b.tenant.subscriptionStatus === "ACTIVE" ? " (paid ✓)" : ""}
                  </span>
                )}
              </p>
              {b.notes && <p className="mt-2 text-sm text-gray-700">“{b.notes}”</p>}
              <form action={updateDemoBookingAction.bind(null, b.id)} className="mt-3 flex flex-wrap items-end gap-2">
                <select name="status" defaultValue={b.status} className="rounded-md border border-gray-300 px-2 py-1.5 text-sm dark:bg-[#1a120c]">
                  {(Object.keys(DEMO_STATUS_LABEL) as DemoBookingStatus[]).map((s) => (
                    <option key={s} value={s}>{DEMO_STATUS_LABEL[s]}</option>
                  ))}
                </select>
                <input
                  name="teamNotes"
                  defaultValue={b.teamNotes ?? ""}
                  placeholder="Team notes (not shown to the restaurant)"
                  className="min-w-[14rem] flex-1 rounded-md border border-gray-300 px-2 py-1.5 text-sm dark:bg-[#1a120c]"
                />
                <button type="submit" className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700">
                  Save
                </button>
              </form>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
