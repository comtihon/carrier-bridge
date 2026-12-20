import { describe, it, expect } from "vitest";
import {
  FALLBACK_PRESETS,
  accessSummary,
  effectiveLimit,
  enabledServers,
  fallbackServerPresets,
  serverEnabled,
  serverPreset,
  stepChoice,
  withEnabled,
  withPreset,
  withStepChoice,
} from "./mcpAccess";
import type { McpServerAccess } from "./types";

const GH = fallbackServerPresets("github");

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

  it("writes the object form for a level, and true for Full", () => {
    expect(withPreset(true, "read_only", GH)).toEqual({
      enabled: true, preset: "read_only",
      tools: FALLBACK_PRESETS.read_only.tools, permissions: FALLBACK_PRESETS.read_only.permissions,
    });
    expect(withPreset({ enabled: true, preset: "issues", tools: [], permissions: {} }, "full", GH)).toBe(true);
  });

  it("keeps unknown fields and a disabled clone when changing level", () => {
    const stored = { enabled: true, preset: "issues", git_read: false, future: 1 } as McpServerAccess;
    expect(withPreset(stored, "read_write", GH)).toMatchObject({ future: 1, git_read: false, preset: "read_write" });
    // Full cannot be plain `true` without losing them.
    expect(withPreset(stored, "full", GH)).toMatchObject({ future: 1, git_read: false, preset: "full", tools: null, permissions: null });
    expect(withEnabled(stored, false)).toMatchObject({ future: 1, enabled: false });
    expect(withEnabled(true, false)).toBe(false);
  });

  it("starts Custom from the current access", () => {
    const next = withPreset({ enabled: true, preset: "issues" }, "custom", GH);
    expect(next).toEqual({ enabled: true, preset: "custom", tools: FALLBACK_PRESETS.issues.tools, permissions: FALLBACK_PRESETS.issues.permissions });
  });

  it("summarises the effective access in one line", () => {
    expect(accessSummary({ tools: null, permissions: null }, true)).toBe("all App permissions · all tools");
    expect(accessSummary({ tools: ["a", "b"], permissions: { contents: "write", issues: "write" } }, true))
      .toBe("contents: write, issues: write · 2 tool patterns");
    expect(accessSummary({ tools: ["a"], permissions: { contents: "read" }, git_read: false }, true))
      .toBe("contents: read · 1 tool pattern · no clone");
    expect(accessSummary({ tools: null, permissions: { contents: "read" } }, false)).toBe("all tools");
  });

  it("lists enabled servers of an MCP addon", () => {
    expect(enabledServers([{ type: "mcp", servers: { github: { preset: "read_only" }, blender: false, sentry: true } }]))
      .toEqual(["github", "sentry"]);
  });

  it("treats only GitHub servers as GitHub App servers in the fallback", () => {
    expect(fallbackServerPresets("github").auth).toBe("github_app");
    expect(fallbackServerPresets("blender").auth).toBeNull();
    expect(fallbackServerPresets("blender", "github_app").auth).toBe("github_app");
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

  it("writes a preset limit and keeps other servers", () => {
    const next = withStepChoice({ sentry: null }, "github", "issues", GH);
    expect(next).toEqual({
      sentry: null,
      github: { preset: "issues", tools: FALLBACK_PRESETS.issues.tools, permissions: FALLBACK_PRESETS.issues.permissions },
    });
    expect(stepChoice(next, "github")).toBe("issues");
    expect(stepChoice({ github: { tools: ["x"] } }, "github")).toBe("custom");
  });
});
