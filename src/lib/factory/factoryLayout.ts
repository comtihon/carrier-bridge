/**
 * Where the stations of the factory stand, and where the runs lie on them. Pure,
 * and independent of the runs for the stations: a poll moves runs, never stations.
 */
import { ELSEWHERE, START, type FinishTray, type RunSpot } from "./runPlaces";
import { isAddonNodeType, snakePosition } from "@/components/workflow-canvas/utils/nodeUtils";
import { runsThrough, straightened, type Point } from "./beltWays";
import { findLoops, layeredLayout, wayKey, type Way } from "./layeredLayout";
import type { EditableNodeConfig, EditableWorkflowDefinition, WorkflowRun } from "@/lib/types";

export const STATION_WIDTH = 216;
/** Height at which belts reach a station: beside its name, whatever lies below. */
export const BELT_Y = 20;
/** Name and limit of a station, above its runs. */
const STATION_HEAD = 66;
export const CHIP_HEIGHT = 24;
const CHIP_STEP = CHIP_HEIGHT + 4;
const PADDING = 8;
export const CHIP_WIDTH = STATION_WIDTH - 2 * PADDING;

const GAP_X = 76;
const GAP_Y = 36;
/** What the editor draws: a step is about this large there. */
const DRAWN_WIDTH = 176;
const DRAWN_HEIGHT = 60;
/** Beyond it two steps that are drawn almost on top of each other would tear the rest apart. */
const MAX_SPREAD = 2.4;

export const finishStation = (tray: FinishTray) => ` ${tray}`;

/** Lines for runs on a station; the last one says how many more there are. */
const ROWS = { step: 3, operator: 1, start: 8, tray: 4, elsewhere: 4 } as const;
export type StationKind = keyof typeof ROWS;
/** How far a belt goes straight on before it turns beside a station. */
const TURN = 20;

export interface Station {
  id: string;
  kind: StationKind;
  x: number;
  y: number;
  height: number;
  rows: number;
}

export interface Belt {
  id: string;
  source: string;
  target: string;
  /** Its corners, from the right side of the one station to the left side of the other. */
  points: Point[];
}

export interface FactoryPlan {
  stations: Station[];
  belts: Belt[];
}

const OPERATORS: ReadonlySet<string> = new Set(["parallel", "join", "switch", "proceed_or"]);

function station(id: string, kind: StationKind, x = 0, y = 0): Station {
  return { id, kind, x, y, rows: ROWS[kind], height: STATION_HEAD + ROWS[kind] * CHIP_STEP + PADDING };
}

/** The steps a run can be at; what hangs on an agent (its addons) is not one. */
export function stepNodes(workflow: EditableWorkflowDefinition | null | undefined): EditableNodeConfig[] {
  return (workflow?.nodes ?? []).filter((node) => !isAddonNodeType(node.type));
}

/** How far to stretch one axis so that neighbours along it get the room they need. */
function spread(distances: number[], needed: number): number {
  return Math.min(MAX_SPREAD, Math.max(1, ...distances.map((d) => needed / d)));
}

/** Stretches the saved layout until the stations, which are larger than the editor's steps, fit side by side. */
function spreadOut(stations: Station[]): Station[] {
  const across: number[] = [];
  const down: number[] = [];
  stations.forEach((a, i) => stations.slice(i + 1).forEach((b) => {
    const dx = Math.abs(a.x - b.x);
    const dy = Math.abs(a.y - b.y);
    if (dx / DRAWN_WIDTH > dy / DRAWN_HEIGHT) across.push(dx);
    else if (dy > 0) down.push(dy);
  }));
  const height = Math.max(0, ...stations.map((s) => s.height));
  const scaleX = spread(across, STATION_WIDTH + GAP_X);
  const scaleY = spread(down, height + GAP_Y);
  return stations.map((one) => ({ ...one, x: one.x * scaleX, y: one.y * scaleY }));
}

const box = ({ x, y, height }: Station) => ({ x, y, width: STATION_WIDTH, height });

