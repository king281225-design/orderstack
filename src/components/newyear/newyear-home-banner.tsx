"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { XmasDivider } from "@/components/christmas/xmas-divider";
import { Fireworks } from "@/components/newyear/fireworks";
import { DEMO_STOREFRONT_SLUG } from "@/lib/contact";
import { onFirstInteraction } from "@/lib/first-interaction";
import { NEW_YEAR_MIDNIGHT } from "@/lib/seasonal";

type Left = { days: number; hours: number; mins: number; secs: number };

function timeUntilNewYear(now: number): Left | null {
  const ms = NEW_YEAR_MIDNIGHT - now;
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  return { days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), mins: Math.floor((s % 3600) / 60), secs: s % 60 };
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The homepage's New Year 2027 banner: fireworks, a countdown to midnight
 * India time, and the hero's two actions. The countdown shows "--" until
 * mounted (the server render can be cached), and ticks every second only
 * after the first interaction, for the same Speed Index reason as the
 * Christmas banner.
 */
export function NewYearHomeBanner() {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    let id: ReturnType<typeof setInterval> | undefined;
    const stopWaiting = onFirstInteraction(() => {
      tick();
      id = setInterval(tick, 1000);
    });
    return () => {
      clearTimeout(first);
      stopWaiting();
      if (id !== undefined) clearInterval(id);
    };
  }, []);

  const left = now === null ? null : timeUntilNewYear(now);
  const arrived = now !== null && left === null;

  const units: [string, string][] = [
    ["Days", left ? pad(left.days) : "--"],
    ["Hours", left ? pad(left.hours) : "--"],
    ["Mins", left ? pad(left.mins) : "--"],
    ["Secs", left ? pad(left.secs) : "--"],
  ];

  return (
    <section className="ny-sky relative overflow-hidden text-center" aria-label="New Year greetings">
      <Fireworks />
      <div className="relative mx-auto flex max-w-3xl flex-col items-center px-4 pb-9 pt-20 sm:pt-24">
        <p className="text-xs font-bold uppercase tracking-[0.28em]" style={{ color: "var(--xmas-gold)" }}>
          From all of us at BhojSetu
        </p>
        <h2 className="xmas-heading mt-2 font-serif text-4xl font-extrabold leading-[1.02] tracking-tight sm:text-7xl">
          Happy New Year
          <br />
          2027
        </h2>
        <p className="mt-4 max-w-xl text-sm leading-relaxed sm:text-base" style={{ color: "var(--xmas-cream)" }}>
          Here&apos;s to a year of full tables and busy kitchens. Set up your storefront in minutes and take your first
          orders of 2027 online.
        </p>

        {arrived ? (
          <p className="mt-6 text-lg font-semibold" style={{ color: "var(--xmas-gold)" }}>
            2027 is here — have a brilliant year! 🥳
          </p>
        ) : (
          <div className="mt-6 flex flex-col items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.25em]" style={{ color: "var(--xmas-cream)" }}>
              2027 begins in
            </span>
            <div className="flex gap-2 sm:gap-3">
              {units.map(([label, value]) => (
                <div key={label} className="xmas-count-box flex w-14 flex-col items-center rounded-xl py-2 sm:w-16">
                  <span className="font-serif text-2xl font-bold tabular-nums leading-none sm:text-3xl" style={{ color: "var(--xmas-gold)" }}>
                    {value}
                  </span>
                  <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--xmas-cream)" }}>
                    {label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link
            href="/signup"
            data-ga-event="trial_cta_click"
            data-ga-params='{"location":"newyear_banner"}'
            className="xmas-pill-btn text-sm transition-transform hover:-translate-y-0.5"
          >
            Start your 7-day free trial
          </Link>
          <Link
            href={`/r/${DEMO_STOREFRONT_SLUG}`}
            target="_blank"
            className="xmas-pill-btn-outline text-sm text-[var(--xmas-cream)] transition-colors hover:bg-white/10"
          >
            See a live demo →
          </Link>
        </div>
      </div>
      <XmasDivider />
    </section>
  );
}
