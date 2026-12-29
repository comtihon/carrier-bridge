/**
 * Definition repositories: the form model of the admin screen and the helpers
 * the rest of the UI uses for items that come from a repository (`source`).
 *
 * Pure logic, so it is unit-tested without rendering.
 */

import type {
  DefinitionRepo, DefinitionRepoAuthKind, DefinitionRepoAuthWrite, DefinitionRepoCounts, DefinitionRepoMode,
  DefinitionRepoSecretInput, DefinitionRepoWrite, ItemSource, SourceOfTruth, Visibility,
} from "./types";
import { ApiError } from "./api";

// ─── Form model ───────────────────────────────────────────────────────────────

export type RepoSecretMode = "value" | "secret_ref" | "from_config";

export interface RepoSecretDraft {
  mode: RepoSecretMode;
  /** Typed value, reference or config key; "" on edit = keep the stored secret. */
  text: string;
}

export interface RepoDraft {
  id: string;
  name: string;
  url: string;
  ref: string;
  path: string;
  mode: DefinitionRepoMode;
  sourceOfTruth: SourceOfTruth;
  /** A repository that only takes edits (`read_write`) shall take new items too. */
  sendNewItems: boolean;
  visibility: Visibility;
  teamId: string;
  ownerId: string;
  trusted: boolean;
  prune: boolean;
  enabled: boolean;
  /** Kept as text so a half-typed number stays in the field. */
  pollInterval: string;
  authKind: DefinitionRepoAuthKind;
  username: string;
  token: RepoSecretDraft;
  privateKey: RepoSecretDraft;
  knownHosts: string;
}

export const POLL_MIN_S = 60;
export const POLL_MAX_S = 86400;
export const DEFAULT_POLL_S = 300;
export const REPO_ID_RE = /^[a-z0-9-]{1,40}$/;

const EMPTY_SECRET: RepoSecretDraft = { mode: "value", text: "" };

/** A new repository's form: owned by the admin adding it, read-only, untrusted. */
export function newRepoDraft(ownerId: string | null | undefined): RepoDraft {
  return {
    id: "", name: "", url: "", ref: "main", path: "", mode: "read_only", sourceOfTruth: "git", sendNewItems: false,
    visibility: "public", teamId: "", ownerId: ownerId ?? "",
    trusted: false, prune: true, enabled: true, pollInterval: String(DEFAULT_POLL_S),
    authKind: "none", username: "", token: { ...EMPTY_SECRET }, privateKey: { ...EMPTY_SECRET }, knownHosts: "",
  };
}

/** The form for an existing repository; secret fields start empty ("keep"). */
export function repoDraftOf(repo: DefinitionRepo, fallbackOwner?: string | null): RepoDraft {
  return {
    id: repo.id,
    name: repo.name,
    url: repo.url,
    ref: repo.ref || "main",
    path: repo.path ?? "",
    mode: repo.mode,
    sourceOfTruth: sourceOfTruthOf(repo),
    sendNewItems: false,
    visibility: repo.visibility,
    teamId: repo.team_id ?? "",
    ownerId: repo.owner_id ?? fallbackOwner ?? "",
    trusted: repo.trusted,
    prune: repo.prune,
    enabled: repo.enabled,
    pollInterval: String(repo.poll_interval_s ?? DEFAULT_POLL_S),
    authKind: repo.auth?.kind ?? "none",
    username: repo.auth?.username ?? "",
    token: { ...EMPTY_SECRET },
    privateKey: { ...EMPTY_SECRET },
    knownHosts: repo.auth?.known_hosts ?? "",
  };
}

/** Whether the stored repository already holds the secret the chosen auth kind needs. */
export function storedSecretSet(existing: DefinitionRepo | null | undefined, kind: DefinitionRepoAuthKind): boolean {
  if (!existing || existing.auth?.kind !== kind) return false;
  if (kind === "token") return existing.auth.token_set === true;
  if (kind === "ssh") return existing.auth.private_key_set === true;
  return false;
}

/** What to send for one secret, or `undefined` to keep the stored one. */
export function repoSecretInput(draft: RepoSecretDraft): DefinitionRepoSecretInput | undefined {
  // A typed secret is sent as typed (a key's trailing newline matters); names are trimmed.
  if (draft.mode === "value") return draft.text.trim() ? { value: draft.text } : undefined;
  const text = draft.text.trim();
  if (!text) return undefined;
  return draft.mode === "secret_ref" ? { secret_ref: text } : { from_config: text };
}

