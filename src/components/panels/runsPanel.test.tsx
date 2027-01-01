import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => ({
  ...await vi.importActual<typeof import("@/lib/api")>("@/lib/api"),
  fetchWorkflows: vi.fn(),
  listRunGroups: vi.fn(),
  listWorkflowRuns: vi.fn(async () => ({ runs: [], total: 0 })),
  getCurrentUser: vi.fn(async () => null),
}));
vi.mock("@/lib/concurrencyApi", () => ({ listConcurrencyLimits: vi.fn(async () => { throw new Error("no limits"); }) }));

import * as api from "@/lib/api";
import { makeRun } from "@/test/factoryFixtures";
import type { RunGroup, WorkflowDefinition } from "@/lib/types";
import { GROUP_RUNS_KEY, RunsPanel } from "./RunsPanel";

const wf = (id: string, over: Partial<WorkflowDefinition> = {}): WorkflowDefinition => ({ id, name: id, description: "", steps: [], ...over });
const group = (id: string, completed: number, failed: number, running: number, integration: string | null = null): RunGroup => ({
  workflow_id: id, workflow_name: id, workflow_integration: integration,
  latest: makeRun(`latest-${id}`, {}, { workflow_id: id }), counts: { completed, failed, running }, total: completed + failed + running,
});

const props = {
  selectedId: null, hiddenIds: new Set<string>(), systemFilter: { includeSystem: true, canToggle: false } as never,
  waitingForPerson: [], changed: 0, onOpen: vi.fn(), onNew: vi.fn(), onClose: vi.fn(),
};
const show = (over: Partial<Parameters<typeof RunsPanel>[0]> = {}) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><RunsPanel {...props} {...over} /></SWRConfig>,
);
const names = () => screen.getAllByRole("button", { name: /runs yet|running|waiting|succeeded|failed/ }).map((b) => b.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(api.fetchWorkflows).mockResolvedValue([
    wf("Nightly", { visibility: "team", team_id: "t", team_name: "Platform" }), wf("Alpha", { visibility: "public" }), wf("Quiet", { visibility: "public", starred: true }),
    wf("Embed", { integration: "gbrain" }), wf("Sync", { integration: "gbrain" }),
  ]);
  vi.mocked(api.listRunGroups).mockResolvedValue({ groups: [group("Nightly", 20, 3, 2), group("Embed", 1, 0, 0, "gbrain"), group("Sync", 4, 1, 0, "gbrain")], total: 3 });
});

describe("RunsPanel", () => {
  it("lists every workflow, also without runs, with its runs in words; starred first, then by name", async () => {
    show({ waitingForPerson: [makeRun("w", {}, { workflow_id: "Nightly", status: "waiting_approval" })] });
    await screen.findByText("20 succeeded");
    expect(names()).toEqual(["QuietNo runs yet", "AlphaNo runs yet", expect.stringMatching(/^Embed/), "Nightly1 running20 succeeded3 failed1 needs approval", expect.stringMatching(/^Sync/)]);
    fireEvent.click(screen.getByText("Nightly"));
    expect(props.onOpen).toHaveBeenCalledWith("Nightly");
  });

  it("does not say that a workflow has no runs when all of them were stopped", async () => {
    vi.mocked(api.listRunGroups).mockResolvedValue({ groups: [{ ...group("Alpha", 0, 0, 0), total: 2 }], total: 1 });
    show();
    expect((await screen.findByText("2 stopped")).closest("button")).toHaveTextContent(/^Alpha2 stopped$/);
  });

  it("says nothing about the runs while they could not be counted", async () => {
    vi.mocked(api.listRunGroups).mockRejectedValue(new Error("502"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("502");
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("No runs yet")).toBeNull();
  });

  it("keeps the workflows that have runs in a chosen state, and those with a searched name", async () => {
    show();
    await screen.findByText("20 succeeded");
    fireEvent.click(screen.getByRole("button", { name: "Status filter" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Failed" }));
    expect(screen.getByText("Nightly")).toBeInTheDocument();
    expect(screen.getByText("Sync")).toBeInTheDocument();
    expect(screen.queryByText("Alpha")).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "Search workflows" }), { target: { value: "zzz" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Status filter" })).toBeInTheDocument();
  });

  it("closes the status popup on Escape and on a press outside, handing focus back", async () => {
    show();
    const button = await screen.findByRole("button", { name: "Status filter" });
    fireEvent.click(button);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("groups by team and system workflows by integration, and remembers it", async () => {
    const { unmount } = show();
    await screen.findByText("20 succeeded");
    fireEvent.click(screen.getByRole("button", { name: "Group by team" }));
    expect(localStorage.getItem(GROUP_RUNS_KEY)).toBe("true");
    unmount();
    show();
    expect(await screen.findByRole("region", { name: "Platform" })).toHaveTextContent("Nightly");
    const stack = screen.getByTestId("workflow-stack-gbrain");
    await waitFor(() => expect(stack).toHaveTextContent("5 succeeded1 failed"));
    expect(screen.queryByText("Sync")).toBeNull();
  });

  it("leaves out hidden workflows and keeps the runs of one that is gone", async () => {
    vi.mocked(api.listRunGroups).mockResolvedValue({ groups: [group("Gone", 1, 0, 0)], total: 1 });
    show({ hiddenIds: new Set(["Alpha"]) });
    expect(await screen.findByText("no longer there")).toBeInTheDocument();
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("reads every page of the counts, and no request per workflow", async () => {
    vi.mocked(api.listRunGroups).mockImplementation(async (_limit, offset) => ({ groups: offset ? [group("Nightly", 20, 3, 2)] : [], total: 130 }));
    show();
    await screen.findByText("20 succeeded");
    expect(vi.mocked(api.listRunGroups).mock.calls.map(([limit, offset]) => [limit, offset])).toEqual([[100, 0], [100, 100]]);
    expect(api.listWorkflowRuns).toHaveBeenCalledTimes(1);
  });

  it("shows why it cannot be read", async () => {
    vi.mocked(api.fetchWorkflows).mockRejectedValue(new Error("no connection"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("no connection");
    expect(within(document.body).queryByText("No workflows yet.")).toBeNull();
  });
});
