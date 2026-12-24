/** Pure helpers of the "Additional GitHub Apps" section. */
import type { GitHubApp, GitHubPermissionLevel } from "./types";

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
