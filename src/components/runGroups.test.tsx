import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, listRunGroups: vi.fn(), listWorkflowRuns: vi.fn() };
});

import * as api from "@/lib/api";
import type { RunGroup, WorkflowRun } from "@/lib/types";
import { GROUP_RUNS_KEY, WorkflowList } from "./WorkflowList";

function makeRun(id: string, overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id, workflow_id: "wf-1", workflow_name: "Nightly", user_request: `request ${id}`, status: "completed",
    steps: [], approval_status: "not_required", approval_gates: [], tool_call_results: [],
    llm_agent_results: [], action_results: [], execution_results: [], intermediate_outputs: {},
    metadata: {}, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    ...overrides,
  };
}

const GROUPS: RunGroup[] = [
  {
    workflow_id: "wf-1", workflow_name: "Nightly", workflow_integration: null,
    latest: makeRun("r-latest"), counts: { completed: 20, failed: 3, running: 1 }, total: 24,
  },
  {
    workflow_id: "gbrain-embed", workflow_name: "gbrain: embedding backfill", workflow_integration: "gbrain",
    latest: makeRun("r-gb", { workflow_id: "gbrain-embed", workflow_name: "gbrain: embedding backfill", workflow_integration: "gbrain" }),
    counts: { completed: 1, failed: 0, running: 0 }, total: 1,
  },
];

const props = {
  runIds: ["r-latest"],
  runs: { "r-latest": makeRun("r-latest") },
  selectedRunId: null as string | null,
  onSelect: vi.fn(),
  onRemove: vi.fn(),
};

const fresh = (ui: React.ReactNode) =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>);

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.mocked(api.listRunGroups).mockResolvedValue({ groups: GROUPS, total: 2 });
  vi.mocked(api.listWorkflowRuns).mockImplementation(async (limit = 20, offset = 0) => ({
    runs: Array.from({ length: Math.min(limit, 24 - offset) }, (_, i) => makeRun(`r-${offset + i}`)),
    total: 24,
  }));
});

describe("grouping runs by workflow", () => {
  it("is off by default and lists single runs", () => {
    fresh(<WorkflowList {...props} />);
    expect(screen.getByRole("button", { name: "Group runs by workflow" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("run-r-latest")).toBeInTheDocument();
    expect(api.listRunGroups).not.toHaveBeenCalled();
  });

  it("remembers the choice in localStorage across a restart", async () => {
    const { unmount } = fresh(<WorkflowList {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Group runs by workflow" }));
    expect(window.localStorage.getItem(GROUP_RUNS_KEY)).toBe("true");
    unmount();
    fresh(<WorkflowList {...props} />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Group runs by workflow" })).toHaveAttribute("aria-pressed", "true"));
    expect(await screen.findByTestId("run-group-wf-1")).toBeInTheDocument();
  });

  it("stacks each workflow with its latest run and succeeded/failed/running counts", async () => {
    window.localStorage.setItem(GROUP_RUNS_KEY, "true");
    fresh(<WorkflowList {...props} />);
    const stack = await screen.findByTestId("run-group-wf-1");
    expect(within(stack).getByText("request r-latest")).toBeInTheDocument();
    expect(within(stack).getByTestId("run-group-counts")).toHaveTextContent("20 succeeded3 failed1 running");
    // A system workflow's stack is tagged with its integration.
    expect(within(await screen.findByTestId("run-group-gbrain-embed")).getByText("gbrain")).toBeInTheDocument();
  });

  it("unwraps a stack into its last 10 runs, with pages", async () => {
    window.localStorage.setItem(GROUP_RUNS_KEY, "true");
    fresh(<WorkflowList {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: /Unfold Nightly: 24 runs/ }));
    const list = await screen.findByTestId("group-runs-wf-1");
    await waitFor(() => expect(within(list).getAllByTestId(/^run-r-\d+$/)).toHaveLength(10));
    expect(api.listWorkflowRuns).toHaveBeenLastCalledWith(10, 0, "wf-1");
    fireEvent.click(within(list).getByRole("button", { name: "Next runs" }));
    await waitFor(() => expect(api.listWorkflowRuns).toHaveBeenLastCalledWith(10, 10, "wf-1"));
    expect(await within(list).findByTestId("run-r-10")).toBeInTheDocument();
  });

  it("opens the latest run when the stack is clicked", async () => {
    window.localStorage.setItem(GROUP_RUNS_KEY, "true");
    const onSelect = vi.fn();
    fresh(<WorkflowList {...props} onSelect={onSelect} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open the latest run of Nightly" }));
    expect(onSelect).toHaveBeenCalledWith("r-latest");
  });
});

describe("the status popup", () => {
  const runs = {
    a: makeRun("a", { workflow_name: "Running one", status: "running" }),
    b: makeRun("b", { workflow_name: "Failed one", status: "failed" }),
    c: makeRun("c", { workflow_name: "Done one", status: "completed" }),
  };

  it("combines several checked statuses and shows how many are checked", () => {
    fresh(<WorkflowList {...props} runIds={["a", "b", "c"]} runs={runs} />);
    const button = screen.getByRole("button", { name: "Status filter" });
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("checkbox", { name: "Running" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Failed" }));
    expect(screen.getByRole("button", { name: "Status filter, 2 selected" })).toBeInTheDocument();
    expect(screen.getByText("Running one")).toBeInTheDocument();
    expect(screen.getByText("Failed one")).toBeInTheDocument();
    expect(screen.queryByText("Done one")).toBeNull();
  });

  it("closes on Escape and on a click outside, handing focus back to the button", () => {
    fresh(<WorkflowList {...props} runIds={["a", "b", "c"]} runs={runs} />);
    const button = screen.getByRole("button", { name: "Status filter" });
    fireEvent.click(button);
    expect(screen.getByRole("dialog", { name: "Filter runs by status" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("tints and tags runs of system workflows", () => {
    const sys = { s: makeRun("s", { workflow_name: "Sentry triage", workflow_integration: "sentry" }) };
    fresh(<WorkflowList {...props} runIds={["s"]} runs={sys} />);
    const card = screen.getByTestId("run-s");
    expect(within(card).getByText("sentry")).toBeInTheDocument();
    expect(card.className).toMatch(/bg-indigo-950/);
  });
});
