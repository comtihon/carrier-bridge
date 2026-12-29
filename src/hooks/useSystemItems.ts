"use client";

import { useCallback, useSyncExternalStore } from "react";
import { isSuperAdmin } from "@/lib/api";
import { useCurrentUser } from "@/components/Visibility";

/** The panels with a toggle of their own; their statistics screens follow it. */
export type SystemItemsPanel = "workflows" | "runs" | "agents";

export const systemItemsKey = (panel: SystemItemsPanel) => `carrier-bridge.system-items.${panel}`;

/** Told to this window; the browser's own `storage` event only reaches the others. */
const CHANGED = "carrier-bridge:system-items";
/** Choices that could not be stored (private mode): they last until a reload. */
const unstored = new Map<string, boolean>();

function read(key: string): boolean {
  const kept = unstored.get(key);
  if (kept !== undefined) return kept;
  try {
    return window.localStorage.getItem(key) !== "0";
  } catch {
    return true;
  }
}

function subscribe(changed: () => void) {
  window.addEventListener("storage", changed);
  window.addEventListener(CHANGED, changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(CHANGED, changed);
  };
}

/** Whether a panel shows system items, and the setter. Shown unless the user hid them. */
export function useSystemItems(panel: SystemItemsPanel): [boolean, (shown: boolean) => void] {
  const key = systemItemsKey(panel);
  const shown = useSyncExternalStore(subscribe, () => read(key), () => true);
  const setShown = useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(key, next ? "1" : "0");
      unstored.delete(key);
    } catch {
      unstored.set(key, next);
    }
    window.dispatchEvent(new Event(CHANGED));
  }, [key]);
  return [shown, setShown];
}

export interface SystemFilter {
  /** Super admins of a backend that can filter; nobody else gets system items to hide. */
  available: boolean;
  shown: boolean;
  setShown: (shown: boolean) => void;
  /** What to ask the backend for. */
  includeSystem: boolean;
}

export function useSystemFilter(panel: SystemItemsPanel): SystemFilter {
  const me = useCurrentUser();
  const [shown, setShown] = useSystemItems(panel);
  // `approvals` came with the same backend version as the filter.
  const available = me?.approvals !== undefined && (isSuperAdmin(me) || !me.auth_enabled);
  return { available, shown, setShown, includeSystem: !available || shown };
}
