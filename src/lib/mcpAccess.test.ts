import { describe, it, expect } from "vitest";
import {
  FALLBACK_GITHUB_PRESETS,
  accessSummary,
  agentPresetOptions,
  applyServerToggles,
  effectiveLimit,
  enabledServers,
  fallbackServerInfo,
  serverEnabled,
  serverInfo,
  serverPreset,
  stepChoice,
  stepChoiceOptions,
  withEnabled,
  withPreset,
  withStepChoice,
  withheldReason,
} from "./mcpAccess";
import type { McpAccessCatalogue, McpServerAccess } from "./types";

const GH = fallbackServerInfo("github");

const CATALOGUE: McpAccessCatalogue = {
  integrations: [
    {
      name: "github", enabled: true, auth: "github_app", transport: "streamable_http", brokered: true,
      allowed_tools: null, git_read: true,
      presets: {
        full: { tools: null, permissions: null, git_read: true },
        read_write: { tools: null, permissions: { contents: "write" }, git_read: true },
        read_only: { tools: ["only_this"], permissions: { contents: "read" }, git_read: true },
        issues: { tools: ["get_issue*"], permissions: { issues: "write", metadata: "read" }, git_read: false },
      },
    },
    {
      name: "sentry", enabled: true, auth: "bearer", transport: "streamable_http", brokered: true,
      allowed_tools: null, git_read: false, presets: { full: { tools: null, permissions: null, git_read: false } },
    },
    {
      name: "blender", enabled: true, auth: null, transport: "stdio", brokered: false,
      allowed_tools: null, git_read: false, presets: { full: { tools: null, permissions: null, git_read: false } },
    },
  ],
  preset_names: ["full", "read_write", "read_only", "issues", "custom"],
  permission_levels: ["read", "write"],
  github_app_permissions: { source: "installation", permissions: { contents: "write", issues: "read", metadata: "read" }, names: ["contents", "issues", "metadata"] },
};

describe("agent MCP access", () => {
  it("reads legacy true as Full and false as off", () => {
    expect(serverEnabled(true)).toBe(true);
    expect(serverPreset(true)).toBe("full");
    expect(effectiveLimit(true, GH)).toEqual({ tools: null, permissions: null, git_read: true });
    expect(serverEnabled(false)).toBe(false);
    expect(serverEnabled(undefined)).toBe(false);
    expect(serverEnabled({ preset: "read_only" })).toBe(true);
    expect(serverEnabled({ enabled: false, preset: "read_only" })).toBe(false);
  });

  it("writes the preset's tools, permissions and clone flag; Full as true", () => {
    expect(withPreset(true, "issues", GH)).toEqual({
      enabled: true, preset: "issues",
      tools: FALLBACK_GITHUB_PRESETS.issues.tools, permissions: FALLBACK_GITHUB_PRESETS.issues.permissions, git_read: false,
    });
    expect(withPreset(true, "read_only", GH)).toMatchObject({ git_read: true });
    expect(withPreset({ enabled: true, preset: "issues", tools: [], permissions: {}, git_read: false }, "full", GH)).toBe(true);
  });

  it("keeps unknown fields when changing level", () => {
    const stored = { enabled: true, preset: "issues", git_read: false, future: 1 } as McpServerAccess;
    expect(withPreset(stored, "read_write", GH)).toMatchObject({ future: 1, git_read: true, preset: "read_write" });
    expect(withPreset(stored, "full", GH)).toMatchObject({ future: 1, git_read: true, preset: "full", tools: null, permissions: null });
    expect(withEnabled(stored, false)).toMatchObject({ future: 1, enabled: false });
    expect(withEnabled(true, false)).toBe(false);
  });

  it("starts Custom from the current access", () => {
    expect(withPreset({ enabled: true, preset: "issues" }, "custom", GH)).toEqual({
      enabled: true, preset: "custom",
      tools: FALLBACK_GITHUB_PRESETS.issues.tools, permissions: FALLBACK_GITHUB_PRESETS.issues.permissions, git_read: false,
    });
  });

  it("summarises the effective access in one line, and says when it is withheld", () => {
    expect(accessSummary({ tools: null, permissions: null }, true)).toBe("all App permissions · all tools");
    expect(accessSummary({ tools: ["a", "b"], permissions: { issues: "write", contents: "write", metadata: "read" } }, true))
      .toBe("contents: write, issues: write, metadata: read · 2 tool patterns");
    expect(accessSummary({ tools: ["a"], permissions: { contents: "read" }, git_read: false }, true))
      .toBe("contents: read · 1 tool pattern · no clone");
    expect(accessSummary({ tools: null, permissions: { contents: "read" } }, false)).toBe("all tools");
    expect(withheldReason({ tools: [], permissions: null }, true)).toMatch(/empty tool list/);
    expect(withheldReason({ tools: null, permissions: {} }, true)).toMatch(/No GitHub App permission/);
    expect(accessSummary({ tools: [], permissions: null }, true)).toMatch(/withheld/);
  });

  it("lists enabled servers of an MCP addon", () => {
    expect(enabledServers([{ type: "mcp", servers: { github: { preset: "read_only" }, blender: false, sentry: true } }]))
      .toEqual(["github", "sentry"]);
  });

  it("applies canvas on/off toggles without dropping levels", () => {
    const stored = { github: { enabled: true, preset: "read_only" } as McpServerAccess, sentry: true };
    expect(applyServerToggles(stored, { github: true, sentry: false, blender: true })).toEqual({
      github: { enabled: true, preset: "read_only" }, sentry: false, blender: true,
    });
    expect(applyServerToggles(stored, { github: false }).github).toEqual({ enabled: false, preset: "read_only" });
  });
});

