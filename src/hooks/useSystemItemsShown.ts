"use client";

import { useSyncExternalStore } from "react";
import type { PanelId } from "@/components/panels/dock";

/** Sent by the toggle: the browser's own `storage` event reaches only other tabs. */
const CHANGED = "carrier-bridge:system-items";

function subscribe(changed: () => void) {
  window.addEventListener("storage", changed);
  window.addEventListener(CHANGED, changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(CHANGED, changed);
  };
}

function read(panel: PanelId): boolean {
  try {
    return window.localStorage.getItem(`carrier-bridge.system-items.${panel}`) !== "0";
  } catch {
    return true;
  }
}

/** Whether a panel shows carrier's own items; its main screen follows the panel's toggle. */
export function useSystemItemsShown(panel: PanelId): boolean {
  return useSyncExternalStore(subscribe, () => read(panel), () => true);
}
