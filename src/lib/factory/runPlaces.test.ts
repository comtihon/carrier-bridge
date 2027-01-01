import { describe, expect, it } from "vitest";
import { holder, makeLimit, makeRun, waiter } from "@/test/factoryFixtures";
import type { ConcurrencyLimits } from "@/lib/concurrencyApi";
import type { WorkflowRun } from "@/lib/types";
import { ELSEWHERE, START, failuresByStep, keepKeys, placeRuns, runTitle, trayOf } from "./runPlaces";

const STEPS = new Set(["plan", "fork", "left", "right", "join", "ship"]);
const none: ConcurrencyLimits = { workflows: [], agents: [], runtimes: [] };

const place = (runs: WorkflowRun | WorkflowRun[], limits: ConcurrencyLimits | null | undefined = none) =>
  placeRuns({ workflowId: "wf", steps: STEPS, runs: [runs].flat(), limits });
const where = (...args: Parameters<typeof place>) => place(...args).map(({ station, state, words }) => [station, state, words]);

describe("a run that has not begun", () => {
  const queued = makeRun("q", { plan: "pending", ship: "pending" });

  it("waits at Start with its place in the workflow's queue", () => {
    const limits = { ...none, workflows: [makeLimit("workflow", "wf", { queue: [waiter("q", 3)] })] };
    expect(place(queued, limits)).toMatchObject([
      { station: START, state: "waiting", words: "waits for its turn, place 3", place: 3, stepId: null, since: "2027-01-01T10:02:00Z" },
    ]);
  });

  it("is at Start without a queue, without limits and while they are not read", () => {
    for (const limits of [none, null, undefined]) expect(where(queued, limits)).toEqual([[START, "waiting", "starts soon"]]);
  });

  it("is not taken for one of another workflow's queue", () => {
    const limits = { ...none, workflows: [makeLimit("workflow", "other", { queue: [waiter("q", 1)] })] };
    expect(where(queued, limits)).toEqual([[START, "waiting", "starts soon"]]);
  });

  it("ignores hidden entries, which name no run", () => {
    const limits = { ...none, workflows: [makeLimit("workflow", "wf", { queue: [waiter(null, 1), waiter("q", 2)], holders: [holder(null)] })] };
    expect(place(queued, limits)[0].place).toBe(2);
  });

  it("lists the queue in its order, whatever the order of the runs", () => {
    const limits = { ...none, workflows: [makeLimit("workflow", "wf", { queue: [waiter("b", 1), waiter("a", 2)] })] };
    expect(place([makeRun("a"), makeRun("b")], limits).map((s) => s.run.id)).toEqual(["b", "a"]);
  });
});

describe("a run at work", () => {
  it("is on the step that runs", () => {
    expect(where(makeRun("r", { plan: "finished", ship: "running" }))).toEqual([["ship", "working", "working"]]);
  });

  it("is on both branches, with a key for each", () => {
    const spots = place(makeRun("r", { plan: "finished", fork: "skipped", left: "running", right: "running", join: "pending" }));
    expect(spots.map((s) => [s.key, s.station])).toEqual([["r", "left"], ["r#1", "right"]]);
  });

  it("is where the loop took it back to, though later steps are done", () => {
    expect(where(makeRun("r", { plan: "running", left: "finished", ship: "pending" }))).toEqual([["plan", "working", "working"]]);
  });

  it("works while its agent does (waiting_agent)", () => {
    expect(where(makeRun("r", { plan: "running" }, { status: "waiting_agent", interrupt_payload: { type: "waiting_agent" } })))
      .toEqual([["plan", "working", "working"]]);
  });

  it("stays at the last step between two steps, also when that is an operator that reports skipped", () => {
    expect(where(makeRun("r", { plan: "finished", fork: "skipped", left: "pending" })))
      .toEqual([["fork", "working", "on its way to the next step"]]);
    expect(where(makeRun("r", { plan: "finished", left: "pending" }, { current_step: "plan" })))
      .toEqual([["plan", "working", "on its way to the next step"]]);
  });

  it("waits before the step a delayed route leads to", () => {
    const run = makeRun("r", { plan: "finished", ship: "pending" }, {
      waiting_transition: { source: "plan", target: "ship", wait_seconds: 60, started_at: "2027-01-01T10:04:00Z" },
    });
    expect(place(run)).toMatchObject([{ station: "ship", state: "waiting", words: "waits before this step", since: "2027-01-01T10:04:00Z" }]);
  });

  it("is at its current step when no step states were recorded", () => {
    expect(where(makeRun("r", { plan: undefined, ship: undefined }, { current_step: "plan" }))).toEqual([["plan", "working", "working"]]);
    expect(where(makeRun("r", {}, { current_step: "ship" }))).toEqual([["ship", "working", "working"]]);
    expect(where(makeRun("r"))).toEqual([[START, "waiting", "starts soon"]]);
  });

  it("is never dropped when its step is not on the graph", () => {
    expect(place(makeRun("r", { plan: "finished", old: "running" }))).toMatchObject([{ station: ELSEWHERE, stepId: "old", state: "working" }]);
  });
});

