/**
 * The shell as the user meets it: one unpinned panel, pins, main screens,
 * the way back, and the question before unsaved edits are lost.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
// jsdom has no layout, and knows no pointer that a test made up.
Element.prototype.scrollIntoView = () => {};
Element.prototype.setPointerCapture = () => {};

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getCurrentUser: vi.fn(async () => null),
    countPendingApprovals: vi.fn(async () => 0),
    listAgentSummaries: vi.fn(async () => []),
    listScriptSummaries: vi.fn(async () => []),
    listEventSummaries: vi.fn(async () => []),
    getScript: vi.fn(),
    updateScript: vi.fn(),
    getEvent: vi.fn(),
    updateEvent: vi.fn(),
    fetchWorkflows: vi.fn(async () => []),
    getWorkflowDefinition: vi.fn(),
    updateWorkflowDefinition: vi.fn(),
    listWorkflowRuns: vi.fn(async () => ({ runs: [], total: 0 })),
    listAgents: vi.fn(async () => []),
    listDatasources: vi.fn(async () => []),
    listEvents: vi.fn(async () => []),
    listRunners: vi.fn(async () => []),
    getRunner: vi.fn(),
    listRuntimePools: vi.fn(async () => []),
    listTeams: vi.fn(async () => []),
    listRunGroups: vi.fn(async () => ({ groups: [], total: 0 })),
    getAgent: vi.fn(),
    listMcpIntegrations: vi.fn(async () => []),
    listAgentTools: vi.fn(async () => []),
  };
});
// A backend without agent sessions; `agentSessions.test.tsx` has one with them.
vi.mock("@/lib/agentSessionsApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/agentSessionsApi")>("@/lib/agentSessionsApi"),
  getSessionFeatures: vi.fn(async () => []),
}));
vi.mock("@/lib/concurrencyApi", () => ({ listConcurrencyLimits: vi.fn(async () => null) }));

vi.mock("@/lib/chatApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/chatApi")>("@/lib/chatApi"),
  listChatThreads: vi.fn(),
  listWorkflowDrafts: vi.fn(),
}));

// The screens as an older backend leaves them: their short empty states.
vi.mock("@/lib/statisticsApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/statisticsApi")>("@/lib/statisticsApi"),
  getStatistics: vi.fn(async () => { throw new api.ApiError(404, "Not Found"); }),
}));

import * as api from "@/lib/api";
import * as chatApi from "@/lib/chatApi";
import { listConcurrencyLimits } from "@/lib/concurrencyApi";
import { getStatistics } from "@/lib/statisticsApi";
import type { Runner } from "@/lib/api";
import { Dashboard } from "../Dashboard";
import { PANEL_SCREENS } from "./panelScreens";
import { useScreenState, useShellNav } from "./nav";

const SCRIPTS = ["one", "two"].map((id) => ({ id, name: `Script ${id}`, description: "", code: `output = "${id}"` }));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  delete PANEL_SCREENS.events;
  // A backend without chat threads; `chat.test.tsx` has one with them.
  vi.mocked(chatApi.listChatThreads).mockRejectedValue(new api.ApiError(404, "Not Found"));
  vi.mocked(chatApi.listWorkflowDrafts).mockRejectedValue(new api.ApiError(404, "Not Found"));
  vi.mocked(api.listScriptSummaries).mockResolvedValue(SCRIPTS);
  vi.mocked(api.getScript).mockImplementation(async (id) => SCRIPTS.find((s) => s.id === id)!);
});

const panel = (name: string) => screen.queryByRole("complementary", { name });
const rail = (name: string) =>
  fireEvent.click(within(screen.getByRole("navigation", { name: "Panels" })).getByRole("button", { name }));
const dialog = () => screen.queryByRole("dialog", { name: "Discard unsaved changes?" });

/** `findBy` answers when the page has changed, which can be before the effects of that render ran. */
const settled = () => act(async () => {});

/** The Library is its own main screen: with nothing open its grid has the main area's space. */
function expectLibraryFills() {
  expect(screen.queryByRole("main")).toBeNull();
  expect(panel("Library")!.style.width).toBe("");
  expect(screen.queryByRole("separator", { name: "Resize Library" })).toBeNull();
}

async function openScript(name = "Script one") {
  rail("Open Library");
  return await openScriptRow(name);
}

