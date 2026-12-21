import "server-only";

/**
 * WhatsApp sending — dormant until real credentials exist, same "gate on an
 * env var, do nothing without it" pattern as src/lib/notifications/email.ts
 * (Resend/SMTP) and Razorpay elsewhere in this codebase. Backend: Meta's
 * WhatsApp Business Cloud API (official, no middleman markup — same reasoning
 * Resend was picked for email). Until WHATSAPP_PHONE_NUMBER_ID/
 * WHATSAPP_ACCESS_TOKEN are set, every send() call below is a silent no-op —
 * the always-available fallback is a prefilled wa.me click-to-chat link (see
 * buildTenantWhatsAppUrl in src/lib/contact.ts), rendered directly by the
 * pages that need it, no server call involved.
 */
export function isWhatsAppConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN);
}

// Overridable so tests can point at a local fake of the Graph API instead of Meta.
function graphBase(): string {
  return (process.env.WHATSAPP_API_BASE || "https://graph.facebook.com/v20.0").replace(/\/$/, "");
}

async function send(to: string, body: string): Promise<void> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !accessToken) throw new Error("WhatsApp is not configured.");

  const res = await fetch(`${graphBase()}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body },
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`WhatsApp send failed (${res.status}): ${text}`);
  }
}

/** Fire-and-forget from the caller's point of view — never throws, never blocks the edit that triggered it. */
export async function sendOwnerOrderEditWhatsApp(
  ownerWhatsapp: string,
  restaurantName: string,
  summary: { orderNumber: number; editedByName: string | null; totalCents: number },
): Promise<void> {
  if (!isWhatsAppConfigured()) return;
  try {
    await send(
      ownerWhatsapp,
      `${restaurantName}: bill #${summary.orderNumber} was just edited${summary.editedByName ? ` by ${summary.editedByName}` : ""} — new total ₹${(summary.totalCents / 100).toFixed(2)}.`,
    );
  } catch (err) {
    console.error("sendOwnerOrderEditWhatsApp failed:", err);
  }
}

/** Fire-and-forget, same contract — only called once a win-back coupon has actually been created. */
export async function sendWinBackWhatsApp(
  customerPhone: string,
  restaurantName: string,
  couponCode: string,
  discountSummary: string,
): Promise<void> {
  if (!isWhatsAppConfigured()) return;
  try {
    await send(
      customerPhone,
      `We miss you at ${restaurantName}! Here's ${discountSummary} on your next order — use code ${couponCode} at checkout.`,
    );
  } catch (err) {
    console.error("sendWinBackWhatsApp failed:", err);
  }
}

/**
 * Template messages — the only kind WhatsApp lets a business send to someone
 * who hasn't messaged it in the last 24 hours (every OTP and every follow-up
 * here is that case). Each template must be created and approved in Meta
 * Business Manager first; the exact text/variables each one needs are listed in
 * docs/whatsapp-templates.md. Names are env-overridable so they can be changed
 * without a code change if Meta rejects one and it has to be re-submitted.
 */
export const WHATSAPP_TEMPLATE_NAMES = {
  otp: process.env.WHATSAPP_OTP_TEMPLATE || "bhojsetu_signup_otp",
  welcome: process.env.WHATSAPP_WELCOME_TEMPLATE || "bhojsetu_welcome_demo",
  setupMenu: process.env.WHATSAPP_SETUP_MENU_TEMPLATE || "bhojsetu_setup_menu",
  firstOrders: process.env.WHATSAPP_FIRST_ORDERS_TEMPLATE || "bhojsetu_first_orders",
  twoDaysLeft: process.env.WHATSAPP_TWO_DAYS_LEFT_TEMPLATE || "bhojsetu_two_days_left",
  trialEnded: process.env.WHATSAPP_TRIAL_ENDED_TEMPLATE || "bhojsetu_trial_ended",
  welcomeOffer: process.env.WHATSAPP_WELCOME_OFFER_TEMPLATE || "bhojsetu_welcome_offer",
  demoConfirmed: process.env.WHATSAPP_DEMO_CONFIRMED_TEMPLATE || "bhojsetu_demo_confirmed",
} as const;

async function sendTemplate(
  to: string,
  name: string,
  bodyParams: string[],
  opts: { otpCode?: string } = {},
): Promise<void> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !accessToken) throw new Error("WhatsApp is not configured.");

  const components: unknown[] = [];
  if (bodyParams.length > 0) {
    components.push({ type: "body", parameters: bodyParams.map((text) => ({ type: "text", text })) });
  }
  // Authentication-category templates always carry a "copy code" button that
  // must be handed the same code again.
  if (opts.otpCode) {
    components.push({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: opts.otpCode }],
    });
  }

  const res = await fetch(`${graphBase()}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
        ...(components.length > 0 ? { components } : {}),
      },
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`WhatsApp template "${name}" failed (${res.status}): ${text}`);
  }
}

/** Resolves true only when WhatsApp accepted the message; never throws. */
export async function sendWhatsAppOtp(to: string, code: string): Promise<boolean> {
  if (!isWhatsAppConfigured()) return false;
  try {
    await sendTemplate(to, WHATSAPP_TEMPLATE_NAMES.otp, [code], { otpCode: code });
    return true;
  } catch (err) {
    console.error("sendWhatsAppOtp failed:", err);
    return false;
  }
}

/** Resolves true only when WhatsApp accepted the message; never throws. `params` fill {{1}}, {{2}}, … in order. */
export async function sendWhatsAppTemplateMessage(
  to: string,
  templateName: string,
  params: string[],
): Promise<boolean> {
  if (!isWhatsAppConfigured()) return false;
  try {
    await sendTemplate(to, templateName, params);
    return true;
  } catch (err) {
    console.error("sendWhatsAppTemplateMessage failed:", err);
    return false;
  }
}