describe("a run that waits at a step", () => {
  const run = makeRun("r", { plan: "running" });

  it("waits for the agent, apart from those that work", () => {
    const limits = { ...none, agents: [makeLimit("agent", "a", { holders: [holder("s", { step_id: "plan" })], queue: [waiter("r", 2, { step_id: "plan" })] })] };
    expect(place([run, makeRun("s", { plan: "running" })], limits).map((s) => [s.run.id, s.state, s.words, s.since])).toEqual([
      ["s", "working", "working", "2027-01-01T10:01:00Z"],
      ["r", "waiting", "waits for the agent, place 2", "2027-01-01T10:02:00Z"],
    ]);
  });

  it("waits for a machine though it holds the agent's slot", () => {
    const limits = {
      ...none,
      agents: [makeLimit("agent", "a", { holders: [holder("r", { step_id: "plan" })] })],
      runtimes: [makeLimit("runtime", "m", { queue: [waiter("r", 1, { step_id: "plan" })] })],
    };
    expect(where(run, limits)).toEqual([["plan", "waiting", "waits for a machine, place 1"]]);
  });

  it("waits on one branch and works on the other", () => {
    const limits = { ...none, agents: [makeLimit("agent", "a", { queue: [waiter("r", 1, { step_id: "right" })] })] };
    expect(where(makeRun("r", { left: "running", right: "running" }), limits))
      .toEqual([["left", "working", "working"], ["right", "waiting", "waits for the agent, place 1"]]);
  });

  it("waits for a usage limit, with or without a step state for it", () => {
    const quota = "waits for the agent's usage limit";
    expect(where(makeRun("r", { plan: "waiting_quota" }, { status: "waiting_quota" }))).toEqual([["plan", "waiting", quota]]);
    expect(where(makeRun("r", { plan: "finished" }, { status: "waiting_quota", current_step: "plan" }))).toEqual([["plan", "waiting", quota]]);
    expect(where(makeRun("r", { plan: "pending" }, { status: "waiting_quota" }))).toEqual([[START, "waiting", quota]]);
  });

  it("waits for the workflow's turn again after it had begun", () => {
    const limits = { ...none, workflows: [makeLimit("workflow", "wf", { queue: [waiter("r", 1)] })] };
    expect(where(makeRun("r", { plan: "finished", ship: "pending" }, { current_step: "plan" }), limits))
      .toEqual([["plan", "waiting", "waits for its turn again, place 1"]]);
  });
});

describe("a run that needs a person", () => {
  it("is at the step that asks", () => {
    expect(where(makeRun("r", { plan: "finished", ship: "waiting_approval" }, { status: "waiting_approval", current_step: "ship" })))
      .toEqual([["ship", "decision", "Needs you"]]);
  });

  it("is found by the request, by the current step or by the last step", () => {
    const waiting = { status: "waiting_approval" } as const;
    expect(where(makeRun("r", { plan: "running", left: "running" }, { ...waiting, interrupt_payload: { type: "dynamic_approval", step_id: "left" } })))
      .toEqual([["left", "decision", "Needs you"], ["plan", "working", "working"]]);
    expect(where(makeRun("r", { plan: "finished", ship: "pending" }, { ...waiting, current_step: "ship" }))).toEqual([["ship", "decision", "Needs you"]]);
    expect(where(makeRun("r", { plan: "finished", ship: "pending" }, waiting))).toEqual([["plan", "decision", "Needs you"]]);
  });

  // Lists do not have the question of a run that is still `running` yet; a run read by itself does.
  it("is one whose agent asked something while it runs, where the question is known", () => {
    expect(where(makeRun("r", { plan: "running" }, { current_step: "plan", pending_question: { question: "Which branch?" } })))
      .toEqual([["plan", "decision", "Needs you"]]);
  });

  it("does not say you when the decision is somebody else's", () => {
    expect(where(makeRun("r", { ship: "waiting_approval" }, { status: "waiting_approval", can_approve: false })))
      .toEqual([["ship", "decision", "Needs approval"]]);
  });
});

describe("finished runs", () => {
  it("are on no step, whatever their step states say", () => {
    for (const status of ["completed", "failed", "cancelled", "rejected"] as const) {
      expect(place(makeRun("r", { plan: "running" }, { status }))).toEqual([]);
    }
  });

  it("lie in the tray of how they ended", () => {
    expect(trayOf({ status: "completed", outcome: "completed_with_errors" })).toBe("succeeded");
    expect(trayOf({ status: "completed", outcome: "failed" })).toBe("failed");
    for (const status of ["failed", "cancelled", "rejected"] as const) expect(trayOf({ status })).toBe("failed");
  });

  it("count at the step where they failed", () => {
    const runs = [makeRun("a", { plan: "failed" }), makeRun("b", {}, { failed_steps: ["plan", "left"] }), makeRun("c", { plan: "finished" })];
    expect(Object.fromEntries(failuresByStep(runs))).toEqual({ plan: 2, left: 1 });
  });
});

describe("keepKeys", () => {
  const at = (...ids: string[]) => place(makeRun("r", Object.fromEntries(ids.map((id) => [id, "running" as const]))));
  const keys = (spots: ReturnType<typeof place>) => Object.fromEntries(spots.map((s) => [s.station, s.key]));

  it("carries the key from step to step", () => {
    expect(keys(keepKeys(at("plan"), at("ship")))).toEqual({ ship: "r" });
  });

  it("leaves the branch that stays its own key when the other moves on or ends", () => {
    const both = keepKeys(at("plan"), at("left", "right"));
    expect(keys(both)).toEqual({ left: "r", right: "r#1" });
    expect(keys(keepKeys(both, at("right")))).toEqual({ right: "r#1" });
    expect(keys(keepKeys(both, at("right", "ship")))).toEqual({ right: "r#1", ship: "r" });
  });

  it("never gives two places the same key", () => {
    const one = keepKeys(keepKeys(at("plan"), at("left", "right")), at("right"));
    expect(keys(keepKeys(one, at("right", "ship")))).toEqual({ right: "r#1", ship: "r" });
  });
});

it("names a run by the first line of its input", () => {
  expect(runTitle({ id: "0123456789", user_request: "  Fix login\nmore" })).toBe("Fix login");
  expect(runTitle({ id: "0123456789", user_request: "" })).toBe("Run 01234567");
});
