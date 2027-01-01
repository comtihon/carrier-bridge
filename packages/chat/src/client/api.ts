import { readSse } from "./sse";
import type { Answer, Entry, LiveEvent, MessageMode, Snapshot } from "./types";

export type GetToken = () => string | null | Promise<string | null>;

export interface Host {
  /** Address of the chat routes, prefix included: `https://carrier.example/api/v1/chat2`. */
  baseUrl: string;
  /** Asked before every request, so that the host can renew the token. */
  getToken: GetToken;
  /** Instead of the browser's, for the fake server. */
  fetch?: typeof fetch;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface LiveBatch {
  events: LiveEvent[];
  cursor: string | null;
}

const RETRY_AFTER = [1_000, 3_000];

/** The routes of one session. */
export class SessionApi {
  /** `op_id` of requests without an answer yet, by what they ask for. */
  private readonly unsettled = new Map<string, string>();

  constructor(
    private host: Host,
    private readonly session: string,
  ) {}

  setHost(host: Host): void {
    this.host = host;
  }

  snapshot(signal: AbortSignal): Promise<Snapshot> {
    return this.json<Snapshot>("", signal);
  }

  /** Oldest first, at most 100. */
  entries(side: "before" | "after", pos: number, limit: number, signal?: AbortSignal): Promise<Entry[]> {
    return this.json<Entry[]>(`/entries?${side}=${pos}&limit=${limit}`, signal);
  }

  async wholeText(entry: string, signal?: AbortSignal): Promise<string> {
    return (await this.request(`/entries/${encodeURIComponent(entry)}/output`, signal ? { signal } : {})).text();
  }

  /** Starts with an empty batch once the server has accepted the cursor. */
  async *events(cursor: string, signal: AbortSignal): AsyncGenerator<LiveBatch> {
    const headers = { Accept: "text/event-stream" };
    const response = await this.request(`/events?cursor=${encodeURIComponent(cursor)}`, { headers, signal });
    if (!response.body) throw new Error("The server sent no live changes");
    yield { events: [], cursor: null };
    for await (const messages of readSse(response.body)) {
      const events = messages.map((message) => JSON.parse(message.data) as LiveEvent);
      yield { events, cursor: messages.at(-1)?.id ?? null };
    }
  }

  sendMessage(text: string, mode: MessageMode): Promise<void> {
    return this.post("/messages", { text, attachments: [], mode });
  }

  answer(entry: string, answer: Answer): Promise<void> {
    return this.post("/answers", { entry, ...answer });
  }

  interrupt(): Promise<void> {
    return this.post("/interrupt", {});
  }

  /**
   * Repeats a request that got no answer. The `op_id` stays the same until the
   * server has settled it, also when the user tries again later: a request that
   * did arrive must not be done twice.
   */
  private async post(path: string, body: object): Promise<void> {
    const key = path + JSON.stringify(body);
    const op_id = this.unsettled.get(key) ?? newOpId();
    this.unsettled.set(key, op_id);
    const init = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op_id, ...body }),
    };
    for (let attempt = 0; ; attempt++) {
      try {
        await this.request(path, init);
        break;
      } catch (error) {
        const refused = error instanceof ApiError && error.status < 500 && error.status !== 429;
        // Not for 401: once the user has signed in again it is the same request.
        if (refused && error.status !== 401) this.unsettled.delete(key);
        const wait = RETRY_AFTER[attempt];
        if (refused || wait === undefined) throw error;
        await sleep(wait);
      }
    }
    this.unsettled.delete(key);
  }

  private async json<T>(path: string, signal?: AbortSignal): Promise<T> {
    return (await (await this.request(path, signal ? { signal } : {})).json()) as T;
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    const { baseUrl, getToken, fetch: send = fetch } = this.host;
    const url = `${baseUrl.replace(/\/$/, "")}/sessions/${encodeURIComponent(this.session)}${path}`;
    const sendWith = (token: string | null) => {
      const headers = new Headers(init.headers);
      if (token !== null) headers.set("Authorization", `Bearer ${token}`);
      return send(url, { ...init, headers });
    };
    const { signal } = init;
    const token = await unlessAborted(getToken(), signal);
    let response = await sendWith(token);
    if (response.status === 401) {
      // It may have expired on the way. The same one again would be of no use.
      const renewed = await unlessAborted(getToken(), signal);
      if (renewed !== token) response = await sendWith(renewed);
    }
    if (!response.ok) throw new ApiError(response.status, await errorText(response));
    return response;
  }
}

/** The host's `getToken` knows no signal, and may wait for its user. */
async function unlessAborted<T>(work: T | Promise<T>, signal: AbortSignal | null | undefined): Promise<T> {
  if (!signal) return work;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => {
      reject(signal.reason as Error);
    };
    signal.addEventListener("abort", stop, { once: true });
    void Promise.resolve(work)
      .then(resolve, reject)
      .finally(() => {
        signal.removeEventListener("abort", stop);
      });
  });
}

async function errorText(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  try {
    const { detail } = JSON.parse(text) as { detail?: unknown };
    if (typeof detail === "string") return detail;
  } catch {
    // Not from carrier but from something in between.
  }
  return `The server answered ${response.status}`;
}

/** An id for one operation, however often it is sent. Not `randomUUID`: that exists only on https pages, and carrier may be on a LAN without it. */
export function newOpId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Ends early, without an error, when `signal` is aborted. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
  });
}
