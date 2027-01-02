/**
 * The factory's own layout, from left to right. Every step stands in the layer
 * after the last step that leads to it, and the main way is one straight line.
 * A belt that passes a layer gets a lane there, like a flat box, so it never
 * runs through a step. Loops go back on tracks above or below everything. Belts to the
 * same step share their lane or track: from there on they are one belt.
 */
import { straightened, type Point } from "./beltWays";

export interface Way { source: string; target: string }
export interface LayerBox { id: string; height: number }

export interface LayeredInput {
  boxes: LayerBox[];
  /** Without loops, those are in `loops`. */
  ways: Way[];
  loops: Way[];
  start: string;
  finish: string;
  /** How many runs were at a step; decides which way is the main one. */
  visits: ReadonlyMap<string, number>;
  width: number;
  /** Height at which belts reach a box. */
  port: number;
  gap: Point;
}

/** A box or the lane of a belt. `y` is the height of the belt at it. */
interface Item {
  id: string;
  layer: number;
  y: number;
  above: number;
  below: number;
  lane: boolean;
  before: Item[];
  after: Item[];
}

/** Between two belts side by side. */
const TRACK = 16;
/** Of moving steps and lanes; for a workflow of 40 steps two were enough. */
const ROUNDS = 8;

export const wayKey = ({ source, target }: Way) => `${source}>${target}`;

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

/** The ways that lead back to a step they came from. `ids` in the order of the definition. */
export function findLoops(ids: string[], ways: Way[]): Way[] {
  const entered = new Set(ways.map((way) => way.target));
  const state = new Map<string, "open" | "done">();
  const loops: Way[] = [];
  const visit = (id: string) => {
    state.set(id, "open");
    for (const way of ways.filter(({ source }) => source === id)) {
      if (state.get(way.target) === "open") loops.push(way);
      else if (!state.has(way.target)) visit(way.target);
    }
    state.set(id, "done");
  };
  for (const id of [...ids.filter((one) => !entered.has(one)), ...ids]) if (!state.has(id)) visit(id);
  return loops;
}

/** The longest way to each id, counted in steps, along `next`. */
function longest(ids: string[], next: (id: string) => string[]): Map<string, number> {
  const length = new Map<string, number>();
  const measure = (id: string): number => {
    const known = length.get(id);
    if (known !== undefined) return known;
    const found = Math.max(0, ...next(id).map((other) => measure(other) + 1));
    length.set(id, found);
    return found;
  };
  ids.forEach(measure);
  return length;
}

/** All ids from which ways lead to `goal`, and `goal`. */
function leadingTo(goal: string, ways: Way[]): Set<string> {
  const found = new Set([goal]);
  for (const id of found) for (const way of ways) if (way.target === id) found.add(way.source);
  return found;
}

/** From Start always the way most runs took; where that is not known, the longest. Not into a step that only leads back. */
function mainWay({ boxes, ways, start, finish, visits }: LayeredInput): string[] {
  const next = (id: string) => ways.filter((way) => way.source === id).map((way) => way.target);
  const left = longest(boxes.map((box) => box.id), next);
  const ends = leadingTo(finish, ways);
  const way = [start];
  for (let options = next(start); options.length > 0; options = next(way[way.length - 1])) {
    const at = way[way.length - 1];
    const seen = (id: string) => visits.get(id) ?? 0;
    // Nobody counts at Finish: there go those that went nowhere else.
    const runs = (id: string) => (id === finish ? seen(at) - sum(options.filter((o) => o !== finish).map(seen)) : seen(id));
    const onwards = options.filter((id) => ends.has(id));
    way.push((onwards.length > 0 ? onwards : options).reduce((best, id) => ((runs(id) - runs(best) || (left.get(id) ?? 0) - (left.get(best) ?? 0)) > 0 ? id : best)));
  }
  return way;
}

/** In the middle of those it is connected to on one side; a lane goes straight on where it can. */
function towards(item: Item, side: "before" | "after"): number {
  const same = item[side].filter((other) => item.lane && other.lane);
  const near = same.length > 0 ? same : item[side];
  return near.length > 0 ? sum(near.map((other) => other.y)) / near.length : item.y;
}

/** As far out as the same belt is in the layers beside it, so that it need not bend. */
const straightOn = (item: Item): number => [...item.before, ...item.after]
  .filter((other) => item.lane && other.lane && other.y * item.y > 0)
  .reduce((y, other) => (Math.abs(other.y) > Math.abs(y) ? other.y : y), item.y);

