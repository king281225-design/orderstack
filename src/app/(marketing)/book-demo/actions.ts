"use server";

import { headers } from "next/headers";
import { createDemoBooking, verifyDemoLinkToken } from "@/lib/data/demo-bookings";
import { DEMO_SLOTS, formatDemoWhen } from "@/lib/demo-slots";
import { prisma } from "@/lib/prisma";
import { normalizeIndianMobile } from "@/lib/phone";
import { allowRequest } from "@/lib/rate-limit";
import { sendDemoTeamEmail, sendDemoConfirmationEmail } from "@/lib/notifications/email";
import { sendWhatsAppTemplateMessage, WHATSAPP_TEMPLATE_NAMES } from "@/lib/notifications/whatsapp";

export type BookDemoState = {
  error: string | null;
  booked: { name: string; restaurant: string; whenLabel: string; phone: string } | null;
};

/** Public: anyone can book. Rate-limited per IP; a hidden "website" field catches simple bots. */
export async function bookDemoAction(_prev: BookDemoState, formData: FormData): Promise<BookDemoState> {
  const fail = (error: string): BookDemoState => ({ error, booked: null });

  // Honeypot — real users never see or fill this field. Pretend success so bots learn nothing.
  if (String(formData.get("website") ?? "").trim()) {
    return { error: null, booked: { name: "", restaurant: "", whenLabel: "", phone: "" } };
  }

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!allowRequest(`demo-book:${ip}`, 6, 60 * 60_000)) {
    return fail("Too many requests from your connection. Please try again later or WhatsApp us.");
  }

  const name = String(formData.get("name") ?? "").trim().slice(0, 100);
  const restaurant = String(formData.get("restaurant") ?? "").trim().slice(0, 150);
  const phone = normalizeIndianMobile(String(formData.get("phone") ?? ""));
  const emailRaw = String(formData.get("email") ?? "").trim().toLowerCase();
  const date = String(formData.get("date") ?? "");
  const slot = String(formData.get("slot") ?? "");
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 1000) || null;
  const token = String(formData.get("t") ?? "");

  if (!name || !restaurant) return fail("Please enter your name and restaurant name.");
  if (!phone) return fail("Enter a valid 10-digit Indian mobile number (e.g. 98765 43210).");
  if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailRaw)) return fail("That email address doesn't look right.");
  if (!date) return fail("Pick a day for your demo.");
  if (!DEMO_SLOTS.some((s) => s.id === slot)) return fail("Pick a time slot.");

  // tenantId comes only from the signed link, never from a form field.
  const tenantId = token ? await verifyDemoLinkToken(token) : null;

  try {
    await createDemoBooking({ tenantId, name, restaurant, phone, email: emailRaw || null, date, slot, notes });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not book your demo. Please try again.");
  }

  const whenLabel = formatDemoWhen(date, slot);
  const info = { name, restaurant, phone, email: emailRaw || null, whenLabel, notes, tenantSlug: null as string | null };
  void sendDemoTeamEmail(info);
  if (emailRaw) void sendDemoConfirmationEmail(emailRaw, info);
  // WhatsApp confirmation only to a number we've already verified for this very
  // restaurant — never to an arbitrary number typed into a public form (that
  // would let anyone make us message strangers).
  if (tenantId) {
    void prisma.user
      .findFirst({ where: { tenantId, role: "OWNER", phone, phoneVerifiedAt: { not: null } }, select: { id: true } })
      .then((owner) => {
        if (owner) return sendWhatsAppTemplateMessage(phone, WHATSAPP_TEMPLATE_NAMES.demoConfirmed, [name, whenLabel]);
      })
      .catch((err) => console.error("demo confirmation WhatsApp failed:", err));
  }

  return { error: null, booked: { name, restaurant, whenLabel, phone } };
}