const overlap = (a: Station, b: Station) =>
  Math.abs(a.x - b.x) < STATION_WIDTH && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * The belts between stations that stand where somebody put them, null if one
 * would have to run through a station. Loops go below the stations they pass, each
 * on its own height: across them they would look like ways on.
 */
function beltsBetween(stations: Station[], ways: Way[], loops: Way[]): Map<string, Point[]> | null {
  const at = new Map(stations.map((s) => [s.id, s]));
  const belts = new Map<string, Point[]>();
  let below = 0;
  for (const way of [...ways, ...loops]) {
    const from = at.get(way.source);
    const to = at.get(way.target);
    if (!from || !to) continue;
    const begin = { x: from.x + STATION_WIDTH, y: from.y + BELT_Y };
    const end = { x: to.x, y: to.y + BELT_Y };
    const upright = (x: number) => [begin, { x, y: begin.y }, { x, y: end.y }, end];
    const around = (y: number) => [
      begin, { x: begin.x + TURN, y: begin.y }, { x: begin.x + TURN, y }, { x: end.x - TURN, y }, { x: end.x - TURN, y: end.y }, end,
    ];
    const tries: Point[][] = [];
    if (end.x - begin.x >= 2 * TURN) {
      // Turning beside one of the two stations often finds a way where the middle does not.
      tries.push(upright((begin.x + end.x) / 2), upright(end.x - GAP_X / 2), upright(begin.x + GAP_X / 2));
    } else {
      const [upper, lower] = from.y < to.y ? [from, to] : [to, from];
      const gap = (upper.y + upper.height + lower.y) / 2;
      if (!loops.includes(way) && gap > upper.y + upper.height) tries.push(around(gap));
      const passed = stations.filter((s) => s.x >= to.x && s.x <= from.x);
      tries.push(around(Math.max(...[from, to, ...passed].map((s) => s.y + s.height)) + GAP_Y / 2 + 16 * below++));
    }
    const free = tries.find((points) => !stations.some((s) => runsThrough(points, box(s))));
    if (!free) return null;
    belts.set(wayKey(way), straightened(free));
  }
  return belts;
}

const middle = (stations: Station[]) =>
  stations.reduce((sum, s) => sum + s.y + s.height / 2, 0) / Math.max(1, stations.length);

const ends = () => ({
  start: station(START, "start"),
  succeeded: station(finishStation("succeeded"), "tray"),
  failed: station(finishStation("failed"), "tray"),
  elsewhere: station(ELSEWHERE, "elsewhere"),
});

/**
 * The steps with both ends: the trays below each other, and below Start, beside
 * nothing else, a place that can come and go without moving anything.
 */
function between({ start, succeeded, failed, elsewhere }: ReturnType<typeof ends>, steps: Station[]): Station[] {
  Object.assign(failed, { x: succeeded.x, y: succeeded.y + succeeded.height + GAP_Y });
  Object.assign(elsewhere, { x: start.x, y: start.y + start.height + GAP_Y });
  return [start, ...steps, succeeded, failed, elsewhere];
}

/** As arranged in the editor, null where that does not work: stations overlap, or a belt would run through one. */
function asArranged(placed: Station[], ways: Way[], loops: Way[]) {
  const steps = spreadOut(placed);
  if (steps.some((a, i) => steps.slice(i + 1).some((b) => overlap(a, b)))) return null;
  const beside = (way: (w: Way) => string | false) => steps.filter((s) => ways.some((w) => way(w) === s.id));
  const four = ends();
  const { start, succeeded } = four;
  start.x = Math.min(...steps.map((s) => s.x)) - STATION_WIDTH - GAP_X;
  start.y = middle(beside((w) => w.source === START && w.target)) - start.height / 2;
  succeeded.x = Math.max(...steps.map((s) => s.x)) + STATION_WIDTH + GAP_X;
  succeeded.y = middle(beside((w) => w.target === succeeded.id && w.source)) - succeeded.height - GAP_Y / 2;
  const stations = between(four, steps);
  const belts = beltsBetween(stations, ways, loops);
  return belts && { stations, belts };
}