const URL_RE = /^(https:\/\/[^\s/]+\/\S+|ssh:\/\/[^\s/]+\/\S+|[A-Za-z0-9._-]+@[^\s:/]+:\S+)$/;

export const TRUTH_LABEL: Record<SourceOfTruth, string> = { git: "Git", carrier: "Carrier (backup)", both: "Both" };

/** Which side wins, also for a repository of a backend that only says its mode. */
export function sourceOfTruthOf(repo: Pick<DefinitionRepo, "mode" | "source_of_truth">): SourceOfTruth {
  return repo.source_of_truth ?? (repo.mode === "read_only" ? "git" : repo.mode === "backup" ? "carrier" : "both");
}

/** What to send for the source of truth: nothing unless the admin changed it. */
function truthChange(draft: RepoDraft, existing: DefinitionRepo | null): Pick<DefinitionRepoWrite, "source_of_truth"> {
  const changed = !existing || draft.sourceOfTruth !== sourceOfTruthOf(existing)
    || (existing.mode === "read_write" && draft.sendNewItems);
  return changed ? { source_of_truth: draft.sourceOfTruth } : {};
}

/** Problems that keep the form from being sent, by field; empty = valid. */
export function validateRepoDraft(
  draft: RepoDraft,
  existing: DefinitionRepo | null | undefined,
  /** The backend knows `source_of_truth`. */
  withTruth = false,
): Partial<Record<keyof RepoDraft, string>> {
  const errors: Partial<Record<keyof RepoDraft, string>> = {};
  const isNew = !existing;
  if (isNew && !REPO_ID_RE.test(draft.id)) {
    errors.id = "Lower-case letters, digits and dashes, at most 40.";
  }
  if (!draft.name.trim()) errors.name = "Give the repository a name.";
  const url = draft.url.trim();
  if (!url) errors.url = "Enter the repository URL.";
  else if (!URL_RE.test(url)) errors.url = "Use https://host/path.git, ssh://git@host/path.git or git@host:path.git.";
  if (!draft.ref.trim()) errors.ref = "Enter a branch (or a tag or commit for a read-only repository).";
  // One that only sends edits of what it brought works with these as before.
  const editsOnly = existing?.mode === "read_write" && draft.sourceOfTruth === "both" && !draft.sendNewItems;
  if (withTruth && draft.sourceOfTruth !== "git" && !editsOnly) {
    if (/^[0-9a-f]{40}$/i.test(draft.ref.trim())) errors.ref = "Carrier writes to this repository: enter a branch, not a commit.";
    if (draft.visibility === "private") errors.visibility = "Private items are not saved to git: choose Public or Team.";
  }
  const path = draft.path.trim();
  if (path.startsWith("/") || path.split("/").includes("..")) {
    errors.path = "A relative folder inside the repository, without \"..\".";
  }
  const poll = Number(draft.pollInterval);
  if (!/^\d+$/.test(draft.pollInterval.trim()) || poll < POLL_MIN_S || poll > POLL_MAX_S) {
    errors.pollInterval = `Seconds between ${POLL_MIN_S} and ${POLL_MAX_S}.`;
  }
  if (draft.visibility === "team" && !draft.teamId) errors.teamId = "Choose the team.";
  if (draft.visibility === "private" && !draft.ownerId) errors.ownerId = "Choose the owner.";
  if (draft.authKind === "github_app" && !errors.url && !url.startsWith("https://")) {
    errors.url = "The GitHub App needs the https:// URL.";
  }
  if (draft.authKind === "token") {
    if (!draft.username.trim()) errors.username = "Enter the user name for the token.";
    if (!repoSecretInput(draft.token) && !storedSecretSet(existing, "token")) errors.token = "Enter the token.";
  }
  if (draft.authKind === "ssh") {
    if (!repoSecretInput(draft.privateKey) && !storedSecretSet(existing, "ssh")) {
      errors.privateKey = "Enter the private key.";
    }
    if (!draft.knownHosts.trim()) errors.knownHosts = "known_hosts is required: carrier never trusts a host key on first use.";
  }
  return errors;
}

/**
 * The POST / PUT body. Secrets left empty on an edit are omitted, so carrier
 * keeps them. `truth`: the backend knows `source_of_truth`, sent instead of `mode`.
 */
