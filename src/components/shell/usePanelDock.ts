"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PANEL_ORDER, type DockLayout, type PanelId } from "../panels/dock";
import {
  DEFAULT_PANEL_WIDTH, MIN_PANEL_WIDTH, availableWidth, fitPanels, maxPanelWidth, resizePanel,
  type DockState, type PanelWidths,
} from "./panelLayout";

/** localStorage keys: panel widths in px by panel id, and the pinned panels. */
export const PANEL_WIDTHS_KEY = "carrier-bridge.panels.widths";
export const PINNED_PANELS_KEY = "carrier-bridge.panels.pinned";

function readJson(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked (private mode): the choice lasts this page only.
  }
}

export function readPanelWidths(): PanelWidths {
  const raw = readJson(PANEL_WIDTHS_KEY);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(
    (entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] >= MIN_PANEL_WIDTH,
  ));
}

export function readPinnedPanels(): PanelId[] {
  const raw = readJson(PINNED_PANELS_KEY);
  return Array.isArray(raw) ? PANEL_ORDER.filter((id) => raw.includes(id)) : [];
}

/**
 * Which panels are open and pinned. Pinned ones come back after a reload;
 * without any, the page starts with no panel and shows the overview.
 * What may be opened or closed when is decided by the caller, which knows
 * about unsaved edits; the rules are in `panelLayout.ts`.
 */
export function useDockState() {
  const [dock, setDockState] = useState<DockState<PanelId>>({ open: [], pinned: [] });
  // Read after mount, so the static build and the first client render agree.
  useEffect(() => {
    const pinned = readPinnedPanels();
    if (pinned.length === 0) return;
    setDockState((d) => ({ open: [...pinned.filter((p) => !d.open.includes(p)), ...d.open], pinned }));
  }, []);
  const setDock = useCallback((change: (dock: DockState<PanelId>) => DockState<PanelId>) => {
    setDockState((prev) => {
      const next = change(prev);
      if (next.pinned !== prev.pinned) writeJson(PINNED_PANELS_KEY, next.pinned);
      return next;
    });
  }, []);
  return [dock, setDock] as const;
}

type Sizing = Pick<DockLayout, "widthOf" | "maxWidth" | "startResize" | "resizeBy" | "endResize" | "resetWidth">;

/** The widths of the open panels: dragged, kept in localStorage, and always fitted to the screen. */
export function usePanelWidths(open: PanelId[]): Sizing {
  const [stored, setStored] = useState<PanelWidths>({});
  const [screen, setScreen] = useState(1920);
  useEffect(() => {
    setStored(readPanelWidths());
    const measure = () => setScreen(window.innerWidth);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const available = availableWidth(screen);
  const fitted = useMemo(
    () => fitPanels(Object.fromEntries(open.map((id) => [id, stored[id] ?? DEFAULT_PANEL_WIDTH])), available),
    [open, stored, available],
  );
  // The widths a drag started from: every move is computed from them, so
  // dragging back gives the other panels their space back.
  const start = useRef<PanelWidths | null>(null);
  const moved = useRef<PanelWidths | null>(null);

  return useMemo(() => ({
    widthOf: (id) => fitted[id] ?? DEFAULT_PANEL_WIDTH,
    maxWidth: maxPanelWidth(open.length, available),
    startResize: () => { start.current = fitted; moved.current = null; },
    resizeBy: (id, delta) => {
      const from = start.current ?? fitted;
      const next = resizePanel(from, id, (from[id] ?? DEFAULT_PANEL_WIDTH) + delta, available);
      moved.current = next;
      setStored((prev) => ({ ...prev, ...next }));
    },
    endResize: () => {
      if (moved.current) writeJson(PANEL_WIDTHS_KEY, { ...readPanelWidths(), ...moved.current });
      start.current = null;
      moved.current = null;
    },
    resetWidth: (id) => {
      const { [id]: _reset, ...rest } = readPanelWidths();
      writeJson(PANEL_WIDTHS_KEY, rest);
      setStored(({ [id]: _old, ...others }) => others);
    },
  }), [fitted, available, open.length]);
}