/** From left to right along the work, see `layeredLayout`. */
function inLayers(steps: Station[], ways: Way[], loops: Way[], visits: ReadonlyMap<string, number>) {
  const four = ends();
  const { start, succeeded, failed } = four;
  const { at, ways: belts } = layeredLayout({
    boxes: [start, ...steps, { id: succeeded.id, height: succeeded.height + GAP_Y + failed.height }],
    ways, loops, start: start.id, finish: succeeded.id, visits, width: STATION_WIDTH, port: BELT_Y, gap: { x: GAP_X, y: GAP_Y },
  });
  [start, ...steps, succeeded].forEach((s) => Object.assign(s, at.get(s.id)));
  return { stations: between(four, steps), belts };
}

/** How many of the runs were at each step. */
export function countVisits(runs: readonly WorkflowRun[]): Map<string, number> {
  const visits = new Map<string, number>();
  for (const { id, status } of runs.flatMap((run) => run.steps)) {
    if (status && status !== "pending" && status !== "skipped") visits.set(id, (visits.get(id) ?? 0) + 1);
  }
  return visits;
}

/**
 * Start, the steps, Finish with its two trays, and the belts between them. The
 * places from the editor are kept where they work here too; otherwise, and where
 * nobody arranged the steps, the factory has its own layout.
 */
export function planFactory(
  workflow: EditableWorkflowDefinition | null | undefined, visits: ReadonlyMap<string, number> = new Map(),
): FactoryPlan {
  const nodes = stepNodes(workflow);
  const all = workflow?.nodes ?? [];
  const ids = nodes.map((node) => node.id);
  // Several routes to the same step are one belt.
  const edges = [...new Map((workflow?.edges ?? [])
    .filter((e) => ids.includes(e.source) && ids.includes(e.target))
    .map(({ id, source, target }) => [wayKey({ source, target }), { id, source, target }])).values()];
  const loops = findLoops(ids, edges);
  // A loop back to the first step does not make it less of a first step.
  const forward = edges.filter((e) => !loops.includes(e));
  const first = ids.filter((id) => !forward.some((e) => e.target === id));
  const last = nodes
    .filter((node) => !edges.some((e) => e.source === node.id) || !!node.end_routes?.length || !!node.dangling_routes?.length)
    .map((node) => node.id);
  const finish = finishStation("succeeded");
  const toSteps = first.map((target) => ({ id: `start>${target}`, source: START, target }));
  const toFinish = (ids.length ? last : [START]).map((source) => ({ id: `${source}>finish`, source, target: finish }));
  const ways = [...toSteps, ...forward, ...toFinish];

  const saved = workflow?.layout ?? {};
  const steps = nodes.map((node) => {
    const { x, y } = saved[node.id] ?? snakePosition(all.indexOf(node));
    return station(node.id, OPERATORS.has(node.type) ? "operator" : "step", x, y);
  });
  const arranged = nodes.some((node) => saved[node.id]) ? asArranged(steps, ways, loops) : null;
  const { stations, belts } = arranged ?? inLayers(steps, ways, loops, visits);
  return {
    stations,
    belts: [...toSteps, ...edges, ...toFinish].map((belt) => ({ ...belt, points: belts.get(wayKey(belt)) ?? [] })),
  };
}

const MARGIN = 24;
/** Smaller than this, the names on the stations cannot be read. */
const MIN_ZOOM = 0.65;
/** Where not all of it fits anyway, a part that is easy to read. */
const PART_ZOOM = 0.85;

