import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, listWorkflowRuns: vi.fn(), getWorkflowRun: vi.fn() };
});
vi.mock("@/lib/concurrencyApi", () => ({ listConcurrencyLimits: vi.fn() }));

import { ApiError, getWorkflowRun, listWorkflowRuns } from "@/lib/api";
import { listConcurrencyLimits } from "@/lib/concurrencyApi";
import { makeRun } from "@/test/factoryFixtures";
import type { WorkflowRun } from "@/lib/types";
import { pollAfter, readFactory } from "./factoryFeed";

const limits = { workflows: [], agents: [], runtimes: [] };
let stored: WorkflowRun[];
let extra: Record<string, number>;
/** Runs the lists do not have, since newer ones are in front of them. */
let buried: WorkflowRun[];
const ids = (runs: WorkflowRun[]) => runs.map((run) => run.id);

beforeEach(() => {
  vi.clearAllMocks();
  stored = [];
  extra = {};
  buried = [];
  vi.mocked(getWorkflowRun).mockImplementation(async (id) => {
    const run = [...stored, ...buried].find((r) => r.id === id);
    if (!run) throw new ApiError(404, "Run not found");
    return run;
  });
  vi.mocked(listConcurrencyLimits).mockResolvedValue(limits);
  vi.mocked(listWorkflowRuns).mockImplementation(async (limit = 0, _offset, _workflow, _exclude, { status = "running" } = {}) => {
    const runs = stored.filter((run) => run.status === status);
    return { runs: runs.slice(0, limit), total: runs.length + (extra[status] ?? 0) };
  });
});

