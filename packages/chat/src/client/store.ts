import { ApiError, SessionApi, sleep, type Host } from "./api";
import { applyEvent, firstPos, hasNewer, hasOlder, INITIAL, joinNewer, joinOlder, lastPos, WINDOW } from "./state";
import type { ChatState } from "./state";
import type { Answer, Draft, Entry, LiveEvent, MessageMode, Sharing } from "./types";

const PAGE = 50;
/** The most the server gives at once. */
const MAX_PAGE = 100;
const MAX_WAIT = 15_000;

/** One open session: follows its live changes and holds a window of its transcript. */
export class ChatStore {
  private state: ChatState = INITIAL;
  private readonly listeners = new Set<() => void>();
  private readonly api: SessionApi;
  private running: AbortController | null = null;
  /** The page load in progress; there is one at a time. */
  private page: AbortController | null = null;
  /** Its request, or that of the last one. */
  private pageLoad: Promise<void> | null = null;
  private readonly reloading = new Set<string>();
  /**
   * Live changes since each request for entries was sent. The answer can be
   * older than they are, so they are applied to it again.
   */
  private readonly since = new Set<LiveEvent[]>();
  private cursor: string | null = null;

  private readonly draftListeners = new Set<(draft: Draft) => void>();
  private readonly settledListeners = new Set<() => void>();

  constructor(host: Host, session: string) {
    this.api = new SessionApi(host, session);
  }

  readonly getState = (): ChatState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Each edit of a workflow draft. It is no part of the state: only the host can show one. */
  onDraft(listener: (draft: Draft) => void): () => void {
    this.draftListeners.add(listener);
    return () => this.draftListeners.delete(listener);
  }

  /**
   * The assistant has stopped working, if only to ask something, or live
   * changes were missed: what it changes outside the session has to be loaded
   * again.
   */
  onSettled(listener: () => void): () => void {
    this.settledListeners.add(listener);
    return () => this.settledListeners.delete(listener);
  }

  setHost(host: Host): void {
    this.api.setHost(host);
  }

  /** Load the session and follow it until `stop`. */
  start(): void {
    this.running?.abort();
    this.running = new AbortController();
    this.set({ connection: "connecting", error: null });
    void this.follow(this.running.signal);
  }

  stop(): void {
    this.running?.abort();
    this.page?.abort();
  }

  sendMessage(text: string, mode: MessageMode): Promise<void> {
    return this.api.sendMessage(text, mode);
  }

  addNote(text: string): Promise<void> {
    return this.api.addNote(text);
  }

  /** Open the session to others, or close it again. */
  async share(sharing: Sharing): Promise<void> {
    const session = await this.api.share(sharing);
    this.receive([{ event: "session", data: session }]);
  }

  answer(entry: string, answer: Answer): Promise<void> {
    return this.api.answer(entry, answer);
  }

  interrupt(): Promise<void> {
    return this.api.interrupt();
  }

  wholeText(entry: string, signal?: AbortSignal): Promise<string> {
    return this.api.wholeText(entry, signal);
  }

  /** The user looks at the end of what is loaded. */
  reachEnd(): void {
    if (hasNewer(this.state)) void this.loadNewer();
    else if (!this.state.following) this.set({ following: true, seenTo: this.state.newest });
  }

  leaveEnd(): void {
    if (this.state.following) this.set({ following: false, seenTo: this.state.newest });
  }

  async loadOlder(): Promise<void> {
    if (this.page || !hasOlder(this.state)) return;
    const first = firstPos(this.state);
    await this.load(
      "older",
      (signal) => this.api.entries("before", first, PAGE, signal),
      (state, page) => {
        const next = joinOlder(state, page);
        return firstPos(next) === first ? { ...next, stuckAt: first } : next;
      },
    );
  }

  async loadNewer(): Promise<void> {
    if (this.page || !hasNewer(this.state)) return;
    const last = lastPos(this.state);
    await this.load("newer", (signal) => this.api.entries("after", last, PAGE, signal), joinNewer);
    // More may have come meanwhile, and nobody scrolls at the end.
    if (this.state.following && lastPos(this.state) > last) await this.loadNewer();
  }

  /** Back to the newest entries, wherever the window is. */
  async jumpToEnd(): Promise<void> {
    if (hasNewer(this.state)) {
      const end = this.state.newest + 1;
      const isDone = await this.load(
        "jump",
        (signal) => this.api.entries("before", end, MAX_PAGE, signal),
        (state, entries) => ({ ...state, entries, following: true, seenTo: state.newest }),
      );
      if (!isDone) return;
    }
    this.reachEnd();
  }

  /** Make `pos` part of the window. `false` when it could not be loaded. */
  async jumpTo(pos: number): Promise<boolean> {
    this.leaveEnd();
    if (pos >= firstPos(this.state) && pos <= lastPos(this.state)) return true;
    const after = Math.max(0, pos - PAGE / 2);
    return this.load(
      "jump",
      (signal) => this.api.entries("after", after, MAX_PAGE, signal),
      (state, entries) => (entries.length > 0 ? { ...state, entries } : state),
    );
  }

