/** Pure helpers of the "Additional GitHub Apps" section. */
import { parseList } from "./githubIntegration";
import type { GitHubApp, GitHubAppLimit, GitHubAppLimits, GitHubPermissionLevel } from "./types";

/** GitHub's own limit for the name of an App. */
export const APP_NAME_MAX = 34;

const NAME = /^[a-z]([a-z0-9-]{0,30}[a-z0-9])?$/;

/** What the backend would refuse as the name of a new App; null when fine. */
export function appNameProblem(name: string, taken: string[]): string | null {
  if (!NAME.test(name)) return "Use lower case letters, digits and dashes, starting with a letter and not ending with a dash; at most 32 characters.";
  if (name === "main") return "“main” is the App configured above.";
  if (taken.includes(name)) return `There is already an App “${name}”.`;
  return null;
}

/** The name on GitHub when none is given: `<main App>-<name>`, as names are unique across GitHub. */
export function defaultGitHubAppName(mainSlug: string, name: string): string {
  return `${mainSlug || "carrier"}-${name}`.slice(-APP_NAME_MAX).replace(/^-+/, "");
}

export type PermissionChoice = Record<string, GitHubPermissionLevel>;

/** Permissions a new App may ask for, with the levels GitHub knows for them. */
export const APP_PERMISSIONS: Record<string, { label: string; levels: GitHubPermissionLevel[] }> = {
  contents: { label: "Contents", levels: ["read", "write"] },
  workflows: { label: "Workflows", levels: ["write"] },
  pull_requests: { label: "Pull requests", levels: ["read", "write"] },
  issues: { label: "Issues", levels: ["read", "write"] },
  checks: { label: "Checks", levels: ["read", "write"] },
  actions: { label: "Actions", levels: ["read", "write"] },
  statuses: { label: "Commit statuses", levels: ["read", "write"] },
};

/** Enough to commit a change of `.github/workflows`. */
export const WORKFLOW_FILES: PermissionChoice = { contents: "write", workflows: "write" };

/** `{contents: "write"}` → "contents: write". */
export function permissionsText(permissions: GitHubApp["permissions"]): string {
  return Object.entries(permissions).map(([name, level]) => `${name}: ${level}`).join(", ");
}

export function installationsText(installations: GitHubApp["installations"]): string {
  return installations.map((i) => {
    const notes = [i.repository_selection === "all" ? "all repositories" : "selected repositories", i.suspended ? "suspended" : ""];
    return `${i.account} (${notes.filter(Boolean).join(", ")})`;
  }).join(", ");
}

export type LimitField = keyof GitHubAppLimit;

/** An entry as it is typed: comma-separated lists. `key` only tells entries apart. */
export type LimitDraft = Record<LimitField, string> & { key: number };

export interface LimitsDraft {
  allow: LimitDraft[];
  deny: LimitDraft[];
}

export const LIMIT_FIELDS: { field: LimitField; label: string; placeholder: string }[] = [
  { field: "repos", label: "Repositories", placeholder: "acme/api, acme/* (empty: every repository)" },
  { field: "branches", label: "Branches", placeholder: "main, release/* (empty: every branch)" },
  { field: "workflows", label: "Workflow IDs", placeholder: "review-pull-requests, github-* (empty: every workflow)" },
];

let lastKey = 0;

export function newLimit(): LimitDraft {
  return { key: ++lastKey, workflows: "", repos: "", branches: "" };
}

export function toLimitsDraft(limits: GitHubAppLimits | null): LimitsDraft {
  const draft = (entries: GitHubAppLimit[] = []) => entries.map((entry) => ({
    ...newLimit(), workflows: entry.workflows.join(", "), repos: entry.repos.join(", "), branches: entry.branches.join(", "),
  }));
  return { allow: draft(limits?.allow), deny: draft(limits?.deny) };
}

export function fromLimitsDraft(draft: LimitsDraft): GitHubAppLimits {
  const parse = (entries: LimitDraft[]) => entries.map((entry) => ({
    workflows: parseList(entry.workflows), repos: parseList(entry.repos), branches: parseList(entry.branches),
  }));
  return { allow: parse(draft.allow), deny: parse(draft.deny) };
}

/** What the backend would refuse, for the first entry with a problem; null when fine. */
export function limitsProblem(limits: GitHubAppLimits): string | null {
  for (const list of ["deny", "allow"] as const) {
    for (const [i, entry] of limits[list].entries()) {
      const where = `${list === "deny" ? "Deny" : "Allow"} entry ${i + 1}`;
      if (LIMIT_FIELDS.every(({ field }) => entry[field].length === 0)) return `${where} is empty: fill in at least one field or remove it.`;
      const repo = entry.repos.find((name) => name.split("/").length !== 2);
      if (repo) return `${where}: “${repo}” is not owner/name.`;
      const branch = entry.branches.find((name) => name.startsWith("refs/"));
      if (branch) return `${where}: write “${branch}” without refs/heads/.`;
    }
  }
  return null;
}

/** `{repos: ["acme/api"], branches: ["main"]}` → "acme/api; branch main". */
export function limitText(entry: GitHubAppLimit): string {
  return [
    entry.repos.join(", "),
    entry.branches.length > 0 ? `branch ${entry.branches.join(", ")}` : "",
    entry.workflows.length > 0 ? `workflow ${entry.workflows.join(", ")}` : "",
  ].filter(Boolean).join("; ");
}
