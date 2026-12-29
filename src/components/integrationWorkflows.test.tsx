/**
 * Integration-managed workflows: the default-workflows section of an
 * integration's admin page (list, on/off, open, recreate with confirmation,
 * 403), the Duplicate dialog and card action, and the gbrain nodes offered
 * only when the backend's step-type catalogue lists them.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/hooks/useLlmProviders", () => ({
  useLlmProviders: () => ({ providers: [], defaultProvider: null, getDefaultModel: () => "", isLoading: false, error: null }),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listDefaultWorkflows: vi.fn(),
    recreateDefaultWorkflows: vi.fn(),
    setWorkflowEnabled: vi.fn(),
    duplicateWorkflow: vi.fn(),
    listStepTypes: vi.fn(async () => null),
    listBrains: vi.fn(async () => ({ brains: [], can_configure: false, legacy: false, unknown: false })),
    checkBrainHealth: vi.fn(async () => ({ status: "not_configured", detail: null })),
    checkSentryHealth: vi.fn(async () => ({ status: "not_configured", detail: null })),
    listAgents: vi.fn(async () => []),
    listDatasources: vi.fn(async () => []),
    listEvents: vi.fn(async () => []),
    listMcpIntegrations: vi.fn(async () => []),
    listAgentTools: vi.fn(async () => []),
    listConfigKeys: vi.fn(async () => []),
    listServiceIdentities: vi.fn(async () => ({ enabled: false, identities: [], default_identity: null, error: null })),
  };
});

import * as api from "@/lib/api";
import { ApiError } from "@/lib/api";
import type { DefaultWorkflowEntry, EditableNodeConfig, EditableWorkflowDefinition, WorkflowDefinition } from "@/lib/types";
import { IntegrationDefaultWorkflows } from "./admin/IntegrationDefaultWorkflows";
import { GbrainDefaultWorkflows } from "./admin/GbrainAdmin";
import { DuplicateWorkflowDialog } from "./IntegrationWorkflows";
import { WorkflowDefinitionCard } from "./Dashboard";
import { WorkflowEditor, apiStepToConfig, configToApiStep } from "./WorkflowEditor";

const fresh = (ui: React.ReactNode) =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>);

const entries: DefaultWorkflowEntry[] = [
  { default_key: "embed-backfill", workflow_id: "gbrain-embed", state: "default", enabled: false },
  { default_key: "dream", workflow_id: "gbrain-dream", state: "modified", enabled: true },
  { default_key: "lint", workflow_id: null, state: "missing", enabled: false },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listStepTypes).mockResolvedValue(null);
});

// ─── default workflows on the admin page ──────────────────────────────────────

describe("IntegrationDefaultWorkflows", () => {
  it("lists every default with its state, on/off and a link", async () => {
    vi.mocked(api.listDefaultWorkflows).mockResolvedValue(entries);
    const onOpen = vi.fn();
    fresh(<IntegrationDefaultWorkflows integration="gbrain" onOpenWorkflow={onOpen} />);

    const dream = await screen.findByTestId("default-workflow-dream");
    expect(within(dream).getByText("Modified")).toBeInTheDocument();
    expect(within(screen.getByTestId("default-workflow-embed-backfill")).getByText("Default")).toBeInTheDocument();
    const missing = screen.getByTestId("default-workflow-lint");
    expect(within(missing).getByText("Missing")).toBeInTheDocument();
    // A missing default has nothing to switch or open.
    expect(within(missing).queryByRole("button")).toBeNull();

    fireEvent.click(within(dream).getByRole("button", { name: "Open dream" }));
    expect(onOpen).toHaveBeenCalledWith("gbrain-dream");
    expect(api.listDefaultWorkflows).toHaveBeenCalledWith("gbrain", undefined);
  });

  it("switches a default on", async () => {
    vi.mocked(api.listDefaultWorkflows).mockResolvedValue(entries);
    vi.mocked(api.setWorkflowEnabled).mockResolvedValue({} as never);
    fresh(<IntegrationDefaultWorkflows integration="gbrain" />);

    fireEvent.click(await screen.findByRole("button", { name: "Enable embed-backfill" }));
    await waitFor(() => expect(api.setWorkflowEnabled).toHaveBeenCalledWith("gbrain-embed", true));
  });

  it("recreates only after the confirmation, which says copies are kept", async () => {
    vi.mocked(api.listDefaultWorkflows).mockResolvedValue(entries);
    vi.mocked(api.recreateDefaultWorkflows).mockResolvedValue({ recreated: ["gbrain-embed", "gbrain-dream"], created: ["gbrain-lint"] });
    fresh(<IntegrationDefaultWorkflows integration="gbrain" />);

    fireEvent.click(await screen.findByRole("button", { name: /Recreate default workflows/ }));
    const dialog = screen.getByRole("dialog", { name: "Recreate default workflows?" });
    expect(within(dialog).getByText(/keeps whether it is switched on or off/)).toBeInTheDocument();
    expect(within(dialog).getByText(/never touched/)).toBeInTheDocument();
    expect(api.recreateDefaultWorkflows).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Recreate" }));
    await waitFor(() => expect(api.recreateDefaultWorkflows).toHaveBeenCalledWith("gbrain", undefined));
    expect(await screen.findByText("Reset 2 and created 1 default workflows.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes the confirmation with Escape without recreating", async () => {
    vi.mocked(api.listDefaultWorkflows).mockResolvedValue(entries);
    fresh(<IntegrationDefaultWorkflows integration="gbrain" />);
    fireEvent.click(await screen.findByRole("button", { name: /Recreate default workflows/ }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.recreateDefaultWorkflows).not.toHaveBeenCalled();
  });

  it("shows name, description and an available update", async () => {
    vi.mocked(api.listDefaultWorkflows).mockResolvedValue([{
      default_key: "embed-backfill", workflow_id: "gbrain-embed", state: "default", enabled: false,
      name: "Embedding backfill", description: "Embeds chunks still missing a vector.",
      pack_version: "3", installed_version: "2", scope: "global",
    }]);
    fresh(<IntegrationDefaultWorkflows integration="gbrain" />);
    const row = await screen.findByTestId("default-workflow-embed-backfill");
    expect(within(row).getByText("Embedding backfill")).toBeInTheDocument();
    expect(within(row).getByText("Embeds chunks still missing a vector.")).toBeInTheDocument();
    expect(within(row).getByTestId("default-workflow-embed-backfill-update")).toHaveTextContent("Update available — recreate");
  });

  it("marks a workflow shared by a server, its left-over copies and what a recreate switched on", async () => {
    vi.mocked(api.listDefaultWorkflows).mockResolvedValue([
      { default_key: "embed", workflow_id: "gbrain-embed--t1", state: "default", enabled: true, scope: "t1", per_server: true, duplicates: ["gbrain-embed--t2"] },
      { default_key: "sync", workflow_id: "gbrain-sync", state: "default", enabled: true, scope: "global", per_server: true },
      { default_key: "dream", workflow_id: "gbrain-dream", state: "default", enabled: true, scope: "global" },
    ]);
    vi.mocked(api.recreateDefaultWorkflows).mockResolvedValue({ recreated: ["gbrain-sync"], created: [], switched_on: ["gbrain-sync"] });
    fresh(<IntegrationDefaultWorkflows integration="gbrain" />);
    const embed = await screen.findByTestId("default-workflow-embed");
    expect(within(embed).getByText("One per server, in another brain")).toBeInTheDocument();
    expect(embed).toHaveTextContent("Left-over copies, can be deleted: gbrain-embed--t2");
    expect(within(screen.getByTestId("default-workflow-sync")).getByText("One per server")).toBeInTheDocument();
    expect(screen.getByTestId("default-workflow-dream")).not.toHaveTextContent(/per server|copies/);

    fireEvent.click(screen.getByRole("button", { name: /Recreate default workflows/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Recreate" }));
    expect(await screen.findByText(/Reset 1 and created 0 .* Switched on, .*: gbrain-sync\./)).toBeInTheDocument();
  });

  it("says to connect the integration first on a 409", async () => {
    vi.mocked(api.listDefaultWorkflows).mockRejectedValue(new ApiError(409, "gbrain is not configured for global"));
    fresh(<IntegrationDefaultWorkflows integration="gbrain" />);
    expect(await screen.findByTestId("default-workflows-not-configured")).toHaveTextContent(/Connect gbrain first/);
    expect(screen.queryByRole("button", { name: /Recreate/ })).toBeNull();
  });

  it("explains a 403 instead of failing, and offers no recreate", async () => {
    vi.mocked(api.listDefaultWorkflows).mockRejectedValue(new ApiError(403, "Forbidden"));
    fresh(<IntegrationDefaultWorkflows integration="gbrain" />);
    expect(await screen.findByTestId("default-workflows-forbidden")).toHaveTextContent(/Only admins/);
    expect(screen.queryByRole("button", { name: /Recreate/ })).toBeNull();
  });
});

describe("GbrainDefaultWorkflows (one set per brain)", () => {
  const brain = (over: Partial<import("@/lib/api").BrainEntry>) => ({
    id: "global", scope: "global" as const, team_id: null, team_name: null, name: "Default", source: null,
    status: "ok" as const, detail: null, write_namespace: "carrier", ...over,
  });

  it("lists each team brain's defaults with team_id, and a 409 on one does not hide another", async () => {
    vi.mocked(api.listDefaultWorkflows).mockImplementation(async (_i, teamId) => {
      if (teamId === "t-broken") throw new ApiError(409, "gbrain is not configured for team t-broken");
      return [{ default_key: `sync-${teamId}`, workflow_id: `gbrain-sync-${teamId}`, state: "default", enabled: false }];
    });
    vi.mocked(api.recreateDefaultWorkflows).mockResolvedValue({ recreated: ["gbrain-sync-t-sc"], created: [] });
    fresh(<GbrainDefaultWorkflows overview={{
      brains: [
        brain({ id: "team:t-sc", scope: "team", team_id: "t-sc", team_name: "SupplyCommander", name: "SupplyCommander" }),
        brain({ id: "team:t-broken", scope: "team", team_id: "t-broken", team_name: "Broken", name: "Broken" }),
      ],
      can_configure: true, legacy: false, unknown: false,
    }} />);

    // No global brain: no global section, and no call without team_id.
    expect(await screen.findByTestId("default-workflow-sync-t-sc")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Global brain" })).toBeNull();
    expect(api.listDefaultWorkflows).toHaveBeenCalledWith("gbrain", "t-sc");
    expect(api.listDefaultWorkflows).toHaveBeenCalledWith("gbrain", "t-broken");
    expect(api.listDefaultWorkflows).not.toHaveBeenCalledWith("gbrain", undefined);
    const broken = screen.getByTestId("gbrain-default-workflows-t-broken");
    expect(await within(broken).findByTestId("default-workflows-not-configured")).toBeInTheDocument();

    const sc = screen.getByTestId("gbrain-default-workflows-t-sc");
    fireEvent.click(within(sc).getByRole("button", { name: "Recreate default workflows (Team brain: SupplyCommander)" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Recreate" }));
    await waitFor(() => expect(api.recreateDefaultWorkflows).toHaveBeenCalledWith("gbrain", "t-sc"));
  });

  it("shows the global brain's defaults without team_id when it is configured", async () => {
    vi.mocked(api.listDefaultWorkflows).mockResolvedValue(entries);
    fresh(<GbrainDefaultWorkflows overview={{ brains: [brain({})], can_configure: true, legacy: false, unknown: false }} />);
    expect(await screen.findByTestId("default-workflow-dream")).toBeInTheDocument();
    expect(api.listDefaultWorkflows).toHaveBeenCalledWith("gbrain", undefined);
  });
});

// ─── duplicate ────────────────────────────────────────────────────────────────

describe("Duplicate workflow", () => {
  it("creates the copy under the typed name and says it starts disabled", async () => {
    const copy = { id: "gbrain-dream-copy", name: "Dream mine", description: "", steps: [] };
    vi.mocked(api.duplicateWorkflow).mockResolvedValue(copy);
    const onDuplicated = vi.fn();
    render(<DuplicateWorkflowDialog
      workflow={{ id: "gbrain-dream", name: "Dream", integration: "gbrain", managed_by: "integration:gbrain" }}
      onClose={vi.fn()} onDuplicated={onDuplicated} />);

    expect(screen.getByTestId("duplicate-disabled-note")).toHaveTextContent(/starts disabled/);
    expect(screen.getByTestId("duplicate-disabled-note")).toHaveTextContent(/never touches it/);
    const name = screen.getByLabelText("Name of the copy");
    expect(name).toHaveValue("Dream (copy)");
    fireEvent.change(name, { target: { value: "Dream mine" } });
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));

    await waitFor(() => expect(onDuplicated).toHaveBeenCalledWith(copy));
    expect(api.duplicateWorkflow).toHaveBeenCalledWith("gbrain-dream", "Dream mine");
  });

  it("shows the backend's refusal and keeps the dialog open", async () => {
    vi.mocked(api.duplicateWorkflow).mockRejectedValue(new ApiError(403, "Only integration admins may copy this workflow"));
    const onDuplicated = vi.fn();
    render(<DuplicateWorkflowDialog workflow={{ id: "w", name: "W" }} onClose={vi.fn()} onDuplicated={onDuplicated} />);
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only integration admins may copy this workflow");
    expect(onDuplicated).not.toHaveBeenCalled();
  });

  it("is on the workflow card, beside the integration badge", () => {
    const onDuplicate = vi.fn();
    const wf: WorkflowDefinition = {
      id: "gbrain-dream", name: "Dream", description: "", steps: [],
      integration: "gbrain", managed_by: "integration:gbrain", default_key: "dream",
    };
    render(<WorkflowDefinitionCard workflow={wf} selected={false} loading={false} hidden={false} disabled
      onEdit={vi.fn()} onDelete={vi.fn()} onToggleHidden={vi.fn()} onToggleEnabled={vi.fn()} onDuplicate={onDuplicate} />);
    expect(screen.getByTestId("integration-workflow-badge")).toHaveTextContent("Default · gbrain");
    fireEvent.click(screen.getByRole("button", { name: "Duplicate Dream" }));
    expect(onDuplicate).toHaveBeenCalled();
  });
});

// ─── gbrain nodes in the editor ───────────────────────────────────────────────

describe("gbrain nodes in the workflow editor", () => {
  const wf: EditableWorkflowDefinition = { id: "wf-1", name: "WF", description: "", nodes: [], edges: [] };

  it("are offered when the step-type catalogue lists them", async () => {
    vi.mocked(api.listStepTypes).mockResolvedValue([
      { type: "llm" }, { type: "gbrain_maintenance", integration: "gbrain" }, { type: "gbrain_events", integration: "gbrain", trigger: true },
      { type: "gbrain_next_item", integration: "gbrain", description: "Walks a maintenance plan's items one per visit." },
    ]);
    fresh(<WorkflowEditor workflow={wf} onSave={vi.fn()} />);
    const add = await screen.findByRole("button", { name: /gbrain Maintenance/ });
    expect(screen.getByRole("button", { name: /gbrain Events/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /gbrain Next Item/ }))
      .toHaveAttribute("title", "Walks a maintenance plan's items one per visit.");
    // Not in the catalogue: not offered.
    expect(screen.queryByRole("button", { name: /gbrain Call/ })).toBeNull();

    fireEvent.click(add);
    const fields = await screen.findByTestId("gbrain-maintenance-fields");
    expect(within(fields).getByLabelText("Phase")).toBeInTheDocument();
    expect(within(fields).getByLabelText(/Until done/)).toBeChecked();
  });

  it("are not offered without a catalogue (older backend or no gbrain)", async () => {
    fresh(<WorkflowEditor workflow={wf} onSave={vi.fn()} />);
    await waitFor(() => expect(api.listStepTypes).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /HTTP Trigger/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /gbrain/ })).toBeNull();
  });

  it("serialise through configToApiStep and back", () => {
    const step = { id: "m", type: "gbrain_maintenance", name: "M", phase: "embed", max_items: 50, until_done: true, output_key: "embed" };
    expect(configToApiStep(apiStepToConfig(step))).toEqual(step);
    const call = { id: "c", type: "gbrain_call", name: "C", operation: "plan_maintenance", arguments: { phase: "drift" } };
    expect(configToApiStep(apiStepToConfig(call))).toEqual(call);
    const bad = { ...apiStepToConfig(call), gbrain: { operation: "x", arguments_text: "{" } } as EditableNodeConfig;
    expect(() => configToApiStep(bad)).toThrow(/Step "c": arguments are not valid JSON/);
    const next = { id: "n", type: "gbrain_next_item", name: "N", brain: "global", items: "{plan.result.items}", max_usd: 2, output_key: "item", ignore_errors: true };
    expect(configToApiStep(apiStepToConfig(next))).toEqual(next);
  });

  it("keep an agent step's brain write prefixes", () => {
    const agent = { id: "a", type: "langgraph-agent", name: "A", agent_id: "dreamer", brain_write_prefixes: "{item.slug_prefixes}" };
    expect(configToApiStep(apiStepToConfig(agent))).toMatchObject({ brain_write_prefixes: "{item.slug_prefixes}" });
    const listed = { ...agent, brain_write_prefixes: ["kb/a/"] };
    expect(configToApiStep(apiStepToConfig(listed))).toMatchObject({ brain_write_prefixes: ["kb/a/"] });
  });
});

// ─── Who sees an integration's workflow ───────────────────────────────────────

describe("integration workflow visibility", () => {
  it("states the integration-admins-only rule instead of offering a visibility picker", async () => {
    const { IntegrationAccessNote } = await import("./Visibility");
    render(<IntegrationAccessNote integration="gbrain" />);
    const note = screen.getByTestId("integration-access");
    expect(note).toHaveTextContent("Integration admins only");
    expect(note).toHaveTextContent("Only users who can configure gbrain see this workflow and its runs.");
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("tints a default workflow's card and drops the misleading Public badge", () => {
    const wf: WorkflowDefinition = {
      id: "gbrain-dream", name: "Dream", description: "", steps: [], visibility: "public",
      integration: "gbrain", managed_by: "integration:gbrain", default_key: "dream",
    };
    const { container } = render(<WorkflowDefinitionCard workflow={wf} selected={false} loading={false} hidden={false} disabled={false}
      onEdit={vi.fn()} onDelete={vi.fn()} onToggleHidden={vi.fn()} onToggleEnabled={vi.fn()} />);
    expect(screen.getByTestId("integration-workflow-badge")).toHaveTextContent("gbrain");
    expect(screen.queryByText(/^Public$/i)).toBeNull();
    expect(container.firstElementChild?.className).toMatch(/bg-indigo-950/);
  });
});
