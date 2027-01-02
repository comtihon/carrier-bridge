/** Renewal, the end of a sign-in and signing out, with the real library against a faked provider. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const ISSUER = "https://id.example.test";
const USER_KEY = `oidc.user:${ISSUER}:bridge`;

type Tab = typeof import("./oidc");
type Answer = () => Response | Promise<Response>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const jwt = (claims: object) => `e30.${btoa(JSON.stringify(claims))}.sig`;

/** What the provider was asked at its token and revocation endpoints. */
let refreshed: string[] = [];
let revoked: string[] = [];
let order: string[] = [];
let answers: Answer[] = [];
let endpoints: Record<string, string> = {};
let locks: Set<string>;
let pages: (() => void)[] = [];

const offline: Answer = () => Promise.reject(new TypeError("Failed to fetch"));
const refused: Answer = () => json({ error: "invalid_grant", error_description: "no longer valid" }, 400);

/** Rotates: each answer brings the next refresh token. */
function renewal(): Response {
  const n = refreshed.length;
  return json({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, token_type: "Bearer", expires_in: 3600 });
}

async function provider(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url.endsWith("/.well-known/openid-configuration")) {
    return json({ issuer: ISSUER, token_endpoint: `${ISSUER}/token`, authorization_endpoint: `${ISSUER}/auth`, ...endpoints });
  }
  const form = new URLSearchParams(String(init?.body));
  if (url.endsWith("/revoke")) {
    revoked.push(form.get("token") ?? "");
    order.push(`revoke, stored: ${window.sessionStorage.getItem(USER_KEY) !== null}`);
    return new Response(null, { status: 200 });
  }
  refreshed.push(form.get("refresh_token") ?? "");
  return (answers.shift() ?? renewal)();
}

class FakeStorage {
  constructor(private readonly items = new Map<string, string>()) {}
  get length() { return this.items.size; }
  key = (n: number) => [...this.items.keys()][n] ?? null;
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => { this.items.set(key, value); };
  removeItem = (key: string) => { this.items.delete(key); };
  clear = () => { this.items.clear(); };
  copy = () => new FakeStorage(new Map(this.items));
}

class FakeChannel {
  static all = new Set<FakeChannel>();
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor() { FakeChannel.all.add(this); }
  postMessage(data: unknown) {
    for (const other of FakeChannel.all) if (other !== this) other.onmessage?.({ data });
  }
  close() { FakeChannel.all.delete(this); }
}

const fakeLocks = {
  request: (name: string, { signal }: { signal: AbortSignal }, hold: () => Promise<unknown>) => {
    if (!locks.has(name)) {
      locks.add(name);
      return hold();
    }
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason as Error)));
  },
};

/** A page load of a tab, with its storage. */
async function load(storage: FakeStorage): Promise<Tab> {
  Object.defineProperty(window, "sessionStorage", { value: storage, configurable: true });
  vi.resetModules();
  const tab = await import("./oidc");
  tab.getUserManager();
  return tab;
}

function signedIn({ refresh = "refresh-0", expiresIn = 3600, sub = "ann" }: {
  refresh?: string | null; expiresIn?: number; sub?: string;
} = {}): FakeStorage {
  const storage = new FakeStorage();
  storage.setItem(USER_KEY, JSON.stringify({
    access_token: "access-0", token_type: "Bearer", scope: "openid profile email", profile: { sub },
    id_token: jwt({ sub }), expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    ...(refresh && { refresh_token: refresh }),
  }));
  return storage;
}

const stored = (storage: FakeStorage) => JSON.parse(storage.getItem(USER_KEY) ?? "null") as { refresh_token?: string } | null;
const keep = (tab: Tab) => { const stop = tab.keepSignedIn(); pages.push(stop); return stop; };
const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

beforeEach(() => {
  vi.useFakeTimers();
  refreshed = []; revoked = []; order = []; answers = []; pages = [];
  endpoints = { revocation_endpoint: `${ISSUER}/revoke`, end_session_endpoint: `${ISSUER}/end` };
  locks = new Set();
  FakeChannel.all.clear();
  window.runtimeConfig = {
    NEXT_PUBLIC_AUTH_ENABLED: true, NEXT_PUBLIC_ZITADEL_ISSUER: ISSUER, NEXT_PUBLIC_ZITADEL_CLIENT_ID: "bridge",
  };
  vi.stubGlobal("fetch", vi.fn(provider));
  vi.stubGlobal("BroadcastChannel", FakeChannel);
  Object.defineProperty(navigator, "locks", { value: fakeLocks, configurable: true });
});

