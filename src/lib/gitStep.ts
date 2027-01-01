/** The `git` step: reads a pull request once, for the prompts of later agents; mirrors the backend's step. */
import { isPlainRecord } from "./loadedDefinition";

/** Operations of the `git` step; the field also takes any other value. */
export const GIT_OPERATIONS = ["read_change"] as const;

/** Least and most characters of each text. */
const MAX_CHARS = [5_000, 500_000] as const;

/** One list of `skip_diffs`. */
export function skipList(step: Record<string, unknown>, list: "add" | "remove"): string[] {
  const globs = isPlainRecord(step.skip_diffs) ? step.skip_diffs[list] : undefined;
  return Array.isArray(globs) ? globs.map(String) : [];
}

/** `skip_diffs` with one list replaced; undefined when nothing is left in it. */
export function withSkipList(step: Record<string, unknown>, list: "add" | "remove", globs: string[]): Record<string, unknown> | undefined {
  const next = { ...(isPlainRecord(step.skip_diffs) ? step.skip_diffs : {}) };
  if (globs.length) next[list] = globs;
  else delete next[list];
  return Object.keys(next).length ? next : undefined;
}

/** Problems that would make the backend refuse the step, or fail it when it runs. */
export function gitStepProblems(step: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const chars = step.max_chars;
  const size = typeof chars === "string" && !chars.trim() ? NaN : Number(chars ?? NaN);
  if (!Number.isNaN(size) && (!Number.isInteger(size) || size < MAX_CHARS[0] || size > MAX_CHARS[1])) {
    problems.push(`Characters must be a whole number from ${MAX_CHARS[0]} to ${MAX_CHARS[1]}.`);
  }
  if ([...skipList(step, "add"), ...skipList(step, "remove")].some((glob) => /[{}]/.test(glob))) {
    problems.push("File patterns are fixed: they take no { }.");
  }
  if (/[{}]/.test(String(step.app ?? ""))) problems.push("The App is a fixed name: it takes no { }.");
  return problems;
}

/** What a `git` step stores that later steps read, as paths below its output key. */
export const GIT_OUTPUTS = [
  { path: "result.text", label: "the whole change, for a prompt" },
  { path: "result.since.text", label: "only what is new since carrier's last review; empty when that is not certain" },
  { path: "result.status", label: "read, or outdated when it is not the expected commit or base branch" },
  { path: "result.head_sha", label: "the commit that was read" },
  { path: "result.base_branch", label: "the branch it is to be merged into" },
  { path: "result.files", label: "the changed files" },
  { path: "result.complete", label: "false when a diff is missing because of its size" },
  { path: "result.only_locks_or_versions", label: "true when only lock files changed" },
] as const;

/** The state paths of a `git` step's result, itself included. */
export function gitStatePaths(key: string): string[] {
  return [key, ...GIT_OUTPUTS.map(({ path }) => `${key}.${path}`)];
}
