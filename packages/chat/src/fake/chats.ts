import type { Capabilities, SessionView, Visibility } from "../client";
import { ASSISTANT, makePlan } from "./build";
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
  /** What the next questions for the capabilities get instead: a status. */
  capabilitiesFail: number | null = null;
  /** Answers to the next attempts to begin a session: a status, `lost` when it was begun but the answer does not arrive, `cut` when that breaks off. */
  readonly beginFailures: (number | "lost" | "cut")[] = [];
  /** Called for each session that begins, before its first message. */
  onBegin: ((chat: FakeServer) => void) | null = null;

  /** Sessions that were begun, by `op_id`. */
  private readonly begun = new Map<string, FakeServer>();

  add(id: string, { plan, entries }: Pick<Recording, "plan" | "entries">, session: Partial<SessionView> = {}): FakeServer {
    const chat = new FakeServer({ plan: { ...plan, id }, entries }, session);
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
    if (path === "/chat2/capabilities") {
      return this.capabilitiesFail === null ? Response.json(this.capabilities) : failed(this.capabilitiesFail);
    }
    if (path === "/chat2/sessions") {
      return method === "POST" ? this.begin(body ?? {}) : Response.json([...this.chats.values()].map((chat) => chat.session));
    }
    const [, , , id = "", rest] = path.split("/");
    const chat = this.chats.get(id);
    if (!chat) return Response.json({ detail: `chat session '${id}' not found` }, { status: 404 });
    if (rest !== undefined || method === "GET") return chat.fetch(input, init);
    if (method === "PATCH") {
      chat.update({ title: String(body?.title) });
      return Response.json(chat.session);
    }
    chat.setState("closed");
    return new Response(null, { status: 204 });
  };

  private begin({ op_id, title = "", visibility = "private" }: Record<string, unknown>): Response {
    const failure = this.beginFailures.shift();
    if (typeof failure === "number") return failed(failure);
    const key = String(op_id);
    let chat = this.begun.get(key);
    if (!chat) {
      const session = { ...ASSISTANT, title: String(title), visibility: visibility as Visibility };
      chat = this.add(`new-${this.begun.size + 1}`, { plan: makePlan("", []), entries: [] }, session);
      this.begun.set(key, chat);
      this.onBegin?.(chat);
    }
    if (failure === "lost") throw new TypeError("Failed to fetch");
    if (failure === "cut") return new Response(brokenOff(), { status: 201 });
    const { session, plan, entries } = chat;
    return Response.json({ session, plan, entries, cursor: "1.0" }, { status: 201 });
  }
}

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
