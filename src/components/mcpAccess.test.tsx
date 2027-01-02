/**
 * Per-agent MCP access levels (agent editor) and their narrowing per workflow
 * use (static agent step, dynamic step, dynamic pool entry).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/hooks/useLlmProviders", () => ({ useLlmProviders: () => ({ providers: [], defaultProvider: null }) }));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

const githubAgent = {
  id: "coder", name: "Coder", description: "Writes code", default_runtime: "k8s",
  agent_input: {}, image: null, helm_chart: null, helm_values: {},
  addons: [{ type: "mcp", servers: { github: true, blender: false } }],
};

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listMcpIntegrations: vi.fn(),
    listAgentTools: vi.fn(async () => []),
    listDatasources: vi.fn(async () => []),
    listMcpAccessPresets: vi.fn(),
    listAgents: vi.fn(async () => [githubAgent]),
    getAgent: vi.fn(async () => githubAgent),
    updateAgent: vi.fn(),
    getCurrentUser: vi.fn(async () => ({ sub: "u-me", name: "Me", is_admin: false, auth_enabled: true })),
  };
});

import * as api from "@/lib/api";
import type { AgentAddonEntry } from "@/lib/api";
import type { EditableWorkflowDefinition, McpAccessCatalogue } from "@/lib/types";
import { AddonsEditor } from "./AddonsEditor";
import { AgentStepMcpAccess } from "./McpAccessEditor";
import { DynamicWorkflowEditor } from "./dynamic/DynamicWorkflowEditor";
import { AgentModal, apiStepToConfig, configToApiStep } from "./WorkflowEditor";
import { FALLBACK_GITHUB_PRESETS } from "@/lib/mcpAccess";

const fresh = (ui: React.ReactElement) =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>);

/** AddonsEditor holding its own state, reporting each change. */
function Harness({ initial, onChange }: { initial: AgentAddonEntry[]; onChange: (v: AgentAddonEntry[]) => void }) {
  const [value, setValue] = React.useState(initial);
  return <AddonsEditor value={value} onChange={(v) => { setValue(v); onChange(v); }} />;
}

const lastServers = (fn: ReturnType<typeof vi.fn>) => {
  const addons = fn.mock.calls[fn.mock.calls.length - 1][0] as AgentAddonEntry[];
  const mcp = addons.find((a) => a.type === "mcp");
  return mcp && mcp.type === "mcp" ? mcp.servers : undefined;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listMcpIntegrations).mockResolvedValue([
    { name: "github", enabled: true, transport: "streamable_http", configured: true },
    { name: "blender", enabled: true, transport: "stdio", configured: true },
  ]);
  vi.mocked(api.listMcpAccessPresets).mockResolvedValue(null);
});

