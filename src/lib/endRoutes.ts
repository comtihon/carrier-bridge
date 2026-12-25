/**
 * Routes the canvas draws no edge for, because it has no node to draw it to:
 * those that end the run (`next: END`) and those to a step that does not exist,
 * which the engine treats the same. They are kept on the step instead. Without
 * them a run fails when no other route matches.
 */
import { END_MARKER } from "./graphEdges";
import { isPlainRecord } from "./loadedDefinition";

export interface EndRoute {
  /** Absent = the default: taken when no route before it matches. */
  when?: string;
  wait_seconds?: number;
  /** Its place among the step's routes, as they are checked in order. */
  index: number;
}

/** A route, or a target of a parallel step, that names no step. */
export interface DanglingRoute extends EndRoute {
  next: unknown;
}

export type ApiRoute = Record<string, unknown>;

/** The end routes of a raw API step, or undefined when it has none. */
export function pickEndRoutes(step: Record<string, unknown>): EndRoute[] | undefined {
  if (!Array.isArray(step.routes)) return undefined;
  const ends = (step.routes as Array<Record<string, unknown>>).flatMap((route, index): EndRoute[] =>
    route?.next !== END_MARKER ? [] : [{
      index,
      ...(typeof route.when === "string" && route.when ? { when: route.when } : {}),
      ...(typeof route.wait_seconds === "number" && route.wait_seconds > 0 ? { wait_seconds: route.wait_seconds } : {}),
    }]);
  return ends.length ? ends : undefined;
}

/** Where a step goes, as a list: a parallel step's targets, else its routes. */
function destinations(step: Record<string, unknown>): unknown[] {
  if (step.type === "parallel" && Array.isArray(step.targets)) return step.targets.map((next) => ({ next }));
  return Array.isArray(step.routes) ? step.routes : [];
}

/** The routes of a raw API step to none of the `known` steps, or undefined when it has none. */
export function pickDanglingRoutes(step: Record<string, unknown>, known: ReadonlySet<string>): DanglingRoute[] | undefined {
  const dangling = destinations(step).flatMap((route, index): DanglingRoute[] => {
    if (!isPlainRecord(route) || (typeof route.next === "string" && known.has(route.next))) return [];
    // `END` among the targets of a parallel step has no field of its own.
    if (route.next === END_MARKER && step.type !== "parallel") return [];
    return [{
      index,
      next: route.next,
      ...(typeof route.when === "string" && route.when ? { when: route.when } : {}),
      ...(typeof route.wait_seconds === "number" && route.wait_seconds > 0 ? { wait_seconds: route.wait_seconds } : {}),
    }];
  });
  return dangling.length ? dangling : undefined;
}

/** The place each loaded edge of a step has among its routes, by edge id. */
export function edgePlaces(
  step: Record<string, unknown>, edges: Array<{ id: string }>, undrawn: Array<{ index: number }>,
): Map<string, number> {
  const taken = new Set(undrawn.map((route) => route.index));
  const drawn = destinations(step).map((_, i) => i).filter((i) => !taken.has(i));
  return new Map(edges.flatMap((e, i) => (i < drawn.length ? [[e.id, drawn[i]] as const] : [])));
}

/**
 * The drawn routes with those that have no edge back in place; the default end
 * comes last. `places` are the drawn ones' own places when the step was loaded,
 * undefined for a route drawn since: once one is removed, counting is not enough.
 */
export function withEndRoutes(
  drawn: ApiRoute[],
  ends: EndRoute[] = [],
  dangling: DanglingRoute[] = [],
  places: Array<number | undefined> = drawn.map((_, i) => i),
): ApiRoute[] {
  const routes = drawn.map((route, i) => ({ route, place: places[i] }));
  const toEnd = ends.map((end): DanglingRoute => ({ ...end, next: END_MARKER }));
  const put = ({ when, next, wait_seconds, index }: DanglingRoute, at: number) => routes.splice(at, 0, {
    route: { ...(when ? { when } : {}), next, ...(wait_seconds ? { wait_seconds } : {}) }, place: index,
  });
  for (const route of [...toEnd.filter((end) => end.when), ...dangling].sort((a, b) => a.index - b.index)) {
    const later = routes.findIndex(({ place }) => place !== undefined && place > route.index);
    const earlier = routes.map(({ place }) => place !== undefined && place < route.index).lastIndexOf(true);
    // Routes drawn since come after it, unless it would keep them from being reached.
    put(route, later !== -1 ? later : route.when ? earlier + 1 : routes.length);
  }
  for (const end of toEnd.filter((end) => !end.when)) put(end, routes.length);
  return routes.map(({ route }) => route);
}

export function endsByDefault(ends: EndRoute[] | undefined): boolean {
  return !!ends?.some((end) => !end.when);
}

/** `ends` with the default end switched on or off. */
export function setEndByDefault(ends: EndRoute[] | undefined, on: boolean): EndRoute[] | undefined {
  const others = (ends ?? []).filter((end) => end.when);
  const next = on ? [...others, { index: others.length }] : others;
  return next.length ? next : undefined;
}

/** What is wrong with a step's routes; `conditions` are those of the drawn ones, in order. */
export function routeProblem(
  conditions: Array<string | undefined>, ends: EndRoute[] | undefined, dangling: DanglingRoute[] = [],
): string | null {
  if (!conditions.length && !dangling.length) return null;
  const first = conditions.findIndex((when) => !when);
  if (first === -1) return endsByDefault([...(ends ?? []), ...dangling]) ? null : "The run fails when no condition matches. Add a route without a condition, or end the run.";
  return first < conditions.length - 1 ? `Routes after ${first + 1} are never reached: it has no condition.` : null;
}
