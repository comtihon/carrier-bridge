import { describe, expect, it } from "vitest";
import type { ConcurrencyLimit, ConcurrencyLimits, LimitHolder, LimitWaiter } from "./concurrencyApi";
import { limitLabel, placeStages, poolLinks, ROWS_SHOWN } from "./concurrencyStages";

const entry = (run: string | null) => ({
  id: `t-${run}`, run_id: run, step_id: null, agent_id: null, workflow_id: null, hidden: run === null,
});
const holder = (run: string | null): LimitHolder => ({ ...entry(run), acquired_at: null });
const waiter = (run: string | null, position = 1): LimitWaiter => ({ ...entry(run), position, enqueued_at: null });

const limit = (over: Partial<ConcurrencyLimit>): ConcurrencyLimit => ({
  key: "workflow:w", kind: "workflow", name: "W", workflow_id: "w", agent_id: null, runner_id: null, runner_name: null, acp_agent: null,
  limit: 1, used: over.holders?.length ?? 0, holders: [], queue: [], can_edit: true,
  source: { type: "workflow", id: "w", name: "W", field: "max_concurrency", repo: null, copied_from: null }, ...over,
});
const runtime = (over: Partial<ConcurrencyLimit>) => limit({
  key: "runner:r1:codex", kind: "runtime", name: "box", workflow_id: null, runner_id: "r1", runner_name: "box", acp_agent: "codex", ...over,
});
const limits = (over: Partial<ConcurrencyLimits>): ConcurrencyLimits => ({ workflows: [], agents: [], runtimes: [], ...over });

describe("placeStages", () => {
  it("skips a stage without limits, so the next one moves up", () => {
    const stages = placeStages(limits({ workflows: [limit({})], runtimes: [runtime({})] }));
    expect(stages.map((s) => s.kind)).toEqual(["workflow", "runtime"]);
    expect(stages[0].x).toBe(0);
    expect(stages[1].x).toBeGreaterThan(0);
  });

  it("keeps only what is used or waited for", () => {
    const all = limits({ workflows: [limit({}), limit({ key: "workflow:x", queue: [waiter("r")] })], runtimes: [runtime({})] });
    expect(placeStages(all, { onlyBusy: true }).map((s) => s.pools.map((p) => p.limit.key))).toEqual([["workflow:x"]]);
  });

  it("makes room for a long queue only once it is shown whole", () => {
    const queue = Array.from({ length: ROWS_SHOWN + 5 }, (_, i) => waiter(`r${i}`, i + 1));
    const all = limits({ workflows: [limit({ queue }), limit({ key: "workflow:x" })] });
    const [first, below] = placeStages(all)[0].pools;
    const [firstOpen, belowOpen] = placeStages(all, { expanded: ["workflow:w"] })[0].pools;
    expect(below.y).toBeGreaterThan(first.y + first.height);
    expect(firstOpen.height).toBeGreaterThan(first.height);
    expect(belowOpen.y - below.y).toBe(firstOpen.height - first.height);
  });
});

describe("poolLinks", () => {
  it("connects the pools a run passes, also over a skipped one, and never private runs", () => {
    const agent = limit({ key: "agent:a", kind: "agent", workflow_id: null, agent_id: "a", holders: [holder("run1")] });
    const stages = placeStages(limits({
      workflows: [limit({ limit: 3, holders: [holder("run1"), holder("run2"), holder(null)] })],
      agents: [agent],
      runtimes: [runtime({ holders: [holder("run2"), holder(null)], queue: [waiter("run1")] })],
    }));
    expect(poolLinks(stages)).toEqual([
      { from: "workflow:w", to: "agent:a", runs: 1 },
      { from: "workflow:w", to: "runner:r1:codex", runs: 1 },
      { from: "agent:a", to: "runner:r1:codex", runs: 1 },
    ]);
  });
});

it("names a runtime by its agent and machine", () => {
  expect(limitLabel(runtime({}))).toBe("Codex on box");
  expect(limitLabel(runtime({ acp_agent: null }))).toBe("Default agent on box");
});
