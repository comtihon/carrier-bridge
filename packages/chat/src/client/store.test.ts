import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { demoSession, FakeServer, longSession, type Content } from "../fake";
import { ChatStore, newCount, textOf, WINDOW, type Host } from ".";
import { SILENCE } from "./sse";
import type { LiveEvent } from "./types";

const note = (text: string): Content => ({ kind: "notice", level: "info", text });
const writing: Content = { kind: "agent", text: "", is_open: true };

let store: ChatStore;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 50 });
});
afterEach(() => {
  store.stop();
  vi.useRealTimers();
});

async function open(server: FakeServer, host: Partial<Host> = {}): Promise<void> {
  const fake = { baseUrl: "http://fake/chat", getToken: () => "secret", fetch: server.fetch };
  store = new ChatStore({ ...fake, ...host }, "demo");
  store.start();
  await vi.waitFor(() => {
    expect(store.getState().connection).toBe("live");
  });
}

const positions = () => store.getState().entries.map((entry) => entry.pos);
const range = () => [positions()[0], positions().at(-1)];
const lastText = () => {
  const entry = store.getState().entries.at(-1);
  return entry && textOf(entry);
};

function expectWindow(): void {
  const all = positions();
  expect(all.length).toBeLessThanOrEqual(WINDOW);
  expect(all.every((pos, n) => n === 0 || pos === (all[n - 1] ?? 0) + 1)).toBe(true);
}

test("scrolling 10,000 entries to the beginning and back keeps at most the window in memory", async () => {
  await open(new FakeServer(longSession(10_000)));
  expect(range()).toEqual([9_951, 10_000]);
  store.leaveEnd();
  while (positions()[0] !== 1) {
    await store.loadOlder();
    expectWindow();
  }
  expect(range()).toEqual([1, WINDOW]);
  while (positions().at(-1) !== 10_000) {
    await store.loadNewer();
    expectWindow();
  }
  expect(range()).toEqual([10_000 - WINDOW + 1, 10_000]);
});

test("new entries are shown at the end, and only counted while older ones are read", async () => {
  const server = new FakeServer(longSession(300));
  await open(server);
  server.add(note("a"));
  await vi.waitFor(() => {
    expect(range()).toEqual([251, 301]);
  });
  store.leaveEnd();
  server.add(note("b"));
  server.add(note("c"));
  await vi.waitFor(() => {
    expect(newCount(store.getState())).toBe(2);
  });
  expect(range()).toEqual([251, 301]);
  await store.jumpToEnd();
  expect(range()[1]).toBe(303);
  expect(newCount(store.getState())).toBe(0);
  expect(store.getState().following).toBe(true);
});

test("following a long session drops the oldest entries", async () => {
  const server = new FakeServer(longSession(10));
  await open(server);
  for (let n = 0; n < 250; n++) server.add(note(`n${n}`));
  await vi.waitFor(() => {
    expect(range()).toEqual([61, 260]);
  });
});

test("text is added at its offset, and a repeated or older event changes nothing", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  const { id } = server.add(writing);
  server.append(id, "Grüße 👋 ");
  server.append(id, "you");
  await vi.waitFor(() => {
    expect(lastText()).toBe("Grüße 👋 you");
  });
  server.change(id, (entry) => ({ ...entry, is_open: false }) as typeof entry);
  await vi.waitFor(() => {
    expect(store.getState().entries.at(-1)).toMatchObject({ is_open: false });
  });
  const before = store.getState();
  const known = before.entries.at(-1);
  if (!known) throw new Error("no entry");
  // Straight to the clients: the server's own state stays as it is.
  server.replay({ event: "append", data: { entry: id, rev: 2, offset: 0, text: "Grüße" } });
  // It would fit by its length.
  server.replay({ event: "append", data: { entry: id, rev: 2, offset: textOf(known)?.length ?? 0, text: "late" } });
  server.replay({ event: "entry", data: known });
  server.replay({ event: "entry", data: { ...known, rev: 1, kind: "agent", text: "old", is_open: true } });
  server.replay({ event: "session", data: { ...server.session, rev: 0, title: "old" } });
  server.replay({ event: "plan", data: { ...server.plan, rev: 0, goal: "old" } });
  server.add(note("last"));
  await vi.waitFor(() => {
    expect(lastText()).toBe("last");
  });
  expect(store.getState().entries.at(-2)).toBe(known);
  expect(store.getState().session).toBe(before.session);
  expect(store.getState().plan).toBe(before.plan);
});

