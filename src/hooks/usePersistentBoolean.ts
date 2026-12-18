"use client";

import { useCallback, useEffect, useState } from "react";

/** Read a boolean preference from localStorage; `fallback` when unset or unreadable. */
export function readBooleanPref(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw === "true";
  } catch {
    return fallback;
  }
}

export function writeBooleanPref(key: string, value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value ? "true" : "false");
  } catch {
    // Storage full or blocked (private mode): the choice lasts this page only.
  }
}

/**
 * A yes/no UI preference kept in localStorage, so it survives a browser
 * restart. Starts at `fallback` and reads the stored value after mount, so
 * the static build and the first client render agree.
 */
export function usePersistentBoolean(key: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(fallback);
  useEffect(() => { setValue(readBooleanPref(key, fallback)); }, [key, fallback]);
  const set = useCallback((next: boolean) => {
    setValue(next);
    writeBooleanPref(key, next);
  }, [key]);
  return [value, set];
}
