/** Where a workflow draft's steps go on the canvas, and what is said about them there. */
import type { DraftChange, DraftChangeKind } from "carrier-chat/client";

/** One edit of a workflow draft, as the chat made it. */
export interface DraftEdit {
  revision: number;
  message: string;
  changes: DraftChange[];
}

export interface Point { x: number; y: number }

const COLUMN = 230;
const ROW = 120;
/** Closer than this, two steps would cover each other. */
const MIN_X = 190;
const MIN_Y = 90;

/**
 * The stored position of each step; one without (the assistant adds steps
 * without placing them) goes right of the step before it, or below what is there.
 */
export function draftPositions(
  ids: string[],
  edges: Array<{ source: string; target: string }>,
  layout: Record<string, Point> = {},
): Record<string, Point> {
  const placed: Record<string, Point> = {};
  for (const id of ids) if (layout[id]) placed[id] = layout[id];
  for (const id of ids) {
    if (placed[id]) continue;
    const before = edges.find((e) => e.target === id && placed[e.source])?.source;
    const at = before ? { x: placed[before].x + COLUMN, y: placed[before].y } : { x: 20, y: 60 };
    while (Object.values(placed).some((p) => Math.abs(p.x - at.x) < MIN_X && Math.abs(p.y - at.y) < MIN_Y)) at.y += ROW;
    placed[id] = at;
  }
  return placed;
}

/** What the edits did to each step, the first of several counting for a new one. */
export function changedSteps(edits: DraftEdit[]): Map<string, DraftChangeKind> {
  const kinds = new Map<string, DraftChangeKind>();
  for (const edit of edits) {
    for (const change of edit.changes) {
      if (change.in !== "steps") continue;
      const before = kinds.get(change.step_id);
      kinds.set(change.step_id, before === "added" && change.change === "changed" ? "added" : change.change);
    }
  }
  return kinds;
}

const SHOWN_NOTES = 3;

/** The latest messages: next to a step they changed, or, when none is on the canvas, in its corner. */
export function canvasNotes(edits: DraftEdit[], onCanvas: ReadonlySet<string>) {
  const steps: Array<{ stepId: string; text: string; revision: number }> = [];
  let corner: string | null = null;
  for (const edit of edits.slice(-SHOWN_NOTES).reverse()) {
    const touched = edit.changes.flatMap((c) => (c.in === "steps" && c.change !== "removed" && onCanvas.has(c.step_id) ? [c.step_id] : []));
    const free = touched.find((id) => !steps.some((note) => note.stepId === id));
    if (free) steps.push({ stepId: free, text: edit.message, revision: edit.revision });
    else if (touched.length === 0) corner ??= edit.message;
  }
  return { steps, corner };
}
