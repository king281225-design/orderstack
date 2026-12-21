import "server-only";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { isValidSlug, isSlugAvailable, createTenantWithOwner, SlugTakenError, EmailTakenError } from "@/lib/data/tenants";
import { isEmailConfigured, sendSignupCodeEmail } from "@/lib/notifications/email";
import { isWhatsAppConfigured, sendWhatsAppOtp } from "@/lib/notifications/whatsapp";
import { maskEmail, maskPhone } from "@/lib/phone";

/**
 * Verify-first self-serve signup. Nothing is created in `tenants`/`users` until
 * the person has proved they control the email (6-digit code by email) and — when
 * the WhatsApp OTP channel is configured — the phone (6-digit code on WhatsApp).
 * Until then everything lives in `signup_verifications`, which is swept on expiry.
 *
 * Security shape:
 *  - the browser holds only a random `token`; the DB stores its hash, so a leaked
 *    table can't be replayed;
 *  - codes are stored as HMAC(JWT_SECRET, tokenHash:channel:code) — 6 digits are
 *    brute-forceable offline, so the key matters; online guessing is capped at
 *    MAX_ATTEMPTS per code and the code dies on expiry;
 *  - resends have a cooldown and a hard cap per pending signup.
 */

export const CODE_TTL_MS = 10 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS = 5;
const MAX_STARTS_PER_EMAIL_PER_HOUR = 5;
// A pending signup is thrown away this long after it was started no matter how
// often codes were resent.
const HARD_LIFETIME_MS = 30 * 60 * 1000;

export type Channel = "email" | "phone";

function sha256(s: string): string {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function codeHash(tokenHash: string, channel: Channel, code: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) throw new Error("JWT_SECRET is missing or too short.");
  return crypto.createHmac("sha256", secret).update(`${tokenHash}:${channel}:${code}`).digest("hex");
}

function newCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/**
 * In production, a missing mail backend must stop signups (we'd otherwise create
 * unverified accounts while claiming to verify). In development there's usually
 * no SMTP, so the code is printed to the server console instead.
 */
function emailDeliveryPossible(): boolean {
  return isEmailConfigured() || process.env.NODE_ENV !== "production";
}

async function deliverEmailCode(to: string, code: string, restaurantName: string): Promise<boolean> {
  if (isEmailConfigured()) return sendSignupCodeEmail(to, code, restaurantName);
  console.warn(`[signup] email not configured — dev verification code for ${to}: ${code}`);
  return true;
}

export type StartInput = {
  restaurantName: string;
  slug: string;
  email: string;
  phone: string; // canonical digits-only, already validated by the caller
  password: string;
  whatsappOptIn: boolean;
};

export type StartResult =
  | {
      ok: true;
      token: string;
      emailMasked: string;
      phoneMasked: string;
      /** True when a WhatsApp code was sent and must be entered. */
      phoneNeedsCode: boolean;
      /** WhatsApp is configured but delivery failed — signup continues, phone stays unverified. */
      phoneSendFailed: boolean;
    }
  | { ok: false; error: string };

