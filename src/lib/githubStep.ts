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
  waitForChecks?: boolean;
  /** `expected_head_sha` and `expected_base_branch`: what the step is about. */
  expectedHead?: "optional" | "required";
  expectedBase?: "optional" | "required";
  /** `verdict` and `approve_when_ready`. */
  review?: boolean;
  /** `all`. */
  allReviews?: boolean;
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
  check_mergeable: { wait: { label: "Wait for an answer (s)", seconds: 300, poll: 15 }, waitForChecks: true, expectedHead: "optional", expectedBase: "optional" },
  check_change: { change: true },
  commit_change: { app: true, change: true, checked: true },
  submit_review: { text: true, review: true, expectedHead: "required", expectedBase: "required" },
  dismiss_reviews: { allReviews: true, expectedBase: "optional" },
};

/** The fields of an operation; none beyond the common ones for one this UI does not know. */
export function githubStepFields(operation: string): GithubStepFieldSet {
  return (FIELDS as Record<string, GithubStepFieldSet | undefined>)[operation] ?? {};
}

/** The step fields behind each entry of a field set. */
const KEYS: Record<keyof GithubStepFieldSet, string[]> = {
  app: ["app"],
  fallbackApp: ["fallback_app"],
  text: ["text"],
  labels: ["labels"],
  wait: ["wait_seconds", "poll_seconds"],
  mergeMethod: ["merge_method"],
  waitForChecks: ["wait_for_checks"],
  expectedHead: ["expected_head_sha"],
  expectedBase: ["expected_base_branch"],
  review: ["verdict", "approve_when_ready"],
  allReviews: ["all"],
  change: ["change", "paths", "allow"],
  checked: ["checked"],
};

/**
 * The step with another operation. Fields only the old one takes go, as the
 * backend refuses them; fields and operations this UI does not know are kept.
 */
export function withOperation(step: Record<string, unknown>, operation: string): Record<string, unknown> {
  const next: Record<string, unknown> = { ...step, operation };
  if (!(operation in FIELDS)) return next;
  const fields = githubStepFields(operation);
  for (const [field, keys] of Object.entries(KEYS)) {
    if (!fields[field as keyof GithubStepFieldSet]) for (const key of keys) delete next[key];
  }
  return next;
}

const items = (v: unknown): string[] =>
  (Array.isArray(v) ? v.map(String) : typeof v === "string" ? v.split(",") : []).map((s) => s.trim()).filter(Boolean);

const missing = (v: unknown): boolean => v === undefined || v === null || (typeof v === "string" && !v.trim());

/** Problems that would make the backend refuse the step, or fail it when it runs. */
export function githubStepProblems(step: Record<string, unknown>): string[] {
  const fields = githubStepFields(String(step.operation ?? "get_issue"));
  const problems: string[] = [];
  if (fields.text && missing(step.text)) problems.push("Text is required.");
  if (fields.labels && !items(step.labels).length) problems.push("At least one label is required.");
  if (fields.review) {
    if (missing(step.verdict)) problems.push("Verdict is required.");
    if (step.approve_when_ready !== undefined && step.approve_when_ready !== null && step.verdict !== "comment") {
      problems.push("Approve when ready is only for the verdict comment.");
    }
  }
  if (fields.expectedHead === "required" && missing(step.expected_head_sha)) problems.push("Expected head commit is required.");
  if (fields.expectedBase === "required" && missing(step.expected_base_branch)) problems.push("Expected base branch is required.");
  if (fields.change) {
    if (missing(step.change)) problems.push("Proposed change is required.");
    if (fields.checked && missing(step.checked)) problems.push("Check result is required.");
    const paths = items(step.paths);
    if (!paths.length) problems.push("At least one path is required.");
    if (paths.some((path) => /[{}]/.test(path))) problems.push("Paths are fixed: they take no { }.");
    if (!allowedKinds(step.allow).length) problems.push("Allow at least one kind of edit.");
  }
  return problems;
}

/** What `submit_review` may say. */
export const REVIEW_VERDICTS = ["approve", "comment", "request_changes"] as const;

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