async function openScriptRow(name: string) {
  fireEvent.click(await screen.findByText(name));
  const input = await screen.findByDisplayValue(name) as HTMLInputElement;
  // The editor fills its form in an effect: typing before that would be undone by it.
  await settled();
  return input;
}

describe("panels", () => {
  it("opens one at a time and shows its main screen", async () => {
    render(<Dashboard />);
    expect(screen.getByTestId("screen-home")).toBeInTheDocument();
    expect(panel("Runs")).toBeNull();
    rail("Open Runs");
    expect(screen.getByTestId("screen-runs")).toBeInTheDocument();
    expect(screen.queryByText(/LangGraph/)).toBeNull();
    rail("Open Agents");
    expect(panel("Runs")).toBeNull();
    expect(panel("Agents")).toBeInTheDocument();
    expect(await within(screen.getByTestId("screen-agents")).findByRole("button", { name: "New agent" })).toBeInTheDocument();
    await act(async () => {});
  });

  it("keeps pinned panels, also after a reload", async () => {
    const { unmount } = render(<Dashboard />);
    rail("Open Runs");
    fireEvent.click(screen.getByRole("button", { name: "Pin Runs" }));
    rail("Open Agents");
    rail("Open Events");
    expect(panel("Runs")).toBeInTheDocument();
    expect(panel("Agents")).toBeNull();
    expect(panel("Events")).toBeInTheDocument();
    unmount();
    render(<Dashboard />);
    expect(screen.getByRole("button", { name: "Pin Runs" })).toHaveAttribute("aria-pressed", "true");
    await act(async () => {});
  });

  it("closes the editor with the panel it was opened from, but not with another one", async () => {
    render(<Dashboard />);
    rail("Open Runs");
    fireEvent.click(screen.getByRole("button", { name: "Pin Runs" }));
    await openScript();
    rail("Close Runs");
    expect(screen.getByDisplayValue("Script one")).toBeInTheDocument();
    rail("Close Library");
    expect(screen.queryByDisplayValue("Script one")).toBeNull();
    expect(dialog()).toBeNull();
  });

  it("returns to the main screen from the panel's title", async () => {
    render(<Dashboard />);
    await openScript();
    fireEvent.click(screen.getByRole("button", { name: "Library" }));
    expectLibraryFills();
  });

  it("gives the Library all free space, and a column's width beside an open script", async () => {
    render(<Dashboard />);
    rail("Open Library");
    await screen.findByText("Script one");
    expectLibraryFills();
    await openScriptRow("Script one");
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(panel("Library")!.style.width).not.toBe("");
    rail("Open Agents");
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(panel("Agents")!.style.width).not.toBe("");
    await act(async () => {});
  });

  it("resizes with the keyboard and the pointer, stores the width and resets it on double-click", async () => {
    render(<Dashboard />);
    rail("Open Runs");
    const handle = screen.getByRole("separator", { name: "Resize Runs" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(panel("Runs")).toHaveStyle({ width: "272px" });
    expect(JSON.parse(localStorage.getItem("carrier-bridge.panels.widths")!)).toEqual({ runs: 272 });
    fireEvent.pointerDown(handle, { button: 0, clientX: 100 });
    fireEvent.pointerMove(handle, { clientX: 140 });
    fireEvent.pointerUp(handle);
    expect(handle).toHaveAttribute("aria-valuenow", "312");
    fireEvent.doubleClick(handle);
    expect(panel("Runs")).toHaveStyle({ width: "256px" });
    expect(localStorage.getItem("carrier-bridge.panels.widths")).toBe("{}");
    await act(async () => {});
  });

  it("keeps the chat alive when another panel replaces it", async () => {
    render(<Dashboard />);
    rail("Open Copilot");
    fireEvent.change(await screen.findByPlaceholderText("Ask me anything…"), { target: { value: "hello" } });
    rail("Open Agents");
    rail("Open Copilot");
    expect(screen.getByPlaceholderText("Ask me anything…")).toHaveValue("hello");
    await act(async () => {});
  });
});

describe("unsaved edits", () => {
  it("ask before the panel is replaced, and stay when the user keeps editing", async () => {
    render(<Dashboard />);
    const name = await openScript();
    fireEvent.change(name, { target: { value: "Edited" } });
    rail("Open Agents");
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep editing" })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(dialog()).toBeNull();
    expect(screen.getByDisplayValue("Edited")).toBeInTheDocument();
    expect(panel("Library")).toBeInTheDocument();

    rail("Open Agents");
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(panel("Agents")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Edited")).toBeNull();
    await act(async () => {});
  });

  it("ask before another row or the editor's own Close", async () => {
    render(<Dashboard />);
    const name = await openScript();
    fireEvent.change(name, { target: { value: "Edited" } });
    fireEvent.click(screen.getByText("Script two"));
    expect(dialog()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    fireEvent.click(screen.getByTitle("Close editor"));
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expectLibraryFills();
  });

  it("of a machine ask before another machine, and before its panel closes it", async () => {
    const machines = ["one", "two"].map((id) => ({
      id, name: `Machine ${id}`, hostname: id, os: "linux", arch: "arm64", tz: "UTC", version: "1", agents: [], default_agent: null,
      labels: {}, online: true, last_seen: null, connected_at: null, created_at: null, approved_by_name: null, limits: {},
      visibility: "public", owner_id: null, owner_name: null, team_id: null, team_name: null, can_edit: true,
      agent_definitions: [], agent_concurrency: {},
    } as unknown as Runner));
    vi.mocked(api.listRunners).mockResolvedValue(machines);
    vi.mocked(api.getRunner).mockImplementation(async (id) => machines.find((m) => m.id === id)!);
    render(<Dashboard />);
    rail("Open Runtimes");
    fireEvent.click(await screen.findByText("Machine one"));
    const name = await screen.findByLabelText("Name");
    await settled();
    fireEvent.change(name, { target: { value: "Edited" } });
    fireEvent.click(screen.getByText("Machine two"));
    expect(dialog()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Edited");
    rail("Close Runtimes");
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(panel("Runtimes")).toBeNull();
    expect(screen.queryByLabelText("Name")).toBeNull();
  });

  it("do not ask when an unrelated panel opens next to a pinned one", async () => {
    render(<Dashboard />);
    const name = await openScript();
    fireEvent.click(screen.getByRole("button", { name: "Pin Library" }));
    fireEvent.change(name, { target: { value: "Edited" } });
    rail("Open Agents");
    expect(dialog()).toBeNull();
    expect(screen.getByDisplayValue("Edited")).toBeInTheDocument();
    await act(async () => {});
  });

  it("are gone after a save, which keeps the edited code in the editor", async () => {
    vi.mocked(api.updateScript).mockImplementation(async (id, p) => ({ ...SCRIPTS[0], id, ...p }) as never);
    render(<Dashboard />);
    const name = await openScript();
    fireEvent.change(name, { target: { value: "Edited" } });
    fireEvent.change(screen.getByDisplayValue('output = "one"'), { target: { value: "output = 42" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/^Saved/);
    await settled();
    expect(screen.getByDisplayValue("output = 42")).toBeInTheDocument();
    rail("Open Agents");
    expect(dialog()).toBeNull();
    await act(async () => {});
  });

  it("are seen in an event, also after a save", async () => {
    const event = { id: "orders", name: "Orders", description: null, topic: "orders", subscription: "", event_schema: null };
    vi.mocked(api.listEventSummaries).mockResolvedValue([event]);
    vi.mocked(api.getEvent).mockResolvedValue(event as never);
    vi.mocked(api.updateEvent).mockResolvedValue(event as never);
    render(<Dashboard />);
    rail("Open Events");
    fireEvent.click(await screen.findByText("Orders"));
    fireEvent.change(await screen.findByDisplayValue("Orders"), { target: { value: "Orders 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await screen.findByText(/^Saved/);
    await settled();
    fireEvent.click(screen.getByTitle("Close editor"));
    expect(dialog()).toBeNull();
    expect(screen.getByTestId("screen-events")).toBeInTheDocument();
  });
});

describe("a panel's main screen", () => {
  function EventsScreen() {
    const nav = useShellNav();
    const [period, setPeriod] = useScreenState("events.period", "7d");
    return (
      <>
        <p>period {period}</p>
        <button onClick={() => setPeriod("24h")}>24h</button>
        <button onClick={() => nav.openItem({ kind: "script", id: "one" })}>open script</button>
      </>
    );
  }

  it("opens an item with a way back to the same view", async () => {
    PANEL_SCREENS.events = EventsScreen;
    render(<Dashboard />);
    rail("Open Events");
    fireEvent.click(screen.getByRole("button", { name: "24h" }));
    fireEvent.click(screen.getByRole("button", { name: "open script" }));
    await screen.findByDisplayValue("Script one");
    // The dock stays as it was; the item belongs to Events.
    expect(panel("Events")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to Events" }));
    expect(screen.getByText("period 24h")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Back to/ })).toBeNull();
  });
});

describe("the team tag", () => {
  it("opens the team's page for a member who manages nothing", async () => {
    vi.mocked(api.getCurrentUser).mockResolvedValue({
      sub: "u1", name: "Alex", is_admin: false, auth_enabled: true, team: { id: "t1", name: "Engineering", role: "member" },
    });
    vi.mocked(api.listTeams).mockResolvedValue([{ id: "t1", name: "Engineering", members: [{ sub: "u1", name: "Alex", email: null, role: "member" }] }]);
    // The signed-in user is read once per page load, so this needs a fresh copy of the app.
    vi.resetModules();
    const { Dashboard: Fresh } = await import("../Dashboard");
    render(<Fresh />);
    fireEvent.click(await screen.findByRole("button", { name: "Open team Engineering" }));
    expect(await within(screen.getByTestId("screen-teams")).findByRole("region", { name: "Teammates" })).toHaveTextContent("Alex (you)");
    // Their panel lists the team, and offers nothing to change.
    expect(within(panel("Teams")!).queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Open Teams" })).toBeNull();
  });
});

describe("the workflow editor", () => {
  const stored = { id: "deps", name: "Dependabot", description: "", steps: [{ id: "a", type: "llm", name: "Ask", next: "END" }], can_edit: true };
  beforeEach(() => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([stored] as never);
    vi.mocked(api.getWorkflowDefinition).mockResolvedValue(stored as never);
  });

  it("is not unsaved by being opened or shown as YAML, only by an edit", async () => {
    render(<Dashboard />);
    rail("Open Workflows");
    fireEvent.click(await screen.findByText("Dependabot"));
    await screen.findByText("Ask");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Visual" }));
    fireEvent.click(screen.getByRole("button", { name: /YAML/ }));
    fireEvent.click(screen.getByRole("button", { name: /Visual/ }));
    fireEvent.click(screen.getByTitle("Show the Workflows main screen"));
    expect(dialog()).toBeNull();

    fireEvent.click(await screen.findByText("Dependabot"));
    await screen.findByText("Ask");
    fireEvent.change(screen.getByPlaceholderText("Workflow name…"), { target: { value: "Renamed" } });
    rail("Close Workflows");
    await waitFor(() => expect(dialog()).toBeInTheDocument());
  });

  it("switches to its runs and back, with an address, and asks before unsaved edits are left", async () => {
    render(<Dashboard />);
    rail("Open Workflows");
    fireEvent.click(await screen.findByText("Dependabot"));
    const view = () => within(screen.getByRole("group", { name: "View of the workflow" }));
    await screen.findByText("Ask");
    fireEvent.change(screen.getByPlaceholderText("Workflow name…"), { target: { value: "Renamed" } });
    fireEvent.click(view().getByRole("button", { name: "Runs" }));
    fireEvent.click(within(dialog()!).getByRole("button", { name: "Keep editing" }));
    expect(screen.getByPlaceholderText("Workflow name…")).toHaveValue("Renamed");

    fireEvent.click(view().getByRole("button", { name: "Runs" }));
    fireEvent.click(within(dialog()!).getByRole("button", { name: "Discard changes" }));
    expect(await screen.findByRole("region", { name: "Runs of the workflow" })).toHaveTextContent("Dependabot");
    expect(window.location.hash).toMatch(/^#workflow-runs=/);
    fireEvent.click(view().getByRole("button", { name: "Edit" }));
    expect(await screen.findByPlaceholderText("Workflow name…")).toHaveValue("Dependabot");
    expect(window.location.hash).toBe("");
  });

  it("is opened with its runs by its address", async () => {
    window.history.replaceState(null, "", "/#workflow-runs=w");
    render(<Dashboard />);
    expect(await screen.findByRole("region", { name: "Runs of the workflow" })).toBeInTheDocument();
    expect(panel("Runs")).toBeInTheDocument();
    // A phone has room for one of the two, and the way back leads to the list.
    expect(screen.getByTestId("dock-panels")).toHaveClass("max-md:hidden");
    fireEvent.click(screen.getByRole("button", { name: "All workflows" }));
    expect(screen.getByTestId("dock-panels")).not.toHaveClass("max-md:hidden");
    expect(screen.getByRole("main")).toHaveClass("max-md:hidden");
    window.history.replaceState(null, "", "/");
  });

  it("sends the concurrency limit only when it was changed here", async () => {
    vi.mocked(api.getWorkflowDefinition).mockResolvedValue({ ...stored, max_concurrency: 2 } as never);
    vi.mocked(api.updateWorkflowDefinition).mockImplementation(async () => stored as never);
    vi.mocked(listConcurrencyLimits).mockResolvedValue({ workflows: [], agents: [], runtimes: [] });
    // A cache of its own: another test may just have asked an older carrier.
    render(<SWRConfig value={{ provider: () => new Map() }}><Dashboard /></SWRConfig>);
    rail("Open Workflows");
    fireEvent.click(await screen.findByText("Dependabot"));
    await screen.findByText("Ask");
    const save = async (times: number) => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(api.updateWorkflowDefinition).toHaveBeenCalledTimes(times));
      return vi.mocked(api.updateWorkflowDefinition).mock.lastCall?.[1];
    };
    expect(await save(1)).not.toHaveProperty("max_concurrency");
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    const field = await screen.findByLabelText(/^Runs at once/);
    expect(field).toHaveValue(2);
    fireEvent.change(field, { target: { value: "" } });
    expect(await save(2)).toHaveProperty("max_concurrency", null);
    await act(async () => {});
  });

  it("asks about a new workflow once something was chosen, until it is stored", async () => {
    render(<Dashboard />);
    rail("Open Workflows");
    const start = async () => {
      fireEvent.click(within(panel("Workflows")!).getByRole("button", { name: "New" }));
      return await screen.findByRole("form", { name: "New workflow" });
    };
    const close = () => fireEvent.click(screen.getByTitle("Show the Workflows main screen"));
    await start();
    close();
    expect(dialog()).toBeNull();

    await start();
    fireEvent.click(screen.getByRole("radio", { name: "Auto" }));
    close();
    expect(dialog()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to agents" }));
    close();
    expect(dialog()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.getByTestId("screen-workflows")).toBeInTheDocument();
    await act(async () => {});
  });
});

describe("the agent editor", () => {
  it("is not unsaved by being opened, only by an edit", async () => {
    const agent = { id: "coder", name: "Coder", description: "", default_runtime: "local", agent_input: { model: "m" }, can_edit: true };
    vi.mocked(api.listAgentSummaries).mockResolvedValue([{ ...agent, runner_id: null, has_prompt: true }] as never);
    vi.mocked(api.getAgent).mockResolvedValue(agent as never);
    render(<Dashboard />);
    rail("Open Agents");
    fireEvent.click(await screen.findByText("Coder"));
    const prompt = await screen.findByLabelText("System prompt");
    fireEvent.click(screen.getByTitle("Show the Agents main screen"));
    expect(dialog()).toBeNull();
    expect(prompt).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Coder"));
    fireEvent.change(await screen.findByLabelText("System prompt"), { target: { value: "Be brief" } });
    rail("Close Agents");
    expect(dialog()).toBeInTheDocument();
  });
});

describe("without an open panel", () => {
  it("leads back to the overview from what was opened there", async () => {
    vi.mocked(getStatistics).mockImplementation(async (path) => ({
      period: "24h", from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z", include_system: false, recorded_since: "2025-01-01T00:00:00Z",
      tokens: { input: 0, cached_input: 0, output: 0, total: 0 }, tokens_by_workflow: [],
      totals: { runs: 0, succeeded: 0, failed: 0, cancelled: 0, rejected: 0, average_seconds: null },
      agents: path === "agents" ? [{ id: "a", name: "Coder", steps: 2, tokens: { input: 0, cached_input: 0, output: 0, total: 5 } }] : [],
    }) as never);
    vi.mocked(api.getAgent).mockResolvedValue({ id: "a", name: "Coder" } as never);
    render(<SWRConfig value={{ provider: () => new Map() }}><Dashboard /></SWRConfig>);
    fireEvent.click(await screen.findByRole("button", { name: "Coder" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back to Overview" }));
    expect(await screen.findByText("Last 24 hours")).toBeInTheDocument();
  });
});
