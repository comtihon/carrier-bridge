import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

// React Flow measures its pane; jsdom has no ResizeObserver.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

vi.mock("@/lib/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api")>("@/lib/api")),
  listAgents: vi.fn(async () => []),
  listDatasources: vi.fn(async () => []),
  listEvents: vi.fn(async () => []),
  listMcpIntegrations: vi.fn(async () => []),
  listAgentTools: vi.fn(async () => []),
  listConfigKeys: vi.fn(async () => []),
}));

import { WorkflowEditor, apiWorkflowToEditable, editableToApiPayload, workflowToYaml, yamlToWorkflow } from "./WorkflowEditor";
import type { ApiStepType, EditableNodeConfig, EditableWorkflowDefinition } from "@/lib/types";

type Fields = Record<string, unknown>;

/** Open and save without a change. */
const roundTrip = (definition: Fields) =>
  editableToApiPayload(apiWorkflowToEditable({ id: "w", name: "W", ...definition })) as unknown as Fields & { steps: Fields[] };

/** Open, change one step's config and save it. */
function edit(step: Fields, patch: Partial<EditableNodeConfig>): Fields {
  const wf = apiWorkflowToEditable({ id: "w", name: "W", steps: [step] });
  return editableToApiPayload({ ...wf, nodes: wf.nodes.map((n) => ({ ...n, ...patch })) }).steps[0];
}

const EXPLAIN = {
  id: "explain", type: "github", operation: "comment", text: "…",
  when: 'run_status != "completed" and not _pr_closed_cancel', ignore_errors: true,
};

/** One step of every type; a new type does not compile until it is listed. */
const STEPS: Record<ApiStepType, Fields> = {
  llm: { model: "m", user_template: "{x}", output_key: "o" },
  llm_structured: { output: [{ name: "ok", type: "bool", title: "extra" }], fail_if_false: ["ok"] },
  mcp: { tool: "t", tool_input: { a: "b" } },
  human_approval: { notify: { url: "https://x.test", method: "POST", timeout: 5 }, interrupt_payload: { a: "b" } },
  ask_context: { questions_key: "q" },
  execute: { repo_template: "r", conversation_id: "c", stop_on_failure: false },
  workflow: { workflow_id: "other", input_template: "{x}" },
  cron: { schedule: "* * * * *", timezone: "UTC" },
  http: { auth_mode: "hmac", webhook_secret: "s" },
  pubsub: { event: "e", datasource: "old", schema: { type: "object" } },
  sentry_trigger: { actions: "created, resolved", dedup_window_seconds: 0 },
  sentry: { operation: "assign", issue_id: "1", text: "unused by assign" },
  http_call: { url: "https://x.test", method: "GET", body: {} },
  python: { code: "x = 1", sandbox: true, sandbox_runtime: "local" },
  parallel: { max_parallel: 2 },
  join: { failure_policy: "and" },
  proceed_or: {},
  storage: { key: "k", value: "unused by get" },
  slack: { action: "history", channel: "C", text: "unused by history" },
  switch: {},
  "langgraph-agent": { agent_id: "a", runtime_override: "docker", compression_level: "none", health_timeout: 9 },
  "claude-agent": { agent_id: "a", env_vars: [], ignore_errors: false },
  data_source: { source: "s", operation: "o", params: { n: 1 }, limit: 5 },
  combined_datasource: { parts: [{ id: "p", type: "sql", extra: 1 }], output: "p" },
  data: { selections: [{ name: "n", from: "state.x", format: "json", indent: 2 }] },
  dynamic: { jobs: {}, automation: "auto" },
  dynamic_gate: { gate: "g" },
  gbrain_maintenance: { phase: "sync", max_items: "{limit}" },
  gbrain_call: { operation: "list_events" },
  gbrain_events: { types: ["x"] },
  gbrain_next_item: { items: "{plan.items}" },
  github: { operation: "comment", text: "t" },
  github_trigger: { skip_if_pr_closed: false },
  git: { operation: "read_change", max_chars: "{limit}", skip_diffs: { add: ["docs/**"] } },
};

/** What a step of these types needs to be saved at all. */
const COMPLETE: Record<string, Fields> = {
  data: { selections: [{ name: "n", from: "state.x", format: "json" }] },
};

