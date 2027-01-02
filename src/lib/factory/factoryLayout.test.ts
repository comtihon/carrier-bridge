import { describe, expect, it } from "vitest";
import { CROWDED_MAIN, makeCrowdedWorkflow, makeLimit, makeNode, makeRun, makeWorkflow, waiter } from "@/test/factoryFixtures";
import type { EditableNodeConfig } from "@/lib/types";
import { runsThrough, type Point } from "./beltWays";
import {
  BELT_Y, countVisits, finishStation, firstViewport, placeChips, planFactory, visibleSpots, wholeViewport, STATION_WIDTH, type FactoryPlan,
} from "./factoryLayout";
import { ELSEWHERE, START, placeRuns } from "./runPlaces";

const at = (plan: FactoryPlan, id: string) => plan.stations.find((s) => s.id === id)!;
const beltsOf = (plan: FactoryPlan) => plan.belts.map((b) => `${b.source.trim()}>${b.target.trim()}`);

function expectNoOverlap({ stations }: FactoryPlan) {
  stations.forEach((a, i) => stations.slice(i + 1).forEach((b) => {
    const apart = Math.abs(a.x - b.x) >= STATION_WIDTH || a.y + a.height <= b.y || b.y + b.height <= a.y;
    expect(apart, `${a.id} and ${b.id}`).toBe(true);
  }));
}

/** Every belt leads from the right side of its station to the left side of the next, and through none. */
function expectFreeBelts({ stations, belts }: FactoryPlan) {
  for (const { id, source, target, points } of belts) {
    const [from, to] = [source, target].map((one) => stations.find((s) => s.id === one)!);
    expect(points[0], id).toEqual({ x: from.x + STATION_WIDTH, y: from.y + BELT_Y });
    expect(points.at(-1), id).toEqual({ x: to.x, y: to.y + BELT_Y });
    const hit = stations.filter((s) => runsThrough(points, { ...s, width: STATION_WIDTH })).map((s) => s.id);
    expect(hit, id).toEqual([]);
  }
}

/** Pieces of two belts on one line, which look like one belt. */
function shareLine(a: Point[], b: Point[]): boolean {
  const pieces = (points: Point[]) => points.slice(1).map((end, i) => [points[i], end]);
  const both = (p: number, q: number, r: number, s: number) => Math.min(Math.max(p, q), Math.max(r, s)) > Math.max(Math.min(p, q), Math.min(r, s));
  return pieces(a).some(([p, q]) => pieces(b).some(([r, s]) =>
    (p.y === q.y && r.y === s.y && p.y === r.y && both(p.x, q.x, r.x, s.x))
    || (p.x === q.x && r.x === s.x && p.x === r.x && both(p.y, q.y, r.y, s.y))));
}

