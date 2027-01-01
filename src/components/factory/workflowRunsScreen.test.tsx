/** The factory view as the user meets it: runs on the graph, what each press opens, and how a poll moves them. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig, type Cache } from "swr";

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
Element.prototype.scrollIntoView = () => {};

vi.mock("@/lib/api", async () => ({
  ...await vi.importActual<typeof import("@/lib/api")>("@/lib/api"),
  listWorkflowRuns: vi.fn(),
  getWorkflowRun: vi.fn(),
  getWorkflowDefinition: vi.fn(),
  approveWorkflowRun: vi.fn(),
  listAgentSummaries: vi.fn(async () => []),
  listRunners: vi.fn(async () => []),
  listRuntimePools: vi.fn(async () => []),
}));
vi.mock("@/lib/concurrencyApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/concurrencyApi")>("@/lib/concurrencyApi"),
  listConcurrencyLimits: vi.fn(),
}));

import * as api from "@/lib/api";
import { listConcurrencyLimits, type ConcurrencyLimits } from "@/lib/concurrencyApi";
import { holder, makeLimit, makeRun, waiter } from "@/test/factoryFixtures";
import type { WorkflowRun } from "@/lib/types";
import { WorkflowRunsScreen } from "./WorkflowRunsScreen";

const WORKFLOW = {
  id: "wf", name: "Review", description: "",
  steps: [
    { id: "plan", type: "langgraph-agent", name: "Plan", next: "fork" },
    { id: "fork", type: "parallel", name: "Both", targets: ["tests", "style"] },
    { id: "tests", type: "langgraph-agent", name: "Tests", next: "approve" },
    { id: "style", type: "langgraph-agent", name: "Style", agent_id: "reader", next: "approve" },
    { id: "approve", type: "human_approval", name: "Approve", next: "END" },
  ],
} as unknown as Awaited<ReturnType<typeof api.getWorkflowDefinition>>;
const NO_LIMITS: ConcurrencyLimits = { workflows: [], agents: [], runtimes: [] };

let runs: WorkflowRun[];
let cache: Cache;
const screenProps = { workflowId: "wf", onOpenRun: vi.fn(), onEdit: vi.fn(), onList: vi.fn() };

const show = () => render(
  <SWRConfig value={{ provider: () => cache, dedupingInterval: 0, focusThrottleInterval: 0 }}><WorkflowRunsScreen {...screenProps} /></SWRConfig>,
);
/** What a poll does, without waiting for its time. */
const poll = () => act(async () => { window.dispatchEvent(new Event("focus")); });
const run = (name: string | RegExp) => screen.findByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  cache = new Map();
  runs = [];
  vi.mocked(api.getWorkflowDefinition).mockResolvedValue(WORKFLOW);
  vi.mocked(listConcurrencyLimits).mockResolvedValue(NO_LIMITS);
  vi.mocked(api.listWorkflowRuns).mockImplementation(async (limit = 50, offset = 0, _id, _exclude, options = {}) => {
    const found = runs.filter((r) => (!options.status || r.status === options.status)
      && (!options.search || r.user_request.toLowerCase().includes(options.search.toLowerCase())));
    return { runs: found.slice(offset, offset + limit), total: found.length };
  });
  vi.mocked(api.getWorkflowRun).mockImplementation(async (id) => ({ ...runs.find((r) => r.id === id)!, partial: false }));
});

