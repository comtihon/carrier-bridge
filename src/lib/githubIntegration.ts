/**
 * Pure helpers of the GitHub integration screen: the rules editor's text
 * fields, client-side checks the backend repeats, and the deep links GitHub's
 * redirects land on: `<UI>/#github-setup-<status>` after an install,
 * `<UI>/#github-app-<status>` after "Create GitHub App".
 */
import type { GitHubPolicy, GitHubRule } from "./types";

export const PROTECTED_BRANCHES = ["main", "master"];

export type GitHubSetupStatus = "installed" | "updated" | "requested" | "error" | "app_created" | "app_error";

const SETUP_HASH = /^#github-(?:setup-(installed|updated|requested|error)|app-(created|error))$/;

/** The status of a `#github-setup-<status>` or `#github-app-<status>` fragment, or null for any other. */
export function parseGitHubSetupHash(hash: string): GitHubSetupStatus | null {
  const match = SETUP_HASH.exec(hash);
  if (!match) return null;
  return (match[1] ?? `app_${match[2]}`) as GitHubSetupStatus;
}

/** The App name the backend uses when none is given: `carrier (<host>)`, at most 34 characters. */
export function defaultAppName(url: string): string {
  let host = "self-hosted";
  try {
    host = new URL(url).hostname || host;
  } catch {
    // keep the fallback
  }
  const name = `carrier (${host})`;
  return name.length <= 34 ? name : `carrier (${host.slice(0, 34 - "carrier ()".length)})`;
}

export function setupMessage(status: GitHubSetupStatus): { text: string; ok: boolean } {
  switch (status) {
    case "installed":
      return { text: "GitHub App installed: the installation is connected below.", ok: true };
    case "updated":
      return { text: "Installation updated from GitHub.", ok: true };
    case "app_created":
      return { text: "GitHub App created and its credentials stored (private key and secrets encrypted). Next step: Install on GitHub, below; an additional App has its own Install link.", ok: true };
    case "app_error":
      return { text: "GitHub sent you back, but carrier could not store the new App (the link expired, was used twice, or an App was configured meanwhile). If GitHub created the App, delete it there and create it again.", ok: false };
    case "requested":
      return { text: "Installation requested: an owner of the GitHub organization has to approve it. Run Install on GitHub again afterwards.", ok: true };
    default:
      return { text: "GitHub sent you back, but carrier could not connect the installation (the link expired, was used twice, or belongs to another App). Start again with Install on GitHub.", ok: false };
  }
}

/** "a, b" ⇄ ["a", "b"]: list filters are edited as comma-separated text. */
export function listText(values: string[] | undefined): string {
  return (values ?? []).join(", ");
}

export function parseList(text: string): string[] {
  return text.split(",").map((v) => v.trim()).filter(Boolean);
}

/** `name=type` per line ⇄ the Dependabot group map. */
export function groupsText(groups: Record<string, string>): string {
  return Object.entries(groups).map(([k, v]) => `${k}=${v}`).join("\n");
}

export function parseGroups(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const [name, type] = line.split("=").map((p) => p?.trim() ?? "");
    if (name && type) out[name] = type;
  }
  return out;
}

export function newRule(existing: GitHubRule[]): GitHubRule {
  let n = existing.length + 1;
  while (existing.some((r) => r.name === `rule ${n}`)) n += 1;
  return {
    name: `rule ${n}`, enabled: true, events: ["check_run"], actions: [], repos: [], branches: [],
    conclusions: [], authors: [], update_types: [], pull_request: null, action: "workflow", workflow_id: "",
    dedup_window_seconds: null,
  };
}

/** What the backend would refuse, said before the round trip; null when fine. */
export function policyProblem(policy: GitHubPolicy): string | null {
  const names = policy.rules.map((r) => r.name.trim());
  if (names.some((n) => !n)) return "Every rule needs a name.";
  const dupe = names.find((n, i) => names.indexOf(n) !== i);
  if (dupe) return `Rule names must be unique ("${dupe}").`;
  const noWorkflow = policy.rules.find((r) => r.action === "workflow" && !r.workflow_id.trim());
  if (noWorkflow) return `Rule "${noWorkflow.name}" starts a workflow: name it.`;
  const protectedBase = policy.auto_merge.base_branches.find((b) => PROTECTED_BRANCHES.includes(b.toLowerCase()));
  if (protectedBase) return `Auto-merge into "${protectedBase}" is never allowed.`;
  if (policy.auto_merge.update_types.includes("major")) return "Auto-merge allows only patch and minor updates.";
  const notARepo = policy.research_in_public_repos?.find((repo) => !repo.includes("/"));
  if (notARepo) return `Public repositories: "${notARepo}" is not owner/name.`;
  const notOne = policy.research_repositories?.find((repo) => !/^[\w.-]+\/[\w.-]+$/.test(repo));
  if (notOne) return `Lookup repositories: "${notOne}" is not owner/name; patterns are not allowed.`;
  return null;
}

/** One line describing what a rule does, for its collapsed header. */
export function ruleSummary(rule: GitHubRule): string {
  const when = [
    rule.events.length ? rule.events.join("/") : "any event",
    rule.conclusions.length ? rule.conclusions.join("/") : "",
    rule.branches.length ? `on ${rule.branches.join(", ")}` : "",
    rule.pull_request === true ? "(pull requests)" : rule.pull_request === false ? "(no pull request)" : "",
    rule.authors.length ? `by ${rule.authors.join(", ")}` : "",
    rule.update_types.length ? `${rule.update_types.join("/")} updates` : "",
  ].filter(Boolean).join(" ");
  const then = rule.action === "auto_merge" ? "auto-merge" : `run ${rule.workflow_id || "?"}`;
  return `${when} → ${then}`;
}
