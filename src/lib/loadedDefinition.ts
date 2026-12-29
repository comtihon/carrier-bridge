/**
 * What the editor loaded, laid under what it saves.
 *
 * The editor turns a definition into its own shape and back, and that shape
 * only holds the fields it knows. Listing the ones to carry through has lost
 * data every time the backend grew a field. So the loaded definition is kept
 * and a save is a three-way merge: `loaded`, `base` (what the editor writes for
 * it when nobody touched anything) and `edited` (what it writes now). Only the
 * difference between `base` and `edited` is the user's; everything else stays
 * as it was loaded, whether the editor knows it or not.
 */
import type { DerivedEdge } from "./graphEdges";

export type Fields = Record<string, unknown>;

export function isPlainRecord(v: unknown): v is Fields {
  if (typeof v !== "object" || v === null) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Deep equality of JSON-like values; an undefined field counts as absent. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  }
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (!isPlainRecord(a) || !isPlainRecord(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => sameValue(a[k], b[k]));
}

/**
 * `wasCleared` answers for a field the editor read but did not write even
 * before any edit: whether the user has changed it since.
 */
export function mergeEdits(
  loaded: Fields,
  base: Fields,
  edited: Fields,
  wasCleared: (key: string) => boolean = () => false,
): Fields {
  const out: Fields = {};
  for (const [key, value] of Object.entries(loaded)) {
    if (value === undefined) continue;
    if (edited[key] !== undefined) out[key] = mergeValue(value, base[key], edited[key]);
    else if (base[key] === undefined && !wasCleared(key)) out[key] = value;
  }
  for (const [key, value] of Object.entries(edited)) {
    if (value === undefined || loaded[key] !== undefined) continue;
    // A default the editor writes on its own says nothing the user asked for.
    if (!sameValue(base[key], value)) out[key] = value;
  }
  return out;
}

function mergeValue(loaded: unknown, base: unknown, edited: unknown): unknown {
  if (base === undefined) return edited;
  if (sameValue(base, edited)) return loaded;
  if (isPlainRecord(loaded) && isPlainRecord(base) && isPlainRecord(edited)) return mergeEdits(loaded, base, edited);
  if (Array.isArray(loaded) && Array.isArray(base) && Array.isArray(edited) && loaded.length === base.length) {
    return mergeItems(loaded, base, edited);
  }
  return edited;
}

/** Items the user left alone keep their loaded form, wherever they moved. */
function mergeItems(loaded: unknown[], base: unknown[], edited: unknown[]): unknown[] {
  const free = new Set(base.keys());
  const origin = edited.map((item) => {
    const at = [...free].find((i) => sameValue(base[i], item));
    if (at !== undefined) free.delete(at);
    return at;
  });
  return edited.map((item, i) => {
    const at = origin[i];
    if (at !== undefined) return loaded[at];
    // Changed in place: same position, and nothing else claims it.
    return edited.length === base.length && free.has(i) ? mergeValue(loaded[i], base[i], item) : item;
  });
}

// ─── Routing ──────────────────────────────────────────────────────────────────

/** Where a step goes: drawn as edges, so written from them and not from the step's config. */
export const ROUTING_KEYS = ["next", "routes", "targets"] as const;

export function withoutRouting(step: Fields): Fields {
  return Object.fromEntries(Object.entries(step).filter(([k]) => !(ROUTING_KEYS as readonly string[]).includes(k)));
}

function declaresRouting(step: Fields): boolean {
  return (typeof step.next === "string" && step.next !== "")
    || (Array.isArray(step.routes) && step.routes.length > 0)
    || (Array.isArray(step.targets) && step.targets.length > 0);
}

/** A loaded route as the editor writes it. */
function drawnRoute(route: Fields): Fields {
  return {
    next: route.next,
    ...(typeof route.when === "string" && route.when ? { when: route.when } : {}),
    ...(typeof route.wait_seconds === "number" && route.wait_seconds > 0 ? { wait_seconds: route.wait_seconds } : {}),
  };
}

/** A single route that says no more than `next` does. */
function isPlainNext(step: Fields): boolean {
  if (step.next || !Array.isArray(step.routes) || step.routes.length !== 1 || !isPlainRecord(step.routes[0])) return false;
  return Object.entries(step.routes[0]).every(([k, v]) => k === "next" || v === undefined || v === null);
}

/** The routing to save: as loaded while the drawing says the same, else as drawn. */
export function mergeRouting(loaded: Fields, base: Fields, edited: Fields): Fields {
  // Fall-through depends on the order of the steps, which a save may change: spell it out.
  if (!declaresRouting(loaded) || (isPlainNext(loaded) && edited.next)) return edited;
  if (sameValue(base, edited)) {
    return Object.fromEntries(ROUTING_KEYS.filter((k) => loaded[k] !== undefined).map((k) => [k, loaded[k]]));
  }
  if (!Array.isArray(loaded.routes) || !Array.isArray(edited.routes)) return edited;
  const free = loaded.routes.filter(isPlainRecord);
  const take = (matches: (route: Fields) => boolean): Fields | undefined => {
    const at = free.findIndex(matches);
    return at === -1 ? undefined : free.splice(at, 1)[0];
  };
  const routes = edited.routes as Fields[];
  const same = routes.map((r) => take((l) => sameValue(drawnRoute(l), r)));
  return {
    ...edited,
    routes: routes.map((r, i) => {
      const origin = same[i] ?? take((l) => l.next === r.next);
      return origin ? mergeEdits(origin, drawnRoute(origin), r) : r;
    }),
  };
}

// ─── Workflow ─────────────────────────────────────────────────────────────────

/** Fields of a stored workflow that are the server's, or edited outside the editor. */
const SERVER_KEYS = new Set([
  "readonly", "created_at", "updated_at", "integration", "managed_by", "default_key", "pack_version",
  "source", "visibility", "owner_id", "owner_name", "team_id", "team_name", "can_edit", "can_share",
  "grants", "granted_access", "granted_to_workflow", "starred", "system",
]);

/** A definition as loaded from the backend or YAML. */
export interface LoadedWorkflow {
  definition: Fields;
  /** The edges its steps had. */
  edges: DerivedEdge[];
}

/** The fields of `loaded` that are not among `known`. */
export function otherFields(loaded: Fields | undefined, known: Iterable<string>): Fields {
  const names = new Set(known);
  return Object.fromEntries(Object.entries(loaded ?? {}).filter(([k, v]) => v !== undefined && !names.has(k)));
}

/** What a loaded workflow holds beyond `known`, the fields the editor writes: `on_finish`, `fail_on_quota`, ... */
export function otherWorkflowFields(workflow: LoadedWorkflow | undefined, known: Iterable<string>): Fields {
  return otherFields(workflow?.definition, [...known, ...SERVER_KEYS]);
}
