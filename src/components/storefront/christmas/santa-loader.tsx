"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { StaticSantaFallback } from "@/components/storefront/christmas/static-santa-fallback";

const SantaScene = dynamic(() => import("@/components/storefront/christmas/santa-scene"), {
  ssr: false,
  loading: () => null,
});

type Mode = "pending" | "3d" | "fallback";

/** Events that count as "the visitor is actually using the page". */
const INTERACTION_EVENTS = ["pointerdown", "keydown", "touchstart", "scroll", "wheel"] as const;

/**
 * Only ever rendered when the "christmasCampaign" feature is on for this
 * tenant (see src/app/r/[slug]/layout.tsx) or on the marketing homepage
 * while CHRISTMAS_THEME_ENABLED is set.
 *
 * Performance (2026-12-02): the R3F scene (three + @react-three/fiber, ~530 KB
 * of JS plus a continuous 60fps WebGL loop) used to mount straight away and
 * was the main cause of a 5–12s Total Blocking Time on PageSpeed. Now:
 * - phones / touch-first / low-core devices never load it — they get the
 *   plain CSS fallback (a WebGL loop there makes menu scrolling janky);
 * - everyone else loads it only after their first real interaction, and
 *   then only once the browser is idle, so it never competes with the
 *   initial render or hydration.
 * Reduced-motion and no-WebGL2 viewers still get the static fallback.
 */
export function SantaLoader({ contentWidthPx }: { contentWidthPx?: number }) {
  const [mode, setMode] = useState<Mode>("pending");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [sideTrees, setSideTrees] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lightDevice =
      window.matchMedia("(pointer: coarse)").matches ||
      window.innerWidth < 768 ||
      (navigator.hardwareConcurrency ?? 8) <= 4;
    // One-time capability probe on mount (matchMedia isn't available during
    // SSR) — same exception class as CartProvider's localStorage hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReducedMotion(reduced);
    // Fallback trees need ~190px of empty margin each side of the content column.
    setSideTrees(window.innerWidth - (contentWidthPx ?? 576) >= 380);

    if (reduced || lightDevice) {
      setMode("fallback");
      return;
    }

    let cancelled = false;
    let idleHandle: number | undefined;
    const decide = () => {
      if (cancelled) return;
      let hasWebGL = false;
      try {
        hasWebGL = Boolean(document.createElement("canvas").getContext("webgl2"));
      } catch {
        hasWebGL = false;
      }
      setMode(hasWebGL ? "3d" : "fallback");
    };
    const onInteract = () => {
      removeListeners();
      if (typeof window.requestIdleCallback === "function") {
        idleHandle = window.requestIdleCallback(decide, { timeout: 2000 });
      } else {
        idleHandle = window.setTimeout(decide, 300);
      }
    };
    const removeListeners = () => {
      for (const ev of INTERACTION_EVENTS) window.removeEventListener(ev, onInteract);
    };
    for (const ev of INTERACTION_EVENTS) window.addEventListener(ev, onInteract, { once: true, passive: true });

    return () => {
      cancelled = true;
      removeListeners();
      if (idleHandle !== undefined) {
        if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idleHandle);
        window.clearTimeout(idleHandle);
      }
    };
  }, [contentWidthPx]);

  if (mode === "pending") return null;
  return mode === "3d" ? (
    <SantaScene contentWidthPx={contentWidthPx} />
  ) : (
    <StaticSantaFallback reducedMotion={reducedMotion} sideTrees={sideTrees} />
  );
}
