import { textOf, withText } from "./text";
import type { Append, Entry, LiveEvent, Plan, SessionView } from "./types";

/** Entries kept in memory, however long the session is. */
export const WINDOW = 200;

export interface ChatState {
  /**
   * `failed`: this session cannot be opened, trying again by itself is of no
   * use. `missing`: there is no such session, or it is somebody else's. With a
   * `session` the user could see it until now.
   */
  connection: "connecting" | "live" | "offline" | "failed" | "missing";
  /** What went wrong last, for the user. */
  error: string | null;
  session: SessionView | null;
  plan: Plan | null;
  /** A part of the transcript without gaps, oldest first, at most `WINDOW`. */
  entries: readonly Entry[];
  /** The highest position known to exist. */
  newest: number;
  /** The user is at the end, so new entries are shown. Otherwise they are only counted. */
  following: boolean;
  /** `newest` when the user was at the end last. */
  seenTo: number;
  loading: "older" | "newer" | "jump" | null;
  /** The server had nothing that joins before this position. Only the user asks for it again. */
  stuckAt: number | null;
}

export const INITIAL: ChatState = {
  connection: "connecting",
  error: null,
  session: null,
  plan: null,
  entries: [],
  newest: 0,
  following: true,
  seenTo: 0,
  loading: null,
  stuckAt: null,
};

export const firstPos = (state: ChatState): number => state.entries[0]?.pos ?? 0;
export const lastPos = (state: ChatState): number => state.entries.at(-1)?.pos ?? 0;
export const hasOlder = (state: ChatState): boolean => firstPos(state) > 1;
export const hasNewer = (state: ChatState): boolean => lastPos(state) < state.newest;
/** Entries that came while the user was reading older ones. */
export const newCount = (state: ChatState): number => (state.following ? 0 : state.newest - state.seenTo);

/** `reload`: the entry misses text. `hole`: entries before the newest one are missing. */
export interface Applied {
  state: ChatState;
  reload?: Entry;
  hole?: boolean;
}

/** Events carry states, so applying one twice, or an old one late, changes nothing. */
export function applyEvent(state: ChatState, event: LiveEvent): Applied {
  switch (event.event) {
    case "entry":
      return applyEntry(state, event.data);
    case "append":
      return applyAppend(state, event.data);
    case "session":
      return { state: isNewer(event.data, state.session) ? { ...state, session: event.data } : state };
    case "plan":
      return { state: isNewer(event.data, state.plan) ? { ...state, plan: event.data } : state };
    // The store hands it to the host.
    case "draft":
    case "reset":
    // What only a newer server sends.
    default:
      return { state };
  }
}

const isNewer = (next: { rev: number }, now: { rev: number } | null): boolean => now === null || next.rev > now.rev;

function applyEntry(state: ChatState, entry: Entry): Applied {
  const at = state.entries.findIndex((known) => known.id === entry.id);
  const known = state.entries[at];
  if (known) return { state: isNewer(entry, known) ? { ...state, entries: state.entries.with(at, entry) } : state };
  // One the window has dropped.
  if (entry.pos <= state.newest) return { state };
  if (!state.following) return { state: { ...state, newest: entry.pos } };
  const seen = { ...state, newest: entry.pos, seenTo: entry.pos };
  if (entry.pos !== lastPos(state) + 1) return { state: seen, hole: true };
  return { state: { ...seen, entries: [...state.entries, entry].slice(-WINDOW) } };
}

function applyAppend(state: ChatState, { entry: id, rev, offset, text }: Append): Applied {
  const at = state.entries.findLastIndex((known) => known.id === id);
  const entry = state.entries[at];
  const now = entry ? textOf(entry) : null;
  // With a blob the entry has only the beginning; what is added is not shown.
  if (!entry || now === null || entry.blob || rev <= entry.rev) return { state };
  if (rev !== entry.rev + 1 || offset !== now.length) return { state, reload: entry };
  return { state: { ...state, entries: state.entries.with(at, { ...withText(entry, now + text), rev }) } };
}

/** Put a page before the window; what is too much is dropped at the end. */
export function joinOlder(state: ChatState, page: readonly Entry[]): ChatState {
  if (page.length === 0 || page.at(-1)?.pos !== firstPos(state) - 1) return state;
  const entries = [...page, ...state.entries].slice(0, WINDOW);
  const next = { ...state, entries };
  // Without the newest entries there is no end to follow.
  return hasNewer(next) ? { ...next, following: false } : next;
}

/** Put a page after the window; what is too much is dropped at the beginning. */
export function joinNewer(state: ChatState, page: readonly Entry[]): ChatState {
  const last = page.at(-1)?.pos;
  // Nothing there after all.
  if (last === undefined) return { ...state, newest: lastPos(state), seenTo: Math.min(state.seenTo, lastPos(state)) };
  if (page[0]?.pos !== lastPos(state) + 1) return state;
  const newest = Math.max(state.newest, last);
  const entries = [...state.entries, ...page].slice(-WINDOW);
  return { ...state, entries, newest, seenTo: state.following ? newest : state.seenTo };
}
