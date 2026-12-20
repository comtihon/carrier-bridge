/**
 * Per-agent MCP access levels, and their narrowing per workflow use.
 *
 * An agent's MCP addon holds, per server, `true`/`false` (legacy: `true` is
 * full access) or an access object (`McpServerAccess`). A static agent step,
 * a dynamic step and each dynamic `agent_pool` entry may carry `mcp_access`,
 * which only restricts what the agent has — `null` denies a server for that
 * use, a missing key inherits. Carrier intersects the layers; nothing here can
 * grant more than the agent's own setting.
 *
 * Backend rules the UI reflects (carrier `app.domain.models.mcp_access`):
 * - an empty tool list or an empty permission map withholds the server;
 * - only a brokered server can be narrowed — a narrowed unbrokered one is
 *   withheld, so those offer Full/Off (agent) and Inherit/Deny (per use);
 * - a GitHub App server's permissions are capped by what the App has.
 *
 * Every helper keeps fields it does not know about, so a newer backend's
 * additions survive a save from this editor.
 */

import type {
  McpAccessCatalogue,
  McpAccessLimit,
  McpAccessMap,
  McpPermissionLevel,
  McpPreset,
  McpPresetLimits,
  McpServerAccess,
  McpServerSetting,
} from "./types";

export type NamedPreset = Exclude<McpPreset, "custom">;

const NAMED_PRESETS: NamedPreset[] = ["full", "read_write", "read_only", "issues"];

export const PRESET_LABELS: Record<McpPreset, string> = {
  full: "Full",
  read_write: "Read & write",
  read_only: "Read-only",
  issues: "Issues only",
  custom: "Custom",
};

/** What the UI knows about one server, from the catalogue or the built-in fallback. */
export interface McpServerInfo {
  name: string;
  auth: string | null;
  /** Narrowable: carrier sees the server's calls. */
  brokered: boolean;
  presets: Partial<Record<NamedPreset, McpPresetLimits>>;
  /** GitHub App permission names a custom level may use. */
  permissions_available: string[];
  /** The App installation's own permissions, a ceiling for each level; null = unknown. */
  app_permissions: Record<string, McpPermissionLevel> | null;
}

/** Built-in copy of carrier's GitHub App presets, for backends without the endpoint. */
export const FALLBACK_GITHUB_PRESETS: Record<NamedPreset, McpPresetLimits> = {
  full: { tools: null, permissions: null, git_read: true },
  read_write: {
    tools: null,
    permissions: {
      contents: "write", pull_requests: "write", issues: "write",
      checks: "read", statuses: "read", actions: "read", metadata: "read",
    },
    git_read: true,
  },
  read_only: {
    tools: ["get_*", "list_*", "search_*", "*_read"],
    permissions: {
      contents: "read", pull_requests: "read", issues: "read",
      checks: "read", statuses: "read", actions: "read", metadata: "read",
    },
    git_read: true,
  },
  issues: {
    tools: ["get_issue*", "list_issue*", "search_issues", "add_issue_comment", "create_issue", "update_issue", "get_me"],
    permissions: { issues: "write", metadata: "read" },
    git_read: false,
  },
};

/** What carrier offers a server that is not a GitHub App server. */
const PLAIN_PRESETS: Partial<Record<NamedPreset, McpPresetLimits>> = {
  full: { tools: null, permissions: null, git_read: false },
};

/** Carrier's static GitHub App permission names (used when the App can't be asked). */
export const FALLBACK_PERMISSIONS = [
  "actions", "checks", "contents", "deployments", "issues", "metadata", "pull_requests", "statuses", "workflows",
];

/**
 * The fallback for a server the backend did not describe. Without the
 * endpoint the backend says nothing about auth or brokering; GitHub servers
 * are the (brokered) GitHub App ones in every deployment so far, and any
 * other server is offered Full/Off only.
 */
export function fallbackServerInfo(name: string, auth?: string | null): McpServerInfo {
  const resolved = auth ?? (/github/i.test(name) ? "github_app" : null);
  const github = resolved === "github_app";
  return {
    name,
    auth: resolved,
    brokered: github,
    presets: github ? FALLBACK_GITHUB_PRESETS : PLAIN_PRESETS,
    permissions_available: github ? FALLBACK_PERMISSIONS : [],
    app_permissions: null,
  };
}

