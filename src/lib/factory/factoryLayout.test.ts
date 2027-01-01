import { describe, expect, it } from "vitest";
import { makeLimit, makeNode, makeRun, makeWorkflow, waiter } from "@/test/factoryFixtures";
import type { EditableNodeConfig } from "@/lib/types";
import { finishStation, firstViewport, placeChips, planFactory, visibleSpots, STATION_WIDTH, type FactoryPlan } from "./factoryLayout";
import { ELSEWHERE, START, placeRuns } from "./runPlaces";

const at = (plan: FactoryPlan, id: string) => plan.stations.find((s) => s.id === id)!;
const beltsOf = (plan: FactoryPlan) => plan.belts.map((b) => `${b.source.trim()}>${b.target.trim()}`);

function expectNoOverlap({ stations }: FactoryPlan) {
  stations.forEach((a, i) => stations.slice(i + 1).forEach((b) => {
    const apart = Math.abs(a.x - b.x) >= STATION_WIDTH || a.y + a.height <= b.y || b.y + b.height <= a.y;
    expect(apart, `${a.id} and ${b.id}`).toBe(true);
  }));
}

describe("planFactory", () => {
  it("draws Start and Finish for a workflow without steps, and while it loads", () => {
    for (const workflow of [makeWorkflow([]), null]) {
      const plan = planFactory(workflow);
      expect(beltsOf(plan)).toEqual(["start>succeeded"]);
      expectNoOverlap(plan);
    }
  });

  it("leads from Start through the steps to Finish, loops or not", () => {
    const plan = planFactory(makeWorkflow(["a", "b", "c"], ["a>b", "b>c", "c>a"]));
    expect(beltsOf(plan)).toEqual(["start>a", "a>b", "b>c", "c>a"]);
    const open = planFactory(makeWorkflow(["a", makeNode("b", { end_routes: [{ index: 0 }] }), "c"], ["a>b", "b>c", "b>a"]));
    expect(beltsOf(open)).toEqual(["start>a", "a>b", "b>c", "b>a", "b>succeeded", "c>succeeded"]);
    expect(at(open, START).x).toBeLessThan(at(open, "a").x);
    expect(at(open, finishStation("failed")).x).toBeGreaterThan(at(open, "c").x);
  });

  it("leaves out what hangs on an agent", () => {
    const addon = makeNode("slack", { type: "slack-addon" as EditableNodeConfig["type"] });
    const plan = planFactory(makeWorkflow(["a", addon], ["a>slack"]));
    expect(plan.stations.map((s) => s.id.trim())).toEqual(["start", "a", "succeeded", "failed", "elsewhere"]);
  });

  it("keeps stations apart: default places, close ones, and steps drawn on one spot", () => {
    const names = Array.from({ length: 14 }, (_, i) => `s${i}`);
    expectNoOverlap(planFactory(makeWorkflow(names)));
    expectNoOverlap(planFactory(makeWorkflow(names, [], { layout: Object.fromEntries(names.map((n, i) => [n, { x: i * 30, y: (i % 3) * 20 }])) })));
    expectNoOverlap(planFactory(makeWorkflow(names, [], { layout: Object.fromEntries(names.map((n) => [n, { x: 5, y: 5 }])) })));
  });

  it("keeps the order the editor shows", () => {
    const plan = planFactory(makeWorkflow(["a", "b", "c"], [], { layout: { a: { x: 0, y: 0 }, b: { x: 200, y: -90 }, c: { x: 200, y: 90 } } }));
    expect(at(plan, "a").x).toBeLessThan(at(plan, "b").x);
    expect(at(plan, "b").y).toBeLessThan(at(plan, "a").y);
    expect(at(plan, "c").y).toBeGreaterThan(at(plan, "a").y);
  });

  it("puts steps nobody arranged in stages, parallel ones below each other", () => {
    const plan = planFactory(makeWorkflow(["a", "b", "c", "d"], ["a>b", "a>c", "b>d", "c>d", "d>a"]));
    expectNoOverlap(plan);
    const xs = ["a", "b", "c", "d"].map((id) => at(plan, id).x);
    expect(xs[0]).toBeLessThan(xs[1]);
    expect(xs[1]).toBe(xs[2]);
    expect(xs[2]).toBeLessThan(xs[3]);
    expect(at(plan, "a").y).toBe(at(plan, "d").y);
  });

  it("leads ways back below the stations they pass, each on its own height", () => {
    const plan = planFactory(makeWorkflow(["a", "b", "c"], ["a>b", "b>c", "c>a", "b>a"]));
    const below = (id: string) => plan.belts.find((b) => b.id === id)?.below;
    const bottom = at(plan, "b").y + at(plan, "b").height;
    expect(below("a>b")).toBeUndefined();
    expect(below("c>a")).toBeGreaterThan(bottom);
    expect(below("b>a")).toBeGreaterThan(bottom);
    expect(below("b>a")).not.toBe(below("c>a"));
  });
});