describe("the runs on the graph", () => {
  it("are buttons that say run, state and step, one in each parallel branch", async () => {
    runs = [makeRun("a", { plan: "finished", tests: "running", style: "running" })];
    show();
    expect(await run("Request a, working, at Tests")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request a, working, at Style" })).toBeInTheDocument();
    expect(screen.getByText("1 running · 0 waiting")).toBeInTheDocument();
  });

  it("keep their element and glide on when a poll finds them further", async () => {
    runs = [makeRun("a", { plan: "running" })];
    const animate = vi.fn();
    Element.prototype.animate = animate;
    show();
    const mark = await run("Request a, working, at Plan");
    runs = [makeRun("a", { plan: "finished", tests: "running" })];
    await poll();
    expect(await run("Request a, working, at Tests")).toBe(mark);
    expect(animate).toHaveBeenCalledTimes(1);
  });

  it("do not glide for who asked for less motion", async () => {
    runs = [makeRun("a", { plan: "running" })];
    const animate = vi.fn();
    Element.prototype.animate = animate;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    show();
    await run("Request a, working, at Plan");
    runs = [makeRun("a", { plan: "finished", tests: "running" })];
    await poll();
    await run("Request a, working, at Tests");
    expect(animate).not.toHaveBeenCalled();
    vi.stubGlobal("matchMedia", undefined);
  });

  it("fold into a list that can be searched, and back from a run to it", async () => {
    runs = Array.from({ length: 200 }, (_, i) => makeRun(`q${i}`));
    vi.mocked(listConcurrencyLimits).mockResolvedValue({
      ...NO_LIMITS, workflows: [makeLimit("workflow", "wf", { limit: 2, used: 2, queue: runs.map((r, i) => waiter(r.id, i + 1)) })],
    });
    show();
    fireEvent.click(await run(/more at Start/));
    const list = await screen.findByRole("dialog", { name: "Start: 200 runs" });
    fireEvent.change(within(list).getByRole("searchbox"), { target: { value: "request q150" } });
    fireEvent.click(within(list).getByRole("button", { name: "Request q150" }));
    const one = await screen.findByRole("dialog", { name: "Request q150" });
    expect(one).toHaveTextContent("waits for its turn, place 151");
    fireEvent.click(within(one).getByRole("button", { name: /Back/ }));
    expect(await screen.findByRole("dialog", { name: "Start: 200 runs" })).toBeInTheDocument();
  });

  it("are not dropped when their step is not in this version, or the workflow is gone", async () => {
    runs = [makeRun("a", { before: "running" })];
    const { unmount } = show();
    await run("Request a, working, at Steps not in this version");
    unmount();
    cache = new Map();
    vi.mocked(api.getWorkflowDefinition).mockRejectedValue(new api.ApiError(404, "Workflow not found"));
    show();
    await run("Request a, working, at Steps not in this version");
    expect(screen.getByText(/This workflow does not exist any more/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "View of the workflow" })).toBeNull();
  });
});

it("says where it jams, and by whom", async () => {
  runs = ["a", "b", "c"].map((id) => makeRun(id, { plan: "finished", style: "running" }));
  vi.mocked(listConcurrencyLimits).mockResolvedValue({ ...NO_LIMITS, agents: [makeLimit("agent", "reader", {
    limit: 2, used: 2, holders: ["a", "b"].map((id) => holder(id, { step_id: "style" })),
    queue: [waiter("c", 1, { step_id: "style" }), waiter("x", 2, { workflow_id: "other" })],
  })] });
  show();
  await run(/Request c, waits .*, at Style/);
  expect(screen.getByRole("region", { name: "Style" })).toHaveTextContent("Bottleneck: 2 of 2 in use, 2 waiting, 1 of them from other workflows");
  expect(screen.getByRole("region", { name: "Tests" })).not.toHaveTextContent("Bottleneck");
  expect(screen.getByRole("button", { name: "Style" })).toBeInTheDocument();
});

