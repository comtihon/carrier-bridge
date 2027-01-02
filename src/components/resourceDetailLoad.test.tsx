import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// React Flow measures its pane; jsdom has no ResizeObserver.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

// A backend without the chat.
vi.mock("@/lib/chatSessionsApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/chatSessionsApi")>("@/lib/chatSessionsApi"),
  getChatCapabilities: vi.fn(async () => ({ user_id: null, features: [] })),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    // The panels list summaries…
    listAgentSummaries: vi.fn(async () => []),
    listDatasourceSummaries: vi.fn(async () => []),
    listEventSummaries: vi.fn(async () => []),
    listScriptSummaries: vi.fn(async () => []),
    // …and the centre editor fetches the full definition.
    getAgent: vi.fn(),
    getDatasource: vi.fn(),
    getEvent: vi.fn(),
    getScript: vi.fn(),
    // Everything the dashboard touches on mount.
    fetchWorkflows: vi.fn(async () => []),
    getWorkflowDefinition: vi.fn(),
    updateWorkflowDefinition: vi.fn(),
    listWorkflowRuns: vi.fn(async () => ({ runs: [], total: 0 })),
    getWorkflowRun: vi.fn(),
    listAgents: vi.fn(async () => []),
    listDatasources: vi.fn(async () => []),
    listEvents: vi.fn(async () => []),
    listMcpIntegrations: vi.fn(async () => []),
    listAgentTools: vi.fn(async () => []),
    listConfigKeys: vi.fn(async () => []),
    listServiceIdentities: vi.fn(async () => ({
      enabled: false, identities: [], default_identity: null, error: null,
    })),
    checkBackendHealth: vi.fn(async () => true),
  };
});

import { Dashboard } from "./Dashboard";
import {
  listScriptSummaries, getScript,
  listEventSummaries, getEvent,
  fetchWorkflows, getWorkflowDefinition, updateWorkflowDefinition,
  type ScriptDefinition,
} from "@/lib/api";

const SCRIPT: ScriptDefinition = {
  id: "normalize",
  name: "Normalize",
  description: "flattens the body",
  code: 'output = state["payload"]',
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

/**
 * The dock panels list summaries, so a row carries no `code`, no `event_schema`,
 * no `auth`. Every editor here saves with a whole-document PUT, so opening one
 * on a summary would write the missing fields back as empty. The centre editor
 * must therefore fetch the full definition, and must not appear until it has.
 */
describe("opening a resource from a dock panel", () => {
  it("fetches the full script before the editor appears", async () => {
    vi.mocked(listScriptSummaries).mockResolvedValue([
      { id: SCRIPT.id, name: SCRIPT.name, description: SCRIPT.description },
    ]);
    let release: (s: ScriptDefinition) => void = () => {};
    vi.mocked(getScript).mockImplementation(
      () => new Promise<ScriptDefinition>((resolve) => { release = resolve; }),
    );

    render(<Dashboard />);
    fireEvent.click(screen.getByTitle("Open Library"));
    fireEvent.click(await screen.findByText("Normalize"));

    // Mid-flight: a spinner, not an editor holding partial data.
    await waitFor(() => expect(getScript).toHaveBeenCalledWith("normalize"));
    expect(screen.getByText("Loading…")).toBeInTheDocument();

    release(SCRIPT);
    await waitFor(() =>
      expect(screen.queryByText("Loading…")).not.toBeInTheDocument(),
    );
    // The body arrived from the detail call, not from the list row.
    expect(await screen.findByDisplayValue("Normalize")).toBeInTheDocument();
  });

  it("refuses to open an editor when the detail fetch fails", async () => {
    vi.mocked(listEventSummaries).mockResolvedValue([
      { id: "orders", name: "Order events", description: null, topic: "orders" },
    ]);
    vi.mocked(getEvent).mockRejectedValue(new Error("API 500: boom"));

    render(<Dashboard />);
    fireEvent.click(screen.getByTitle("Open Events"));
    fireEvent.click(await screen.findByText("Order events"));

    // Falling back to the summary would hand the editor an event with no
    // schema, and saving would erase the real one.
    expect(await screen.findByText("Could not open this item")).toBeInTheDocument();
    expect(screen.getByText("API 500: boom")).toBeInTheDocument();
  });
});

it("opens a workflow and saves it with everything the editor does not show", async () => {
  const definition = {
    id: "deps", name: "Dependabot", description: "",
    steps: [{ id: "a", type: "llm", name: "Ask", when: "x > 1", brand_new: 1, next: "END" }],
    on_finish: [{ id: "explain", type: "github", operation: "comment", text: "…", when: 'run_status != "completed"' }],
    fail_on_quota: false,
  };
  const stored = { ...definition, enabled: true, created_at: "2026-01-01", can_edit: true };
  vi.mocked(fetchWorkflows).mockResolvedValue([stored] as never);
  vi.mocked(getWorkflowDefinition).mockResolvedValue(stored);
  vi.mocked(updateWorkflowDefinition).mockResolvedValue(stored);

  render(<Dashboard />);
  fireEvent.click(screen.getByTitle("Open Workflows"));
  fireEvent.click(await screen.findByText("Dependabot"));
  await screen.findByText("Ask");
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

  await waitFor(() => expect(updateWorkflowDefinition).toHaveBeenCalled());
  const [id, sent] = vi.mocked(updateWorkflowDefinition).mock.calls[0];
  const { id: _id, ...fields } = definition;
  expect(id).toBe("deps");
  expect(sent).toMatchObject(fields);
  // The list's toggle owns `enabled`; the rest is the server's.
  for (const key of ["enabled", "created_at", "can_edit"]) expect(sent).not.toHaveProperty(key);
});
