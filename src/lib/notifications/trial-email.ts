import "server-only";
import { PLAN_DEFINITIONS } from "@/lib/plans";
import { WHATSAPP_URL, PHONE_DISPLAY, SUPPORT_RESPONSE_TARGET, buildWhatsAppUrl } from "@/lib/contact";
import type { TrialFollowUpStepId } from "@/lib/trial-followup";
import { escapeHtml, isEmailConfigured, sendEmailRaw } from "@/lib/notifications/email";

/**
 * Trial-to-paid follow-up emails (schedule: src/lib/trial-followup.ts, who
 * gets what: src/lib/data/trial-followups.ts). Same fire-and-forget contract
 * as the rest of the notifications — never throws, dormant without email
 * credentials.
 */
export type TrialFollowUpEmailInput = {
  to: string;
  step: TrialFollowUpStepId;
  restaurantName: string;
  slug: string;
  origin: string;
  menuItemCount: number;
  orderCount: number;
  trialDaysLeft: number;
  /** False once the one-time WELCOME100 discount has already been used. */
  welcomeOfferAvailable: boolean;
  unsubscribeUrl: string;
};

function layout(opts: {
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  unsubscribeUrl: string;
}): string {
  return `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1f2937;line-height:1.55">
      <h2 style="margin:0 0 12px;font-size:20px;color:#111827">${opts.heading}</h2>
      ${opts.bodyHtml}
      <p style="margin:24px 0">
        <a href="${opts.ctaUrl}" style="background:#4f46e5;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">${opts.ctaLabel}</a>
      </p>
      <p style="font-size:14px">Questions? Reply to this email, or WhatsApp us on <a href="${WHATSAPP_URL}">${PHONE_DISPLAY}</a> — we aim to respond within ${SUPPORT_RESPONSE_TARGET}.</p>
      <p style="font-size:14px;margin-top:18px">— Team BhojSetu</p>
      <hr style="border:none;border-top:1px solid #e5e7eb;margin:22px 0 10px">
      <p style="font-size:12px;color:#6b7280">You're receiving this because you started a free trial on BhojSetu. <a href="${opts.unsubscribeUrl}" style="color:#6b7280">Stop these emails</a>.</p>
    </div>`;
}

