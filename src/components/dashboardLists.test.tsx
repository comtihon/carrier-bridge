/**
 * What the Dashboard does with approvals, stars and saves: the shield, which
 * workflow the Runs panel has first, and that a save which ends late does not bring its item
 * back over the one opened since.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
Element.prototype.scrollIntoView = () => {};

vi.mock("@/lib/listsApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/listsApi")>("@/lib/listsApi"),
  setWorkflowStar: vi.fn(async () => undefined),
}));
// A backend without the chat.
vi.mock("@/lib/chatSessionsApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/chatSessionsApi")>("@/lib/chatSessionsApi"),
  getChatCapabilities: vi.fn(async () => ({ user_id: null, features: [] })),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    // No route of its own: everything a test does not name is missing.
    request: vi.fn(async () => { throw new actual.ApiError(404, "Not Found"); }),
    getCurrentUser: vi.fn(async () => null),
    countPendingApprovals: vi.fn(async () => 0),
    listApprovals: vi.fn(async () => ({ items: [], total: 0, limit: 50, offset: 0 })),
    listAgentSummaries: vi.fn(async () => []),
    listScriptSummaries: vi.fn(async () => []),
    getScript: vi.fn(),
    updateScript: vi.fn(),
    createScript: vi.fn(),
    fetchWorkflows: vi.fn(async () => []),
    getWorkflowDefinition: vi.fn(),
    listWorkflowRuns: vi.fn(async () => ({ runs: [], total: 0 })),
    listRunGroups: vi.fn(async () => ({ groups: [], total: 0 })),
    listAgents: vi.fn(async () => []),
    listDatasources: vi.fn(async () => []),
    listEvents: vi.fn(async () => []),
    listRunners: vi.fn(async () => []),
    listRuntimePools: vi.fn(async () => []),
    listMcpIntegrations: vi.fn(async () => []),
    listAgentTools: vi.fn(async () => []),
  };
});

import * as api from "@/lib/api";
import type { CurrentUser, ScriptDefinition } from "@/lib/api";
import { setWorkflowStar } from "@/lib/listsApi";
import type { WorkflowDefinition } from "@/lib/types";
import { Dashboard } from "./Dashboard";
import { resetCurrentUserCache } from "./Visibility";

const SCRIPTS = ["one", "two"].map((id) => ({ id, name: `Script ${id}`, description: "", code: `output = "${id}"` }));
const ME: CurrentUser = { sub: "u", name: "U", is_admin: false, auth_enabled: true, approvals: "all" };

const show = () => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Dashboard /></SWRConfig>);
const nav = () => screen.getByRole("navigation", { name: "Panels" });
const rail = (name: string) => fireEvent.click(within(nav()).getByRole("button", { name }));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetCurrentUserCache();
  vi.mocked(api.getCurrentUser).mockResolvedValue(ME);
  vi.mocked(api.countPendingApprovals).mockResolvedValue(0);
  vi.mocked(api.fetchWorkflows).mockResolvedValue([]);
  vi.mocked(api.listScriptSummaries).mockResolvedValue(SCRIPTS);
  vi.mocked(api.getScript).mockImplementation(async (id) => SCRIPTS.find((s) => s.id === id)!);
});

describe("a save that ends after another item was opened", () => {
  /** Saves what is open and answers only when told to. */
  function heldSave(save: "updateScript" | "createScript") {
    let finish: (script: ScriptDefinition) => void = () => {};
    vi.mocked(api[save]).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    return (script: ScriptDefinition) => act(async () => finish(script));
  }

  it("leaves the other one on screen", async () => {
    show();
    rail("Open Library");
    fireEvent.click(await screen.findByText("Script one"));
    fireEvent.change(await screen.findByDisplayValue("Script one"), { target: { value: "Renamed" } });
    const finish = heldSave("updateScript");
    fireEvent.click(screen.getByText("Script two"));
    const discard = screen.queryByRole("button", { name: "Discard changes" });
    if (discard) fireEvent.click(discard);
    await screen.findByDisplayValue("Script two");
    await finish({ ...SCRIPTS[0], name: "Renamed" });
    expect(screen.getByDisplayValue("Script two")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Renamed")).toBeNull();
  });

  it("keeps the same script open and takes over its id", async () => {
    show();
    rail("Open Library");
    await screen.findByText("Script one");
    fireEvent.click(screen.getByTitle("New script"));
    fireEvent.change(await screen.findByPlaceholderText("e.g. Normalize Jira payload"), { target: { value: "Fresh" } });
    const finish = heldSave("createScript");
    await finish({ id: "fresh", name: "Fresh", description: "", code: "" });
    vi.mocked(api.updateScript).mockResolvedValue({ id: "fresh", name: "Fresh", description: "", code: "" });
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    await waitFor(() => expect(vi.mocked(api.updateScript).mock.calls[0][0]).toBe("fresh"));
  });
});