describe("open and save keeps a step as it was", () => {
  const shared = { name: "Step", when: "a and not b", retry: { max_attempts: 3 }, brand_new: { deep: [1, null] } };

  it.each([...Object.entries(STEPS), ["made_up", { some: "field" }] as [string, Fields]])("%s", (type, fields) => {
    const step = { id: "s", type, ...shared, ...fields, next: "END" };
    const last = { id: "z", type: "llm", next: "END" };
    // A second step, so that routing is written for one that is not alone.
    expect(roundTrip({ steps: [step, last] }).steps).toEqual([step, last]);
  });

  it("without a name, which is shown as the id", () => {
    expect(roundTrip({ steps: [{ id: "s", type: "llm", next: "END" }] }).steps[0]).toEqual({ id: "s", type: "llm", next: "END" });
  });

  it("nested in a parallel branch", () => {
    const steps = [
      { id: "fork", type: "parallel", when: "x", targets: ["a", "b"] },
      { id: "a", type: "llm", when: "y", next: "j" },
      { id: "b", type: "python", code: "1", when: "z", next: "j" },
      { id: "j", type: "join", next: "END" },
    ];
    expect(roundTrip({ steps }).steps).toEqual(steps);
  });

  it("whose stored form could not be saved until the user completes it", () => {
    const step = { id: "g", type: "gbrain_maintenance", phase: "", when: "x", brand_new: 1, next: "END" };
    expect(edit(step, { gbrain: { phase: "sync", until_done: true } })).toEqual({ ...step, phase: "sync" });
  });
});

describe("open and save keeps the rest of the workflow", () => {
  it("on_finish and settings the editor does not show", () => {
    const definition = {
      steps: [], on_finish: [EXPLAIN], fail_on_quota: false, keep_runs: 5, brain_write_prefixes: ["kb/a/"],
      use_storage: true, brain_access: "read", brand_new: { a: 1 },
    };
    expect(roundTrip(definition)).toMatchObject(definition);
  });

  it("but does not send back what is the server's", () => {
    const saved = roundTrip({ steps: [], created_at: "x", can_edit: true, owner_id: "u", grants: [], managed_by: "m" });
    for (const key of ["created_at", "can_edit", "owner_id", "grants", "managed_by"]) expect(saved).not.toHaveProperty(key);
  });

  it("ui settings, and addons of an unknown kind", () => {
    const ui = {
      zoom: 2,
      nodes: { a: { x: 1, y: 2 }, "slack-1": { x: 1, y: 50 } },
      addons: [
        { id: "slack-1", type: "slack", attachedTo: "a", position: { x: 1, y: 50 }, slack_channel: "C1", source: "x" },
        { id: "n-1", type: "newkind", attachedTo: "a" },
      ],
    };
    const saved = roundTrip({ steps: [{ id: "a", type: "langgraph-agent", slack_channel: "C1", next: "END" }], ui });
    expect(saved.ui).toEqual(ui);
    expect(saved.steps[0].slack_channel).toBe("C1");
  });

  it("a Slack channel of the step that its addon does not have", () => {
    const step = { id: "a", type: "langgraph-agent", slack_channel: "C1", next: "END" };
    expect(roundTrip({ steps: [step], ui: { addons: [{ id: "slack-1", type: "slack", attachedTo: "a" }] } }).steps).toEqual([step]);
  });

  it("routes with fields the canvas has no place for", () => {
    const routes = [
      { when: "a", next: "x", note: "n", wait_seconds: "{delay}" },
      { when: "b", next: "nowhere" },
      { when: null, next: "y" },
    ];
    const steps = [{ id: "s", type: "switch", routes }, { id: "x", type: "llm", next: "END" }, { id: "y", type: "llm", next: "END" }];
    expect(roundTrip({ steps }).steps[0].routes).toEqual(routes);
  });

  it("a single route with a field `next` has no place for", () => {
    const steps = [{ id: "s", type: "llm", routes: [{ next: "x", note: "n" }] }, { id: "x", type: "llm", next: "END" }];
    expect(roundTrip({ steps }).steps).toEqual(steps);
  });

  it("a `next` beside an empty list of routes", () => {
    const steps = [{ id: "s", type: "llm", routes: [], next: "y" }, { id: "x", type: "llm", next: "END" }, { id: "y", type: "llm", next: "END" }];
    const wf = apiWorkflowToEditable({ id: "w", steps });
    expect(wf.edges.filter((e) => e.source === "s").map((e) => e.target)).toEqual(["y"]);
  });
});