test("an entry with a gap in its text is loaded again", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  const { id } = server.add(writing);
  server.append(id, "one ");
  await vi.waitFor(() => {
    expect(lastText()).toBe("one ");
  });
  server.skip(() => {
    server.append(id, "two ");
  });
  server.append(id, "three");
  await vi.waitFor(() => {
    expect(lastText()).toBe("one two three");
  });
  expect(server.requests).toContain("/entries?after=3&limit=1");
});

test("entries missed in between are loaded", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  server.skip(() => {
    server.add(note("missed"));
  });
  server.add(note("seen"));
  await vi.waitFor(() => {
    expect(positions()).toEqual([1, 2, 3, 4, 5]);
  });
});

test("a change that comes while its page is loading is not lost", async () => {
  const server = new FakeServer(longSession(300));
  await open(server);
  store.leaveEnd();
  server.beforeAnswer = () => {
    server.beforeAnswer = null;
    server.change("e240", (entry) => ({ ...entry, plan_item: "changed" }));
  };
  await store.loadOlder();
  await vi.waitFor(() => {
    expect(store.getState().entries.find((entry) => entry.pos === 240)?.plan_item).toBe("changed");
  });
});

test("after a broken connection it goes on from the cursor", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  server.add(note("before"));
  await vi.waitFor(() => {
    expect(positions()).toHaveLength(4);
  });
  server.failures.push("offline");
  server.disconnect();
  server.add(note("meanwhile"));
  await vi.waitFor(() => {
    expect(lastText()).toBe("meanwhile");
  });
  expect(store.getState().connection).toBe("live");
  expect(server.requests.filter((path) => path === "")).toHaveLength(1);
  expect(server.requests.at(-1)).toBe("/events?cursor=1.1");
});

test("a connection that only looks alive is replaced", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  const streams = () => server.requests.filter((path) => path.startsWith("/events")).length;
  await vi.advanceTimersByTimeAsync(120_000);
  expect(streams()).toBe(1);
  server.isDead = true;
  server.add(note("unheard"));
  await vi.advanceTimersByTimeAsync(SILENCE + 1_000);
  await vi.waitFor(() => {
    expect(lastText()).toBe("unheard");
  });
  expect(streams()).toBe(2);
});

test("a proxy that ends quiet connections again and again causes no longer waits", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  const streams = () => server.requests.filter((path) => path.startsWith("/events")).length;
  for (let n = 2; n < 9; n++) {
    await vi.advanceTimersByTimeAsync(30_000);
    server.hangUp();
    await vi.advanceTimersByTimeAsync(200);
    expect(streams()).toBe(n);
  }
});

test("a page whose token never comes does not block the chat for ever", async () => {
  let isStuck = false;
  const getToken = () => (isStuck ? new Promise<null>(() => undefined) : null);
  await open(new FakeServer(longSession(300)), { getToken });
  isStuck = true;
  const loading = store.loadOlder();
  store.stop();
  await loading;
  expect(store.getState().loading).toBeNull();
});

test("a reset loads the session again and keeps the reading place", async () => {
  const server = new FakeServer(longSession(400));
  await open(server);
  store.leaveEnd();
  await store.loadOlder();
  await store.loadOlder();
  expect(range()).toEqual([251, 400]);
  server.skip(() => {
    server.change("e300", (entry) => ({ ...entry, plan_item: "changed" }));
    server.add(note("new"));
  });
  server.restart();
  await vi.waitFor(() => {
    expect(newCount(store.getState())).toBe(1);
    expect(store.getState().entries.find((entry) => entry.pos === 300)?.plan_item).toBe("changed");
  });
  expect(range()).toEqual([251, 400]);
});

/** Reads 251 to 400 while entry 300 changes unheard and the server restarts. */
async function restartWhileReading(server: FakeServer): Promise<void> {
  await open(server);
  store.leaveEnd();
  await store.loadOlder();
  await store.loadOlder();
  server.skip(() => {
    server.change("e300", (entry) => ({ ...entry, plan_item: "changed" }));
  });
  server.restart();
}
const planItemOf300 = () => store.getState().entries.find((entry) => entry.pos === 300)?.plan_item;

test("after a reset it tries again until the reading place is loaded", async () => {
  const server = new FakeServer(longSession(400));
  server.beforeAnswer = () => {
    if (server.requests.at(-1) !== "" || server.requests.length === 1) return;
    server.beforeAnswer = null;
    server.failures.push(503);
  };
  await restartWhileReading(server);
  await vi.waitFor(() => {
    expect(store.getState()).toMatchObject({ connection: "offline", error: "failed with 503" });
  });
  expect(range()).toEqual([251, 400]);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(store.getState()).toMatchObject({ connection: "live", error: null });
  expect(planItemOf300()).toBe("changed");
  expect(range()).toEqual([251, 400]);
});

