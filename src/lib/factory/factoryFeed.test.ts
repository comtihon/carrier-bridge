import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, listWorkflowRuns: vi.fn() };
});
vi.mock("@/lib/concurrencyApi", () => ({ listConcurrencyLimits: vi.fn() }));

import { listWorkflowRuns } from "@/lib/api";
import { listConcurrencyLimits } from "@/lib/concurrencyApi";
import { makeRun } from "@/test/factoryFixtures";
import type { WorkflowRun } from "@/lib/types";
import { pollAfter, readFactory } from "./factoryFeed";

const limits = { workflows: [], agents: [], runtimes: [] };
let stored: WorkflowRun[];
let extra: Record<string, number>;
const ids = (runs: WorkflowRun[]) => runs.map((run) => run.id);

beforeEach(() => {
  vi.clearAllMocks();
  stored = [];
  extra = {};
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
    expect(snapshot.finished).toMatchObject({ succeededTotal: 1, failedTotal: 2 });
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

  it("shows a run that no answer had once more, then lets it go", async () => {
    stored = [makeRun("a")];
    const first = await readFactory("wf");
    stored = [];
    const second = await readFactory("wf", first);
    expect(ids(second.unfinished)).toEqual(["a"]);
    expect(ids((await readFactory("wf", second)).unfinished)).toEqual([]);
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
