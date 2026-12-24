/**
 * Routes that end the run (`next: END`). The canvas has no node for the end,
 * so no edge can stand for them; they are kept on the step instead. Without
 * them a run fails when no other route matches.
 */
import { END_MARKER } from "./graphEdges";

export interface EndRoute {
  /** Absent = the default: taken when no route before it matches. */
  when?: string;
  wait_seconds?: number;
  /** Its place among the step's routes, as they are checked in order. */
  index: number;
}

export type ApiRoute = Record<string, string | number>;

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

/** The drawn routes with the end routes back in place; the default comes last. */
export function withEndRoutes(drawn: ApiRoute[], ends: EndRoute[] = []): ApiRoute[] {
  const routes = [...drawn];
  const place = ({ when, wait_seconds }: EndRoute, at: number) =>
    routes.splice(at, 0, { ...(when ? { when } : {}), next: END_MARKER, ...(wait_seconds ? { wait_seconds } : {}) });
  for (const end of ends.filter((e) => e.when)) place(end, end.index);
  for (const end of ends.filter((e) => !e.when)) place(end, routes.length);
  return routes;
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
export function routeProblem(conditions: Array<string | undefined>, ends: EndRoute[] | undefined): string | null {
  if (!conditions.length) return null;
  const first = conditions.findIndex((when) => !when);
  if (first === -1) return endsByDefault(ends) ? null : "The run fails when no condition matches. Add a route without a condition, or end the run.";
  return first < conditions.length - 1 ? `Routes after ${first + 1} are never reached: it has no condition.` : null;
}
