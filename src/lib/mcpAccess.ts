/**
 * Per-agent MCP access levels, and their narrowing per workflow use.
 *
 * An agent's MCP addon holds, per server, `true`/`false` (legacy: `true` is
 * full access) or an access object (`McpServerAccess`). A static agent step,
 * a dynamic step and each dynamic `agent_pool` entry may carry `mcp_access`,
 * which only restricts what the agent has — `null` denies a server for that
 * use, a missing key inherits. Carrier intersects the two; nothing here can
 * grant more than the agent's own setting.
 *
 * Every helper keeps fields it does not know about, so a newer backend's
 * additions survive a save from this editor.
 */

import type {
  McpAccessLimit,
  McpAccessMap,
  McpPermissionLevel,
  McpPreset,
  McpPresetLimits,
  McpServerAccess,
  McpServerPresets,
  McpServerSetting,
} from "./types";

export type NamedPreset = Exclude<McpPreset, "custom">;

export const PRESET_LABELS: Record<McpPreset, string> = {
  full: "Full",
  read_write: "Read & write",
  read_only: "Read-only",
  issues: "Issues only",
  custom: "Custom",
};

export const AGENT_PRESETS: McpPreset[] = ["full", "read_write", "read_only", "issues", "custom"];

/** Built-in copy of the backend's presets, for backends without the endpoint. */
export const FALLBACK_PRESETS: Record<NamedPreset, McpPresetLimits> = {
  full: { tools: null, permissions: null },
  read_write: {
    tools: null,
    permissions: {
      contents: "write", pull_requests: "write", issues: "write",
      checks: "read", statuses: "read", actions: "read", metadata: "read",
    },
  },
  read_only: {
    tools: ["get_*", "list_*", "search_*", "*_read"],
    permissions: {
      contents: "read", pull_requests: "read", issues: "read",
      checks: "read", statuses: "read", actions: "read", metadata: "read",
    },
  },
  issues: {
    tools: ["get_issue*", "list_issue*", "search_issues", "add_issue_comment", "create_issue", "update_issue", "get_me"],
    permissions: { issues: "write", metadata: "read" },
  },
};

export const FALLBACK_PERMISSIONS = ["contents", "pull_requests", "issues", "checks", "statuses", "actions", "metadata"];

/** The fallback entry for a server the backend did not describe. */
export function fallbackServerPresets(name: string, auth?: string | null): McpServerPresets {
  return {
    name,
    // Without the endpoint the backend says nothing about auth; GitHub servers
    // are the GitHub App ones in every deployment so far.
    auth: auth ?? (/github/i.test(name) ? "github_app" : null),
    presets: FALLBACK_PRESETS,
    permissions_available: FALLBACK_PERMISSIONS,
  };
}

export function isGithubApp(p: Pick<McpServerPresets, "auth"> | null | undefined): boolean {
  return p?.auth === "github_app";
}

function isObject(v: unknown): v is McpServerAccess {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function presetLimits(p: McpServerPresets | null | undefined, preset: NamedPreset): McpPresetLimits {
  return p?.presets?.[preset] ?? FALLBACK_PRESETS[preset];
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
  presets?: McpServerPresets | null,
): Required<Pick<McpAccessLimit, "tools" | "permissions" | "git_read">> {
  const preset = serverPreset(v);
  const obj: McpAccessLimit = isObject(v) ? v : {};
  const base = preset === "custom" ? { tools: null, permissions: null } : presetLimits(presets, preset);
  return {
    tools: obj.tools !== undefined ? obj.tools : base.tools,
    permissions: obj.permissions !== undefined ? obj.permissions : base.permissions,
    git_read: obj.git_read !== false,
  };
}

export function withEnabled(v: McpServerSetting | undefined, enabled: boolean): McpServerSetting {
  return isObject(v) ? { ...v, enabled } : enabled;
}

const KNOWN_ACCESS_KEYS = new Set(["enabled", "preset", "tools", "permissions", "git_read"]);

/**
 * The setting after picking `preset` for a server. Full is written as legacy
 * `true` when nothing else would be lost (older backends read only booleans);
 * every other level is the object form, keeping unknown fields.
 */
export function withPreset(
  v: McpServerSetting | undefined,
  preset: McpPreset,
  presets?: McpServerPresets | null,
): McpServerSetting {
  const obj: McpServerAccess = isObject(v) ? v : {};
  if (preset === "full") {
    const extra = Object.keys(obj).some((k) => !KNOWN_ACCESS_KEYS.has(k)) || obj.git_read === false;
    return extra ? { ...obj, enabled: true, preset: "full", tools: null, permissions: null } : true;
  }
  if (preset === "custom") {
    // Start from what the server has now, so switching to Custom changes nothing yet.
    const now = effectiveLimit(v, presets);
    return { ...obj, enabled: true, preset: "custom", tools: now.tools, permissions: now.permissions };
  }
  const p = presetLimits(presets, preset);
  return { ...obj, enabled: true, preset, tools: p.tools, permissions: p.permissions };
}

// ─── Summary ────────────────────────────────────────────────────────────────────

/** One line, e.g. "contents: write, issues: write · 12 tool patterns". */
export function accessSummary(
  limit: Pick<McpAccessLimit, "tools" | "permissions" | "git_read">,
  githubApp: boolean,
): string {
  const parts: string[] = [];
  if (githubApp) {
    const perms = limit.permissions;
    if (perms == null) parts.push("all App permissions");
    else {
      // Writes first: they are what the reader looks for.
      const entries = Object.entries(perms)
        .sort(([a, la], [b, lb]) => (la === lb ? a.localeCompare(b) : la === "write" ? -1 : 1));
      parts.push(entries.length ? entries.map(([k, lvl]) => `${k}: ${lvl}`).join(", ") : "no App permissions");
    }
  }
  const tools = limit.tools;
  if (tools == null) parts.push("all tools");
  else parts.push(tools.length === 0 ? "no tools" : `${tools.length} tool pattern${tools.length === 1 ? "" : "s"}`);
  if (githubApp && limit.git_read === false) parts.push("no clone");
  return parts.join(" · ");
}

// ─── Per-use narrowing ──────────────────────────────────────────────────────────

export type StepAccessChoice = "inherit" | "read_write" | "read_only" | "issues" | "custom" | "deny";

export const STEP_CHOICES: StepAccessChoice[] = ["inherit", "read_write", "read_only", "issues", "custom", "deny"];

export const STEP_CHOICE_LABELS: Record<StepAccessChoice, string> = {
  inherit: "Inherit (agent's access)",
  read_write: "Read & write",
  read_only: "Read-only",
  issues: "Issues only",
  custom: "Custom",
  deny: "Deny",
};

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
  presets?: McpServerPresets | null,
): McpAccessMap | undefined {
  const next: McpAccessMap = { ...(map ?? {}) };
  const current = next[server];
  if (choice === "inherit") delete next[server];
  else if (choice === "deny") next[server] = null;
  else if (choice === "custom") {
    const now = effectiveLimit(current ?? undefined, presets);
    next[server] = { ...(current ?? {}), preset: "custom", tools: now.tools, permissions: now.permissions };
  } else {
    const p = presetLimits(presets, choice);
    next[server] = { ...(current ?? {}), preset: choice, tools: p.tools, permissions: p.permissions };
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

export const PERMISSION_LEVELS: Array<McpPermissionLevel | "none"> = ["none", "read", "write"];