export function repoPayload(
  draft: RepoDraft, isNew: boolean, truth?: { existing: DefinitionRepo | null },
): DefinitionRepoWrite {
  let auth: DefinitionRepoAuthWrite;
  if (draft.authKind === "token") {
    const token = repoSecretInput(draft.token);
    auth = { kind: "token", username: draft.username.trim(), ...(token ? { token } : {}) };
  } else if (draft.authKind === "ssh") {
    const privateKey = repoSecretInput(draft.privateKey);
    auth = { kind: "ssh", known_hosts: draft.knownHosts.trim(), ...(privateKey ? { private_key: privateKey } : {}) };
  } else {
    auth = { kind: draft.authKind };
  }
  return {
    ...(isNew ? { id: draft.id.trim() } : {}),
    name: draft.name.trim(),
    url: draft.url.trim(),
    ref: draft.ref.trim() || "main",
    path: draft.path.trim().replace(/^\.\/?/, "").replace(/\/+$/, ""),
    ...(truth ? truthChange(draft, truth.existing) : { mode: draft.mode }),
    visibility: draft.visibility,
    team_id: draft.visibility === "team" ? draft.teamId : null,
    owner_id: draft.visibility === "private" ? draft.ownerId : null,
    trusted: draft.trusted,
    prune: draft.prune,
    enabled: draft.enabled,
    poll_interval_s: Number(draft.pollInterval),
    auth,
  };
}

// ─── Status ───────────────────────────────────────────────────────────────────

/** The first seven characters of a commit, as git shows it. */
export function shortCommit(commit: string | null | undefined): string {
  return commit ? commit.slice(0, 7) : "";
}

/** "3 agents · 1 workflow" — kinds with none are left out. */
export function countsText(counts: DefinitionRepoCounts | null | undefined): string {
  if (!counts) return "";
  const parts: string[] = [];
  const add = (n: number | undefined, one: string, many: string) => {
    if (n) parts.push(`${n} ${n === 1 ? one : many}`);
  };
  add(counts.agents, "agent", "agents");
  add(counts.workflows, "workflow", "workflows");
  add(counts.scripts, "script", "scripts");
  add(counts.pools, "pool", "pools");
  add(counts.runners, "runner", "runners");
  return parts.join(" · ");
}

// ─── Items from a repository ──────────────────────────────────────────────────

export function sourceRepoName(source: ItemSource): string {
  return source.repo_name || source.repo_id;
}

/** Tooltip of a source badge: `agents/a.yaml@1a2b3c4 · read-only`. */
export function sourceTooltip(source: ItemSource): string {
  const where = `${source.path || "?"}${source.commit ? `@${shortCommit(source.commit)}` : ""}`;
  return `${where} · ${isSourceReadOnly(source) ? "read-only" : source.mode === "backup" ? "backup" : "read-write"}`;
}

/** Whether carrier refuses changes to this item because its repository is read-only. */
export function isSourceReadOnly(source: ItemSource | null | undefined): boolean {
  return !!source && !["read_write", "backup", "both"].includes(source.mode);
}

/**
 * The hint over an item's editor. `duplicable`: agents and workflows (a copy
 * can be changed); pools and runners from a repository are read-only in every mode.
 */
export function sourceHint(source: ItemSource, duplicable = true): string {
  const repo = sourceRepoName(source);
  if (!duplicable) return `Managed by repository ${repo} (read-only). Change it in git.`;
  if (source.mode === "read_write") return `Saving commits to repository ${repo}.`;
  if (!isSourceReadOnly(source)) return `Changes are saved to repository ${repo} too.`;
  return `Managed by repository ${repo} (read-only). Duplicate it to customise.`;
}

/**
 * What to show when saving or deleting an item of a read-write repository
 * failed: 409 means the file moved on in git, 502 is the git host refusing
 * the push (its detail says why). Anything else is shown as the backend said.
 */
export function sourceSaveErrorMessage(err: unknown, source: ItemSource | null | undefined, fallback: string): string {
  const message = err instanceof Error ? err.message : fallback;
  if (!source || !(err instanceof ApiError)) return message;
  if (err.status === 409) {
    return "The file changed in git since the last sync — sync the repository and edit again.";
  }
  if (err.status === 502) {
    return `Repository ${sourceRepoName(source)} refused the change: ${message}`;
  }
  return message;
}
