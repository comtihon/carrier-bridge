/** What a step does when it fails: `ignore_errors` of five step types, and `ignore_http_errors`. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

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
  listScriptSummaries: vi.fn(async () => []),
  fetchWorkflows: vi.fn(async () => []),
}));

import { WorkflowEditor, apiWorkflowToEditable, editableToApiPayload } from "./WorkflowEditor";
import type { EditableWorkflowDefinition } from "@/lib/types";

type Fields = Record<string, unknown>;

const onSave = vi.fn<(wf: EditableWorkflowDefinition) => void>();
const IGNORE = "Ignore errors";

/** Opens a workflow of one step with that step selected. */
async function open(step: Fields, readonly = false) {
  render(<WorkflowEditor onSave={onSave} readonly={readonly} workflow={apiWorkflowToEditable({ id: "w", name: "W", steps: [step] })} />);
  fireEvent.click(await screen.findByText("Work"));
  return screen.findByRole("checkbox", { name: IGNORE });
}

function saved(): Fields {
  // The panel of a python step has a second one, for the library.
  fireEvent.click(screen.getAllByRole("button", { name: /^Save/ })[0]);
  return editableToApiPayload(onSave.mock.calls.at(-1)![0]).steps[0] as Fields;
}

const make = (type: string, fields: Fields = {}): Fields => ({ id: "s", type, name: "Work", ...fields, next: "END" });

beforeEach(() => vi.clearAllMocks());

describe.each<[string, Fields]>([
  ["llm", { user_template: "{x}" }],
  ["python", { code: "output = 1" }],
  ["data_source", { source: "s", operation: "o" }],
  ["workflow", { workflow_id: "other" }],
  ["http_call", { url: "https://x.test" }],
])("a %s step", (type, fields) => {
  it("fails the run unless told not to", async () => {
    const box = await open(make(type, fields));
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(/stored under the output key as \{error\}.*Off \(default\): the step fails the run/);
    expect(saved()).toEqual(make(type, fields));
    fireEvent.click(box);
    expect(saved()).toEqual(make(type, { ...fields, ignore_errors: true }));
    fireEvent.click(box);
    expect(saved()).toEqual(make(type, fields));
  });

  it("shows a stored choice, keeps it, and can take it back", async () => {
    const step = make(type, { ...fields, ignore_errors: true });
    const box = await open(step);
    expect(box).toBeChecked();
    expect(saved()).toEqual(step);
    fireEvent.click(box);
    expect(saved()).toEqual(make(type, fields));
  });

  it("keeps a written-down false", async () => {
    const step = make(type, { ...fields, ignore_errors: false });
    expect(await open(step)).not.toBeChecked();
    expect(saved()).toEqual(step);
  });

  it("cannot be changed in a read-only editor", async () => {
    expect(await open(make(type, fields), true)).toBeDisabled();
  });
});

describe("fail_on_error of a python step", () => {
  it.each<[Fields, boolean, Fields]>([
    // stored, shown as checked, saved after one click
    [{ fail_on_error: false }, true, {}],
    [{ fail_on_error: true }, false, { fail_on_error: true, ignore_errors: true }],
    [{ fail_on_error: null }, false, { fail_on_error: null, ignore_errors: true }],
    [{ fail_on_error: false, ignore_errors: true }, true, {}],
    [{ fail_on_error: true, ignore_errors: true }, true, { fail_on_error: true }],
    [{ fail_on_error: false, ignore_errors: false }, false, { ignore_errors: true }],
    [{ fail_on_error: false, ignore_errors: null }, true, {}],
  ])("%j", async (stored, checked, clicked) => {
    const step = make("python", { code: "x", ...stored });
    const box = await open(step);
    expect((box as HTMLInputElement).checked).toBe(checked);
    expect(saved()).toEqual(step);
    fireEvent.click(box);
    expect((box as HTMLInputElement).checked).toBe(!checked);
    const after = saved();
    expect(after).toEqual(make("python", { code: "x", ...clicked }));
    // Opened again it still says what was chosen.
    expect(apiWorkflowToEditable({ id: "w", name: "W", steps: [after] }).nodes[0].ignore_errors ?? false).toBe(!checked);
    fireEvent.click(box);
    expect(apiWorkflowToEditable({ id: "w", name: "W", steps: [saved()] }).nodes[0].ignore_errors ?? false).toBe(checked);
  });

  it("means nothing on another step, and is kept there", async () => {
    const step = make("llm", { fail_on_error: false });
    const box = await open(step);
    expect(box).not.toBeChecked();
    expect(saved()).toEqual(step);
  });
});

describe("ignore_http_errors of an http_call step", () => {
  it("is a choice of its own", async () => {
    const url = { url: "https://x.test" };
    await open(make("http_call", { ...url, ignore_errors: true }));
    const box = screen.getByRole("checkbox", { name: "Accept HTTP errors" });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(saved()).toEqual(make("http_call", { ...url, ignore_errors: true, ignore_http_errors: true }));
    fireEvent.click(screen.getByRole("checkbox", { name: IGNORE }));
    expect(saved()).toEqual(make("http_call", { ...url, ignore_http_errors: true }));
    fireEvent.click(box);
    expect(saved()).toEqual(make("http_call", url));
  });

  it("is kept when stored", async () => {
    const step = make("http_call", { url: "https://x.test", ignore_http_errors: true });
    await open(step);
    expect(screen.getByRole("checkbox", { name: "Accept HTTP errors" })).toBeChecked();
    expect(saved()).toEqual(step);
  });

  it("is not offered on another step", async () => {
    await open(make("llm"));
    expect(screen.queryByRole("checkbox", { name: "Accept HTTP errors" })).toBeNull();
  });
});
