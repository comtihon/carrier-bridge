/**
 * A dynamic step inside a static workflow: its configuration is shown and
 * edited in the canvas node panel, it can be added from the palette, and the
 * github steps next to it keep (and edit) their fields.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
vi.stubGlobal("DOMMatrixReadOnly", class { m22 = 1; constructor(_t?: string) {} });

const agents = [
  {
    id: "coder", name: "Coder", description: "Writes code in the repo", default_runtime: "k8s",
    agent_input: {}, image: null, helm_chart: null, helm_values: {}, addons: [],
  },
  {
    id: "reviewer", name: "Reviewer", description: "Reviews pull requests", default_runtime: "k8s",
    agent_input: {}, image: null, helm_chart: null, helm_values: {}, addons: [],
  },
];

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listAgents: vi.fn(async () => agents),
    listDatasources: vi.fn(async () => []),
    listEvents: vi.fn(async () => []),
    listMcpIntegrations: vi.fn(async () => []),
    listAgentTools: vi.fn(async () => []),
    listConfigKeys: vi.fn(async () => []),
    listGitHubAppNames: vi.fn(async () => []),
    listServiceIdentities: vi.fn(async () => ({ enabled: false, identities: [], default_identity: null, error: null })),
  };
});

import { WorkflowEditor, apiWorkflowToEditable, editableToApiPayload } from "../WorkflowEditor";
import type { EditableWorkflowDefinition } from "@/lib/types";

/** Shaped like cc-dependabot-fix: trigger → github → dynamic → github (merge) → switch → github / slack. */
const rawWorkflow = {
  id: "cc-dependabot-fix",
  name: "Dependabot fix",
  steps: [
    { id: "trigger", type: "github_trigger", events: ["check_suite"], output_key: "github_event", next: "check" },
    { id: "check", type: "github", operation: "check_pr_open", next: "fix" },
    {
      id: "fix", type: "dynamic", automation: "auto",
      agent_pool: [{ agent_id: "coder", max_instances: 2, categories: ["execution"] }],
      jobs: { execution: { min: 1, max: 3 } },
      limits: { max_total_jobs: 12, max_parallel: 2, max_retries: 4, max_review_rounds: 5 },
      github_repositories: ["acme/api"],
      request_template: "Fix the failing checks on {github_event.pr_url}",
      dispatcher_instructions: "Only touch dependency files.",
      next: "merge",
    },
    { id: "merge", type: "github", operation: "merge", wait_seconds: 900, poll_seconds: 30, next: "merged" },
    {
      id: "merged", type: "switch",
      routes: [{ when: "merge.ok", next: "comment" }, { next: "notify" }],
    },
    { id: "comment", type: "github", operation: "comment", text: "Merged by carrier", next: "END" },
    { id: "notify", type: "slack", action: "post", channel: "C1", text: "merge failed", next: "END" },
  ],
};

function load(): EditableWorkflowDefinition {
  return apiWorkflowToEditable(rawWorkflow);
}

function selectNode(container: HTMLElement, id: string) {
  const el = container.querySelector(`.react-flow__node[data-id="${id}"]`);
  if (!el) throw new Error(`node ${id} not on the canvas`);
  fireEvent.click(el);
}

function savedStep(onSave: ReturnType<typeof vi.fn>, id: string): Record<string, unknown> {
  const wf = onSave.mock.calls.at(-1)?.[0] as EditableWorkflowDefinition;
  const step = (editableToApiPayload(wf).steps as Record<string, unknown>[]).find((s) => s.id === id);
  if (!step) throw new Error(`step ${id} not saved`);
  return step;
}

beforeEach(() => vi.clearAllMocks());

