/**
 * Phone helpers shared by the signup form (client) and the server actions.
 * Pure — no server-only imports — so the same rules validate in both places.
 *
 * Canonical form is digits-only international ("919876543210"), the same shape
 * as WHATSAPP_NUMBER in src/lib/contact.ts and what wa.me / the WhatsApp Cloud
 * API expect. Only Indian mobile numbers are accepted for now: the product,
 * pricing and support team are all India-first.
 */

/** Returns "91XXXXXXXXXX" for a valid Indian mobile number (any common way of typing it), else null. */
export function normalizeIndianMobile(input: string): string | null {
  let digits = input.replace(/[^0-9]/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  // Indian mobile numbers start 6–9; 0–5 are landline/service ranges.
  if (!/^[6-9][0-9]{9}$/.test(digits)) return null;
  return `91${digits}`;
}

/** "919876543210" → "+91 98765 43210". */
export function formatPhoneDisplay(canonical: string): string {
  const d = canonical.replace(/[^0-9]/g, "");
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return `+${d}`;
}

/** "919876543210" → "+91 ••••• ••210" — safe to show back on a verification screen. */
export function maskPhone(canonical: string): string {
  const d = canonical.replace(/[^0-9]/g, "");
  if (d.length === 12 && d.startsWith("91")) return `+91 ••••• ••${d.slice(-3)}`;
  return `+•••••${d.slice(-3)}`;
}

/** "owner@example.com" → "o•••r@example.com". */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return email;
  if (local.length <= 2) return `${local[0] ?? ""}•@${domain}`;
  return `${local[0]}${"•".repeat(Math.min(local.length - 2, 5))}${local.slice(-1)}@${domain}`;
}