describe("agent editor: MCP access level", () => {
  it("reads legacy true as Full", async () => {
    fresh(<Harness initial={[{ type: "mcp", servers: { github: true } }]} onChange={vi.fn()} />);
    const select = await screen.findByRole("combobox", { name: "Access for github" });
    expect(select).toHaveValue("full");
    expect(screen.getByTestId("mcp-summary-github")).toHaveTextContent("all App permissions · all tools");
    // A server that is off has no level to pick.
    expect(screen.queryByRole("combobox", { name: "Access for blender" })).toBeNull();
  });

  it("writes the object form when a level is picked", async () => {
    const onChange = vi.fn();
    fresh(<Harness initial={[{ type: "mcp", servers: { github: true } }]} onChange={onChange} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Access for github" }), { target: { value: "read_only" } });
    expect(lastServers(onChange)).toEqual({
      github: {
        enabled: true, preset: "read_only", git_read: true,
        tools: FALLBACK_GITHUB_PRESETS.read_only.tools, permissions: FALLBACK_GITHUB_PRESETS.read_only.permissions,
      },
    });
    expect(screen.getByTestId("mcp-summary-github")).toHaveTextContent("contents: read");
    expect(screen.getByTestId("mcp-summary-github")).toHaveTextContent("4 tool patterns");
  });

  it("edits permissions, tool globs and clone in the Custom editor, keeping unknown fields", async () => {
    const onChange = vi.fn();
    fresh(<Harness
      initial={[{ type: "mcp", servers: { github: { enabled: true, preset: "custom", tools: null, permissions: { metadata: "read" }, future: "x" } as never } }]}
      onChange={onChange} />);
    const custom = await screen.findByTestId("mcp-custom-github");
    fireEvent.change(within(custom).getByRole("combobox", { name: "contents permission for github" }), { target: { value: "write" } });
    expect(lastServers(onChange)?.github).toMatchObject({ preset: "custom", future: "x", permissions: { metadata: "read", contents: "write" } });

    fireEvent.click(within(custom).getByRole("checkbox", { name: "Limit tools for github" }));
    fireEvent.change(within(custom).getByRole("textbox", { name: "Tool patterns for github" }), { target: { value: "get_*\nlist_*\n" } });
    expect(lastServers(onChange)?.github).toMatchObject({ tools: ["get_*", "list_*"] });

    fireEvent.click(within(custom).getByRole("checkbox", { name: "Allow read-only clone" }));
    expect(lastServers(onChange)?.github).toMatchObject({ git_read: false, enabled: true });
    expect(screen.getByTestId("mcp-summary-github")).toHaveTextContent("contents: write, metadata: read · 2 tool patterns · no clone");
  });

  it("uses the backend's catalogue: presets, App ceiling, unbrokered servers", async () => {
    const catalogue: McpAccessCatalogue = {
      integrations: [
        {
          name: "github", enabled: true, auth: "github_app", transport: "streamable_http", brokered: true, allowed_tools: null, git_read: true,
          presets: {
            full: { tools: null, permissions: null, git_read: true },
            read_only: { tools: ["only_this"], permissions: { contents: "read" }, git_read: true },
          },
        },
        {
          name: "blender", enabled: true, auth: null, transport: "stdio", brokered: false, allowed_tools: null, git_read: false,
          presets: { full: { tools: null, permissions: null, git_read: false } },
        },
      ],
      github_app_permissions: { source: "installation", permissions: { contents: "read", issues: "write" }, names: ["contents", "issues"] },
    };
    vi.mocked(api.listMcpAccessPresets).mockResolvedValue(catalogue);
    const onChange = vi.fn();
    fresh(<Harness initial={[{ type: "mcp", servers: { github: true, blender: true } }]} onChange={onChange} />);
    await waitFor(() => expect(api.listMcpAccessPresets).toHaveBeenCalled());
    // Unbrokered: Full/Off only, no level select.
    await screen.findByText("Full (not brokered: cannot be narrowed)");
    const select = screen.getByRole("combobox", { name: "Access for github" });
    // Only the presets the backend offers (no Read & write / Issues only here).
    await waitFor(() => expect(within(select).queryByRole("option", { name: "Issues only" })).toBeNull());
    expect(screen.queryByRole("combobox", { name: "Access for blender" })).toBeNull();

    fireEvent.change(select, { target: { value: "read_only" } });
    expect(lastServers(onChange)?.github).toMatchObject({ tools: ["only_this"], permissions: { contents: "read" } });

    // Custom: only the App's permissions, levels capped at the App's.
    fireEvent.change(select, { target: { value: "custom" } });
    const custom = screen.getByTestId("mcp-custom-github");
    expect(within(custom).queryByRole("combobox", { name: "metadata permission for github" })).toBeNull();
    const contents = within(custom).getByRole("combobox", { name: "contents permission for github" });
    expect(within(contents).getByRole("option", { name: "write" })).toBeDisabled();
    const issues = within(custom).getByRole("combobox", { name: "issues permission for github" });
    expect(within(issues).getByRole("option", { name: "write" })).toBeEnabled();
  });

  it("warns when the custom level withholds the server", async () => {
    fresh(<Harness
      initial={[{ type: "mcp", servers: { github: { enabled: true, preset: "custom", tools: null, permissions: null } } }]}
      onChange={vi.fn()} />);
    const custom = await screen.findByTestId("mcp-custom-github");
    expect(within(custom).queryByRole("alert")).toBeNull();
    fireEvent.click(within(custom).getByRole("checkbox", { name: "Limit tools for github" }));
    expect(within(custom).getByRole("alert")).toHaveTextContent(/empty tool list withholds/);
    expect(screen.getByTestId("mcp-summary-github")).toHaveTextContent("withheld");
  });
});

describe("agent save", () => {
  it("shows the backend's 422 for invalid addons", async () => {
    vi.mocked(api.updateAgent).mockRejectedValue(new api.ApiError(422, "invalid addons: mcp.github.permissions.contents: bad level"));
    render(<AgentModal agent={{ ...githubAgent, addons: [{ type: "mcp", servers: { github: true } }] } as never} onSave={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText(/invalid addons: mcp.github.permissions.contents: bad level/)).toBeInTheDocument();
  });
});

describe("presets endpoint", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("falls back (null) on 404 from an older backend", async () => {
    const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not Found", { status: 404 })));
    await expect(actual.listMcpAccessPresets()).resolves.toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 500 })));
    await expect(actual.listMcpAccessPresets()).rejects.toThrow();
  });
});

