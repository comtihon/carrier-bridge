import { isUnanswered, textOf, withText } from "../client";
import type {
  Answer,
  Entry,
  LiveEvent,
  MessageMode,
  Person,
  Plan,
  SessionState,
  SessionView,
  Visibility,
} from "../client";
import { makeEntry, makeSession, summarize, type Content } from "./build";
import { byToken, canSee, seenBy, type FakePerson } from "./people";

/** A session as it was, and what happened then. */
export interface Recording {
  plan: Plan;
  entries: Entry[];
  steps: { wait: number; event: LiveEvent }[];
  /** What is special about the session. */
  session?: Partial<SessionView>;
}

export interface Post {
  path: string;
  body: { op_id: string } & Record<string, unknown>;
}

const NEWEST = 50;
const MAX_PAGE = 100;
const PING = new TextEncoder().encode(": ping\n\n");

/**
 * The server side of the protocol for one session, behind a `fetch`. The client
 * under test is the real one, down to the bytes of the event stream.
 */
export class FakeServer {
  session: SessionView;
  plan: Plan;
  entries: Entry[];
  /** Who can sign in. Nobody: an older carrier, whose one user may do everything. */
  people: readonly FakePerson[] = [];
  /** Every request, for assertions. */
  readonly requests: string[] = [];
  /** Every POST that arrived, repeated ones too. */
  readonly posts: Post[] = [];
  /** Whole texts of entries with a blob, by entry id. */
  readonly wholeTexts = new Map<string, string>();
  /** The next requests fail: a status, or `offline` when no answer comes. `after`: it was done, but the answer is lost. */
  readonly failures: (number | "offline" | "after")[] = [];
  /** Called once for each new `op_id`. */
  onMessage: ((text: string, mode: MessageMode, by?: FakePerson) => void) | null = null;

  /** The connections stay, but nothing comes any more. */
  isDead = false;

  /** Called when a GET was answered, before the answer arrives. */
  beforeAnswer: (() => void) | null = null;

  private isSkipping = false;
  private epoch = 1;
  private log: LiveEvent[] = [];
  private readonly done = new Set<string>();
  /** With who listens. */
  private readonly streams = new Map<ReadableStreamDefaultController<Uint8Array>, FakePerson | undefined>();