describe("dynamic step in a mixed workflow", () => {
  it("stays on the canvas and shows the selected dynamic node's pool and limits", async () => {
    const { container } = render(<WorkflowEditor workflow={load()} onSave={vi.fn()} />);
    selectNode(container, "fix");
    const panel = await screen.findByTestId("dynamic-step-fields");
    await waitFor(() => expect(within(panel).getByTestId("pool-agent-coder")).toBeTruthy());
    expect(within(panel).getByLabelText("Use Coder")).toBeChecked();
    expect(within(panel).getByLabelText("Use Reviewer")).not.toBeChecked();
    expect(within(panel).getByLabelText("Automation mode")).toHaveValue("auto");
    expect(within(panel).getByLabelText("Limit Total jobs")).toHaveValue(12);
    // Limits this UI has no label for still show, with their own key.
    expect(within(panel).getByLabelText("Limit max_review_rounds")).toHaveValue(5);
    expect(within(panel).getByLabelText("Execution max")).toHaveValue(3);
    expect(within(panel).getByLabelText("GitHub repositories")).toHaveValue("acme/api");
    expect(within(panel).getByLabelText("Request template")).toHaveValue("Fix the failing checks on {github_event.pr_url}");
  });

  it("saves an edit made on the canvas into the dynamic step, keeping the rest", async () => {
    const onSave = vi.fn();
    const { container } = render(<WorkflowEditor workflow={load()} onSave={onSave} />);
    selectNode(container, "fix");
    const panel = await screen.findByTestId("dynamic-step-fields");
    await waitFor(() => expect(within(panel).getByLabelText("Use Reviewer")).toBeTruthy());
    fireEvent.click(within(panel).getByLabelText("Use Reviewer"));
    fireEvent.change(within(panel).getByLabelText("Automation mode"), { target: { value: "plan" } });
    fireEvent.change(within(panel).getByLabelText("Limit max_review_rounds"), { target: { value: "2" } });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const step = savedStep(onSave, "fix");
    expect(step).toMatchObject({
      type: "dynamic",
      automation: "plan",
      next: "merge",
      github_repositories: ["acme/api"],
      request_template: "Fix the failing checks on {github_event.pr_url}",
      dispatcher_instructions: "Only touch dependency files.",
    });
    expect(step.agent_pool).toEqual([
      { agent_id: "coder", max_instances: 2, categories: ["execution"] },
      { agent_id: "reviewer", max_instances: 1, categories: [] },
    ]);
    expect(step.limits).toMatchObject({ max_total_jobs: 12, max_retries: 4, max_review_rounds: 2 });
  });

  it("keeps and edits the github steps' fields", async () => {
    const onSave = vi.fn();
    const { container } = render(<WorkflowEditor workflow={load()} onSave={onSave} />);
    selectNode(container, "merge");
    const panel = await screen.findByTestId("github-step-fields");
    expect(within(panel).getByLabelText("Operation")).toHaveValue("merge");
    expect(within(panel).getByLabelText(/Wait for checks/)).toHaveValue(900);
    fireEvent.change(within(panel).getByLabelText(/Wait for checks/), { target: { value: "1200" } });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(savedStep(onSave, "merge")).toMatchObject({ operation: "merge", wait_seconds: 1200, poll_seconds: 30, next: "merged" });
    expect(savedStep(onSave, "check")).toMatchObject({ operation: "check_pr_open", next: "fix" });
    expect(savedStep(onSave, "comment")).toMatchObject({ operation: "comment", text: "Merged by carrier" });
    expect(savedStep(onSave, "trigger")).toMatchObject({ events: ["check_suite"], output_key: "github_event" });
  });

  it("shows a dynamic step read-only when the editor is", async () => {
    const { container } = render(<WorkflowEditor workflow={load()} readonly />);
    selectNode(container, "fix");
    const panel = await screen.findByTestId("dynamic-step-fields");
    await waitFor(() => expect(within(panel).getByLabelText("Use Coder")).toBeDisabled());
    expect(within(panel).getByLabelText("Automation mode")).toBeDisabled();
    expect(within(panel).getByLabelText("Limit Total jobs")).toBeDisabled();
  });
});

describe("palette", () => {
  it("offers a dynamic node with a default config", async () => {
    const onSave = vi.fn();
    const wf: EditableWorkflowDefinition = { id: "wf-1", name: "WF", description: "", nodes: [], edges: [] };
    render(<WorkflowEditor workflow={wf} onSave={onSave} />);
    fireEvent.click(await screen.findByRole("button", { name: /Auto-workflow$/ }));
    const panel = await screen.findByTestId("dynamic-step-fields");
    expect(within(panel).getByLabelText("Automation mode")).toHaveValue("plan");

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls.at(-1)?.[0] as EditableWorkflowDefinition;
    const step = (editableToApiPayload(saved).steps as Record<string, unknown>[])[0];
    expect(step).toMatchObject({ type: "dynamic", automation: "plan", agent_pool: [] });
    expect(step.jobs).toBeTruthy();
    expect(step.limits).toBeTruthy();
  });
});