/** Moves the items of a layer to where they are wished, but off the main way and apart from each other. */
function settle(items: Item[], main: ReadonlySet<Item>, wishOf: (item: Item) => number, gapY: number) {
  const wish = new Map(items.map((item) => [item, wishOf(item)]));
  const wished = (item: Item) => wish.get(item) ?? 0;
  const middle = items.find((item) => main.has(item));
  const sides: Record<"up" | "down", Item[]> = { up: [], down: [] };
  for (const item of items.filter((one) => one !== middle).sort((a, b) => Math.abs(wished(a)) - Math.abs(wished(b)))) {
    // Straight beside the main way there is no reason for a side: the emptier one.
    const up = Math.abs(wished(item)) < 1 ? sides.up.length < sides.down.length : wished(item) < 0;
    sides[up ? "up" : "down"].push(item);
  }
  const apart = (a: Item | undefined, b: Item) => (a && (a.lane || b.lane) ? TRACK / 2 : gapY);
  let last = middle;
  for (const item of sides.down) {
    item.y = Math.max(wished(item), last ? last.y + last.below + apart(last, item) + item.above : 0);
    last = item;
  }
  last = middle ?? sides.down[0];
  for (const item of sides.up) {
    item.y = Math.min(wished(item), last ? last.y - last.above - apart(last, item) - item.below : 0);
    last = item;
  }
}

/** How hard the belts are to follow: crossings first, then bends, then how far they go up and down. */
function effort(layers: Item[][]): number {
  return sum(layers.map((items) => {
    const links = items.flatMap((from) => from.after.map((to) => [from.y, to.y] as const));
    const crossings = sum(links.map(([a, b], i) => links.slice(i + 1).filter(([c, d]) => (a - c) * (b - d) < 0).length));
    return crossings * 200 + sum(links.map(([a, b]) => (a === b ? 0 : 50 + Math.abs(a - b))));
  }));
}

/**
 * An upright piece of belt between two layers, where everything that goes to one
 * place comes together, with the heights of the belts on its left and right.
 */
interface Trunk { key: string; left: number[]; right: number[] }

/**
 * The order of the trunks between two layers, from left to right. Worst are two
 * belts on one line that do not belong together, then crossings.
 */
function inOrder(trunks: Trunk[]): Trunk[] {
  const crosses = (y: number, { left, right }: Trunk) => y > Math.min(...left, ...right) && y < Math.max(...left, ...right);
  const cost = (order: Trunk[]) => sum(order.flatMap((a, i) => order.slice(i + 1).map((b) => {
    // Belts that go on to `b` pass `a`, and those that leave `a` pass `b`.
    const toB = b.left.filter((y) => !a.left.includes(y));
    return toB.filter((y) => crosses(y, a)).length + a.right.filter((y) => crosses(y, b)).length
      + (b.left.some((y) => a.right.some((other) => Math.abs(y - other) < TRACK / 2)) ? 100 : 0);
  })));
  let order = [...trunks].sort((a, b) => a.left[0] - b.left[0]);
  let best = cost(order);
  for (let better = true; better;) {
    better = false;
    for (const trunk of trunks) {
      const others = order.filter((one) => one !== trunk);
      for (let i = 0; i <= others.length; i++) {
        const tried = [...others.slice(0, i), trunk, ...others.slice(i)];
        const tries = cost(tried);
        if (tries < best) [order, best, better] = [tried, tries, true];
      }
    }
  }
  return order;
}