export function buildTrialFollowUpEmail(input: TrialFollowUpEmailInput): { subject: string; html: string } {
  const name = escapeHtml(input.restaurantName);
  const rn = input.restaurantName;
  const dash = `${input.origin}/dashboard`;
  const billing = `${dash}/billing`;
  const starter = PLAN_DEFINITIONS.STARTER;
  const price = `₹${(starter.priceCents / 100).toLocaleString("en-IN")}`;
  const storefront = `${input.origin}/r/${input.slug}`;
  const link = `<a href="${storefront}">${storefront}</a>`;
  const offer = input.welcomeOfferAvailable
    ? `<p>Use code <strong>WELCOME100</strong> on your Billing page for <strong>₹100 off</strong> your first plan purchase (any plan), valid once.</p>`
    : "";
  // The same sequence reaches restaurants still on trial and ones past it, so
  // the trial status is stated per email rather than assumed by the topic.
  const ended = input.trialDaysLeft <= 0;
  const status = ended
    ? `<p style="font-size:14px;color:#6b7280">Your free trial has ended. Your menu and data are saved, and choosing a plan switches everything back on. <a href="${billing}">See plans</a></p>`
    : `<p style="font-size:14px;color:#6b7280">${input.trialDaysLeft} day${input.trialDaysLeft === 1 ? "" : "s"} left in your free trial.</p>`;

  type Content = { subject: string; heading: string; body: string; ctaLabel: string; ctaUrl: string };
  const toDashboard = (path: string, label: string) =>
    ended ? { ctaLabel: "Choose a plan", ctaUrl: billing } : { ctaLabel: label, ctaUrl: `${dash}${path}` };
  const toBilling = (label: string) => ({ ctaLabel: label, ctaUrl: billing });

  const content: Record<TrialFollowUpStepId, () => Content> = {
    menu: () => ({
      subject: input.menuItemCount > 0 ? `${rn}: your menu is in` : `Set up ${rn} on BhojSetu in 10 minutes`,
      heading: input.menuItemCount > 0 ? "Great start on your menu" : "Let's get your menu online",
      body:
        input.menuItemCount > 0
          ? `<p><strong>${name}</strong> already has ${input.menuItemCount} menu item${input.menuItemCount === 1 ? "" : "s"}. Add photos so customers order more easily.</p>`
          : `<p>Photograph your paper menu and we read it for you, load a sample menu and edit it, or add items one by one.</p>`,
      ...toDashboard("/menu", "Open my menu"),
    }),
    share_link: () => ({
      subject: `Your ordering link for ${rn}`,
      heading: "Share your link today",
      body: `<p><strong>${name}</strong> has its own ordering page: ${link}</p><p>Put it on your WhatsApp status, Instagram bio and Google profile.</p>`,
      ...toDashboard("", "Open dashboard"),
    }),
    first_order: () => ({
      subject: `Get your first online order at ${rn}`,
      heading:
        input.orderCount > 0
          ? `You've received ${input.orderCount} order${input.orderCount === 1 ? "" : "s"}`
          : "Try a test order",
      body: `<p>Open ${link} on your phone and place an order. You'll see it arrive on your dashboard, just as a customer's would.</p>`,
      ...toDashboard("", "Watch my orders"),
    }),
    qr_tables: () => ({
      subject: `QR ordering for the tables at ${rn}`,
      heading: "Customers scan and order",
      body: `<p>Print a QR code for each table, or one for your counter. Customers order from their own phone.</p>`,
      ...toDashboard("/tables", "Print my QR codes"),
    }),
    billing: () => ({
      subject: `Faster billing at ${rn}`,
      heading: "Make a bill in seconds",
      body: `<p><strong>New Bill</strong> prints GST invoices on a thermal or A4 printer, and every sale is recorded.</p>`,
      ...toDashboard("/orders/new", "Make a bill"),
    }),
    kot: () => ({
      subject: `Kitchen tickets for ${rn}`,
      heading: "Send orders straight to the kitchen",
      body: `<p>KOT slips show the kitchen exactly what to cook, split by station if you have more than one.</p>`,
      ...toDashboard("/kot", "Open KOT"),
    }),
    inventory: () => ({
      subject: `Know before ${rn} runs out`,
      heading: "Stock that counts itself",
      body: `<p>Stock goes down as you sell, and you get an alert when something is running low.</p>`,
      ...toDashboard("/inventory", "Set up inventory"),
    }),
    coupons: () => ({
      subject: `Bring customers back to ${rn}`,
      heading: "Turn one order into many",
      body: `<p>Your <strong>Customers</strong> page shows who ordered and when, so you know who to invite back.</p>`,
      ...toDashboard("/customers", "See customers"),
    }),
    branding: () => ({
      subject: `Make the ordering page look like ${rn}`,
      heading: "Your logo, your colours",
      body: `<p>Add your logo, colours and tagline, plus your UPI ID so customers can pay you directly.</p>`,
      ...toDashboard("/branding", "Add my branding"),
    }),
    help: () => ({
      subject: `Need a hand setting up ${rn}?`,
      heading: "We can set it up with you",
      body: `<p>If anything was unclear or didn't work, tell us. A real person will help you with your menu, QR codes or billing.</p>`,
      ctaLabel: "Chat with us on WhatsApp",
      ctaUrl: buildWhatsAppUrl(`Hi, I need help with BhojSetu for ${rn}`),
    }),
    pricing: () => ({
      subject: `${rn} on BhojSetu from ${price}/month`,
      heading: "What it costs",
      body: `<p>The ${starter.label} plan is <strong>${price}/month</strong>: menu, orders, billing, QR ordering, inventory and KOT. No setup fees.</p>${offer}`,
      ...toBilling("See plans"),
    }),
    welcome_offer: () => ({
      subject: input.welcomeOfferAvailable ? `₹100 off for ${rn}` : `${rn}: pick your plan`,
      heading: input.welcomeOfferAvailable ? "₹100 off your first plan" : "Choose your plan",
      body: offer || `<p>Plans start at ${price}/month.</p>`,
      ...toBilling("Go to Billing"),
    }),
    plans_recap: () => ({
      subject: `Everything ${rn} gets on BhojSetu`,
      heading: "One plan, the whole counter",
      body: `<ul><li>Your own ordering page with UPI and cash on delivery</li><li>Billing with GST invoices</li><li>QR table ordering</li><li>KOT slips and low-stock alerts</li></ul><p>From <strong>${price}/month</strong>.</p>${offer}`,
      ...toBilling("Choose a plan"),
    }),
    last_note: () => ({
      subject: `A last note from BhojSetu about ${rn}`,
      heading: "This is our last email",
      body: `<p>We won't send more reminders about <strong>${name}</strong>. Your menu and data are saved, and you can come back any time by choosing a plan.</p>`,
      ...toBilling("Choose a plan"),
    }),
  };

  const c = content[input.step]();
  return {
    subject: c.subject,
    html: layout({
      heading: c.heading,
      bodyHtml: c.body + status,
      ctaLabel: c.ctaLabel,
      ctaUrl: c.ctaUrl,
      unsubscribeUrl: input.unsubscribeUrl,
    }),
  };
}

/** Resolves true only if the email was actually handed to the mail backend; never throws. */
export async function sendTrialFollowUpEmail(input: TrialFollowUpEmailInput): Promise<boolean> {
  if (!isEmailConfigured()) return false;
  try {
    const { subject, html } = buildTrialFollowUpEmail(input);
    await sendEmailRaw(input.to, subject, html);
    return true;
  } catch (err) {
    console.error("sendTrialFollowUpEmail failed:", err);
    return false;
  }
}