export async function startSignupVerification(input: StartInput): Promise<StartResult> {
  if (!isValidSlug(input.slug)) {
    return { ok: false, error: "Storefront link must be lowercase letters, numbers, and hyphens only." };
  }
  if (!emailDeliveryPossible()) {
    return { ok: false, error: "We can't send verification emails right now. Please try again shortly or WhatsApp us." };
  }

  const [slugFree, existingUser] = await Promise.all([
    isSlugAvailable(input.slug),
    prisma.user.findUnique({ where: { email: input.email }, select: { id: true } }),
  ]);
  if (!slugFree) return { ok: false, error: "That storefront link is already taken — try a different one." };
  if (existingUser) return { ok: false, error: "An account with that email already exists — sign in instead." };

  const now = Date.now();
  await prisma.signupVerification.deleteMany({ where: { expiresAt: { lt: new Date(now) } } });
  const recentStarts = await prisma.signupVerification.count({
    where: { email: input.email, createdAt: { gt: new Date(now - 60 * 60 * 1000) } },
  });
  if (recentStarts >= MAX_STARTS_PER_EMAIL_PER_HOUR) {
    return { ok: false, error: "Too many attempts for this email. Please wait a while and try again." };
  }

  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = sha256(token);
  const emailCode = newCode();
  const wantPhoneCode = isWhatsAppConfigured();
  const phoneCode = wantPhoneCode ? newCode() : null;

  const emailSent = await deliverEmailCode(input.email, emailCode, input.restaurantName);
  if (!emailSent) {
    return { ok: false, error: "We couldn't send the verification email. Check the address and try again." };
  }
  const phoneSent = phoneCode ? await sendWhatsAppOtp(input.phone, phoneCode) : false;

  await prisma.signupVerification.create({
    data: {
      tokenHash,
      restaurantName: input.restaurantName,
      slug: input.slug,
      email: input.email,
      phone: input.phone,
      passwordHash: await hashPassword(input.password),
      whatsappOptIn: input.whatsappOptIn,
      emailCodeHash: codeHash(tokenHash, "email", emailCode),
      // Only demand a phone code if one actually went out.
      phoneCodeHash: phoneCode && phoneSent ? codeHash(tokenHash, "phone", phoneCode) : null,
      expiresAt: new Date(now + CODE_TTL_MS),
    },
  });

  return {
    ok: true,
    token,
    emailMasked: maskEmail(input.email),
    phoneMasked: maskPhone(input.phone),
    phoneNeedsCode: Boolean(phoneCode && phoneSent),
    phoneSendFailed: Boolean(phoneCode && !phoneSent),
  };
}

export type ResendResult = { ok: true; retryAfterSec: number } | { ok: false; error: string; retryAfterSec?: number };

export async function resendSignupCode(token: string, channel: Channel): Promise<ResendResult> {
  const row = await prisma.signupVerification.findUnique({ where: { tokenHash: sha256(token) } });
  const now = Date.now();
  if (!row || row.createdAt.getTime() + HARD_LIFETIME_MS < now) {
    return { ok: false, error: "This signup session has expired. Please start again." };
  }
  if (channel === "phone" && (!row.phoneCodeHash || row.phoneVerifiedAt)) {
    return { ok: false, error: "There's no phone code to resend." };
  }
  if (channel === "email" && row.emailVerifiedAt) return { ok: false, error: "Your email is already verified." };

  const wait = row.lastSentAt.getTime() + RESEND_COOLDOWN_MS - now;
  if (wait > 0) {
    return { ok: false, error: `Please wait ${Math.ceil(wait / 1000)}s before asking for another code.`, retryAfterSec: Math.ceil(wait / 1000) };
  }
  if (row.sendCount >= MAX_SENDS) {
    return { ok: false, error: "Too many codes requested. Please start the signup again in a few minutes." };
  }

  const code = newCode();
  const sent =
    channel === "email"
      ? await deliverEmailCode(row.email, code, row.restaurantName)
      : await sendWhatsAppOtp(row.phone, code);
  if (!sent) {
    return { ok: false, error: channel === "email" ? "We couldn't send the email. Try again." : "We couldn't send the WhatsApp message. Try again." };
  }

  await prisma.signupVerification.update({
    where: { id: row.id },
    data: {
      ...(channel === "email"
        ? { emailCodeHash: codeHash(row.tokenHash, "email", code), emailAttempts: 0 }
        : { phoneCodeHash: codeHash(row.tokenHash, "phone", code), phoneAttempts: 0 }),
      sendCount: { increment: 1 },
      lastSentAt: new Date(now),
      expiresAt: new Date(Math.min(now + CODE_TTL_MS, row.createdAt.getTime() + HARD_LIFETIME_MS)),
    },
  });
  return { ok: true, retryAfterSec: RESEND_COOLDOWN_MS / 1000 };
}

export type ConfirmResult =
  | { ok: true; tenant: Awaited<ReturnType<typeof createTenantWithOwner>>; phoneVerified: boolean; whatsappOptIn: boolean }
  | {
      ok: false;
      error: string;
      /** Which boxes to flag, and what's already confirmed so the UI can lock it. */
      field?: Channel;
      emailVerified?: boolean;
      phoneVerified?: boolean;
      /** The pending signup is gone/expired — the form must start over. */
      expired?: boolean;
    };