/** All there is to see, belts too. `occupied` leaves out the place for unknown steps while it is empty. */
function bounds({ stations, belts }: FactoryPlan, occupied: ReadonlySet<string>) {
  const boxes = stations.filter((s) => s.id !== ELSEWHERE || occupied.has(ELSEWHERE)).map(box);
  const points = [...boxes.flatMap(({ x, y, width, height }) => [{ x, y }, { x: x + width, y: y + height }]), ...belts.flatMap((b) => b.points)];
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

/** The whole factory in the middle, never enlarged. */
export function wholeViewport(plan: FactoryPlan, occupied: ReadonlySet<string>, width: number, height: number) {
  const { left, right, top, bottom } = bounds(plan, occupied);
  const zoom = Math.min(1, (width - 2 * MARGIN) / (right - left), (height - 2 * MARGIN) / (bottom - top));
  return { x: (width - (left + right) * zoom) / 2, y: (height - (top + bottom) * zoom) / 2, zoom };
}

/** What to show first: the whole factory where it can still be read, and otherwise its beginning at Start. */
export function firstViewport(plan: FactoryPlan, occupied: ReadonlySet<string>, width: number, height: number) {
  const whole = wholeViewport(plan, occupied, width, height);
  if (whole.zoom >= MIN_ZOOM) return whole;
  const { left, right, top, bottom } = bounds(plan, occupied);
  const start = plan.stations.find((s) => s.id === START);
  const zoom = PART_ZOOM;
  const wide = (right - left) * zoom > width - 2 * MARGIN;
  const high = (bottom - top) * zoom > height - 2 * MARGIN;
  const middleY = high && start ? start.y + start.height / 2 : (top + bottom) / 2;
  return {
    x: wide ? MARGIN - left * zoom : (width - (left + right) * zoom) / 2,
    y: height / 2 - middleY * zoom,
    zoom,
  };
}

/** A run as it lies on a station. */
export interface PlacedChip {
  key: string;
  runId: string;
  x: number;
  y: number;
  /** Null: under "+N more", where no mark of its own is drawn. */
  shown: { kind: "spot"; spot: RunSpot } | { kind: "finished"; run: WorkflowRun } | null;
}

export interface MoreChip {
  station: string;
  x: number;
  y: number;
  spots: RunSpot[];
}

/**
 * The runs of a station that get a line of their own. Those that wait are at the
 * end of the list: one line is kept for them, so that a queue is never only a number.
 */
export function visibleSpots(spots: RunSpot[], rows: number): { shown: RunSpot[]; hidden: RunSpot[] } {
  if (spots.length <= rows) return { shown: spots, hidden: [] };
  const lines = Math.max(0, rows - 1);
  const firstWaiting = spots.findIndex((spot) => spot.state === "waiting");
  const shown = spots.slice(0, lines);
  if (lines > 1 && firstWaiting >= lines) shown[lines - 1] = spots[firstWaiting];
  return { shown, hidden: spots.filter((spot) => !shown.includes(spot)) };
}

/** Puts every run on its station: the unfinished ones, and the newest finished ones in their tray. */
export function placeChips(
  plan: FactoryPlan, spots: readonly RunSpot[], finished: Record<FinishTray, WorkflowRun[]>,
): { chips: PlacedChip[]; more: MoreChip[] } {
  const chips: PlacedChip[] = [];
  const more: MoreChip[] = [];
  for (const { id, x, y, rows } of plan.stations) {
    const line = (row: number) => ({ x: x + PADDING, y: y + STATION_HEAD + row * CHIP_STEP });
    const { shown, hidden } = visibleSpots(spots.filter((spot) => spot.station === id), rows);
    shown.forEach((spot, row) => chips.push({ key: spot.key, runId: spot.run.id, ...line(row), shown: { kind: "spot", spot } }));
    if (hidden.length > 0) {
      const place = line(shown.length);
      hidden.forEach((spot) => chips.push({ key: spot.key, runId: spot.run.id, ...place, shown: null }));
      more.push({ station: id, ...place, spots: hidden });
    }
  }
  for (const tray of ["succeeded", "failed"] as const) {
    const at = plan.stations.find((s) => s.id === finishStation(tray));
    if (!at) continue;
    finished[tray].slice(0, at.rows).forEach((run, row) => chips.push({
      key: run.id, runId: run.id, x: at.x + PADDING, y: at.y + STATION_HEAD + row * CHIP_STEP, shown: { kind: "finished", run },
    }));
  }
  return { chips, more };
}
