"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { startSignupAction, resendCodeAction, confirmSignupAction } from "@/app/signup/actions";
import { PasswordInput } from "@/components/password-input";
import { normalizeIndianMobile } from "@/lib/phone";

const inputCls = "rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none";

type Pending = {
  token: string;
  emailMasked: string;
  phoneMasked: string;
  phoneNeedsCode: boolean;
  phoneSendFailed: boolean;
};

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
type SlugResult = { slug: string; status: "available" | "taken" | "invalid" | "error" };

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function SignupForm() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [verify, setVerify] = useState<Pending | null>(null);
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugResult, setSlugResult] = useState<SlugResult | null>(null);

  const slugFormatOk = slug.length >= 2 && slug.length <= 60 && SLUG_RE.test(slug);
  const slugStatus: "idle" | "invalid" | "checking" | SlugResult["status"] = !slug
    ? "idle"
    : !slugFormatOk
      ? "invalid"
      : slugResult?.slug === slug
        ? slugResult.status
        : "checking";

  useEffect(() => {
    if (!slugFormatOk) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/public/slug-check?slug=${encodeURIComponent(slug)}`, {
          signal: controller.signal,
        });
        const data = (await res.json()) as { status: SlugResult["status"] };
        setSlugResult({ slug, status: res.ok ? data.status : "error" });
      } catch {
        if (!controller.signal.aborted) setSlugResult({ slug, status: "error" });
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [slug, slugFormatOk]);

  function handleStart(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setError(null);
    if (!normalizeIndianMobile(String(fd.get("phone") ?? ""))) {
      setError("Enter a valid 10-digit Indian mobile number (e.g. 98765 43210).");
      return;
    }
    if (fd.get("password") !== fd.get("confirmPassword")) {
      setError("Passwords don't match.");
      return;
    }
    startTransition(async () => {
      const res = await startSignupAction(fd);
      if (res.ok) {
        setVerify({
          token: res.token,
          emailMasked: res.emailMasked,
          phoneMasked: res.phoneMasked,
          phoneNeedsCode: res.phoneNeedsCode,
          phoneSendFailed: res.phoneSendFailed,
        });
      } else {
        setError(res.error);
      }
    });
  }

  // The details form stays mounted (just hidden) while the code step shows, so
  // "Change my details" brings back exactly what was typed.
  return (
    <>
    {verify && (
      <VerifyStep
        key={verify.token}
        pending={verify}
        onBack={() => {
          setVerify(null);
          setError(null);
        }}
        onExpired={(msg) => {
          setVerify(null);
          setError(msg);
        }}
      />
    )}
    <form onSubmit={handleStart} className={`flex flex-col gap-4 ${verify ? "hidden" : ""}`}>
      <div className="flex flex-col gap-1">
        <label htmlFor="restaurantName" className="text-sm font-medium text-gray-700">
          Restaurant name
        </label>
        <input
          id="restaurantName"
          name="restaurantName"
          required
          onChange={(e) => {
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="slug" className="text-sm font-medium text-gray-700">
          Storefront link
        </label>
        <div className="flex items-center gap-1 text-sm text-gray-500">
          <span className="whitespace-nowrap">yourplatform.com/r/</span>
          <input
            id="slug"
            name="slug"
            required
            pattern="[a-z0-9]+(\-[a-z0-9]+)*"
            minLength={2}
            maxLength={60}
            aria-describedby="slug-status"
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value.toLowerCase());
            }}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-indigo-600 focus:outline-none"
          />
        </div>
        <p id="slug-status" aria-live="polite" className="min-h-4 text-xs">
          {slugStatus === "checking" && <span className="text-gray-500">Checking availability…</span>}
          {slugStatus === "available" && (
            <span className="font-medium text-green-600">✓ {slug} is available</span>
          )}
          {slugStatus === "taken" && (
            <span className="text-red-600">
              ✗ That link is taken.{" "}
              <button
                type="button"
                className="font-medium underline"
                onClick={() => {
                  setSlugTouched(true);
                  setSlug(`${slug}-2`.slice(0, 60));
                }}
              >
                Try {slug}-2
              </button>
            </span>
          )}
          {slugStatus === "invalid" && (
            <span className="text-amber-600">Use lowercase letters, numbers and single hyphens (at least 2 characters).</span>
          )}
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="email" className="text-sm font-medium text-gray-700">
          Your email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="phone" className="text-sm font-medium text-gray-700">
          Mobile number
        </label>
        <div className="flex items-stretch gap-2">
          <span className="flex items-center rounded-md border border-gray-300 bg-gray-50 px-3 text-sm text-gray-600">+91</span>
          <input
            id="phone"
            name="phone"
            type="tel"
            inputMode="numeric"
            required
            autoComplete="tel-national"
            placeholder="98765 43210"
            maxLength={16}
            className={`w-full ${inputCls}`}
          />
        </div>
        <p className="text-xs text-gray-500">Use your WhatsApp number — we&apos;ll use it to help you get set up.</p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="password" className="text-sm font-medium text-gray-700">
          Password
        </label>
        <PasswordInput
          id="password"
          name="password"
          required
          minLength={8}
          autoComplete="new-password"
          className={inputCls}
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="confirmPassword" className="text-sm font-medium text-gray-700">
          Confirm password
        </label>
        <PasswordInput
          id="confirmPassword"
          name="confirmPassword"
          required
          minLength={8}
          autoComplete="new-password"
          className={inputCls}
        />
      </div>

      <label className="flex items-start gap-2 text-xs text-gray-600">
        <input type="checkbox" name="whatsappOptIn" defaultChecked className="mt-0.5" />
        <span>
          Send me setup tips and my free-demo link on WhatsApp. You can stop anytime with the link in each message.
        </span>
      </label>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={pending || slugStatus === "taken" || slugStatus === "invalid"}
        className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {pending ? "Sending your code…" : "Continue — verify email"}
      </button>
      <p className="text-center text-xs text-gray-500">
        No credit card required · Takes about 10 minutes · Cancel anytime
      </p>
    </form>
    </>
  );
}

function VerifyStep({
  pending: p,
  onBack,
  onExpired,
}: {
  pending: Pending;
  onBack: () => void;
  onExpired: (msg: string) => void;
}) {
  const [busy, startTransition] = useTransition();
  const [emailCode, setEmailCode] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [emailOk, setEmailOk] = useState(false);
  const [phoneOk, setPhoneOk] = useState(false);
  // Seconds until each channel's resend button unlocks (a code was just sent).
  const [cool, setCool] = useState<{ email: number; phone: number }>({ email: 30, phone: 30 });
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  useEffect(() => {
    const id = setInterval(() => setCool((c) => ({ email: Math.max(0, c.email - 1), phone: Math.max(0, c.phone - 1) })), 1000);
    return () => clearInterval(id);
  }, []);

  function resend(channel: "email" | "phone") {
    setError(null);
    setInfo(null);
    startTransition(async () => {
      const res = await resendCodeAction(p.token, channel);
      if (res.ok) {
        setCool((c) => ({ ...c, [channel]: res.retryAfterSec }));
        setInfo(channel === "email" ? "New code sent to your email." : "New code sent on WhatsApp.");
      } else {
        if (res.retryAfterSec) setCool((c) => ({ ...c, [channel]: res.retryAfterSec as number }));
        setError(res.error);
      }
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    startTransition(async () => {
      const res = await confirmSignupAction({ token: p.token, emailCode, phoneCode });
      // On success the action redirects, so a return value is always a problem.
      if (res.expired) return onExpired(res.error);
      if (res.emailVerified) setEmailOk(true);
      if (res.phoneVerified && p.phoneNeedsCode) setPhoneOk(true);
      setError(res.error);
    });
  }

  const codeInput = (id: string, value: string, set: (v: string) => void, disabled: boolean, ref?: React.Ref<HTMLInputElement>) => (
    <input
      id={id}
      ref={ref}
      value={value}
      onChange={(e) => set(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      placeholder="123456"
      disabled={disabled}
      required={!disabled}
      className={`w-full text-center text-lg tracking-[0.4em] ${inputCls} disabled:bg-green-50`}
    />
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="emailCode" className="text-sm font-medium text-gray-700">
          Email code {emailOk && <span className="text-green-600">✓ verified</span>}
        </label>
        {codeInput("emailCode", emailCode, setEmailCode, emailOk, emailRef)}
        <p className="flex items-center justify-between text-xs text-gray-500">
          <span>Sent to {p.emailMasked}</span>
          {!emailOk && (
            <button type="button" disabled={busy || cool.email > 0} onClick={() => resend("email")} className="font-medium text-indigo-600 disabled:text-gray-400">
              {cool.email > 0 ? `Resend in ${cool.email}s` : "Resend code"}
            </button>
          )}
        </p>
      </div>

      {p.phoneNeedsCode && (
        <div className="flex flex-col gap-1">
          <label htmlFor="phoneCode" className="text-sm font-medium text-gray-700">
            WhatsApp code {phoneOk && <span className="text-green-600">✓ verified</span>}
          </label>
          {codeInput("phoneCode", phoneCode, setPhoneCode, phoneOk)}
          <p className="flex items-center justify-between text-xs text-gray-500">
            <span>Sent on WhatsApp to {p.phoneMasked}</span>
            {!phoneOk && (
              <button type="button" disabled={busy || cool.phone > 0} onClick={() => resend("phone")} className="font-medium text-indigo-600 disabled:text-gray-400">
                {cool.phone > 0 ? `Resend in ${cool.phone}s` : "Resend code"}
              </button>
            )}
          </p>
        </div>
      )}

      {p.phoneSendFailed && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
          We couldn&apos;t send a WhatsApp code to {p.phoneMasked} right now. You can continue — we&apos;ll just confirm
          that number later.
        </p>
      )}

      {info && <p aria-live="polite" className="text-sm text-green-700">{info}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={busy}
        className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {busy ? "Verifying…" : "Verify & start my 7-day free trial"}
      </button>
      <button type="button" onClick={onBack} disabled={busy} className="text-center text-xs text-gray-500 hover:underline">
        ← Change my details
      </button>
    </form>
  );
}