const ownStorage = Object.getOwnPropertyDescriptor(window, "sessionStorage");
afterEach(() => {
  for (const stop of pages) stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.runtimeConfig;
  delete (navigator as { locks?: unknown }).locks;
  if (ownStorage) Object.defineProperty(window, "sessionStorage", ownStorage);
  else delete (window as { sessionStorage?: unknown }).sessionStorage;
});

it("renews before the token expires, again and again, while nobody does anything", async () => {
  const tab = await load(signedIn());
  keep(tab);
  await pass(3500);
  expect(refreshed).toEqual([]);
  await pass(60);
  expect(refreshed).toEqual(["refresh-0"]);
  await pass(3600);
  // With the token of the last answer: the provider rotates them.
  expect(refreshed).toEqual(["refresh-0", "refresh-1"]);
  await expect(tab.getAccessToken()).resolves.toBe("access-2");
  expect(tab.getSignInStatus()).toBe("signed-in");
});

it("lets all requests wait for one renewal", async () => {
  const tab = await load(signedIn({ expiresIn: 30 }));
  let answer = (_: Response) => {};
  answers = [() => new Promise<Response>((resolve) => { answer = resolve; })];
  const got: unknown[] = [];
  for (let n = 0; n < 5; n++) void tab.getAccessToken().then((token) => got.push(token));
  await pass(1);
  expect(refreshed).toHaveLength(1);
  expect(got).toEqual([]);
  answer(renewal());
  await pass(0);
  expect(got).toEqual(Array(5).fill("access-1"));
  expect(refreshed).toHaveLength(1);
});

it("renews after a sleep longer than the token lived, on a request or when the page is seen again", async () => {
  const storage = signedIn();
  const tab = await load(storage);
  keep(tab);
  await pass(1);
  // Only the clock goes on; no timer runs.
  vi.setSystemTime(Date.now() + 8 * 3600_000);
  await expect(tab.getAccessToken()).resolves.toBe("access-1");
  vi.setSystemTime(Date.now() + 8 * 3600_000);
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(stored(storage)?.refresh_token).toBe("refresh-2"));
  expect(refreshed).toEqual(["refresh-0", "refresh-1"]);
});

it("does not renew with each request when tokens live shorter than the usual margin", async () => {
  const tab = await load(signedIn({ expiresIn: 30 }));
  answers = [() => json({ access_token: "short", token_type: "Bearer", expires_in: 40 })];
  await tab.getAccessToken();
  await pass(20);
  await expect(tab.getAccessToken()).resolves.toBe("short");
  expect(refreshed).toHaveLength(1);
  await pass(12);
  await tab.getAccessToken();
  // This provider sent no new refresh token, so the old one is still good.
  expect(refreshed).toEqual(["refresh-0", "refresh-0"]);
});