test("a jump while the reading place is loaded again does not stop that", async () => {
  const server = new FakeServer(longSession(400));
  const jumps: Promise<boolean>[] = [];
  server.beforeAnswer = () => {
    if (server.requests.at(-1) !== "/entries?after=250&limit=100") return;
    server.beforeAnswer = null;
    server.failures.push(503);
    jumps.push(store.jumpTo(10));
  };
  await restartWhileReading(server);
  await vi.waitFor(() => {
    expect(planItemOf300()).toBe("changed");
  });
  expect(await Promise.all(jumps)).toEqual([false]);
  expect(store.getState().connection).toBe("live");
});

test("a page asked for before a reset is loaded again as well", async () => {
  const server = new FakeServer(longSession(400));
  const held: (() => void)[] = [];
  const slow: typeof fetch = async (input, init) => {
    const response = await server.fetch(input, init);
    if (server.requests.at(-1) === "/entries?before=351&limit=50")
      await new Promise<void>((resolve) => held.push(resolve));
    return response;
  };
  await open(server, { fetch: slow });
  store.leaveEnd();
  const older = store.loadOlder();
  await vi.waitFor(() => {
    expect(held).toHaveLength(1);
  });
  server.skip(() => {
    server.change("e320", (entry) => ({ ...entry, plan_item: "changed" }));
  });
  server.restart();
  await vi.waitFor(() => {
    expect(server.requests.filter((path) => path === "")).toHaveLength(2);
  });
  await vi.advanceTimersByTimeAsync(100);
  held[0]?.();
  await older;
  await vi.waitFor(() => {
    expect(store.getState().entries.find((entry) => entry.pos === 320)?.plan_item).toBe("changed");
  });
  expect(range()).toEqual([301, 400]);
});

/** What the host hears of drafts, in order. */
function heardBy(chat: ChatStore): string[] {
  const heard: string[] = [];
  chat.onDraft(({ revision }) => heard.push(`draft ${revision}`));
  chat.onSettled(() => heard.push("settled"));
  return heard;
}
const draft = (revision: number): LiveEvent => ({
  event: "draft",
  data: { workflow_id: "w", is_new: true, revision, message: "", changes: [], definition: {} },
});

/** Opens the chat; its first connection brings `events` at once, in one batch. */
async function openWithBatch(server: FakeServer, events: LiveEvent[]): Promise<string[]> {
  const text = events.map((event, n) => `id: 1.${n}\ndata: ${JSON.stringify(event)}\n\n`).join("");
  let isFirst = true;
  const batched: typeof fetch = async (input, init) => {
    if (!isFirst || !(input as string).includes("/events")) return server.fetch(input, init);
    isFirst = false;
    return new Response(text);
  };
  store = new ChatStore({ baseUrl: "http://fake/chat", getToken: () => null, fetch: batched }, "demo");
  const heard = heardBy(store);
  store.start();
  await vi.waitFor(() => {
    expect(server.requests.some((path) => path.startsWith("/events"))).toBe(true);
  });
  return heard;
}

test("a draft that comes together with a reset is told", async () => {
  const heard = await openWithBatch(new FakeServer(longSession(3)), [draft(1), { event: "reset" }]);
  expect(heard).toEqual(["draft 1", "settled"]);
});

test("the end of a turn is told between its edits and those of the next, also in one batch", async () => {
  const server = new FakeServer(longSession(3), { state: "working", rev: 5 });
  const session = (state: "idle" | "working", rev: number): LiveEvent => ({
    event: "session",
    data: { ...server.session, state, rev },
  });
  const batch = [draft(1), session("idle", 6), session("working", 7), draft(2), session("idle", 6)];
  expect(await openWithBatch(server, batch)).toEqual(["draft 1", "settled", "draft 2"]);
});

test("says that drafts may have been missed when the session had to be loaded again", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  const heard = heardBy(store);
  server.disconnect();
  await vi.waitFor(() => {
    expect(server.requests.filter((path) => path.startsWith("/events"))).toHaveLength(2);
  });
  // Nothing is missed with a cursor.
  expect(heard).toEqual([]);
  server.skip(() => {
    server.publish(draft(1));
  });
  server.restart();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(heard).toEqual(["settled"]);
  expect(store.getState().session?.drafts).toEqual(["w"]);
});