/** Where each box stands (its upper left corner), and the corner points of each way by `wayKey`. */
export function layeredLayout(input: LayeredInput): { at: Map<string, Point>; ways: Map<string, Point[]> } {
  const { boxes, ways, loops, start, finish, width, port, gap } = input;
  const layerOf = longest(boxes.map((box) => box.id), (id) => ways.filter((way) => way.target === id).map((way) => way.source));
  layerOf.set(finish, Math.max(...boxes.filter((box) => box.id !== finish).map((box) => layerOf.get(box.id) ?? 0)) + 1);

  const items = new Map<string, Item>();
  const layers: Item[][] = [];
  const add = (id: string, layer: number, above: number, below: number, lane: boolean): Item => {
    const item: Item = { id, layer, y: 0, above, below, lane, before: [], after: [] };
    items.set(id, item);
    (layers[layer] ??= []).push(item);
    return item;
  };
  const boxAt = new Map(boxes.map(({ id, height }) => [id, add(id, layerOf.get(id) ?? 0, port, height - port, false)]));
  const box = (id: string): Item => {
    const found = boxAt.get(id);
    if (!found) throw new Error(`No box ${id}`);
    return found;
  };
  /** What a belt passes, its ends included. */
  const stops = ({ source, target }: Way): Item[] => {
    const [from, to] = [box(source), box(target)];
    const lanes = Array.from({ length: Math.max(0, to.layer - from.layer - 1) }, (_, i) => {
      const layer = from.layer + 1 + i;
      const id = `${target} @${layer}`;
      return items.get(id) ?? add(id, layer, TRACK / 2, TRACK / 2, true);
    });
    return [from, ...lanes, to];
  };
  for (const way of ways) {
    const passed = stops(way);
    passed.slice(1).forEach((to, i) => {
      if (to.before.includes(passed[i])) return;
      to.before.push(passed[i]);
      passed[i].after.push(to);
    });
  }

  const mainBoxes = mainWay(input);
  const main = new Set([box(start), box(finish), ...mainBoxes.slice(1).flatMap((target, i) => stops({ source: mainBoxes[i], target }))]);
  let best = { effort: Infinity, ys: new Map<Item, number>() };
  const sweep = (order: Item[][], wishOf: (item: Item) => number) => {
    order.forEach((layer) => settle(layer, main, wishOf, gap.y));
    const now = effort(layers);
    if (now < best.effort) best = { effort: now, ys: new Map([...items.values()].map((item) => [item, item.y])) };
  };
  const backwards = [...layers].reverse();
  for (let round = 0; round < ROUNDS; round++) {
    sweep(layers, (item) => towards(item, "before"));
    sweep(layers, straightOn);
    sweep(backwards, straightOn);
    sweep(backwards, (item) => towards(item, "after"));
    sweep(backwards, straightOn);
    sweep(layers, straightOn);
  }
  best.ys.forEach((y, item) => { item.y = y; });

  // All loops on one side, the nearer one. The widest is the outermost, so that loops inside each other do not cross.
  const passed = layers.slice(1, -1).flat();
  const top = Math.min(0, ...passed.map((item) => item.y - item.above)) - gap.y / 2;
  const bottom = Math.max(0, ...passed.map((item) => item.y + item.below)) + gap.y / 2;
  const far = (y: number) => sum(loops.map((way) => Math.abs(box(way.source).y - y) + Math.abs(box(way.target).y - y)));
  const [edge, outwards] = far(top) < far(bottom) ? [top, -TRACK] : [bottom, TRACK];
  const reach = (target: string) => Math.max(...loops.filter((way) => way.target === target).map((way) => box(way.source).layer)) - box(target).layer;
  const back = [...new Set(loops.map((way) => way.target))].sort((a, b) => reach(a) - reach(b));
  const trackY = new Map(back.map((target, i) => [target, edge + outwards * i]));

  const left: number[] = [0];
  const trunkX = new Map<string, number>();
  const into = (item: Item) => `to ${item.id}`;
  const down = (target: string, layer: number) => `back ${target} @${layer}`;
  layers.forEach((_, i) => {
    const entering = (layers[i + 1] ?? []).map((item): Trunk => {
      const track = trackY.get(item.id);
      return { key: into(item), left: item.before.map((one) => one.y), right: track === undefined ? [item.y] : [item.y, track] };
    });
    const leaving = back.flatMap((target): Trunk[] => {
      const from = loops.filter((way) => way.target === target && box(way.source).layer === i).map((way) => box(way.source).y);
      return from.length > 0 ? [{ key: down(target, i), left: [...from, trackY.get(target) ?? 0], right: [] }] : [];
    });
    const trunks = inOrder([...entering, ...leaving].filter(({ left: l, right: r }) => new Set([...l, ...r]).size > 1));
    const room = Math.max(gap.x, (trunks.length + 1) * TRACK);
    trunks.forEach(({ key }, place) => trunkX.set(key, left[i] + width + (room * (place + 1)) / (trunks.length + 1)));
    left.push(left[i] + width + room);
  });

  const out = (item: Item): Point => ({ x: left[item.layer] + width, y: item.y });
  const inTo = (item: Item, fromY: number): Point[] => {
    const x = trunkX.get(into(item)) ?? left[item.layer];
    return [{ x, y: fromY }, { x, y: item.y }, { x: left[item.layer], y: item.y }];
  };
  const forward = ways.map((way): [string, Point[]] => {
    const passed = stops(way);
    return [wayKey(way), [out(passed[0]), ...passed.slice(1).flatMap((item, i) => inTo(item, passed[i].y))]];
  });
  const backward = loops.map((way): [string, Point[]] => {
    const from = box(way.source);
    const y = trackY.get(way.target) ?? 0;
    const x = trunkX.get(down(way.target, from.layer)) ?? 0;
    return [wayKey(way), [out(from), { x, y: from.y }, { x, y }, ...inTo(box(way.target), y)]];
  });
  return {
    at: new Map(boxes.map(({ id }) => [id, { x: left[box(id).layer], y: box(id).y - port }])),
    ways: new Map([...forward, ...backward].map(([key, points]) => [key, straightened(points)])),
  };
}