describe("static agent step: narrowing", () => {
  it("writes, denies and clears mcp_access", async () => {
    const onChange = vi.fn();
    const { rerender } = fresh(<AgentStepMcpAccess agentId="coder" overrides={undefined} value={undefined} onChange={onChange} />);
    const select = await screen.findByRole("combobox", { name: "Access for github in this step" });
    expect(select).toHaveValue("inherit");
    expect(screen.getByText(/Can only restrict/)).toBeInTheDocument();
    expect(screen.getByText(/Agent has: Full/)).toBeInTheDocument();

    fireEvent.change(select, { target: { value: "read_only" } });
    expect(onChange).toHaveBeenLastCalledWith({ github: expect.objectContaining({ preset: "read_only" }) });

    fireEvent.change(select, { target: { value: "deny" } });
    expect(onChange).toHaveBeenLastCalledWith({ github: null });

    rerender(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <AgentStepMcpAccess agentId="coder" overrides={undefined} value={{ github: null }} onChange={onChange} />
    </SWRConfig>);
    fireEvent.change(await screen.findByRole("combobox", { name: "Access for github in this step" }), { target: { value: "inherit" } });
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it("round-trips mcp_access on the agent step and omits it when empty", () => {
    const step = { id: "a", type: "claude-agent", name: "A", agent_id: "coder", mcp_access: { github: null, sentry: { preset: "read_only", tools: ["get_*"], permissions: null } } };
    expect(configToApiStep(apiStepToConfig(step))).toMatchObject({ mcp_access: step.mcp_access });
    const cleared = { ...apiStepToConfig(step), mcp_access: undefined };
    expect(configToApiStep(cleared)).not.toHaveProperty("mcp_access");
  });
});

describe("dynamic workflow: narrowing", () => {
  function dynWorkflow(): EditableWorkflowDefinition {
    return {
      id: "w1", name: "Dyn", description: "", edges: [],
      nodes: [{
        id: "orchestrator", type: "dynamic", name: "Orchestrator",
        dynamic: {
          agent_pool: [{ agent_id: "coder", max_instances: 1, categories: [], future_pool: 1 } as never],
          future_step: "keep",
        } as never,
      }],
    };
  }

  it("narrows at step level and per pool entry, keeping unknown fields", async () => {
    const onSave = vi.fn();
    fresh(<DynamicWorkflowEditor workflow={dynWorkflow()} onSave={onSave} />);

    fireEvent.change(await screen.findByRole("combobox", { name: "Access for github in every job" }), { target: { value: "issues" } });

    fireEvent.click(screen.getByRole("button", { name: /GitHub\/MCP access \(narrow for this workflow\)/ }));
    fireEvent.change(screen.getByRole("combobox", { name: "Access for github in Coder in this workflow" }), { target: { value: "deny" } });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const saved = onSave.mock.calls[0][0] as EditableWorkflowDefinition;
    const dyn = saved.nodes.find((n) => n.type === "dynamic")?.dynamic as unknown as Record<string, unknown>;
    expect(dyn.mcp_access).toEqual({ github: expect.objectContaining({ preset: "issues" }) });
    expect(dyn.future_step).toBe("keep");
    expect((dyn.agent_pool as Array<Record<string, unknown>>)[0]).toMatchObject({ agent_id: "coder", mcp_access: { github: null }, future_pool: 1 });
  });

  it("clears the pool entry's mcp_access when set back to inherit", async () => {
    const wf = dynWorkflow();
    const node = wf.nodes[0];
    if (node.dynamic) node.dynamic.agent_pool[0].mcp_access = { github: null };
    const onSave = vi.fn();
    fresh(<DynamicWorkflowEditor workflow={wf} onSave={onSave} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Access for github in Coder in this workflow" }), { target: { value: "inherit" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const saved = onSave.mock.calls[0][0] as EditableWorkflowDefinition;
    expect(saved.nodes[0].dynamic?.agent_pool[0]).not.toHaveProperty("mcp_access");
    expect(saved.nodes[0].dynamic).not.toHaveProperty("mcp_access");
  });
});