/** One server's info from the catalogue (`null` = older backend → fallback). */
export function serverInfo(catalogue: McpAccessCatalogue | null | undefined, name: string, auth?: string | null): McpServerInfo {
  const entry = catalogue?.integrations?.find((i) => i.name === name);
  if (!catalogue || !entry) return fallbackServerInfo(name, auth);
  const github = entry.auth === "github_app";
  const app = catalogue.github_app_permissions ?? null;
  const installation = app?.source === "installation" && app.permissions ? app.permissions : null;
  return {
    name,
    auth: entry.auth ?? null,
    brokered: entry.brokered !== false,
    presets: entry.presets && Object.keys(entry.presets).length ? entry.presets : PLAIN_PRESETS,
    permissions_available: github ? (app?.permissions ? Object.keys(app.permissions) : app?.names ?? FALLBACK_PERMISSIONS) : [],
    app_permissions: github ? installation : null,
  };
}

export function isGithubApp(p: Pick<McpServerInfo, "auth"> | null | undefined): boolean {
  return p?.auth === "github_app";
}

function isObject(v: unknown): v is McpServerAccess {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function presetLimits(info: McpServerInfo | null | undefined, preset: NamedPreset): McpPresetLimits {
  return info?.presets?.[preset] ?? FALLBACK_GITHUB_PRESETS[preset];
}

/** Levels an agent may be given on this server. */
export function agentPresetOptions(info: McpServerInfo): McpPreset[] {
  if (!info.brokered) return ["full"];
  return [...NAMED_PRESETS.filter((p) => info.presets[p]), "custom"];
}

// ─── An agent's own setting ────────────────────────────────────────────────────

export function serverEnabled(v: McpServerSetting | null | undefined): boolean {
  if (typeof v === "boolean") return v;
  return isObject(v) && v.enabled !== false;
}

/** The preset a stored setting stands for; legacy `true` and a bare object are "full". */
export function serverPreset(v: McpServerSetting | McpAccessLimit | null | undefined): McpPreset {
  if (!isObject(v)) return "full";
  if (v.preset && v.preset in PRESET_LABELS) return v.preset;
  return v.tools == null && v.permissions == null ? "full" : "custom";
}

/** Tools, permissions and clone access a setting grants (null = no limit). */
export function effectiveLimit(
  v: McpServerSetting | McpAccessLimit | null | undefined,
  info?: McpServerInfo | null,
): Required<Pick<McpAccessLimit, "tools" | "permissions" | "git_read">> {
  const preset = serverPreset(v);
  const obj: McpAccessLimit = isObject(v) ? v : {};
  const base: McpPresetLimits = preset === "custom" ? { tools: null, permissions: null } : presetLimits(info, preset);
  return {
    tools: obj.tools !== undefined ? obj.tools : base.tools,
    permissions: obj.permissions !== undefined ? obj.permissions : base.permissions,
    git_read: obj.git_read ?? base.git_read ?? true,
  };
}

export function withEnabled(v: McpServerSetting | undefined, enabled: boolean): McpServerSetting {
  return isObject(v) ? { ...v, enabled } : enabled;
}

const KNOWN_ACCESS_KEYS = new Set(["enabled", "preset", "tools", "permissions", "git_read"]);

/**
 * The setting after picking `preset` for a server: the preset's tools,
 * permissions and clone flag. Full is written as legacy `true` when nothing
 * else would be lost (older backends read only booleans); every other level
 * is the object form, keeping unknown fields.
 */
export function withPreset(
  v: McpServerSetting | undefined,
  preset: McpPreset,
  info?: McpServerInfo | null,
): McpServerSetting {
  const obj: McpServerAccess = isObject(v) ? v : {};
  if (preset === "custom") {
    // Start from what the server has now, so switching to Custom changes nothing yet.
    const now = effectiveLimit(v, info);
    return { ...obj, enabled: true, preset: "custom", tools: now.tools, permissions: now.permissions, git_read: now.git_read };
  }
  const p = presetLimits(info, preset);
  if (preset === "full" && !Object.keys(obj).some((k) => !KNOWN_ACCESS_KEYS.has(k))) return true;
  return { ...obj, enabled: true, preset, tools: p.tools, permissions: p.permissions, git_read: p.git_read ?? true };
}

// ─── Summary and warnings ───────────────────────────────────────────────────────

/** Why carrier would not hand the server out with this limit, or null. */
export function withheldReason(limit: Pick<McpAccessLimit, "tools" | "permissions">, githubApp: boolean): string | null {
  if (Array.isArray(limit.tools) && limit.tools.length === 0) return "An empty tool list withholds this server.";
  if (githubApp && limit.permissions && Object.keys(limit.permissions).length === 0) {
    return "No GitHub App permission withholds this server.";
  }
  return null;
}

/** One line, e.g. "contents: write, issues: write · 12 tool patterns". */
export function accessSummary(
  limit: Pick<McpAccessLimit, "tools" | "permissions" | "git_read">,
  githubApp: boolean,
): string {
  if (withheldReason(limit, githubApp)) return "withheld (nothing left to grant)";
  const parts: string[] = [];
  if (githubApp) {
    const perms = limit.permissions;
    if (perms == null) parts.push("all App permissions");
    else {
      // Writes first: they are what the reader looks for.
      const entries = Object.entries(perms)
        .sort(([a, la], [b, lb]) => (la === lb ? a.localeCompare(b) : la === "write" ? -1 : 1));
      parts.push(entries.map(([k, lvl]) => `${k}: ${lvl}`).join(", "));
    }
  }
  const tools = limit.tools;
  if (tools == null) parts.push("all tools");
  else parts.push(`${tools.length} tool pattern${tools.length === 1 ? "" : "s"}`);
  if (githubApp && limit.git_read === false) parts.push("no clone");
  return parts.join(" · ");
}

// ─── Per-use narrowing ──────────────────────────────────────────────────────────

export type StepAccessChoice = "inherit" | "read_write" | "read_only" | "issues" | "custom" | "deny";

export const STEP_CHOICE_LABELS: Record<StepAccessChoice, string> = {
  inherit: "Inherit (agent's access)",
  read_write: "Read & write",
  read_only: "Read-only",
  issues: "Issues only",
  custom: "Custom",
  deny: "Deny",
};

/** Choices for narrowing this server per use; an unbrokered one can only be denied. */
export function stepChoiceOptions(info: McpServerInfo): StepAccessChoice[] {
  if (!info.brokered) return ["inherit", "deny"];
  const named = (["read_write", "read_only", "issues"] as const).filter((p) => info.presets[p]);
  return ["inherit", ...named, "custom", "deny"];
}

export function stepChoice(map: McpAccessMap | null | undefined, server: string): StepAccessChoice {
  if (!map || !(server in map)) return "inherit";
  const limit = map[server];
  if (limit === null) return "deny";
  const preset = serverPreset(limit);
  return preset === "read_write" || preset === "read_only" || preset === "issues" ? preset : "custom";
}

/**
 * `map` with `server` set to `choice`; `undefined` once nothing is narrowed,
 * so an untouched step keeps no `mcp_access` key at all.
 */
export function withStepChoice(
  map: McpAccessMap | null | undefined,
  server: string,
  choice: StepAccessChoice,
  info?: McpServerInfo | null,
): McpAccessMap | undefined {
  const next: McpAccessMap = { ...(map ?? {}) };
  const current = next[server];
  if (choice === "inherit") delete next[server];
  else if (choice === "deny") next[server] = null;
  else if (choice === "custom") {
    const now = effectiveLimit(current ?? undefined, info);
    next[server] = { ...(current ?? {}), preset: "custom", tools: now.tools, permissions: now.permissions, git_read: now.git_read };
  } else {
    const p = presetLimits(info, choice);
    next[server] = { ...(current ?? {}), preset: choice, tools: p.tools, permissions: p.permissions, git_read: p.git_read ?? true };
  }
  return Object.keys(next).length ? next : undefined;
}

/** Servers switched on in an MCP addon list (agent's own, overrides applied by the caller). */
export function enabledServers(addons: Array<{ type: string; servers?: Record<string, McpServerSetting> }> | undefined): string[] {
  const out: string[] = [];
  for (const a of addons ?? []) {
    if (a.type !== "mcp" || !a.servers) continue;
    for (const [name, v] of Object.entries(a.servers)) if (serverEnabled(v) && !out.includes(name)) out.push(name);
  }
  return out;
}

/** The MCP setting an agent has for `server` in its (merged) addons. */
export function agentSetting(
  addons: Array<{ type: string; servers?: Record<string, McpServerSetting> }> | undefined,
  server: string,
): McpServerSetting | undefined {
  for (const a of addons ?? []) if (a.type === "mcp" && a.servers && server in a.servers) return a.servers[server];
  return undefined;
}

/**
 * A boolean on/off map (canvas MCP addon node) applied onto the agent's
 * stored servers: only on/off changes, each server's level stays.
 */
export function applyServerToggles(
  stored: Record<string, McpServerSetting> | undefined,
  toggles: Record<string, boolean>,
): Record<string, McpServerSetting> {
  const out: Record<string, McpServerSetting> = { ...(stored ?? {}) };
  for (const [name, on] of Object.entries(toggles)) {
    const prev = out[name];
    if (serverEnabled(prev) !== on || prev === undefined) out[name] = withEnabled(prev, on);
  }
  return out;
}

export const PERMISSION_LEVELS: Array<McpPermissionLevel | "none"> = ["none", "read", "write"];