describe("the approvals shield", () => {
  it("blinks and says how many wait, but stands still for who asked for less motion", async () => {
    vi.mocked(api.countPendingApprovals).mockResolvedValue(3);
    show();
    const shield = within(nav()).getByRole("button", { name: "Open Approvals" });
    await waitFor(() => expect(shield).toHaveAccessibleDescription("3 waiting for you"));
    expect(shield).toHaveTextContent("3");
    expect(shield.querySelector("svg")).toHaveClass("animate-pulse", "motion-reduce:animate-none");
  });

  it("is still when nothing waits", async () => {
    show();
    await waitFor(() => expect(api.countPendingApprovals).toHaveBeenCalled());
    expect(within(nav()).getByRole("button", { name: "Open Approvals" }).querySelector("svg")).not.toHaveClass("animate-pulse");
  });

  it("is gone for who may approve nothing, with a pinned panel too", async () => {
    localStorage.setItem("carrier-bridge.panels.pinned", '["approvals"]');
    vi.mocked(api.getCurrentUser).mockResolvedValue({ ...ME, approvals: "none" });
    show();
    await waitFor(() => expect(within(nav()).queryByRole("button", { name: /Approvals/ })).toBeNull());
    expect(screen.queryByRole("complementary", { name: "Approvals" })).toBeNull();
  });
});

describe("stars", () => {
  const wf = { id: "w", name: "Flow", description: "", steps: [], starred: false } as unknown as WorkflowDefinition;

  it("are set at once, and bring the workflow to the top of the runs", async () => {
    localStorage.setItem("carrier-bridge.panels.pinned", '["runs"]');
    let starred = false;
    vi.mocked(api.fetchWorkflows).mockImplementation(async () => [{ ...wf, id: "a", name: "Another" }, { ...wf, starred }]);
    vi.mocked(setWorkflowStar).mockImplementation(async () => { starred = true; });
    show();
    rail("Open Workflows");
    const runs = screen.getByRole("complementary", { name: "Runs" });
    const rows = () => within(runs).getAllByRole("button", { name: /No runs yet/ }).map((row) => row.textContent);
    await waitFor(() => expect(rows()).toEqual([expect.stringMatching(/^Another/), expect.stringMatching(/^Flow/)]));
    const star = await screen.findByRole("button", { name: "Star Flow" });
    fireEvent.click(star);
    expect(star).toHaveAttribute("aria-pressed", "true");
    expect(setWorkflowStar).toHaveBeenCalledWith("w", true);
    await waitFor(() => expect(rows()).toEqual([expect.stringMatching(/^Flow/), expect.stringMatching(/^Another/)]));
  });

  it("go back with the reason when they cannot be stored", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([wf]);
    vi.mocked(setWorkflowStar).mockRejectedValue(new Error("no access"));
    show();
    rail("Open Workflows");
    const star = await screen.findByRole("button", { name: "Star Flow" });
    fireEvent.click(star);
    expect(await screen.findByRole("alert")).toHaveTextContent("no access");
    expect(star).toHaveAttribute("aria-pressed", "false");
  });
});

describe("system items", () => {
  it("are hidden in runs and workflows independently, and the toggle stays with an empty list", async () => {
    vi.mocked(api.getCurrentUser).mockResolvedValue({ ...ME, is_admin: true });
    show();
    rail("Open Runs");
    fireEvent.click(await screen.findByRole("button", { name: "Show system runs" }));
    await waitFor(() => expect(api.listRunGroups).toHaveBeenLastCalledWith(100, 0, undefined, { includeSystem: false }));
    expect(vi.mocked(api.listWorkflowRuns).mock.calls.at(-1)![4]).toMatchObject({ includeSystem: false });
    expect(screen.getByRole("button", { name: "Show system runs" })).toHaveAttribute("aria-pressed", "false");
    rail("Open Workflows");
    fireEvent.click(await screen.findByRole("button", { name: "Show system workflows" }));
    await waitFor(() => expect(api.fetchWorkflows).toHaveBeenLastCalledWith(null, { includeSystem: false }));
    expect(localStorage.getItem("carrier-bridge.system-items.runs")).toBe("0");
    expect(localStorage.getItem("carrier-bridge.system-items.workflows")).toBe("0");
    expect(localStorage.getItem("carrier-bridge.system-items.agents")).toBeNull();
  });
});

describe("the workflow of the chat's work", () => {
  const mine = { id: "chat-work-0011223344556677", name: "Chat work", description: "", steps: [] } as unknown as WorkflowDefinition;

  it("is not offered for editing, but its runs are there", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([mine, { ...mine, id: "chat-workshop", name: "Workshop" }]);
    vi.mocked(api.getWorkflowDefinition).mockResolvedValue(mine as never);
    show();
    rail("Open Workflows");
    const workflows = screen.getByRole("complementary", { name: "Workflows" });
    expect(await within(workflows).findByText("Workshop")).toBeInTheDocument();
    expect(within(workflows).queryByText("Chat work")).toBeNull();

    rail("Open Runs");
    const runs = screen.getByRole("complementary", { name: "Runs" });
    fireEvent.click(await within(runs).findByRole("button", { name: /^Chat work/ }));
    expect(await screen.findByRole("heading", { name: "Chat work" })).toBeInTheDocument();
    expect(window.location.hash).toBe(`#workflow-runs=${mine.id}`);
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});