test("an event of a newer server is ignored", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  server.replay({ event: "typing", data: {} } as unknown as LiveEvent);
  server.add(note("next"));
  await vi.waitFor(() => {
    expect(lastText()).toBe("next");
  });
  expect(store.getState().connection).toBe("live");
  expect(server.requests.filter((path) => path.startsWith("/events"))).toHaveLength(1);
});

test("a request with an expired token is repeated once with a new one", async () => {
  const server = new FakeServer(longSession(3));
  let token = "old";
  const sent: (string | null)[] = [];
  const recorded: typeof fetch = (input, init) => {
    sent.push(new Headers(init?.headers).get("Authorization"));
    return server.fetch(input, init);
  };
  await open(server, { getToken: () => token, fetch: recorded });
  sent.length = 0;
  server.failures.push(401);
  const renewed = store.sendMessage("hello", "queue");
  token = "new";
  await renewed;
  expect(sent).toEqual(["Bearer old", "Bearer new"]);
  // The host has no other token: repeating it is of no use.
  server.failures.push(401);
  await expect(store.sendMessage("again", "queue")).rejects.toThrow("failed with 401");
  expect(sent).toHaveLength(3);
});

test("a message the host has no token for is not sent, and goes out as the same one later", async () => {
  const server = new FakeServer(longSession(3));
  let isSignedIn = true;
  const getToken = () => (isSignedIn ? "token" : Promise.reject(new Error("Your sign-in has ended")));
  await open(server, { getToken });
  isSignedIn = false;
  await expect(store.sendMessage("hello", "queue")).rejects.toThrow("Your sign-in has ended");
  expect(server.posts).toHaveLength(0);
  isSignedIn = true;
  await store.sendMessage("hello", "queue");
  expect(server.posts).toHaveLength(1);
});

test("live changes are followed again with the new token", async () => {
  const server = new FakeServer(longSession(3));
  let token = "old";
  const sent: (string | null)[] = [];
  const recorded: typeof fetch = (input, init) => {
    if ((input as string).includes("/events")) sent.push(new Headers(init?.headers).get("Authorization"));
    return server.fetch(input, init);
  };
  await open(server, { getToken: () => token, fetch: recorded });
  token = "new";
  server.disconnect();
  await vi.waitFor(() => {
    expect(sent).toEqual(["Bearer old", "Bearer new"]);
  });
});

test.each([
  [404, "missing"],
  [403, "failed"],
])("a session that cannot be opened (%i) is not asked for again", async (status, connection) => {
  const server = new FakeServer(longSession(3));
  server.failures.push(status);
  store = new ChatStore({ baseUrl: "http://fake", getToken: () => null, fetch: server.fetch }, "demo");
  store.start();
  await vi.waitFor(() => {
    expect(store.getState()).toMatchObject({ connection, error: `failed with ${status}` });
  });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(server.requests).toHaveLength(1);
});

test("a message whose answer was lost is sent again with the same op_id", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  server.failures.push("after");
  const sent = store.sendMessage("hello", "queue");
  await vi.advanceTimersByTimeAsync(5_000);
  await sent;
  expect(server.posts).toHaveLength(2);
  expect(server.posts[0]?.body.op_id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  expect(server.posts[1]?.body.op_id).toBe(server.posts[0]?.body.op_id);
  expect(server.entries).toHaveLength(4);
  // The same text once more, on purpose, is another message.
  await store.sendMessage("hello", "queue");
  expect(server.entries).toHaveLength(5);
});

test("the user's own retry keeps the op_id, a refusal ends it", async () => {
  const server = new FakeServer(longSession(3));
  await open(server);
  server.failures.push("after", 503, "offline");
  const refused = expect(store.sendMessage("hello", "now")).rejects.toThrow("Failed to fetch");
  await vi.advanceTimersByTimeAsync(5_000);
  await refused;
  await store.sendMessage("hello", "now");
  expect(server.entries).toHaveLength(4);
  expect(new Set(server.posts.map((post) => post.body.op_id)).size).toBe(1);
  server.failures.push(409);
  await expect(store.interrupt()).rejects.toThrow("failed with 409");
  expect(server.failures).toHaveLength(0);
});

test("a recorded session plays to its question", async () => {
  const recording = demoSession();
  const server = new FakeServer(recording);
  await open(server);
  void server.play(recording.steps);
  await vi.waitFor(
    () => {
      expect(store.getState().session?.state).toBe("needs_you");
    },
    { timeout: 5_000 },
  );
  expect(store.getState().plan).toEqual(server.plan);
  expect(store.getState().entries.map(({ id, kind }) => ({ id, kind }))).toEqual(
    server.entries.map(({ id, kind }) => ({ id, kind })),
  );
});
