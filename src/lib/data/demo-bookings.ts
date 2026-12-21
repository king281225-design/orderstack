import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import type { DemoBookingStatus } from "@prisma/client";
import { DEMO_SLOTS, DEMO_MAX_DAYS_AHEAD, istDateString } from "@/lib/demo-slots";

/**
 * "Book a free demo" requests (/book-demo → /super-admin/demos). The WhatsApp and
 * email follow-ups link here with a signed token so a restaurant that's already
 * signed up sees its details prefilled and can book in two taps.
 */

function key() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) throw new Error("JWT_SECRET is missing or too short.");
  return new TextEncoder().encode(secret);
}

export async function createDemoLinkToken(tenantId: string): Promise<string> {
  return new SignJWT({ purpose: "demo-link" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(tenantId)
    .setExpirationTime("120d")
    .sign(key());
}

/** Returns the tenant id, or null for a bad/forged/expired token. */
export async function verifyDemoLinkToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, key());
    if (payload.purpose !== "demo-link" || typeof payload.sub !== "string") return null;
    return payload.sub;
  } catch {
    return null;
  }
}

export async function demoLinkFor(origin: string, tenantId: string): Promise<string> {
  return `${origin}/book-demo?t=${encodeURIComponent(await createDemoLinkToken(tenantId))}`;
}

export type DemoPrefill = { tenantId: string; restaurant: string; phone: string; email: string };

export async function getDemoPrefill(tenantId: string): Promise<DemoPrefill | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true, users: { where: { role: "OWNER" }, select: { email: true, phone: true }, take: 1 } },
  });
  if (!tenant) return null;
  return {
    tenantId: tenant.id,
    restaurant: tenant.name,
    phone: tenant.users[0]?.phone ?? "",
    email: tenant.users[0]?.email ?? "",
  };
}

export type CreateDemoInput = {
  tenantId: string | null;
  name: string;
  restaurant: string;
  phone: string; // canonical
  email: string | null;
  date: string; // yyyy-mm-dd, IST
  slot: string;
  notes: string | null;
};

export async function createDemoBooking(input: CreateDemoInput) {
  if (!DEMO_SLOTS.some((s) => s.id === input.slot)) throw new Error("Pick a time slot.");
  const earliest = istDateString(0);
  const latest = istDateString(DEMO_MAX_DAYS_AHEAD);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date < earliest || input.date > latest) {
    throw new Error("Pick a date within the next 7 days.");
  }
  return prisma.demoBooking.create({
    data: {
      tenantId: input.tenantId,
      name: input.name,
      restaurant: input.restaurant,
      phone: input.phone,
      email: input.email,
      preferredDate: new Date(`${input.date}T00:00:00.000Z`),
      preferredSlot: input.slot,
      notes: input.notes,
    },
  });
}

export const DEMO_STATUS_LABEL: Record<DemoBookingStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  SCHEDULED: "Demo scheduled",
  DONE: "Demo done",
  WON: "Became a customer",
  LOST: "Not interested",
};

export async function listDemoBookings(status?: DemoBookingStatus) {
  return prisma.demoBooking.findMany({
    where: status ? { status } : undefined,
    orderBy: [{ createdAt: "desc" }],
    take: 300,
    include: { tenant: { select: { slug: true, name: true, subscriptionStatus: true } } },
  });
}

export async function updateDemoBooking(id: string, data: { status: DemoBookingStatus; teamNotes: string | null }) {
  return prisma.demoBooking.update({ where: { id }, data });
}

export function countNewDemoBookings(): Promise<number> {
  return prisma.demoBooking.count({ where: { status: "NEW" } });
}
