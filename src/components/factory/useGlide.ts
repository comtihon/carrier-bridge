"use client";

import { useCallback, useLayoutEffect, useRef } from "react";
import type { PlacedChip } from "@/lib/factory/factoryLayout";

const GLIDE_MS = 1_100;

const wantsStill = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Lets runs glide from where they were to where they are now. A mark that is new
 * (the second branch of a run, or one that was under "+N") comes from the place
 * its run was at. Returns the ref for each mark.
 */
export function useGlide(chips: readonly PlacedChip[]): (key: string) => (element: HTMLElement | null) => void {
  const elements = useRef(new Map<string, HTMLElement>());
  const before = useRef(new Map<string, { x: number; y: number }>());

  useLayoutEffect(() => {
    const past = before.current;
    before.current = new Map(chips.flatMap(({ key, runId, x, y }) => [[`run ${runId}`, { x, y }], [key, { x, y }]] as const));
    if (wantsStill()) return;
    for (const { key, runId, x, y } of chips) {
      const from = past.get(key) ?? past.get(`run ${runId}`);
      if (!from || (from.x === x && from.y === y)) continue;
      // Missing in browsers without the Web Animations API: the run is simply there.
      elements.current.get(key)?.animate?.(
        [{ transform: `translate(${from.x - x}px, ${from.y - y}px)` }, { transform: "none" }],
        { duration: GLIDE_MS, easing: "cubic-bezier(0.45, 0, 0.2, 1)" },
      );
    }
  }, [chips]);

  return useCallback((key) => (element) => {
    if (element) elements.current.set(key, element);
    else elements.current.delete(key);
  }, []);
}
