/**
 * Where the stations of the factory stand, and where the runs lie on them. Pure,
 * and independent of the runs for the stations: a poll moves runs, never stations.
 */
import { ELSEWHERE, START, type FinishTray, type RunSpot } from "./runPlaces";
import { isAddonNodeType, snakePosition } from "@/components/workflow-canvas/utils/nodeUtils";
import type { EditableNodeConfig, EditableWorkflowDefinition, WorkflowRun } from "@/lib/types";

export const STATION_WIDTH = 216;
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
/** From a step to the one that runs beside it. */
const STAGE_ROW = STATION_HEAD + ROWS.step * CHIP_STEP + PADDING + GAP_Y;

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
  /** For a way back: the height at which it passes below the stations between. */
  below?: number;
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
  const placed: Station[] = [];
  for (const s of stations.map((one) => ({ ...one, x: one.x * scaleX, y: one.y * scaleY })).sort((a, b) => a.y - b.y || a.x - b.x)) {
    // Still one on another: the later one goes below.
    for (let hit = overlapping(s, placed); hit; hit = overlapping(s, placed)) s.y = hit.y + hit.height + GAP_Y;
    placed.push(s);
  }
  return placed;
}

const overlapping = (s: Station, placed: Station[]) => placed.find((other) =>
  Math.abs(other.x - s.x) < STATION_WIDTH + GAP_X / 4 && s.y < other.y + other.height + GAP_Y / 2 && other.y < s.y + s.height + GAP_Y / 2);

/**
 * For a workflow nobody arranged in the editor (one from a repository or the chat):
 * a column per stage, parallel steps below each other. `forward` leads only to later nodes.
 */
function inStages(nodes: EditableNodeConfig[], forward: { source: string; target: string }[]): Map<string, { x: number; y: number }> {
  const stage = new Map<string, number>();
  const columns: string[][] = [];
  for (const { id } of nodes) {
    const column = Math.max(0, ...forward.filter((e) => e.target === id).map((e) => (stage.get(e.source) ?? 0) + 1));
    stage.set(id, column);
    (columns[column] ??= []).push(id);
  }
  return new Map(columns.flatMap((ids, column) => ids.map((id, row) =>
    [id, { x: column * (STATION_WIDTH + GAP_X), y: (row - (ids.length - 1) / 2) * STAGE_ROW }] as const)));
}

/** Ways back go around the stations they pass, each on its own height: across them they would look like ways on. */
function waysBack(belts: Belt[], stations: Station[]): Belt[] {
  const at = new Map(stations.map((s) => [s.id, s]));
  let ways = 0;
  return belts.map((belt) => {
    const from = at.get(belt.source);
    const to = at.get(belt.target);
    if (!from || !to || to.x > from.x) return belt;
    const passed = stations.filter((s) => s.x >= to.x && s.x <= from.x);
    return { ...belt, below: Math.max(...passed.map((s) => s.y + s.height)) + GAP_Y / 2 + 16 * ways++ };
  });
}

const middle = (stations: Station[]) =>
  stations.reduce((sum, s) => sum + s.y + s.height / 2, 0) / Math.max(1, stations.length);

/** Start, the steps, Finish with its two trays, and the belts between them. */
export function planFactory(workflow: EditableWorkflowDefinition | null | undefined): FactoryPlan {
  const nodes = stepNodes(workflow);
  const all = workflow?.nodes ?? [];
  const known = new Set(nodes.map((node) => node.id));
  const order = new Map(nodes.map((node, i) => [node.id, i]));
  const edges = (workflow?.edges ?? []).filter((e) => known.has(e.source) && known.has(e.target));
  // A loop back to the first step does not make it less of a first step.
  const forward = edges.filter((e) => (order.get(e.source) ?? 0) < (order.get(e.target) ?? 0));
  const entered = new Set(forward.map((e) => e.target));
  const left = new Set(edges.map((e) => e.source));
  const first = nodes.filter((node) => !entered.has(node.id)).map((node) => node.id);
  const last = nodes
    .filter((node) => !left.has(node.id) || !!node.end_routes?.length || !!node.dangling_routes?.length)
    .map((node) => node.id);

  const saved = workflow?.layout ?? {};
  const stages = forward.length > 0 && !nodes.some((node) => saved[node.id]) ? inStages(nodes, forward) : null;
  const steps = spreadOut(nodes.map((node) => {
    const { x, y } = stages?.get(node.id) ?? saved[node.id] ?? snakePosition(all.indexOf(node));
    return station(node.id, OPERATORS.has(node.type) ? "operator" : "step", x, y);
  }));

  const byId = (ids: string[]) => steps.filter((s) => ids.includes(s.id));
  const minX = Math.min(0, ...steps.map((s) => s.x));
  const maxX = Math.max(0, ...steps.map((s) => s.x));
  const start = station(START, "start", (steps.length ? Math.min(...steps.map((s) => s.x)) : minX) - STATION_WIDTH - GAP_X);
  start.y = middle(byId(first)) - start.height / 2;
  const finishX = steps.length ? maxX + STATION_WIDTH + GAP_X : 0;
  const succeeded = station(finishStation("succeeded"), "tray", finishX);
  const failed = station(finishStation("failed"), "tray", finishX);
  succeeded.y = middle(byId(last)) - succeeded.height - GAP_Y / 2;
  failed.y = succeeded.y + succeeded.height + GAP_Y;
  // Beside nothing else, so that it can come and go without moving anything.
  const elsewhere = station(ELSEWHERE, "elsewhere", start.x, start.y + start.height + GAP_Y);

  const toFinish = (source: string): Belt => ({ id: `${source}>finish`, source, target: succeeded.id });
  return {
    stations: [start, ...steps, succeeded, failed, elsewhere],
    belts: [
      ...first.map((target) => ({ id: `start>${target}`, source: START, target })),
      ...waysBack(edges.map(({ id, source, target }) => ({ id, source, target })), steps),
      ...(nodes.length ? last : [START]).map(toFinish),
    ],
  };
}

const MARGIN = 24;
/** Smaller than this, the names on the stations cannot be read. */
const MIN_ZOOM = 0.65;
/** Where not all of it fits anyway, a part that is easy to read. */
const PART_ZOOM = 0.85;

/**
 * What to show first: the whole factory where it can still be read, and otherwise
 * its beginning at Start. `occupied` leaves out the place for unknown steps while it is empty.
 */
export function firstViewport(plan: FactoryPlan, occupied: ReadonlySet<string>, width: number, height: number) {
  const shown = plan.stations.filter((s) => s.id !== ELSEWHERE || occupied.has(ELSEWHERE));
  const start = shown.find((s) => s.id === START);
  const left = Math.min(...shown.map((s) => s.x));
  const right = Math.max(...shown.map((s) => s.x + STATION_WIDTH));
  const top = Math.min(...shown.map((s) => s.y));
  const bottom = Math.max(...shown.map((s) => s.y + s.height));
  const fits = Math.min((width - 2 * MARGIN) / (right - left), (height - 2 * MARGIN) / (bottom - top));
  const zoom = fits < MIN_ZOOM ? PART_ZOOM : Math.min(1, fits);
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