it("says that the sign-in has ended when there is no refresh token, and asks the provider nothing", async () => {
  const storage = signedIn({ refresh: null, expiresIn: 600 });
  const tab = await load(storage);
  const told = vi.fn();
  tab.subscribeSignIn(told);
  keep(tab);
  await pass(590);
  await expect(tab.getAccessToken()).resolves.toBe("access-0");
  await pass(15);
  expect(tab.getSignInStatus()).toBe("ended");
  expect(told).toHaveBeenCalledOnce();
  await expect(tab.getAccessToken()).rejects.toThrow("Your sign-in has ended. Sign in again to continue.");
  expect(stored(storage)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("says so when the provider refuses, without the token in the error, and does not ask again", async () => {
  const storage = signedIn({ expiresIn: -5 });
  const tab = await load(storage);
  answers = [refused];
  const error = await tab.getAccessToken().catch((err: unknown) => err);
  expect(error).toBeInstanceOf(tab.SignInEndedError);
  expect(JSON.stringify(Object.entries(error as object)) + String((error as Error).stack)).not.toContain("refresh-0");
  expect((error as Error).cause).toBeUndefined();
  expect(tab.getSignInStatus()).toBe("ended");
  expect(stored(storage)).toBeNull();
  await expect(tab.getAccessToken()).rejects.toThrow("has ended");
  expect(refreshed).toHaveLength(1);
});

it.each<[string, Answer]>([
  ["no network", offline],
  ["a gateway's error page", () => new Response("<h1>Bad gateway</h1>", { status: 502, headers: { "Content-Type": "text/html" } })],
  ["a provider in trouble", () => json({ error: "server_error" }, 500)],
  ["a provider that is busy", () => json({ error: "temporarily_unavailable" }, 503)],
])("retries after %s", async (_, trouble) => {
  const tab = await load(signedIn({ expiresIn: -5 }));
  answers = [trouble];
  const token = tab.getAccessToken();
  await pass(2);
  // The answer to the second attempt.
  await expect(token).resolves.toBe("access-2");
  expect(tab.getSignInStatus()).toBe("signed-in");
});

it("fails requests with a plain message while the provider stays away, and recovers by itself", async () => {
  const tab = await load(signedIn({ expiresIn: -5 }));
  answers = Array<Answer>(6).fill(offline);
  keep(tab);
  const failed = expect(tab.getAccessToken()).rejects.toThrow("The sign-in service cannot be reached.");
  await pass(5);
  await failed;
  expect(tab.getSignInStatus()).toBe("signed-in");
  await pass(300);
  expect(answers).toEqual([]);
  await expect(tab.getAccessToken()).resolves.toMatch(/^access-/);
});

it("uses the token it has while it is good, when the provider cannot be reached", async () => {
  const tab = await load(signedIn({ expiresIn: 30 }));
  answers = [offline];
  await expect(tab.getAccessToken()).resolves.toBe("access-0");
});

it("does not take a token for somebody else", async () => {
  const storage = signedIn({ expiresIn: -5 });
  const tab = await load(storage);
  answers = [() => json({ access_token: "bobs", id_token: jwt({ sub: "bob" }), token_type: "Bearer", expires_in: 3600 })];
  await expect(tab.getAccessToken()).rejects.toThrow("has ended");
  expect(stored(storage)).toBeNull();
});

it("goes on after a reload, and signs in again when that is refused or nobody is signed in", async () => {
  const storage = signedIn({ expiresIn: -5 });
  await expect((await load(storage)).resumeSignIn()).resolves.toBe(true);
  expect(stored(storage)?.refresh_token).toBe("refresh-1");

  const tooLate = signedIn({ expiresIn: -5 });
  answers = [refused];
  await expect((await load(tooLate)).resumeSignIn()).resolves.toBe(false);
  await expect((await load(new FakeStorage())).resumeSignIn()).resolves.toBe(false);

  // Out of reach is no sign-out.
  answers = [offline];
  await expect((await load(signedIn({ expiresIn: -5 }))).resumeSignIn()).resolves.toBe(true);
});

it("leaves the refresh token to the first tab when a tab is duplicated", async () => {
  const storage = signedIn();
  const first = await load(storage);
  await expect(first.resumeSignIn()).resolves.toBe(true);

  const copied = storage.copy();
  const copy = await load(copied);
  const resumed = copy.resumeSignIn();
  await pass(1);
  await expect(resumed).resolves.toBe(false);
  expect(stored(copied)).toBeNull();
  expect(stored(storage)?.refresh_token).toBe("refresh-0");
  expect(refreshed).toEqual([]);

  // It signs in for itself then, and does not take its new sign-in for another copy.
  vi.spyOn(copy.getUserManager(), "signinRedirect").mockResolvedValue();
  await copy.login();
  copied.setItem(USER_KEY, signedIn({ refresh: "own" }).getItem(USER_KEY) ?? "");
  await expect((await load(copied)).resumeSignIn()).resolves.toBe(true);
});

it("is the same tab after a reload, once the page before is gone", async () => {
  const storage = signedIn();
  await (await load(storage)).resumeSignIn();
  locks.clear();
  await expect((await load(storage)).resumeSignIn()).resolves.toBe(true);
});

it("forgets before it revokes, and then ends the session at the provider", async () => {
  const storage = signedIn();
  const tab = await load(storage);
  const redirect = vi.spyOn(tab.getUserManager(), "signoutRedirect").mockResolvedValue();
  await tab.signOut();
  expect(stored(storage)).toBeNull();
  expect(revoked).toEqual(["refresh-0"]);
  expect(order).toEqual(["revoke, stored: false"]);
  expect(redirect).toHaveBeenCalledWith({ id_token_hint: jwt({ sub: "ann" }) });
  expect(tab.getSignInStatus()).toBe("signed-out");
  await expect(tab.getAccessToken()).rejects.toThrow();
});

it("signs out here also when the provider offers nothing for it or is away", async () => {
  endpoints = {};
  const storage = signedIn();
  const tab = await load(storage);
  const redirect = vi.spyOn(tab.getUserManager(), "signoutRedirect").mockResolvedValue();
  await tab.signOut();
  expect(tab.getSignInStatus()).toBe("signed-out");
  expect(stored(storage)).toBeNull();
  expect(redirect).not.toHaveBeenCalled();

  vi.stubGlobal("fetch", vi.fn(offline));
  const other = signedIn();
  const offlineTab = await load(other);
  await offlineTab.signOut();
  expect(offlineTab.getSignInStatus()).toBe("signed-out");
  expect(stored(other)).toBeNull();
});

it("is not signed in again by a renewal that was under way", async () => {
  const storage = signedIn({ expiresIn: 30 });
  const tab = await load(storage);
  vi.spyOn(tab.getUserManager(), "signoutRedirect").mockResolvedValue();
  let answer = (_: Response) => {};
  answers = [() => new Promise<Response>((resolve) => { answer = resolve; })];
  const token = expect(tab.getAccessToken()).rejects.toThrow("has ended");
  await pass(1);
  const out = tab.signOut();
  await pass(1);
  expect(stored(storage)).toBeNull();
  answer(renewal());
  await out;
  await token;
  expect(stored(storage)).toBeNull();
  // The newest one: the other is used up.
  expect(revoked).toEqual(["refresh-1"]);
});

it("signs the same person out in other tabs, and leaves another person alone", async () => {
  const anns = signedIn({ refresh: "ann-2" });
  const bobs = signedIn({ refresh: "bob-1", sub: "bob" });
  const annsTab = await load(anns);
  keep(annsTab);
  const bobsTab = await load(bobs);
  keep(bobsTab);
  const tab = await load(signedIn());
  vi.spyOn(tab.getUserManager(), "signoutRedirect").mockResolvedValue();
  await tab.signOut();
  await pass(1);
  // Not "signed-out": what is typed there stays.
  expect(annsTab.getSignInStatus()).toBe("ended");
  expect(stored(anns)).toBeNull();
  expect(revoked).toContain("ann-2");
  expect(bobsTab.getSignInStatus()).toBe("signed-in");
  await expect(bobsTab.getAccessToken()).resolves.toBe("access-0");
  expect(revoked).not.toContain("bob-1");
});

it.each([
  ["the provider refused", "refresh-0"],
  ["the token expired", null],
])("signs the other tabs out also after its own sign-in has ended because %s", async (_, refresh) => {
  const others = signedIn({ refresh: "ann-2" });
  const otherTab = await load(others);
  keep(otherTab);
  const tab = await load(signedIn({ refresh, expiresIn: -5 }));
  vi.spyOn(tab.getUserManager(), "signoutRedirect").mockResolvedValue();
  answers = [refused];
  await expect(tab.getAccessToken()).rejects.toThrow("has ended");
  expect(otherTab.getSignInStatus()).toBe("signed-in");
  await tab.signOut();
  await pass(1);
  expect(otherTab.getSignInStatus()).toBe("ended");
  expect(stored(others)).toBeNull();
  expect(revoked).toContain("ann-2");
});

it("needs no token and asks nobody where sign-in is off", async () => {
  window.runtimeConfig = { NEXT_PUBLIC_AUTH_ENABLED: false };
  const tab = await load(new FakeStorage());
  await expect(tab.getAccessToken()).resolves.toBeUndefined();
  expect(tab.getSignInStatus()).toBe("signed-in");
  expect(fetch).not.toHaveBeenCalled();
});
