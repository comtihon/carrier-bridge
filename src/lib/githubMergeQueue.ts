/** The merge queue of the GitHub policy as the form shows it: a mode, and the rest as YAML. */
import { dump, load } from "js-yaml";
import type { GitHubMergeQueue } from "./types";

export interface QueueDraft {
  mode: string;
  /** Everything but the mode. */
  yaml: string;
}

export const QUEUE_MODES: Record<string, string> = {
  off: "off",
  dry_run: "dry run: only report what would be merged",
};

export function queueDraft(queue: GitHubMergeQueue | undefined): QueueDraft {
  const { mode = "off", ...rest } = queue ?? {};
  const isSet = Object.values(rest).some((value) => !Array.isArray(value) || value.length > 0);
  return { mode: String(mode), yaml: isSet ? dump(rest, { lineWidth: -1 }).trimEnd() : "" };
}

function parsed(yaml: string): Record<string, unknown> | null {
  try {
    const value: unknown = yaml.trim() ? load(yaml) : {};
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** What to store; undefined when nothing was set before and nothing is now. */
export function queueOf(draft: QueueDraft, stored: GitHubMergeQueue | undefined): GitHubMergeQueue | undefined {
  const before = queueDraft(stored);
  if (before.mode === draft.mode && before.yaml === draft.yaml) return stored;
  return { repositories: [], ...parsed(draft.yaml), mode: draft.mode } as GitHubMergeQueue;
}

/** What the backend would refuse, or would take for something else. */
export function queueProblem(draft: QueueDraft): string | null {
  const rest = parsed(draft.yaml);
  if (!rest) return "Merge queue: this is not a YAML mapping such as `repositories: […]`.";
  if ("mode" in rest) return "Merge queue: set the mode above, not in the text.";
  const listed = rest.repositories ?? [];
  if (!Array.isArray(listed)) return "Merge queue: `repositories` has to be a list.";
  for (const entry of listed as Partial<GitHubMergeQueue["repositories"][number]>[]) {
    if (typeof entry?.repository !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(entry.repository)) {
      return `Merge queue: "${entry?.repository ?? "?"}" is not owner/name; patterns are not allowed.`;
    }
    if (!Array.isArray(entry.required_checks) || entry.required_checks.length === 0) {
      return `Merge queue: ${entry.repository} needs required_checks.`;
    }
  }
  return draft.mode !== "off" && listed.length === 0 ? "Merge queue: name the repositories, or switch it off." : null;
}