describe("readFactory", () => {
  it("reads every unfinished status and the newest finished runs, of this workflow only", async () => {
    stored = [
      makeRun("a"), makeRun("b", {}, { status: "waiting_quota" }), makeRun("c", {}, { status: "completed" }),
      makeRun("d", {}, { status: "failed", updated_at: "2027-01-01T09:00:00Z" }), makeRun("e", {}, { status: "rejected" }),
    ];
    const snapshot = await readFactory("wf");
    expect(ids(snapshot.unfinished)).toEqual(["a", "b"]);
    expect(snapshot.finished).toMatchObject({ totals: { completed: 1, failed: 1, cancelled: 0, rejected: 1 } });
    expect(ids(snapshot.finished.failed)).toEqual(["e", "d"]);
    for (const call of vi.mocked(listWorkflowRuns).mock.calls) expect(call[2]).toBe("wf");
  });

  it("makes five requests a poll, however many runs there are, while none ends", async () => {
    stored = Array.from({ length: 200 }, (_, i) => makeRun(`r${i}`));
    const first = await readFactory("wf");
    vi.clearAllMocks();
    const next = await readFactory("wf", first);
    expect(next.unfinished).toHaveLength(200);
    expect(listWorkflowRuns).toHaveBeenCalledTimes(4);
    expect(listConcurrencyLimits).toHaveBeenCalledTimes(1);
  });

  it("looks for a run that left among the finished ones at once", async () => {
    stored = [makeRun("a")];
    const first = await readFactory("wf");
    stored = [makeRun("a", {}, { status: "completed" })];
    const next = await readFactory("wf", first);
    expect(next.unfinished).toEqual([]);
    expect(ids(next.finished.succeeded)).toEqual(["a"]);
  });

  it("puts a run into its tray that started long before the newest finished ones", async () => {
    stored = [makeRun("old"), makeRun("stopped")];
    const first = await readFactory("wf");
    stored = Array.from({ length: 6 }, (_, i) => makeRun(`n${i}`, {}, { status: "completed" }));
    buried = [
      makeRun("old", {}, { status: "completed", updated_at: "2027-01-01T11:00:00Z" }), makeRun("stopped", {}, { status: "cancelled" }),
    ];
    const next = await readFactory("wf", first);
    expect(next.unfinished).toEqual([]);
    expect(ids(next.finished.succeeded)[0]).toBe("old");
    expect(ids(next.finished.failed)).toEqual(["stopped"]);

    // Still there when another run leaves and the lists are read again; not once it was started again.
    stored.push(makeRun("x"));
    const withX = await readFactory("wf", next);
    stored.pop();
    buried.push(makeRun("x", {}, { status: "failed" }));
    const later = await readFactory("wf", withX);
    expect(ids(later.finished.succeeded)[0]).toBe("old");
    stored.push(makeRun("old"));
    buried = buried.filter((run) => run.id !== "old");
    const again = await readFactory("wf", { ...later, finished: { ...later.finished, readAt: 0 } });
    expect(ids(again.unfinished)).toEqual(["old"]);
    expect(ids(again.finished.succeeded)).not.toContain("old");
  });

  it("never has a run that was started again both at work and in its tray", async () => {
    stored = [makeRun("a", {}, { status: "failed" })];
    const first = await readFactory("wf");
    stored = [makeRun("a")];
    const next = await readFactory("wf", first);
    expect([ids(next.unfinished), ids(next.finished.failed)]).toEqual([["a"], []]);
  });

  it("has a run that carried on past a failed step among the succeeded ones, where it is counted", async () => {
    stored = [makeRun("b", {}, { status: "completed", outcome: "completed_with_errors" })];
    const { finished } = await readFactory("wf");
    expect([ids(finished.succeeded), ids(finished.failed), finished.totals.completed]).toEqual([["b"], [], 1]);
  });

  it("leaves a run where it was while nobody knows what became of it, and lets a deleted one go", async () => {
    stored = [makeRun("a")];
    const first = await readFactory("wf");
    stored = [];
    vi.mocked(getWorkflowRun).mockRejectedValueOnce(new Error("502"));
    const second = await readFactory("wf", first);
    expect(ids(second.unfinished)).toEqual(["a"]);
    expect(ids((await readFactory("wf", second)).unfinished)).toEqual([]);
  });

  it("asks for ten runs by themselves at most, and for the others in the next poll", async () => {
    stored = Array.from({ length: 12 }, (_, i) => makeRun(`r${i}`));
    const first = await readFactory("wf");
    stored = [];
    const second = await readFactory("wf", first);
    expect(getWorkflowRun).toHaveBeenCalledTimes(10);
    expect(second.unfinished).toHaveLength(2);
    expect((await readFactory("wf", second)).unfinished).toEqual([]);
  });

  it("says how many runs it did not read", async () => {
    stored = [makeRun("a")];
    extra = { running: 7 };
    expect((await readFactory("wf")).unread).toBe(7);
  });

  it("does without limits: never asks again when there are none, keeps the last ones on an error", async () => {
    vi.mocked(listConcurrencyLimits).mockResolvedValueOnce(null);
    const old = await readFactory("wf");
    await readFactory("wf", old);
    expect(listConcurrencyLimits).toHaveBeenCalledTimes(1);

    const first = await readFactory("wf");
    vi.mocked(listConcurrencyLimits).mockRejectedValueOnce(new Error("502"));
    expect((await readFactory("wf", first)).limits).toEqual(limits);
  });

  it("fails as a whole when runs cannot be read, so that no run seems to be gone", async () => {
    vi.mocked(listWorkflowRuns).mockRejectedValueOnce(new Error("502"));
    await expect(readFactory("wf")).rejects.toThrow("502");
  });
});

it("asks less often when nothing moves or when there is a lot to read", async () => {
  const idle = await readFactory("wf");
  expect(pollAfter(idle)).toBe(15_000);
  expect(pollAfter({ ...idle, unfinished: [makeRun("a")] })).toBe(5_000);
  expect(pollAfter({ ...idle, unfinished: Array.from({ length: 101 }, (_, i) => makeRun(`${i}`)) })).toBe(10_000);
  expect(pollAfter(undefined)).toBe(5_000);
});