const inARow = (...ids: string[]) => ({ layout: Object.fromEntries(ids.map((id, i) => [id, { x: i * 200, y: 0 }])) });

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
    const plan = planFactory(makeWorkflow(["a", "b", "c"], ["a>b", "b>c", "c>a", "b>a"], inARow("a", "b", "c")));
    const lowest = (id: string) => Math.max(...plan.belts.find((b) => b.id === id)!.points.map((p) => p.y));
    const bottom = at(plan, "b").y + at(plan, "b").height;
    expect(lowest("a>b")).toBeLessThan(bottom);
    expect(lowest("c>a")).toBeGreaterThan(bottom);
    expect(lowest("b>a")).toBeGreaterThan(bottom);
    expect(lowest("b>a")).not.toBe(lowest("c>a"));
    expectFreeBelts(plan);
  });

  it("starts only where no step leads to, whatever the order of the definition", () => {
    const plan = planFactory(makeWorkflow(["a", "late", "b"], ["a>b", "b>late", "b>a"]));
    expect(beltsOf(plan)).toEqual(["start>a", "a>b", "b>late", "b>a", "late>succeeded"]);
  });

  it("draws several routes to the same step as one belt", () => {
    const workflow = makeWorkflow(["a", "b"], ["a>b"]);
    workflow.edges.push({ ...workflow.edges[0], id: "again" });
    expect(beltsOf(planFactory(workflow))).toEqual(["start>a", "a>b", "b>succeeded"]);
  });

  it("keeps an arrangement with side ways, and lets belts turn where there is room", () => {
    const layout = { a: { x: 0, y: 100 }, b: { x: 200, y: 0 }, c: { x: 400, y: 0 }, no: { x: 200, y: 200 }, d: { x: 600, y: 100 } };
    const plan = planFactory(makeWorkflow(Object.keys(layout), ["a>b", "a>no", "b>c", "c>d", "c>b"], { layout }));
    expect(at(plan, "b").y).toBe(at(plan, "c").y);
    expect(at(plan, "a").y - at(plan, "b").y).toBeCloseTo(at(plan, "no").y - at(plan, "a").y);
    expectNoOverlap(plan);
    expectFreeBelts(plan);
  });

  it("has its own layout where a belt would run through a step", () => {
    const edges = ["a>b", "b>c"];
    const ys = (plan: FactoryPlan) => new Set(["a", "b", "c"].map((id) => at(plan, id).y)).size;
    expect(ys(planFactory(makeWorkflow(["a", "b", "c"], edges, inARow("a", "b", "c"))))).toBe(1);
    const crossed = planFactory(makeWorkflow(["a", "b", "c"], [...edges, "a>c"], inARow("a", "b", "c")));
    expectFreeBelts(crossed);
    expectNoOverlap(crossed);
  });

  it("leads the main way to Finish and not into a step that only tries again, and keeps steps apart", () => {
    const runs = [...Array(10).fill(["a", "retry", "c"]), ...Array(10).fill(["a", "retry"])];
    const visits = countVisits(runs.map((ids: string[], i) => makeRun(`r${i}`, Object.fromEntries(ids.map((id) => [id, "finished"])))));
    const plan = planFactory(makeWorkflow(["a", "retry", "c", "d", "e"], ["a>retry", "retry>a", "a>c", "c>d", "c>e"]), visits);
    expectNoOverlap(plan);
    expectFreeBelts(plan);
    expect(new Set([START, "a", "c", finishStation("succeeded")].map((id) => at(plan, id).y)).size).toBe(1);
    expect(at(plan, "retry").y).not.toBe(at(plan, "a").y);
  });
});

describe("planFactory for a large workflow with steps on top of each other", () => {
  const visits = countVisits([makeRun("r", Object.fromEntries(CROWDED_MAIN.map((id) => [id, "finished"])))]);
  const plan = planFactory(makeCrowdedWorkflow(), visits);

  it("has no stations on each other and no belt through a station, with runs or without", () => {
    for (const one of [plan, planFactory(makeCrowdedWorkflow())]) {
      expectNoOverlap(one);
      expectFreeBelts(one);
    }
  });

  it("has the way of most runs in a straight line, and all work from left to right", () => {
    expect(new Set([START, ...CROWDED_MAIN, finishStation("succeeded")].map((id) => at(plan, id).y)).size).toBe(1);
    const back = plan.belts.filter((b) => at(plan, b.target).x <= at(plan, b.source).x);
    expect(new Set(back.map((b) => b.target))).toEqual(new Set(["price", "stock", "correct"]));
  });

  it("lets belts share a line only when they come from or go to the same place", () => {
    const mixed = plan.belts.flatMap((a, i) => plan.belts.slice(i + 1)
      .filter((b) => a.source !== b.source && a.target !== b.target && shareLine(a.points, b.points))
      .map((b) => `${a.id} on ${b.id}`));
    expect(mixed).toEqual([]);
  });

  it("is shown as a whole, belts too", () => {
    const { x, y, zoom } = wholeViewport(plan, new Set(), 1600, 900);
    for (const point of plan.belts.flatMap((b) => b.points)) {
      expect(point.x * zoom + x).toBeGreaterThanOrEqual(0);
      expect(point.x * zoom + x).toBeLessThanOrEqual(1600);
      expect(point.y * zoom + y).toBeGreaterThanOrEqual(0);
      expect(point.y * zoom + y).toBeLessThanOrEqual(900);
    }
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