describe("catalogue", () => {
  it("takes presets, brokering and the App's permissions from the backend", () => {
    const gh = serverInfo(CATALOGUE, "github");
    expect(gh.brokered).toBe(true);
    expect(gh.permissions_available).toEqual(["contents", "issues", "metadata"]);
    expect(gh.app_permissions).toEqual({ contents: "write", issues: "read", metadata: "read" });
    expect(agentPresetOptions(gh)).toEqual(["full", "read_write", "read_only", "issues", "custom"]);
    expect(withPreset(true, "read_only", gh)).toMatchObject({ tools: ["only_this"], permissions: { contents: "read" } });
  });

  it("offers a brokered non-GitHub server Full or Custom, an unbrokered one Full only", () => {
    expect(agentPresetOptions(serverInfo(CATALOGUE, "sentry"))).toEqual(["full", "custom"]);
    expect(stepChoiceOptions(serverInfo(CATALOGUE, "sentry"))).toEqual(["inherit", "custom", "deny"]);
    expect(agentPresetOptions(serverInfo(CATALOGUE, "blender"))).toEqual(["full"]);
    expect(stepChoiceOptions(serverInfo(CATALOGUE, "blender"))).toEqual(["inherit", "deny"]);
  });

  it("uses the static name list when the App can't be asked", () => {
    const info = serverInfo({ ...CATALOGUE, github_app_permissions: { source: "static", permissions: null, names: ["contents", "workflows"] } }, "github");
    expect(info.permissions_available).toEqual(["contents", "workflows"]);
    expect(info.app_permissions).toBeNull();
  });

  it("falls back for an older backend: GitHub servers brokered, others Full/Off", () => {
    expect(serverInfo(null, "github")).toMatchObject({ auth: "github_app", brokered: true });
    expect(agentPresetOptions(serverInfo(null, "github"))).toContain("issues");
    expect(serverInfo(null, "blender")).toMatchObject({ auth: null, brokered: false });
    expect(agentPresetOptions(serverInfo(null, "blender"))).toEqual(["full"]);
    expect(fallbackServerInfo("blender", "github_app").auth).toBe("github_app");
  });
});

describe("per-use narrowing", () => {
  it("inherits without a key, denies with null", () => {
    expect(stepChoice(undefined, "github")).toBe("inherit");
    const denied = withStepChoice(undefined, "github", "deny", GH);
    expect(denied).toEqual({ github: null });
    expect(stepChoice(denied, "github")).toBe("deny");
    expect(withStepChoice(denied, "github", "inherit", GH)).toBeUndefined();
  });

  it("writes a preset limit with its clone flag and keeps other servers", () => {
    const next = withStepChoice({ sentry: null }, "github", "issues", GH);
    expect(next).toEqual({
      sentry: null,
      github: { preset: "issues", tools: FALLBACK_GITHUB_PRESETS.issues.tools, permissions: FALLBACK_GITHUB_PRESETS.issues.permissions, git_read: false },
    });
    expect(stepChoice(next, "github")).toBe("issues");
    expect(stepChoice({ github: { tools: ["x"] } }, "github")).toBe("custom");
  });
});
