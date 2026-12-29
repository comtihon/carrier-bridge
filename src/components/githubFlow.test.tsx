/**
 * The guarded workflow change, built from nothing in the visual editor: a
 * dynamic step proposes, github checks, a guard judges, github commits.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
vi.stubGlobal("DOMMatrixReadOnly", class { m22 = 1; });

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listAgents: vi.fn(async () => []),
    listDatasources: vi.fn(async () => []),
    listEvents: vi.fn(async () => []),
    listMcpIntegrations: vi.fn(async () => []),
    listAgentTools: vi.fn(async () => []),
    listConfigKeys: vi.fn(async () => []),
    listServiceIdentities: vi.fn(async () => ({ enabled: false, identities: [], default_identity: null, error: null })),
    listGitHubAppNames: vi.fn(async () => ["workflows"]),
    listStepTypes: vi.fn(),
  };
});

import * as api from "@/lib/api";
import type { EditableWorkflowDefinition } from "@/lib/types";
import { WorkflowEditor, apiWorkflowToEditable, editableToApiPayload } from "./WorkflowEditor";

type Step = Record<string, unknown>;
const saved = vi.fn<(wf: EditableWorkflowDefinition) => void>();
const steps = () => editableToApiPayload(saved.mock.calls.at(-1)![0]).steps as Step[];

/** Hands every save back as the dashboard does. */
function Host() {
  const [workflow, setWorkflow] = useState<EditableWorkflowDefinition>({ id: "w", name: "W", description: "", nodes: [], edges: [], isNew: true });
  return <WorkflowEditor workflow={workflow} onSave={(wf) => { saved(wf); setWorkflow({ ...wf, isNew: false }); }} />;
}

const show = () => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Host /></SWRConfig>);

const node = (id: string) => screen.getByTestId(`rf__node-${id}`);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** Adds a step from the palette and answers its id; it is selected then. */
async function add(tab: "Nodes" | "Ops", name: RegExp): Promise<string> {
  const before = saved.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: tab }));
  fireEvent.click(await screen.findByRole("button", { name }));
  await waitFor(() => expect(saved.mock.calls.length).toBe(before + 1));
  return saved.mock.calls.at(-1)![0].nodes.at(-1)!.id;
}

/** Connects two steps by a click on the output of one and on the input of the other. */
function connect(from: string, to: string) {
  fireEvent.click(node(from).querySelector(".react-flow__handle.source")!);
  fireEvent.click(node(to).querySelector(".react-flow__handle.target")!);
}

async function save() {
  const before = saved.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(saved.mock.calls.length).toBe(before + 1));
}

beforeEach(() => {
  vi.clearAllMocks();
  document.elementFromPoint = () => null;
  vi.mocked(api.listStepTypes).mockResolvedValue([{ type: "github" }, { type: "github_trigger" }, { type: "dynamic" }]);
});

describe("the palette", () => {
  it("offers no github step on a backend that does not list it", async () => {
    vi.mocked(api.listStepTypes).mockResolvedValue([{ type: "dynamic" }]);
    show();
    await act(async () => {});
    expect(screen.getByRole("button", { name: /Auto-workflow$/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /GitHub/ })).toBeNull();
  });

  it("adds a trigger with its settings", async () => {
    show();
    await add("Nodes", /GitHub Trigger$/);
    const panel = await screen.findByTestId("github-trigger-fields");
    fireEvent.click(within(panel).getByRole("checkbox"));
    type("Output key", "pr");
    await save();
    expect(steps()).toEqual([expect.objectContaining({ type: "github_trigger", output_key: "pr", skip_if_pr_closed: false })]);
    fireEvent.click(within(panel).getByRole("checkbox"));
    await save();
    expect(steps()[0]).not.toHaveProperty("skip_if_pr_closed");
  });

  it("adds a github step that says what its operation still needs", async () => {
    show();
    const id = await add("Nodes", /GitHub$/);
    expect(steps()).toEqual([{ id, type: "github", name: "GitHub", operation: "get_issue", next: "END" }]);
    expect(screen.queryByRole("alert")).toBeNull();
    type("Operation", "comment");
    expect(screen.getByRole("alert")).toHaveTextContent("Text is required.");
    type("Text", "hello");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

it("builds the guarded workflow change", async () => {
  show();
  const work = await add("Nodes", /Auto-workflow$/);
  type("Output key", "work");

  const check = await add("Nodes", /GitHub$/);
  type("Operation", "check_change");
  expect(screen.getByRole("alert")).toHaveTextContent("Proposed change is required.");
  type("Proposed change", "{work.proposed_change}");
  type("Paths", ".github/workflows/*.yml");
  type("Output key", "check");
  expect(screen.queryByRole("alert")).toBeNull();

  const allowed = await add("Ops", /^Switch$/);
  const guard = await add("Nodes", /Auto-workflow$/);
  type("Output key", "guard");
  const approved = await add("Ops", /^Switch$/);

  const commit = await add("Nodes", /GitHub$/);
  type("Operation", "commit_change");
  await screen.findByRole("option", { name: "workflows" });
  type("GitHub App", "workflows");
  type("Proposed change", "{work.proposed_change}");
  type("Check result", "{check.result}");
  type("Paths", ".github/workflows/*.yml");

  const refused = await add("Nodes", /GitHub$/);
  type("Operation", "add_labels");
  type("Labels", "carrier-needs-human");

  connect(work, check);
  connect(check, allowed);
  connect(allowed, guard);
  connect(allowed, refused);
  connect(guard, approved);
  connect(approved, commit);
  // A github step has one way out: a second is refused.
  connect(check, commit);

  fireEvent.click(node(allowed));
  const [first] = await screen.findAllByPlaceholderText(/empty = default/);
  fireEvent.change(first, { target: { value: "check['result']['status'] == 'allowed'" } });
  expect(screen.queryByRole("note")).toBeNull();

  fireEvent.click(node(approved));
  const only = await screen.findByPlaceholderText(/empty = default/);
  fireEvent.change(only, { target: { value: "guard['approved']" } });
  expect(screen.getByRole("note")).toHaveTextContent(/fails when no condition matches/);
  fireEvent.click(screen.getByLabelText("End the run when no route matches"));
  expect(screen.queryByRole("note")).toBeNull();

  await save();
  const definition = editableToApiPayload(saved.mock.calls.at(-1)![0]);
  const byId = Object.fromEntries(steps().map((step) => [step.id, step]));
  const change = { change: "{work.proposed_change}", paths: [".github/workflows/*.yml"] };
  expect(byId[work]).toMatchObject({ type: "dynamic", output_key: "work", next: check });
  expect(byId[check]).toEqual({ id: check, type: "github", name: "GitHub", operation: "check_change", ...change, output_key: "check", next: allowed });
  expect(byId[allowed]).toMatchObject({
    type: "switch", routes: [{ when: "check['result']['status'] == 'allowed'", next: guard }, { next: refused }],
  });
  expect(byId[guard]).toMatchObject({ type: "dynamic", output_key: "guard", next: approved });
  expect(byId[approved]).toMatchObject({ type: "switch", routes: [{ when: "guard['approved']", next: commit }, { next: "END" }] });
  expect(byId[commit]).toEqual({
    id: commit, type: "github", name: "GitHub", operation: "commit_change", app: "workflows", ...change, checked: "{check.result}", next: "END",
  });
  expect(byId[refused]).toMatchObject({ operation: "add_labels", labels: "carrier-needs-human", next: "END" });

  // Opened again and saved untouched, it is the same workflow.
  expect(editableToApiPayload(apiWorkflowToEditable(definition)).steps).toEqual(definition.steps);
});
