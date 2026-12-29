/**
 * The rules of the left dock, without React: which panels are open (one
 * unpinned at most) and how wide each may be.
 */

/** `open` runs from the panel opened first to the one opened (or used) last. */
export interface DockState<P extends string = string> {
  open: P[];
  pinned: P[];
}

/** Opening a panel replaces the unpinned one; pinned panels stay. */
export function openPanelIn<P extends string>(state: DockState<P>, id: P): DockState<P> {
  if (state.open.includes(id)) return activatePanelIn(state, id);
  return { ...state, open: [...state.open.filter((p) => state.pinned.includes(p)), id] };
}

/** Closing a panel also unpins it: opened again, it is an ordinary one. */
export function closePanelIn<P extends string>(state: DockState<P>, id: P): DockState<P> {
  return { open: state.open.filter((p) => p !== id), pinned: state.pinned.filter((p) => p !== id) };
}

/** Make an open panel the one whose main screen is shown. */
export function activatePanelIn<P extends string>(state: DockState<P>, id: P): DockState<P> {
  if (!state.open.includes(id) || activePanel(state) === id) return state;
  return { ...state, open: [...state.open.filter((p) => p !== id), id] };
}

/**
 * Pin or unpin an open panel. Only one unpinned panel may be open, so
 * unpinning while another one is closes the panel just unpinned: it only
 * stayed next to the other because it was pinned.
 */
export function togglePinIn<P extends string>(state: DockState<P>, id: P): DockState<P> {
  if (!state.open.includes(id)) return state;
  if (!state.pinned.includes(id)) return { ...state, pinned: [...state.pinned, id] };
  const otherUnpinned = state.open.some((p) => p !== id && !state.pinned.includes(p));
  if (otherUnpinned) return closePanelIn(state, id);
  return { ...state, pinned: state.pinned.filter((p) => p !== id) };
}

/** The panel used last: its main screen fills the main area when nothing is open there. */
export function activePanel<P extends string>(state: DockState<P>): P | null {
  return state.open[state.open.length - 1] ?? null;
}

/**
 * The panel that takes the main area's space as well: a wide one, used last,
 * while nothing is open in the main area. An item opened next to it gives it
 * its ordinary width back.
 */
export function fillingPanel<P extends string>(active: P | null, mainEmpty: boolean, wide: ReadonlySet<P>): P | null {
  return mainEmpty && active !== null && wide.has(active) ? active : null;
}

// ─── Widths ───────────────────────────────────────────────────────────────────

export const DEFAULT_PANEL_WIDTH = 256;
export const MIN_PANEL_WIDTH = 200;
/** What the main area keeps, however wide the panels are dragged: enough for the workflow editor's header. */
export const MIN_MAIN_WIDTH = 560;
export const RAIL_WIDTH = 44;

export type PanelWidths = Record<string, number>;

const sum = (widths: PanelWidths) => Object.values(widths).reduce((a, b) => a + b, 0);

/** Pixels the open panels may share on a screen this wide. */
export function availableWidth(screenWidth: number): number {
  return Math.max(0, screenWidth - RAIL_WIDTH - MIN_MAIN_WIDTH);
}

/** Shrink the panels, each by its share, until they fit; none below the minimum. */
export function fitPanels(widths: PanelWidths, available: number): PanelWidths {
  const excess = sum(widths) - available;
  if (excess <= 0) return widths;
  const slack = sum(widths) - Object.keys(widths).length * MIN_PANEL_WIDTH;
  const share = slack > 0 ? Math.min(1, excess / slack) : 1;
  return Object.fromEntries(Object.entries(widths).map(([id, w]) => [
    id, Math.max(MIN_PANEL_WIDTH, Math.floor(w - (w - MIN_PANEL_WIDTH) * share)),
  ]));
}

/** The widest a panel can get: every other one at its minimum. */
export function maxPanelWidth(panelCount: number, available: number): number {
  return Math.max(MIN_PANEL_WIDTH, available - (panelCount - 1) * MIN_PANEL_WIDTH);
}

/**
 * Set one panel's width. It takes the space from the main area first; once
 * the screen is full, the other panels shrink.
 */
export function resizePanel(widths: PanelWidths, id: string, wanted: number, available: number): PanelWidths {
  const { [id]: _old, ...others } = widths;
  const max = maxPanelWidth(Object.keys(widths).length, available);
  const width = Math.round(Math.min(max, Math.max(MIN_PANEL_WIDTH, wanted)));
  return { ...widths, ...fitPanels(others, available - width), [id]: width };
}