describe("the dependabot example", () => {
  const text = readFileSync("src/test/fixtures/dependabot-fix.yaml", "utf8");
  const fallback = { id: "", name: "" };
  const original = load(text) as Fields & { steps: Fields[] };

  it.each([
    ["saved", () => editableToApiPayload(yamlToWorkflow(text, fallback))],
    ["saved after a look at the YAML", () =>
      editableToApiPayload(yamlToWorkflow(workflowToYaml(yamlToWorkflow(text, fallback)), fallback))],
  ])("is unchanged when %s", (_name, save) => {
    const { steps, ...rest } = save() as unknown as Fields & { steps: Fields[] };
    const { steps: before, ...restBefore } = original;
    expect(rest).toMatchObject(restBefore);
    expect(steps).toHaveLength(before.length);
    before.forEach((step, i) => {
      // Fall-through is spelled out; everything else is as written.
      const explicit = step.next || step.routes ? {} : { next: before[i + 1].id };
      expect(steps.find((s) => s.id === step.id)).toEqual({ ...step, ...explicit });
    });
  });
});

describe("an edit still counts", () => {
  it("changes only its field", () => {
    const step = { id: "s", type: "llm", model: "a", when: "x", brand_new: 1, next: "END" };
    expect(edit(step, { model: "b" })).toEqual({ ...step, model: "b" });
    expect(edit(step, { model: undefined })).toEqual({ id: "s", type: "llm", when: "x", brand_new: 1, next: "END" });
  });

  it.each(["llm", "github", "dynamic", "gbrain_next_item"])("can change and remove `when` of a %s step", (type) => {
    const step = { id: "s", type, ...STEPS[type as ApiStepType], when: "x", next: "END" };
    expect(edit(step, { when: "y" })).toEqual({ ...step, when: "y" });
    expect(edit(step, { when: undefined })).not.toHaveProperty("when");
  });

  describe.each([...Object.entries(STEPS), ["made_up", {}] as [string, Fields]])("on a %s step", (type, fields) => {
    it.each([
      ["name", "Old", ""], ["description", "old", ""], ["when", "x", undefined], ["max_loops", 3, undefined],
      ["success_criteria", "good", undefined], ["fail_criteria", "bad", undefined],
    ])("%s can be cleared", (key, old, cleared) => {
      const step = { id: "s", type, ...COMPLETE[type], ...fields, next: "END" };
      expect(edit({ ...step, [key]: old }, { [key]: cleared })).toEqual(step);
    });
  });

  it("turns the Slack addon of a dynamic step off", () => {
    const step = { id: "s", type: "dynamic", agent_pool: [], next: "END" };
    expect(edit({ ...step, slack_notifications: true, slack_channel: "C" }, { dynamic: { agent_pool: [] } })).toEqual(step);
  });

  it.each([["data_source", "limit"], ["langgraph-agent", "health_timeout"]])("of a %s step's %s is saved", (type, key) => {
    const step = { id: "s", type, [key]: 5, next: "END" };
    expect(edit(step, { [key]: 7 })).toEqual({ ...step, [key]: 7 });
    expect(edit(step, { [key]: undefined })).not.toHaveProperty(key);
  });

  describe("to the routes of a step with one to a step that does not exist", () => {
    const load = (step: Fields) => apiWorkflowToEditable({
      id: "w", name: "W",
      steps: [{ id: "s", type: "switch", ...step }, ...["x", "y", "z"].map((id) => ({ id, type: "llm", next: "END" }))],
    });
    const save = (wf: EditableWorkflowDefinition) => editableToApiPayload(wf).steps[0];
    const [toX, toGhost, toY] = [{ when: "a", next: "x" }, { when: "b", next: "ghost", note: "n", wait_seconds: "{d}" }, { next: "y" }];
    const without = (wf: EditableWorkflowDefinition, id: string) =>
      ({ ...wf, nodes: wf.nodes.filter((n) => n.id !== id), edges: wf.edges.filter((e) => e.target !== id) });

    it("keeps it in its place", () => {
      const wf = load({ routes: [toX, toGhost, toY] });
      const edges = wf.edges.map((e) => (e.target === "x" ? { ...e, data: { condition: "c" } } : e));
      expect(save({ ...wf, edges }).routes).toEqual([{ when: "c", next: "x" }, toGhost, toY]);
      expect(save({ ...wf, edges: [...wf.edges, { id: "new", source: "s", target: "z" }] }).routes)
        .toEqual([toX, toGhost, toY, { next: "z" }]);
    });

    it("keeps the order when a step before it is deleted", () => {
      expect(save(without(load({ routes: [toX, toGhost, toY] }), "x")).routes).toEqual([toGhost, toY]);
      const stop = { when: "b", next: "END" };
      expect(save(without(load({ routes: [toX, stop, toY] }), "x")).routes).toEqual([stop, toY]);
    });

    it("keeps it when it is the only one left", () => {
      expect(save(without(load({ routes: [toX, toGhost] }), "x")).routes).toEqual([toGhost]);
    });

    it("keeps a default behind routes drawn later", () => {
      const wf = load({ routes: [toX, { next: "ghost" }] });
      const edges = [...wf.edges, { id: "new", source: "s", target: "z", data: { condition: "c" } }];
      expect(save({ ...wf, edges }).routes).toEqual([toX, { when: "c", next: "z" }, { next: "ghost" }]);
    });

    it("keeps a target of a parallel step", () => {
      const wf = load({ type: "parallel", targets: ["x", "ghost", "END", "y"] });
      expect(save(without(wf, "x")).targets).toEqual(["ghost", "END", "y"]);
    });

    it("removes it when the user does", () => {
      const wf = load({ routes: [toX, toGhost, toY] });
      expect(save({ ...wf, nodes: wf.nodes.map((n) => ({ ...n, dangling_routes: undefined })) }).routes).toEqual([toX, toY]);
    });
  });

  it("removes a loaded field the step's old settings did not use", () => {
    const step = { id: "s", type: "slack", action: "history", channel: "C", text: "old", next: "END" };
    expect(edit(step, { action: "post" }).text).toBe("old");
    expect(edit(step, { action: "post", text: undefined })).not.toHaveProperty("text");
  });

  it("replaces a legacy runtime_override when another runtime is chosen", () => {
    const saved = edit({ id: "s", type: "langgraph-agent", runtime_override: "docker" },
      { runtime: { kind: "pool", pool_id: "p" }, runtime_override: undefined });
    expect(saved).toMatchObject({ runtime: { kind: "pool", pool_id: "p" } });
    expect(saved).not.toHaveProperty("runtime_override");
  });

  it("keeps the unknown fields of list items that stay, wherever they move", () => {
    const a = { name: "a", from: "state.a", format: "json", indent: 2 };
    const b = { name: "b", from: "state.b", format: "json", indent: 4 };
    const step = { id: "s", type: "data", selections: [a, b] };
    expect(edit(step, { selections: [b, a] as never }).selections).toEqual([b, a]);
    expect(edit(step, { selections: [b] as never }).selections).toEqual([b]);
  });

  it("redrawn routes are saved as drawn, with their other fields", () => {
    const wf = apiWorkflowToEditable({
      id: "w", name: "W",
      steps: [
        { id: "s", type: "switch", routes: [{ when: "a", next: "x", note: "n" }, { next: "y", note: "m" }] },
        { id: "x", type: "llm", next: "END" }, { id: "y", type: "llm", next: "END" },
      ],
    });
    const edges = wf.edges.map((e) => (e.target === "x" ? { ...e, data: { condition: "b" } } : e));
    expect(editableToApiPayload({ ...wf, edges }).steps[0].routes).toEqual([{ when: "b", next: "x", note: "n" }, { next: "y", note: "m" }]);
    // Deleting a step takes the way to it along.
    const without = { ...wf, nodes: wf.nodes.filter((n) => n.id !== "x"), edges: wf.edges.filter((e) => e.target !== "x") };
    expect(editableToApiPayload(without).steps[0]).toEqual({ id: "s", type: "switch", next: "y" });
  });

  it("detaching or clearing an addon takes its fields off the step", () => {
    const wf = apiWorkflowToEditable({
      id: "w", name: "W",
      steps: [{ id: "a", type: "langgraph-agent", slack_channel: "C1", next: "END" }],
      ui: { addons: [{ id: "slack-1", type: "slack", attachedTo: "a", slack_channel: "C1" }] },
    });
    const without = { ...wf, nodes: wf.nodes.filter((n) => n.id === "a") };
    expect(editableToApiPayload(without).steps[0]).not.toHaveProperty("slack_channel");
  });

  it("clearing a Slack addon's content key takes it off the step", () => {
    const wf = apiWorkflowToEditable({
      id: "w", name: "W",
      steps: [{ id: "a", type: "langgraph-agent", slack_input_key: "plan", next: "END" }],
      ui: { addons: [{ id: "slack-1", type: "slack", attachedTo: "a", slack_input_key: "plan" }] },
    });
    const nodes = wf.nodes.map((n) => (n.id === "slack-1" ? { ...n, slack_input_key: undefined } : n));
    expect(editableToApiPayload({ ...wf, nodes }).steps[0]).not.toHaveProperty("slack_input_key");
  });

  it("what is deleted in YAML mode is gone", () => {
    const wf = apiWorkflowToEditable({ id: "w", name: "W", steps: [], on_finish: [EXPLAIN] });
    const parsed = yamlToWorkflow(workflowToYaml(wf).replace(/on_finish:[\s\S]*/, ""), wf);
    expect(editableToApiPayload(parsed)).not.toHaveProperty("on_finish");
  });
});

