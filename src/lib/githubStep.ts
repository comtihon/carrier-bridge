/** Which fields a `github` step has, by operation; mirrors the backend's step. */
import type { GITHUB_OPERATIONS } from "./passthroughStep";

export interface GithubStepFieldSet {
  /** It writes: an additional App may do it instead of the main one. */
  app?: boolean;
  fallbackApp?: boolean;
  text?: boolean;
  labels?: boolean;
  /** It may wait; the backend's defaults, in seconds. */
  wait?: { label: string; seconds: number; poll: number };
  mergeMethod?: boolean;
  /** `wait_for_checks` and `expected_head_sha`. */
  readiness?: boolean;
  /** `change`, `paths` and `allow`. */
  change?: boolean;
  checked?: boolean;
}

const FIELDS: Record<(typeof GITHUB_OPERATIONS)[number], GithubStepFieldSet> = {
  get_issue: {},
  comment: { app: true, text: true },
  add_labels: { app: true, labels: true },
  remove_labels: { app: true, labels: true },
  check_pr_open: {},
  merge: { app: true, wait: { label: "Wait for checks (s)", seconds: 1800, poll: 30 }, mergeMethod: true },
  sync_branch: { app: true, fallbackApp: true, wait: { label: "Wait for GitHub (s)", seconds: 600, poll: 10 } },
  check_mergeable: { wait: { label: "Wait for an answer (s)", seconds: 300, poll: 15 }, readiness: true },
  check_change: { change: true },
  commit_change: { app: true, change: true, checked: true },
};

/** The fields of an operation; none beyond the common ones for one this UI does not know. */
export function githubStepFields(operation: string): GithubStepFieldSet {
  return (FIELDS as Record<string, GithubStepFieldSet | undefined>)[operation] ?? {};
}

/** Kinds of edits `check_change` and `commit_change` may let through. */
export const CHANGE_KINDS = [
  { id: "action_versions", label: "Action versions", hint: "the version after @ in uses:", byDefault: true },
  { id: "tool_versions", label: "Tool versions", hint: "e.g. node-version: 22 to 24", byDefault: true },
  { id: "image_versions", label: "Image versions", hint: "the tag of a container image", byDefault: true },
  { id: "scripts", label: "Scripts", hint: "the commands of run: steps", byDefault: false },
] as const;

const DEFAULT_ALLOW: string[] = CHANGE_KINDS.filter((kind) => kind.byDefault).map((kind) => kind.id);

/** What a step's `allow` lets through; absent = the backend's defaults. */
export function allowedKinds(allow: unknown): string[] {
  if (allow === undefined || allow === null) return DEFAULT_ALLOW;
  if (typeof allow === "string") return allow.split(",").map((kind) => kind.trim()).filter(Boolean);
  return Array.isArray(allow) ? allow.map(String) : [];
}

/** `allow` with one kind switched: undefined when it says no more than the defaults. */
export function toggleKind(allow: unknown, kind: string, on: boolean): string[] | undefined {
  const others = allowedKinds(allow).filter((k) => k !== kind);
  const next = on ? [...others, kind] : others;
  const isDefault = next.length === DEFAULT_ALLOW.length && DEFAULT_ALLOW.every((k) => next.includes(k));
  return isDefault ? undefined : next;
}
