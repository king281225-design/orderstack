"use client";

import { useEffect, useState, type ReactNode } from "react";
import { onFirstInteraction } from "@/lib/first-interaction";

/**
 * Renders its children only after the visitor's first real interaction
 * (see src/lib/first-interaction.ts). Used for purely decorative,
 * continuously animating seasonal layers (snowfall) so they don't compete
 * with the first paint and hydration.
 */
export function AfterInteraction({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => onFirstInteraction(() => setReady(true)), []);
  return ready ? <>{children}</> : null;
}