describe("in the editor", () => {
  const onSave = vi.fn();
  const saved = () => editableToApiPayload(onSave.mock.calls.at(-1)![0] as EditableWorkflowDefinition);
  const step = { id: "a", type: "llm", name: "Ask", when: "x > 1", brand_new: 1, next: "END" };
  const open = () => render(<WorkflowEditor onSave={onSave} workflow={apiWorkflowToEditable({
    id: "w", name: "W", steps: [step], on_finish: [EXPLAIN], use_storage: true, brain_access: "read", use_meta_llm: false,
  })} />);
  const save = () => fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

  beforeEach(() => vi.clearAllMocks());

  it("saves an untouched workflow as it was", () => {
    open();
    save();
    expect(saved()).toMatchObject({ steps: [step], on_finish: [EXPLAIN], use_storage: true, brain_access: "read", use_meta_llm: false });
  });

  it("shows and edits the condition of a step", async () => {
    open();
    fireEvent.click(await screen.findByText("Ask"));
    const field = await screen.findByLabelText("Run only when");
    expect(field).toHaveValue("x > 1");
    fireEvent.change(field, { target: { value: "x > 2" } });
    save();
    expect(saved().steps).toEqual([{ ...step, when: "x > 2" }]);
    fireEvent.change(field, { target: { value: "" } });
    save();
    expect(saved().steps[0]).not.toHaveProperty("when");
  });

  it("shows a route to a step that does not exist until it is removed", async () => {
    const routes = [{ when: "a", next: "x" }, { when: "b", next: "ghost" }, { next: "x" }];
    render(<WorkflowEditor onSave={onSave} workflow={apiWorkflowToEditable({
      id: "w", name: "W", steps: [{ id: "s", type: "switch", name: "Pick", routes }, { id: "x", type: "llm", next: "END" }],
    })} />);
    fireEvent.click(await screen.findByText("Pick"));
    expect(await screen.findByText("→ ghost when b")).toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue("a"), { target: { value: "c" } });
    save();
    expect(saved().steps[0].routes).toEqual([{ when: "c", next: "x" }, routes[1], routes[2]]);
    fireEvent.click(screen.getByRole("button", { name: "Remove route to ghost" }));
    expect(screen.queryByText("→ ghost when b")).not.toBeInTheDocument();
    save();
    expect(saved().steps[0].routes).toEqual([{ when: "c", next: "x" }, routes[2]]);
  });

  it("keeps everything on the way through YAML mode and back", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: /yaml/i }));
    fireEvent.click(await screen.findByRole("button", { name: /visual/i }));
    await waitFor(() => expect(screen.getByText("Ask")).toBeInTheDocument());
    save();
    expect(saved()).toMatchObject({ steps: [step], on_finish: [EXPLAIN], use_storage: true, brain_access: "read", use_meta_llm: false });
  });
});