describe("pressing", () => {
  it("a run that needs a decision opens the approval, which answers it", async () => {
    runs = [makeRun("a", { plan: "finished", approve: "waiting_approval" }, {
      status: "waiting_approval", can_approve: true, interrupt_payload: { summary: "Merge it?" }, approval_request: "req-1",
    })];
    vi.mocked(api.approveWorkflowRun).mockResolvedValue(makeRun("a", { approve: "finished" }));
    show();
    fireEvent.click(await run("Request a, Needs you, at Approve"));
    const dialog = await screen.findByRole("dialog", { name: "Request a" });
    expect(await within(dialog).findByText("Merge it?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(api.approveWorkflowRun).toHaveBeenCalled());
    expect(vi.mocked(api.approveWorkflowRun).mock.calls[0][0]).toBe("a");
    expect(JSON.stringify(vi.mocked(api.approveWorkflowRun).mock.calls[0])).toContain("req-1");
  });

  it("a run at an agent shows that step with its output so far, and leads to the run", async () => {
    runs = [makeRun("a", { plan: "running" }, { intermediate_outputs: { _agent_progress_plan: ["Reading the change"] } })];
    show();
    const mark = await run("Request a, working, at Plan");
    mark.focus();
    fireEvent.click(mark);
    const dialog = await screen.findByRole("dialog", { name: "Request a" });
    expect(await within(dialog).findByText("Reading the change")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Open run" }));
    expect(screenProps.onOpenRun).toHaveBeenCalledWith("a");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mark).toHaveFocus();
  });

  it("a step lists the last ten runs that passed it, and opens one at this step", async () => {
    runs = Array.from({ length: 12 }, (_, i) => makeRun(`r${i}`, { plan: "finished", tests: i === 0 ? "failed" : "finished" }, {
      status: "completed", created_at: `2027-01-01T10:${10 + i}:00Z`,
    }));
    runs.push(makeRun("never", { plan: "failed" }, { status: "failed" }));
    show();
    fireEvent.click(await run("Tests: runs that passed it"));
    const dialog = await screen.findByRole("dialog", { name: "Runs that passed Tests" });
    await waitFor(() => expect(within(dialog).getAllByRole("row")).toHaveLength(11));
    expect(within(dialog).getByText("Searched all 13 runs of this workflow.")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "r0" } });
    fireEvent.click(await within(dialog).findByRole("button", { name: "Request r0" }));
    expect(await screen.findByRole("dialog", { name: "Request r0" })).toBeInTheDocument();
  });

  it("a step opened again has the runs that came since", async () => {
    runs = [makeRun("old", { tests: "finished" }, { status: "completed" })];
    show();
    for (const [name, all] of [["Request old", 1], ["Request new", 2]] as const) {
      fireEvent.click(await run("Tests: runs that passed it"));
      const dialog = await screen.findByRole("dialog", { name: "Runs that passed Tests" });
      expect(await within(dialog).findByRole("button", { name })).toBeInTheDocument();
      expect(await within(dialog).findByText(`Searched all ${all} runs of this workflow.`)).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      runs.push(makeRun("new", { tests: "finished" }, { status: "completed" }));
    }
  });

  it("a step of a workflow with many runs says that only a part was searched, until asked for more", async () => {
    runs = Array.from({ length: 250 }, (_, i) => makeRun(`r${i}`, { plan: "finished", tests: i === 240 ? "finished" : "pending" }, { status: "completed" }));
    show();
    fireEvent.click(await run("Tests: runs that passed it"));
    const dialog = await screen.findByRole("dialog", { name: "Runs that passed Tests" });
    expect(await within(dialog).findByText("Looked at the newest 100 of 250 runs.")).toBeInTheDocument();
    expect(within(dialog).getByText("No run among those looked at has passed this step.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Look further back" }));
    await within(dialog).findByText("Looked at the newest 200 of 250 runs.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Look further back" }));
    expect(await within(dialog).findByRole("button", { name: "Request r240" })).toBeInTheDocument();
  });

  it("a step does not claim to have searched anything when the runs could not be read", async () => {
    show();
    await run("Tests: runs that passed it");
    vi.mocked(api.listWorkflowRuns).mockRejectedValue(new api.ApiError(500, "database is down"));
    fireEvent.click(await run("Tests: runs that passed it"));
    const dialog = await screen.findByRole("dialog", { name: "Runs that passed Tests" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("database is down");
    expect(within(dialog).getByRole("status")).toBeEmptyDOMElement();
  });

  it("the search of a step finds an old run by words of its input in any order, and by date with them", async () => {
    runs = Array.from({ length: 150 }, (_, i) => makeRun(`r${i}`, { tests: "finished" }, { status: "completed" }));
    runs.push(makeRun("far", { tests: "finished" }, { status: "completed", user_request: "fix the login page", created_at: "2026-11-20T10:00:00Z" }));
    show();
    fireEvent.click(await run("Tests: runs that passed it"));
    const dialog = await screen.findByRole("dialog", { name: "Runs that passed Tests" });
    for (const search of ["login fix", "2026-11 login", "fix page"]) {
      fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: search } });
      expect(await within(dialog).findByRole("button", { name: "fix the login page" })).toBeInTheDocument();
      expect(await within(dialog).findByText("Looked at the newest 100 of 151 runs, and at the input of all runs.")).toBeInTheDocument();
      fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "" } });
      await waitFor(() => expect(within(dialog).queryByRole("button", { name: "fix the login page" })).toBeNull());
    }
    // More runs have the word than were read.
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "request" } });
    expect(await within(dialog).findByText(/and at some of those with these words in their input/)).toBeInTheDocument();
  });

  it("All runs finds a finished run by its input", async () => {
    runs = [makeRun("old", { plan: "finished" }, { status: "completed", user_request: "Fix the login" })];
    show();
    fireEvent.click(await run("All runs"));
    const dialog = await screen.findByRole("dialog", { name: "Runs of this workflow" });
    expect(within(dialog).getByRole("searchbox")).toHaveFocus();
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "LOGIN" } });
    expect(await within(dialog).findByRole("button", { name: "Fix the login" })).toBeInTheDocument();
    await waitFor(() => expect(vi.mocked(api.listWorkflowRuns).mock.calls.at(-1)![4]).toMatchObject({ search: "LOGIN" }));
  });

  it("All runs opens an unfinished run where it is: with the approval it waits for, or the output so far", async () => {
    runs = [
      makeRun("a", { plan: "finished", approve: "waiting_approval" }, { status: "waiting_approval", can_approve: true, interrupt_payload: { summary: "Merge it?" } }),
      makeRun("b", { plan: "running" }, { intermediate_outputs: { _agent_progress_plan: ["Reading the change"] } }),
    ];
    show();
    for (const [name, text] of [["Request a", "Merge it?"], ["Request b", "Reading the change"]]) {
      fireEvent.click(await run("All runs"));
      const list = await screen.findByRole("dialog", { name: "Runs of this workflow" });
      fireEvent.click(await within(list).findByRole("button", { name }));
      const dialog = await screen.findByRole("dialog", { name });
      expect(await within(dialog).findByText(text)).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });

  it("a run at work whose agent asks something has the question, though no list tells", async () => {
    const question = { pending_question: { question: "Which branch?" } };
    runs = [makeRun("a", { plan: "running" }, { current_step: "plan" })];
    vi.mocked(api.getWorkflowRun).mockImplementation(async () => ({ ...runs[0], ...question, partial: false }));
    show();
    fireEvent.click(await run("Request a, working, at Plan"));
    expect(await within(await screen.findByRole("dialog", { name: "Request a" })).findByText("Which branch?")).toBeInTheDocument();
  });

  it("the tray of failed runs says how many were only stopped, and lists those when none failed", async () => {
    runs = [makeRun("c", {}, { status: "cancelled" })];
    show();
    fireEvent.click(await run(/^Failed or stopped/));
    const list = await screen.findByRole("dialog", { name: "Runs of this workflow" });
    expect(await within(list).findByRole("button", { name: "Request c" })).toBeInTheDocument();
    expect(screen.getByText("0 failed, 1 stopped")).toBeInTheDocument();
  });

  it("Edit leads to the editor", async () => {
    show();
    fireEvent.click(await run("Edit"));
    expect(screenProps.onEdit).toHaveBeenCalled();
  });
});

describe("when reading fails", () => {
  it("says so instead of an empty factory", async () => {
    vi.mocked(api.listWorkflowRuns).mockRejectedValue(new api.ApiError(500, "database is down"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("database is down");
  });

  it("keeps what was there, and says that it may be old", async () => {
    runs = [makeRun("a", { plan: "running" })];
    show();
    await run("Request a, working, at Plan");
    vi.mocked(api.listWorkflowRuns).mockRejectedValue(new api.ApiError(500, "database is down"));
    await poll();
    expect(await screen.findByText("database is down (what you see may be out of date)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request a, working, at Plan" })).toBeInTheDocument();
  });
});
