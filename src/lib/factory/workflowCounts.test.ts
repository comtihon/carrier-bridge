import { describe, expect, it } from "vitest";
import { makeLimit, makeRun, waiter } from "@/test/factoryFixtures";
import type { RunGroup, WorkflowDefinition } from "@/lib/types";
import { hasRunsIn, workflowRows } from "./workflowCounts";

const workflow = (id: string, over: Partial<WorkflowDefinition> = {}): WorkflowDefinition => ({ id, name: id, description: "", steps: [], ...over });
const group = (id: string, counts: RunGroup["counts"]): RunGroup => ({
  workflow_id: id, workflow_name: id, latest: makeRun(`${id}-latest`, {}, { workflow_id: id }), counts, total: counts.completed + counts.failed + counts.running,
});

describe("workflowRows", () => {
  it("lists every workflow, also without runs, starred ones first and then by name", () => {
    const rows = workflowRows({ workflows: [workflow("b"), workflow("c", { starred: true }), workflow("a")], groups: [], waiting: [], limits: null });
    expect(rows.map((row) => row.id)).toEqual(["c", "a", "b"]);
    expect(rows[0].counts).toEqual({ running: 0, waiting: 0, decision: 0, succeeded: 0, failed: 0, stopped: 0 });
  });

  it("parts the unfinished runs into those that run and those that wait, each counted once", () => {
    const limits = { workflows: [makeLimit("workflow", "wf", { queue: [waiter("q", 1)] })], agents: [makeLimit("agent", "a", { queue: [waiter("q", 1), waiter("x", 2, { workflow_id: "other" }), waiter(null, 3)] })], runtimes: [] };
    const [row] = workflowRows({
      workflows: [workflow("wf")], groups: [group("wf", { completed: 7, failed: 2, running: 5 })], limits,
      waiting: [makeRun("p", {}, { status: "waiting_approval" }), makeRun("u", {}, { status: "waiting_quota" })],
    });
    expect(row.counts).toEqual({ running: 2, waiting: 2, decision: 1, succeeded: 7, failed: 2, stopped: 0 });
  });

  it("never counts more waiting runs than there are unfinished ones", () => {
    const limits = { workflows: [makeLimit("workflow", "wf", { queue: [waiter("q", 1), waiter("r", 2)] })], agents: [], runtimes: [] };
    const [row] = workflowRows({ workflows: [workflow("wf")], groups: [group("wf", { completed: 0, failed: 0, running: 1 })], waiting: [], limits });
    expect(row.counts).toMatchObject({ running: 0, waiting: 1 });
  });

  it("asks for no decision on a run that ended meanwhile", () => {
    const [row] = workflowRows({
      workflows: [workflow("wf")], groups: [group("wf", { completed: 1, failed: 0, running: 0 })], limits: null,
      waiting: [makeRun("p", {}, { status: "waiting_approval" })],
    });
    expect(row.counts).toMatchObject({ running: 0, waiting: 0, decision: 0, succeeded: 1 });
  });

  it("counts what the backend has in the total only as stopped", () => {
    const stopped = { ...group("wf", { completed: 1, failed: 1, running: 1 }), total: 5 };
    const [row] = workflowRows({ workflows: [workflow("wf")], groups: [stopped], waiting: [], limits: null });
    expect(row.counts).toMatchObject({ running: 1, succeeded: 1, failed: 1, stopped: 2 });
  });

  it("keeps a workflow that is gone while it has runs", () => {
    const rows = workflowRows({ workflows: [], groups: [group("old", { completed: 1, failed: 0, running: 0 })], waiting: [], limits: null });
    expect(rows).toMatchObject([{ id: "old", gone: true, counts: { succeeded: 1 } }]);
  });
});

it("filters by the states a workflow has runs in", () => {
  const [row] = workflowRows({ workflows: [workflow("wf")], groups: [group("wf", { completed: 0, failed: 2, running: 0 })], waiting: [], limits: null });
  expect(hasRunsIn(row, new Set())).toBe(true);
  expect(hasRunsIn(row, new Set(["running", "failed"]))).toBe(true);
  expect(hasRunsIn(row, new Set(["running", "succeeded"]))).toBe(false);
});
