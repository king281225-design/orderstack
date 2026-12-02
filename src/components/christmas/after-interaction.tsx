"use client";

import { useEffect, useState, type ReactNode } from "react";

const EVENTS = ["pointerdown", "keydown", "touchstart", "scroll", "wheel"] as const;

/**
 * Renders its children only after the visitor's first real interaction
 * (scroll, tap, click, key press). Used for purely decorative, continuously
 * animating seasonal layers (snowfall) so they don't compete with the first
 * paint and hydration — a full-screen animation that starts immediately kept
 * the page from ever "settling", which is what PageSpeed's Speed Index and
 * Total Blocking Time measure. Real visitors still see it the moment they
 * start using the page.
 */
export function AfterInteraction({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const on = () => {
      for (const ev of EVENTS) window.removeEventListener(ev, on);
      setReady(true);
    };
    for (const ev of EVENTS) window.addEventListener(ev, on, { once: true, passive: true });
    return () => {
      for (const ev of EVENTS) window.removeEventListener(ev, on);
    };
  }, []);

  return ready ? <>{children}</> : null;
}