  private set(change: Partial<ChatState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  private async follow(signal: AbortSignal): Promise<void> {
    // Connections in a row that brought nothing and did not last.
    let failures = 0;
    const isStopped = () => signal.aborted;
    while (!isStopped()) {
      const began = Date.now();
      try {
        const cursor = this.cursor ?? (await this.loadSnapshot(signal));
        for await (const batch of this.api.events(cursor, signal)) {
          if (isStopped()) return;
          this.tell(batch.events);
          if (batch.events.some((event) => event.event === "reset")) {
            this.cursor = null;
            break;
          }
          if (this.state.connection !== "live") this.set({ connection: "live", error: null });
          this.receive(batch.events);
          if (batch.events.length > 0) failures = 0;
          this.cursor = batch.cursor ?? this.cursor;
        }
      } catch (error) {
        if (isStopped()) return;
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
          this.set({ connection: error.status === 404 ? "missing" : "failed", error: error.message });
          return;
        }
        this.set({ connection: "offline", error: messageOf(error) });
      }
      if (Date.now() - began > MAX_WAIT) failures = 0;
      failures++;
      // The first time at once: a restart or a reset is no reason to wait.
      if (failures > 1) await sleep(Math.min(250 * 2 ** failures, MAX_WAIT) * (0.75 + Math.random() / 2), signal);
    }
  }

  private async loadSnapshot(signal: AbortSignal): Promise<string> {
    const { session, plan, entries, cursor } = await this.api.snapshot(signal);
    signal.throwIfAborted();
    const newest = entries.at(-1)?.pos ?? 0;
    const isAgain = this.state.session !== null;
    const isReading = !this.state.following && this.state.entries.length > 0;
    this.set({ session, plan, newest });
    if (isReading) {
      // Keep the place, but load it again: changes to it may have been missed,
      // also by a page that was asked for before the snapshot.
      await Promise.allSettled([this.pageLoad]);
      // Without the new entries the cursor is not taken either, so `follow` tries again.
      const again = await this.sameWindow(signal);
      signal.throwIfAborted();
      // Not put in place of the window: the user may have moved it meanwhile.
      this.receive(again.map((data) => ({ event: "entry", data })));
    } else {
      this.page?.abort();
      this.set({ entries: entries.slice(-WINDOW), seenTo: newest });
    }
    signal.throwIfAborted();
    this.cursor = cursor;
    // Between the last event and this snapshot nothing was heard.
    if (isAgain) this.settled();
    return cursor;
  }

  /**
   * What the host has to hear of, each once and in order: one batch can hold
   * the end of a turn and edits of the next. Not in `receive`, which gets some
   * events twice.
   */
  private tell(events: LiveEvent[]): void {
    let { session } = this.state;
    for (const event of events) {
      if (event.event === "draft") for (const listener of this.draftListeners) listener(event.data);
      if (event.event !== "session" || !session || event.data.rev <= session.rev) continue;
      if (session.state === "working" && event.data.state !== "working") this.settled();
      session = event.data;
    }
  }

  private settled(): void {
    for (const listener of this.settledListeners) listener();
  }

  private async sameWindow(signal: AbortSignal): Promise<Entry[]> {
    const last = lastPos(this.state);
    const entries: Entry[] = [];
    let after = firstPos(this.state) - 1;
    while (after < last) {
      const page = await this.api.entries("after", after, Math.min(last - after, MAX_PAGE), signal);
      entries.push(...page);
      const reached = page.at(-1)?.pos;
      if (reached === undefined) break;
      after = reached;
    }
    return entries;
  }

  private receive(events: LiveEvent[]): void {
    if (events.length === 0) return;
    for (const missed of this.since) missed.push(...events);
    let next = this.state;
    const reload: Entry[] = [];
    let isIncomplete = false;
    for (const event of events) {
      const applied = applyEvent(next, event);
      next = applied.state;
      if (applied.reload) reload.push(applied.reload);
      isIncomplete ||= applied.hole ?? false;
    }
    // One change for all of them, so that they are drawn once.
    if (next !== this.state) this.set(next);
    for (const entry of reload) void this.reload(entry);
    if (isIncomplete) void this.loadNewer();
  }

  /** Text of `entry` is missing. */
  private async reload({ id, pos }: Entry): Promise<void> {
    if (this.reloading.has(id)) return;
    this.reloading.add(id);
    try {
      await this.withMissed(
        () => this.api.entries("after", pos - 1, 1, this.running?.signal),
        (entries) => {
          this.receive(entries.map((data) => ({ event: "entry", data })));
        },
      );
    } catch (error) {
      if (!this.running?.signal.aborted) this.set({ error: messageOf(error) });
    } finally {
      this.reloading.delete(id);
    }
  }

  private async load(
    loading: NonNullable<ChatState["loading"]>,
    request: (signal: AbortSignal) => Promise<Entry[]>,
    join: (state: ChatState, entries: Entry[]) => ChatState,
  ): Promise<boolean> {
    this.page?.abort();
    const page = new AbortController();
    this.page = page;
    this.set({ loading, error: null });
    let isDone = false;
    try {
      this.pageLoad = this.withMissed(
        () => request(page.signal),
        (entries) => {
          page.signal.throwIfAborted();
          this.set(join(this.state, entries));
        },
      );
      await this.pageLoad;
      isDone = true;
    } catch (error) {
      if (!page.signal.aborted) this.set({ error: messageOf(error) });
    }
    if (this.page === page) {
      this.page = null;
      this.set({ loading: null });
    }
    return isDone;
  }

  private async withMissed(request: () => Promise<Entry[]>, take: (entries: Entry[]) => void): Promise<void> {
    const missed: LiveEvent[] = [];
    this.since.add(missed);
    try {
      const entries = await request();
      this.since.delete(missed);
      take(entries);
      this.receive(missed);
    } finally {
      this.since.delete(missed);
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
