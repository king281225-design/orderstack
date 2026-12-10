"use client";

import { useEffect } from "react";
import { onFirstInteraction } from "@/lib/first-interaction";

/**
 * Adds `fx-on` to <html> on the visitor's first interaction. globals.css
 * keeps every looping decorative animation (marquee, twinkling stars,
 * floating logo/cutlery, drifting Santa…) paused until then, so the first
 * screen is still while the page loads. Renders nothing.
 */
export function FxActivator() {
  useEffect(() => onFirstInteraction(() => document.documentElement.classList.add("fx-on")), []);
  return null;
}
