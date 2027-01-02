"use client";

import { useSyncExternalStore } from "react";

/** As wide as Tailwind's `max-md`. */
const QUERY = "(max-width: 767px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(QUERY);
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** Whether there is room for one thing only, as on a phone. */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(QUERY).matches ?? false, () => false);
}
