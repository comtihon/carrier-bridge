import type { SessionState, ToolStatus } from "../client";
import type { ShownStatus } from "./plan";

/** Never colour alone: every status has a sign and a word. */
export interface Look {
  icon: string;
  word: string;
}

export const ITEM: Record<ShownStatus, Look> = {
  pending: { icon: "○", word: "Not started" },
  in_progress: { icon: "◐", word: "In progress" },
  done: { icon: "✓", word: "Done" },
  cancelled: { icon: "✕", word: "Cancelled" },
  failed: { icon: "✕", word: "Failed" },
  needs_human: { icon: "!", word: "Needs you" },
};

/** `status`: the item status with the same colour. */
export const SESSION: Record<SessionState, Look & { status: ShownStatus }> = {
  idle: { icon: "○", word: "Idle", status: "pending" },
  working: { icon: "◐", word: "Working", status: "in_progress" },
  needs_you: { icon: "!", word: "Needs you", status: "needs_human" },
  out_of_quota: { icon: "✕", word: "Out of quota", status: "failed" },
  failed: { icon: "✕", word: "Failed", status: "failed" },
  closed: { icon: "✓", word: "Closed", status: "pending" },
};

export const TOOL: Record<ToolStatus, Look & { status: ShownStatus }> = {
  pending: { icon: "○", word: "Waiting", status: "pending" },
  in_progress: { icon: "◐", word: "Running", status: "in_progress" },
  completed: { icon: "✓", word: "Done", status: "done" },
  failed: { icon: "✕", word: "Failed", status: "failed" },
};