type Row = NonNullable<Awaited<ReturnType<typeof prisma.signupVerification.findUnique>>>;

/** Checks one channel's code; mutates attempts/verified stamps. Returns an error string, or null when verified. */
async function checkChannel(row: Row, channel: Channel, code: string): Promise<string | null> {
  const hash = channel === "email" ? row.emailCodeHash : row.phoneCodeHash;
  const attempts = channel === "email" ? row.emailAttempts : row.phoneAttempts;
  const label = channel === "email" ? "email" : "WhatsApp";
  if (!hash) return null;
  if (!/^[0-9]{6}$/.test(code)) return `Enter the 6-digit code we sent to your ${label}.`;
  if (attempts >= MAX_ATTEMPTS) return `Too many wrong ${label} codes. Request a new code.`;

  if (!safeEqual(hash, codeHash(row.tokenHash, channel, code))) {
    await prisma.signupVerification.update({
      where: { id: row.id },
      data: channel === "email" ? { emailAttempts: { increment: 1 } } : { phoneAttempts: { increment: 1 } },
    });
    const left = MAX_ATTEMPTS - attempts - 1;
    return left > 0
      ? `That ${label} code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.`
      : `Too many wrong ${label} codes. Request a new code.`;
  }
  await prisma.signupVerification.update({
    where: { id: row.id },
    data: channel === "email" ? { emailVerifiedAt: new Date() } : { phoneVerifiedAt: new Date() },
  });
  return null;
}

export async function confirmSignup(input: {
  token: string;
  emailCode: string;
  phoneCode: string;
}): Promise<ConfirmResult> {
  const row = await prisma.signupVerification.findUnique({ where: { tokenHash: sha256(input.token) } });
  const now = Date.now();
  if (!row || row.expiresAt.getTime() < now || row.createdAt.getTime() + HARD_LIFETIME_MS < now) {
    return { ok: false, error: "This verification has expired. Please start again.", expired: true };
  }

  let emailVerified = Boolean(row.emailVerifiedAt);
  let phoneVerified = Boolean(row.phoneVerifiedAt) || !row.phoneCodeHash;

  if (!emailVerified) {
    const err = await checkChannel(row, "email", input.emailCode.trim());
    if (err) return { ok: false, error: err, field: "email", emailVerified, phoneVerified };
    emailVerified = true;
  }
  if (!phoneVerified) {
    const err = await checkChannel(row, "phone", input.phoneCode.trim());
    if (err) return { ok: false, error: err, field: "phone", emailVerified, phoneVerified };
    phoneVerified = true;
  }

  try {
    const tenant = await createTenantWithOwner({
      slug: row.slug,
      name: row.restaurantName,
      ownerEmail: row.email,
      ownerPasswordHash: row.passwordHash,
      isOpen: false, // closed until the owner has built a menu and is ready to take orders
      ownerPhone: row.phone,
      emailVerified: true,
      // True only if a WhatsApp code really was entered correctly.
      phoneVerified: Boolean(row.phoneCodeHash),
      whatsappOptIn: row.whatsappOptIn,
    });
    // Every pending attempt for this address, not just this one (the form can be submitted twice).
    await prisma.signupVerification.deleteMany({ where: { email: row.email } });
    return { ok: true, tenant, phoneVerified: Boolean(row.phoneCodeHash), whatsappOptIn: row.whatsappOptIn };
  } catch (err) {
    if (err instanceof SlugTakenError) {
      await prisma.signupVerification.deleteMany({ where: { id: row.id } });
      return { ok: false, error: "That storefront link was just taken. Please start again with a different one.", expired: true };
    }
    if (err instanceof EmailTakenError) {
      await prisma.signupVerification.deleteMany({ where: { id: row.id } });
      return { ok: false, error: "An account with that email already exists — sign in instead.", expired: true };
    }
    throw err;
  }
}
