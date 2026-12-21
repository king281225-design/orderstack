"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, generateSessionId } from "@/lib/auth";
import { isValidSlug } from "@/lib/data/tenants";
import { setUserActiveSession } from "@/lib/data/sessions";
import {
  startSignupVerification,
  resendSignupCode,
  confirmSignup,
  type Channel,
  type StartResult,
  type ResendResult,
} from "@/lib/data/signup-verification";
import { createTrialUnsubscribeToken } from "@/lib/data/trial-followups";
import { demoLinkFor } from "@/lib/data/demo-bookings";
import { normalizeIndianMobile } from "@/lib/phone";
import { allowRequest } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/site";
import { WHATSAPP_TEMPLATE_NAMES, sendWhatsAppTemplateMessage } from "@/lib/notifications/whatsapp";

/**
 * Public, unauthenticated: anyone can reach these. Signup is two steps —
 * startSignupAction validates the form and sends the codes; confirmSignupAction
 * checks them and only then creates the restaurant + owner login (see
 * src/lib/data/signup-verification.ts). Each step is rate-limited per client IP
 * on top of the per-signup attempt/resend caps in the data layer.
 */

async function clientKey(): Promise<{ ip: string; origin: string }> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (process.env.NODE_ENV === "production" ? "https" : "http");
  return { ip, origin: process.env.NODE_ENV === "production" || !host ? SITE_URL : `${proto}://${host}` };
}

const BUSY = "Too many attempts from your connection. Please wait a minute and try again.";

export type StartSignupResponse = Exclude<StartResult, { ok: true }> | (Extract<StartResult, { ok: true }> & { phone: string });

export async function startSignupAction(formData: FormData): Promise<StartSignupResponse> {
  const { ip } = await clientKey();
  if (!allowRequest(`signup-start:${ip}`, 10, 10 * 60_000)) return { ok: false, error: BUSY };

  const restaurantName = String(formData.get("restaurantName") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim().toLowerCase();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const phoneRaw = String(formData.get("phone") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  const whatsappOptIn = formData.get("whatsappOptIn") === "on";

  if (!restaurantName || !slug || !email || !phoneRaw || !password) {
    return { ok: false, error: "All fields are required." };
  }
  if (!isValidSlug(slug)) {
    return { ok: false, error: "Storefront link must be lowercase letters, numbers, and hyphens only." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 190) {
    return { ok: false, error: "Enter a valid email address." };
  }
  const phone = normalizeIndianMobile(phoneRaw);
  if (!phone) {
    return { ok: false, error: "Enter a valid 10-digit Indian mobile number (e.g. 98765 43210)." };
  }
  if (password.length < 8) return { ok: false, error: "Password must be at least 8 characters." };
  if (password !== confirmPassword) return { ok: false, error: "Passwords don't match." };

  const res = await startSignupVerification({ restaurantName, slug, email, phone, password, whatsappOptIn });
  return res.ok ? { ...res, phone } : res;
}

export async function resendCodeAction(token: string, channel: Channel): Promise<ResendResult> {
  const { ip } = await clientKey();
  if (!allowRequest(`signup-resend:${ip}`, 12, 10 * 60_000)) return { ok: false, error: BUSY };
  if (typeof token !== "string" || token.length < 32 || (channel !== "email" && channel !== "phone")) {
    return { ok: false, error: "This signup session has expired. Please start again." };
  }
  return resendSignupCode(token, channel);
}

export type ConfirmSignupResponse = {
  error: string;
  field?: Channel;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  expired?: boolean;
};

export async function confirmSignupAction(input: {
  token: string;
  emailCode: string;
  phoneCode: string;
}): Promise<ConfirmSignupResponse> {
  const { ip, origin } = await clientKey();
  if (!allowRequest(`signup-confirm:${ip}`, 30, 10 * 60_000)) return { error: BUSY };
  if (typeof input?.token !== "string" || input.token.length < 32) {
    return { error: "This signup session has expired. Please start again.", expired: true };
  }

  const res = await confirmSignup({
    token: input.token,
    emailCode: String(input.emailCode ?? ""),
    phoneCode: String(input.phoneCode ?? ""),
  });
  if (!res.ok) return res;

  const owner = res.tenant.users[0];
  const sid = generateSessionId();
  await setUserActiveSession(owner.id, sid);
  await createSession({
    sub: owner.id,
    role: owner.role,
    tenantId: owner.tenantId,
    email: owner.email,
    sid,
  });

  // The first conversion nudge: a WhatsApp welcome with a one-tap demo link —
  // only to a number that was verified by a code AND whose owner ticked the
  // WhatsApp consent box. Fire-and-forget; a failed send never blocks signup.
  if (res.phoneVerified && res.whatsappOptIn && owner.phone) {
    const tenantId = res.tenant.id;
    const name = res.tenant.name;
    const phone = owner.phone;
    void (async () => {
      try {
        const [demoUrl, unsub] = await Promise.all([demoLinkFor(origin, tenantId), createTrialUnsubscribeToken(tenantId)]);
        await sendWhatsAppTemplateMessage(phone, WHATSAPP_TEMPLATE_NAMES.welcome, [
          name,
          demoUrl,
          `${origin}/api/trial-unsubscribe?t=${encodeURIComponent(unsub)}`,
        ]);
      } catch (err) {
        console.error("signup welcome WhatsApp failed:", err);
      }
    })();
  }

  // ?welcome=1 is a one-shot flag for the client-side signup_complete GA4
  // event (see SignupWelcomePing) — there's no client-visible "thank you"
  // page to fire it from otherwise, since this redirect happens server-side.
  redirect("/dashboard/menu?welcome=1");
}