describe("firstViewport", () => {
  const short = planFactory(makeWorkflow(["a"]));
  const long = planFactory(makeWorkflow(["a", "b", "c", "d", "e", "f"], ["a>b", "b>c", "c>d", "d>e", "e>f"]));

  it("shows all of a small factory, in the middle and never enlarged", () => {
    const { x, zoom } = firstViewport(short, new Set(), 1600, 900);
    expect(zoom).toBe(1);
    const left = at(short, START).x * zoom + x;
    const right = (at(short, finishStation("failed")).x + STATION_WIDTH) * zoom + x;
    expect(left).toBeCloseTo(1600 - right);
  });

  it("begins at Start, readable, where not all of it fits", () => {
    const { x, y, zoom } = firstViewport(long, new Set(), 375, 600);
    expect(zoom).toBeGreaterThanOrEqual(0.65);
    const start = at(long, START);
    expect(start.x * zoom + x).toBeCloseTo(24);
    expect(start.y * zoom + y).toBeGreaterThanOrEqual(0);
  });
});

const spotsAt = (working: number, waiting: number) => placeRuns({
  workflowId: "wf", steps: new Set(["a"]),
  runs: Array.from({ length: working + waiting }, (_, i) => makeRun(`r${String(i).padStart(3, "0")}`, { a: "running" })),
  limits: { workflows: [], runtimes: [], agents: [makeLimit("agent", "x", {
    queue: Array.from({ length: waiting }, (_, i) => waiter(`r${String(working + i).padStart(3, "0")}`, i + 1, { step_id: "a" })),
  })] },
});

describe("visibleSpots", () => {
  it("shows all while they fit", () => {
    expect(visibleSpots(spotsAt(2, 1), 3)).toMatchObject({ shown: { length: 3 }, hidden: [] });
  });

  it("keeps the last line for the rest, and one line for those that wait", () => {
    const { shown, hidden } = visibleSpots(spotsAt(40, 10), 3);
    expect(shown.map((s) => s.words)).toEqual(["working", "waits for the agent, place 1"]);
    expect(hidden).toHaveLength(48);
  });
});

describe("placeChips", () => {
  const plan = planFactory(makeWorkflow(["a"]));
  const nobody = { succeeded: [], failed: [] };

  it("gives every run a place, those under +N the place of the +N", () => {
    const { chips, more } = placeChips(plan, spotsAt(50, 0), nobody);
    expect(chips).toHaveLength(50);
    expect(chips.filter((c) => c.shown)).toHaveLength(2);
    expect(more).toMatchObject([{ station: "a", spots: { length: 48 } }]);
    expect(chips.at(-1)).toMatchObject({ x: more[0].x, y: more[0].y, shown: null });
  });

  it("keeps a run's key into the tray, so that it moves there", () => {
    const done = makeRun("r000", {}, { status: "completed" });
    const before = placeChips(plan, spotsAt(1, 0), nobody).chips[0];
    const after = placeChips(plan, [], { succeeded: [done], failed: [] }).chips[0];
    expect(after.key).toBe(before.key);
    expect(after.x).toBeGreaterThan(before.x);
  });

  it("has a place for steps that are not on the graph", () => {
    const [spot] = placeRuns({ workflowId: "wf", steps: new Set(["a"]), runs: [makeRun("r", { old: "running" })], limits: null });
    expect(placeChips(plan, [spot], nobody).chips[0].x).toBeGreaterThan(at(plan, ELSEWHERE).x);
  });
});
