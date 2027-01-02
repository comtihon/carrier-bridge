import type { Capabilities, SessionView, Visibility } from "../client";
import { ASSISTANT, makePlan } from "./build";
import { byToken, canSee, seenBy, type FakePerson } from "./people";
import { FakeServer, type Recording } from "./server";

export interface Requested {
  method: string;
  /** From `/chat2` on, without the query. */
  path: string;
  body?: Record<string, unknown>;
  token: string | null;
}

/** All chats of a user behind a `fetch`: capabilities, the list, and a `FakeServer` for each session. */
export class FakeChats {
  /** In the order of the list. */
  readonly chats = new Map<string, FakeServer>();
  /** Every request, for assertions. */
  readonly requests: Requested[] = [];
  /** Without `assistant` the chat is off for this user. */
  capabilities: Capabilities = {
    user_id: "me",
    features: ["assistant", "permissions", "interrupt", "queue"],
    visibility: ["private"],
  };
  /** Who can sign in, with shared chats then. Nobody: an older carrier with one user. */
  people: readonly FakePerson[] = [];
  /** What the next questions for the capabilities get instead: a status. */
  capabilitiesFail: number | null = null;
  /** Answers to the next attempts to begin a session: a status, `lost` when it was begun but the answer does not arrive, `cut` when that breaks off. */
  readonly beginFailures: (number | "lost" | "cut")[] = [];
  /** Called for each session that begins, before its first message. */
  onBegin: ((chat: FakeServer) => void) | null = null;

  /** Sessions that were begun, by `op_id`. */
  private readonly begun = new Map<string, FakeServer>();

  add(id: string, { plan, ...rest }: Omit<Recording, "steps">, session: Partial<SessionView> = {}): FakeServer {
    const chat = new FakeServer({ ...rest, plan: { ...plan, id } }, session);
    chat.people = this.people;
    this.chats.set(id, chat);
    return chat;
  }

  /** The requests to one route. */
  sent(method: string, path: string): Requested[] {
    return this.requests.filter((request) => request.method === method && request.path === path);
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, "http://fake");
    const path = url.pathname.slice(url.pathname.indexOf("/chat2"));
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    const token = new Headers(init?.headers).get("Authorization");
    this.requests.push({ method, path, ...(body && { body }), token });
    const by = byToken(this.people, init?.headers);
    if (path === "/chat2/capabilities") {
      return this.capabilitiesFail === null ? Response.json(this.capabilitiesOf(by)) : failed(this.capabilitiesFail);
    }
    if (path === "/chat2/sessions") {
      if (method === "POST") return this.begin(body ?? {}, by);
      const sessions = [...this.chats.values()].map((chat) => chat.session);
      return Response.json(by ? sessions.filter((session) => canSee(by, session)).map((session) => seenBy(session, by)) : sessions);
    }
    const [, , , id = "", rest] = path.split("/");
    const chat = this.chats.get(id);
    if (!chat) return Response.json({ detail: `chat session '${id}' not found` }, { status: 404 });
    if (rest !== undefined || method !== "DELETE") return chat.fetch(input, init);
    chat.setState("closed");
    return new Response(null, { status: 204 });
  };

  private capabilitiesOf(by: FakePerson | undefined): Capabilities {
    if (!by) return this.capabilities;
    const { id, teams = [] } = by;
    const features = [...this.capabilities.features, "notes", "authors"];
    return { features, user_id: id, teams, visibility: teams.length > 0 ? ["private", "team", "public"] : ["private", "public"] };
  }

  private begin({ op_id, title = "", visibility = "private", team_id }: Record<string, unknown>, by?: FakePerson): Response {
    const failure = this.beginFailures.shift();
    if (typeof failure === "number") return failed(failure);
    const key = String(op_id);
    let chat = this.begun.get(key);
    if (!chat) {
      const session = { ...ASSISTANT, title: String(title), visibility: visibility as Visibility, ...ownedBy(by, team_id) };
      chat = this.add(`new-${this.begun.size + 1}`, { plan: makePlan("", []), entries: [] }, session);
      this.begun.set(key, chat);
      this.onBegin?.(chat);
    }
    if (failure === "lost") throw new TypeError("Failed to fetch");
    if (failure === "cut") return new Response(brokenOff(), { status: 201 });
    const { session, plan, entries } = chat;
    return Response.json({ session: seenBy(session, by), plan, entries, cursor: "1.0" }, { status: 201 });
  }
}

const ownedBy = (by: FakePerson | undefined, team_id: unknown): Partial<SessionView> => ({
  ...(by && { owner: { id: by.id, name: by.name } }),
  ...(typeof team_id === "string" && { team_id }),
});

function brokenOff(): ReadableStream {
  return new ReadableStream({
    start: (body) => {
      body.error(new TypeError("network error"));
    },
  });
}

function failed(status: number): Response {
  return Response.json({ detail: `refused with ${status}` }, { status });
}
