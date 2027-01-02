"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { ApprovalCaseSummary } from "@/lib/types";
import type { PanelId } from "../panels/dock";

/** Something the main area can open. */
export type ItemRef =
  | { kind: "run" | "workflow" | "agent" | "datasource" | "event" | "script" | "runtime"; id: string }
  /** The caller's unpublished draft of the workflow `id`. */
  | { kind: "draft"; id: string }
  /** The runs of the workflow `id` on its graph (`#workflow-runs=<id>`). */
  | { kind: "workflow-runs"; id: string }
  /** A chat (`#session=<id>`). */
  | { kind: "session"; id: string }
  /** One from before the chat had sessions: a thread, only to read. */
  | { kind: "earlier-chat"; id: string }
  | { kind: "approval"; item: ApprovalCaseSummary };

/** What a "New" button can start. */
export type NewKind = "chat" | "run" | "workflow" | "auto-workflow" | "agent" | "datasource" | "event" | "script";

export interface ShellNav {
  /** Open an item from a main screen or another item, with a way back to it. */
  openItem: (item: ItemRef) => void;
  /** The same as the panel's own New button. */
  newItem: (kind: NewKind) => void;
  openPanel: (id: PanelId) => void;
  /** Return to the view the open item was opened from; nothing without one. */
  back: () => void;
  /** Name of that view, e.g. "Events"; null when there is none. */
  backLabel: string | null;
  /** Where `useScreenState` keeps its values; one per Dashboard. */
  screenState: Map<string, unknown>;
}

const noop = () => {};

export const ShellNavContext = createContext<ShellNav>({
  openItem: noop, newItem: noop, openPanel: noop, back: noop, backLabel: null, screenState: new Map(),
});

/** How a main screen (or anything in the main area) opens things. */
export function useShellNav(): ShellNav {
  return useContext(ShellNavContext);
}

/**
 * `useState` for a main screen that keeps its value while the screen is not
 * shown, so Back returns to the same view (period, zoom, scroll, selection).
 * Prefix the key with the panel id. Kept until the page is reloaded.
 */
export function useScreenState<T>(key: string, initial: T): [T, (value: T) => void] {
  const { screenState } = useShellNav();
  const [value, setValue] = useState<T>(() => (screenState.has(key) ? screenState.get(key) as T : initial));
  const set = useCallback((next: T) => {
    screenState.set(key, next);
    setValue(next);
  }, [screenState, key]);
  return [value, set];
}

/** The strip above an item that was opened from another view. */
export function BackBar() {
  const { back, backLabel } = useShellNav();
  if (!backLabel) return null;
  return (
    <div className="shrink-0 px-4 py-1.5 border-b border-slate-800 bg-slate-900/60">
      <button type="button" onClick={back}
        className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors">
        <ArrowLeft className="w-3.5 h-3.5" />Back to {backLabel}
      </button>
    </div>
  );
}