  constructor({ plan, entries, session }: Omit<Recording, "steps">, more: Partial<SessionView> = {}) {
    this.plan = plan;
    this.entries = [...entries];
    this.session = makeSession(plan, { ...session, ...more });
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, "http://fake");
    const path = url.pathname.replace(/^.*?\/sessions\/[^/]+/, "");
    const signal = init?.signal ?? null;
    signal?.throwIfAborted();
    this.requests.push(path + url.search);
    const failure = this.failures.shift();
    if (typeof failure === "number") return Response.json({ detail: `failed with ${failure}` }, { status: failure });
    if (failure === "offline") throw new TypeError("Failed to fetch");
    await Promise.resolve();
    signal?.throwIfAborted();
    const by = byToken(this.people, init?.headers);
    if (this.people.length > 0 && !(by && canSee(by, this.session))) return refuse(404, "chat session not found");
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Post["body"]) : null;
    const response =
      init?.method === "POST" && body
        ? this.post(path, body, by)
        : init?.method === "PATCH" && body
          ? this.patch(body, by)
          : this.get(path, url.searchParams, signal, by);
    this.beforeAnswer?.();
    if (failure === "after") throw new TypeError("Failed to fetch");
    return response;
  };

  /** Make a change and tell everybody who listens. */
  publish(event: LiveEvent): void {
    this.remember(event);
    if (!this.isSkipping) this.replay(event);
    for (const [stream, person] of this.streams) {
      if (!person || canSee(person, this.session)) continue;
      stream.close();
      this.streams.delete(stream);
    }
  }

  /** Send an event without changing anything here, as when it comes twice. */
  replay(event: LiveEvent): void {
    this.log.push(event);
    if (this.isDead) return;
    for (const [stream, person] of this.streams) {
      if (!person || canSee(person, this.session)) stream.enqueue(this.message(this.log.length, event, person));
    }
  }

  /** End every event stream without an error, as a proxy does with idle ones. */
  hangUp(): void {
    for (const stream of this.streams.keys()) stream.close();
    this.streams.clear();
  }

  /** What `change` publishes is stored, but no client hears of it. */
  skip(change: () => void): void {
    this.isSkipping = true;
    change();
    this.isSkipping = false;
  }

  add(content: Content): Entry {
    const entry = makeEntry(this.entries.length + 1, content, summarize(this.plan).current?.id ?? null);
    this.publish({ event: "entry", data: entry });
    return entry;
  }

  append(id: string, text: string): void {
    const entry = this.entry(id);
    this.publish({ event: "append", data: { entry: id, rev: entry.rev + 1, offset: textOf(entry)?.length ?? 0, text } });
  }

  /** Change an entry; the event carries all of it. */
  change(id: string, change: (entry: Entry) => Entry): void {
    const entry = this.entry(id);
    this.publish({ event: "entry", data: { ...change(entry), rev: entry.rev + 1 } });
  }

  setState(state: SessionState): void {
    this.update({ state });
  }

  update(change: Partial<SessionView>): void {
    this.publish({ event: "session", data: { ...this.session, ...change, rev: this.session.rev + 1 } });
  }

  updatePlan(change: (plan: Plan) => Partial<Plan>): void {
    const plan = { ...this.plan, ...change(this.plan), rev: this.plan.rev + 1 };
    this.publish({ event: "plan", data: plan });
    const { goal } = plan;
    const session = { ...this.session, goal, plan_summary: summarize(plan), rev: this.session.rev + 1 };
    this.publish({ event: "session", data: session });
  }

  /** The connections break; the log stays. */
  disconnect(): void {
    for (const stream of this.streams.keys()) stream.error(new TypeError("network error"));
    this.streams.clear();
  }

  /** Another process takes over: its log starts anew. */
  restart(): void {
    this.disconnect();
    this.epoch++;
    this.log = [];
  }

  async play(steps: Recording["steps"], signal?: AbortSignal): Promise<void> {
    for (const { wait, event } of steps) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (signal?.aborted) return;
      this.publish(event);
    }
  }

  private entry(id: string): Entry {
    const entry = this.entries.find((known) => known.id === id);
    if (!entry) throw new Error(`no entry ${id}`);
    return entry;
  }

  private remember(event: LiveEvent): void {
    switch (event.event) {
      case "entry":
        this.entries[event.data.pos - 1] = event.data;
        break;
      case "append": {
        const entry = this.entry(event.data.entry);
        const text = (textOf(entry) ?? "") + event.data.text;
        this.entries[entry.pos - 1] = { ...withText(entry, text), rev: event.data.rev };
        break;
      }
      case "session":
        this.session = event.data;
        break;
      case "plan":
        this.plan = event.data;
        break;
      case "draft": {
        const { workflow_id } = event.data;
        const drafts = [...(this.session.drafts ?? []).filter((id) => id !== workflow_id), workflow_id];
        this.session = { ...this.session, drafts, rev: this.session.rev + 1 };
        break;
      }
      case "reset":
        break;
    }
  }

  private get(path: string, query: URLSearchParams, signal: AbortSignal | null, by?: FakePerson): Response {
    if (path === "") {
      const { plan } = this;
      return Response.json({ session: seenBy(this.session, by), plan, entries: this.entries.slice(-NEWEST), cursor: this.cursor() });
    }
    if (path === "/events") return this.stream(query.get("cursor") ?? "", signal, by);
    if (path === "/entries") {
      const limit = Math.min(Number(query.get("limit") ?? MAX_PAGE), MAX_PAGE);
      const before = query.get("before");
      if (before === null) {
        const after = Number(query.get("after"));
        return Response.json(this.entries.slice(after, after + limit));
      }
      const end = Number(before) - 1;
      return Response.json(this.entries.slice(Math.max(0, end - limit), Math.max(0, end)));
    }
    const id = /^\/entries\/([^/]+)\/output$/.exec(path)?.[1];
    if (id !== undefined) return new Response(this.wholeTexts.get(id) ?? textOf(this.entry(id)));
    return Response.json({ detail: "not found" }, { status: 404 });
  }

  private post(path: string, body: Post["body"], by?: FakePerson): Response {
    this.posts.push({ path, body });
    if (this.done.has(body.op_id)) return Response.json({});
    const isNote = path === "/messages" && body.note === true;
    if (this.session.state === "closed") return refuse(409, "this chat is closed");
    if (isNote ? by?.isReader : by?.act_reason !== undefined) return refuse(403, by?.act_reason ?? "you can only read this chat");
    const author = by && { id: by.id, name: by.name };
    if (path === "/answers") {
      const entry = this.entry(String(body.entry));
      const first = (entry.kind === "permission" || entry.kind === "question") && !isUnanswered(entry) && entry.answered_by;
      if (first && typeof first === "object") return refuse(409, `${first.name} has already answered`);
    }
    this.done.add(body.op_id);
    if (isNote) {
      this.add({ kind: "user", text: String(body.text), attachments: [], delivery: "note", ...(author && { author }) });
    } else if (path === "/messages") {
      const { text, mode } = body as unknown as { text: string; mode: MessageMode };
      if (this.session.title === "") this.update({ title: text.slice(0, 80) });
      const isBusy = this.session.state === "working" || this.session.state === "needs_you";
      const delivery = isBusy && mode === "queue" ? "queued" : "sent";
      this.add({ kind: "user", text, attachments: [], delivery, ...(author && { author }) });
      this.onMessage?.(text, mode, by);
    } else if (path === "/answers") {
      this.answer(body as unknown as { entry: string } & Answer, author);
    } else if (path === "/interrupt") {
      this.add({ kind: "notice", level: "info", text: "Interrupted" });
      this.setState("idle");
    }
    return Response.json({});
  }

  private patch({ title, visibility, team_id }: Record<string, unknown>, by: FakePerson | undefined): Response {
    if (by && this.session.owner?.id !== by.id) return refuse(403, "only the owner can do this");
    this.update({
      ...(typeof title === "string" && { title }),
      ...(typeof visibility === "string" && {
        visibility: visibility as Visibility,
        team_id: typeof team_id === "string" ? team_id : null,
      }),
    });
    return Response.json(seenBy(this.session, by));
  }

  private answer(given: { entry: string } & Answer, author: Person | undefined): void {
    this.change(given.entry, (entry) => {
      if (entry.kind === "permission" && "answer" in given)
        return { ...entry, answer: given.answer, answered_by: author ?? "you" };
      if (entry.kind === "question" && "answers" in given) 
        return { ...entry, answers: given.answers, ...(author && { answered_by: author }) };
      return entry;
    });
    if (this.entries.some(isUnanswered)) return;
    this.updatePlan(({ items }) => ({
      items: items.map((item) =>
        item.status === "needs_human" ? { ...item, status: "in_progress", question: null } : item,
      ),
    }));
    this.setState("working");
  }

  private stream(cursor: string, signal: AbortSignal | null, by: FakePerson | undefined): Response {
    const [epoch, seq] = cursor.split(".").map(Number);
    let controller: ReadableStreamDefaultController<Uint8Array>;
    const ping = setInterval(() => {
      if (!this.streams.has(controller)) clearInterval(ping);
      else if (!this.isDead) controller.enqueue(PING);
    }, 15_000);
    const body = new ReadableStream<Uint8Array>({
      start: (created) => {
        controller = created;
        if (epoch !== this.epoch || seq === undefined || seq > this.log.length) {
          created.enqueue(this.message(this.log.length, { event: "reset" }));
        } else {
          this.log.slice(seq).forEach((event, n) => {
            created.enqueue(this.message(seq + n + 1, event, by));
          });
        }
        this.streams.set(created, by);
      },
      cancel: () => {
        this.streams.delete(controller);
      },
    });
    signal?.addEventListener("abort", () => {
      if (this.streams.delete(controller)) controller.error(signal.reason);
    });
    return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  }

  private cursor(seq = this.log.length): string {
    return `${this.epoch}.${seq}`;
  }

  private message(seq: number, sent: LiveEvent, to?: FakePerson): Uint8Array<ArrayBuffer> {
    const event = sent.event === "session" ? { ...sent, data: seenBy(sent.data, to) } : sent;
    return new TextEncoder().encode(`id: ${this.cursor(seq)}\ndata: ${JSON.stringify(event)}\n\n`);
  }
}

const refuse = (status: number, detail: string): Response => Response.json({ detail }, { status });
