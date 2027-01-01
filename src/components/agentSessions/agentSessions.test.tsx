/** Agent sessions as the user meets them in the Dashboard; the backend is the chat package's fake one behind `fetch`. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import type { AgentOffer, SessionView } from "carrier-chat/client";
import { FakeServer, makeEntry, makeItem, makePlan } from "carrier-chat/fake";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
Element.prototype.scrollIntoView = () => {};
Element.prototype.scrollTo = () => {};

vi.mock("@/lib/api", async () => ({
  ...await vi.importActual<typeof import("@/lib/api")>("@/lib/api"),
  getCurrentUser: vi.fn(async () => null),
  countPendingApprovals: vi.fn(async () => 0),
  fetchWorkflows: vi.fn(async () => []),
  listWorkflowRuns: vi.fn(async () => ({ runs: [], total: 0 })),
}));
vi.mock("@/lib/oidc", async () => ({
  ...await vi.importActual<typeof import("@/lib/oidc")>("@/lib/oidc"),
  getAccessToken: vi.fn(async () => "my-token"),
}));

import { Dashboard } from "../Dashboard";
import { openInBridge } from "./SessionChat";

const PLAN = makePlan("Filter the runs", [
  makeItem("1", "Find the query", { status: "done" }),
  makeItem("2", "Which state first?", { status: "needs_human", question: "Which one?" }),
]);
const AGENTS: AgentOffer[] = [
  { id: "off", name: "Codex", models: [], can_start: false, reason: "Its machine is not connected" },
  { id: "claude", name: "Claude", models: [{ id: "opus", name: "Opus" }], can_start: true, reason: null },
  { id: "plain", name: "Plain", models: [], can_start: true, reason: null },
];

let capabilities: () => Response;
let chats: Map<string, FakeServer>;
let requests: Array<{ method: string; path: string; body?: Record<string, unknown>; token: string | null }>;
/** Answers to the next attempts to begin a session; then they succeed. */
let createFailures: Array<number | "lost">;

const json = (body: unknown, status = 200) => Response.json(body, { status });
const sent = (method: string, path: string) => requests.filter((r) => r.method === method && r.path === path);

function addChat(id: string, more: Partial<SessionView> = {}, plan = PLAN) {
  const entry = makeEntry(1, { kind: "agent", text: `Hello from ${id}`, is_open: false });
  chats.set(id, new FakeServer({ plan: { ...plan, id }, entries: [entry] }, { title: `Session ${id}`, ...more }));
}

const backend: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const path = url.pathname.replace("/api/v1", "");
  if (!path.startsWith("/chat2")) return json({ detail: "Not Found" }, 404);
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
  requests.push({ method, path, body, token: new Headers(init?.headers).get("Authorization") });
  if (path === "/chat2/capabilities") return capabilities();
  if (path === "/chat2/agents") return json(AGENTS);
  if (path === "/chat2/sessions" && method === "GET") return json([...chats.values()].map((c) => c.session));
  if (path === "/chat2/sessions") {
    const failure = createFailures.shift();
    if (failure === "lost") throw new TypeError("Failed to fetch");
    if (failure) return json({ detail: `refused with ${failure}` }, failure);
    addChat("made", { title: body.title, state: "idle" }, makePlan(body.goal ?? "", []));
    return json({ session: chats.get("made")!.session }, 201);
  }
  const id = path.split("/")[3];
  const chat = chats.get(id);
  if (!chat) return json({ detail: `chat session '${id}' not found` }, 404);
  if (method === "PATCH") {
    chat.publish({ event: "session", data: { ...chat.session, title: body.title, rev: chat.session.rev + 1 } });
    return json(chat.session);
  }
  if (method === "DELETE") {
    chat.setState("closed");
    return new Response(null, { status: 204 });
  }
  return chat.fetch(input, init);
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  requests = [];
  createFailures = [];
  capabilities = () => json({ user_id: "me", features: ["permissions", "interrupt"] });
  chats = new Map();
  addChat("one", { state: "needs_you", open_entries: ["e9"] });
  addChat("two", { state: "working" }, makePlan("", [makeItem("1", "Write it", { status: "in_progress" })]));
  vi.stubGlobal("fetch", vi.fn(backend));
});
afterEach(() => vi.mocked(fetch).mockReset());

const show = () => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Dashboard /></SWRConfig>,
);
const openList = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Open Agent sessions" }));
  return screen.findByRole("list", { name: "Agent sessions" });
};
const openChat = (title: string) => screen.findByRole("heading", { name: title });

describe("where there are no sessions", () => {
  it.each([403, 404])("a %i means no navigation entry, no error and no second question", async (status) => {
    capabilities = () => json({ detail: "no" }, status);
    show();
    await waitFor(() => expect(sent("GET", "/chat2/capabilities")).toHaveLength(1));
    await act(async () => {});
    window.dispatchEvent(new Event("focus"));
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Open Agent sessions" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open Copilot" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(requests.map((r) => r.path)).toEqual(["/chat2/capabilities"]);
  });

  it("no features mean the same", async () => {
    capabilities = () => json({ user_id: "me", features: [] });
    show();
    await waitFor(() => expect(requests).toHaveLength(1));
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Open Agent sessions" })).toBeNull();
  });

  it("a shared link finds no session", async () => {
    capabilities = () => json({ detail: "no" }, 403);
    window.history.replaceState(null, "", "/#session=one");
    show();
    expect(await screen.findByText("This session does not exist.")).toBeInTheDocument();
    expect(requests.map((r) => r.path)).toEqual(["/chat2/capabilities"]);
  });
});

/** A backend that restarts, as it does with every update. */
it.each([502, 503])("a %i to the first question is not taken for a missing session", async (status) => {
  capabilities = () => json({ detail: "carrier is restarting" }, status);
  window.history.replaceState(null, "", "/#session=one");
  show();
  expect(await screen.findByText(/Could not load agent sessions: .*carrier is restarting/)).toBeInTheDocument();
  expect(screen.queryByText("This session does not exist.")).not.toBeInTheDocument();

  capabilities = () => json({ user_id: "me", features: ["permissions"] });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await openChat("Session one")).toBeInTheDocument();
  expect(screen.queryByText(/Could not load agent sessions/)).not.toBeInTheDocument();
});

describe("the list", () => {
  it("says what each session is doing, needs and has done, in the backend's order", async () => {
    show();
    const rows = within(await openList()).getAllByRole("link");
    expect(rows).toHaveLength(2);
    for (const text of ["Session one", "Needs you", "Filter the runs", "Needed: An answer from you: Which state first?", "1 of 2 done"])
      expect(within(rows[0]).getByText(text)).toBeInTheDocument();
    for (const text of ["Session two", "Working", "Now: Write it", "0 of 1 done"])
      expect(within(rows[1]).getByText(text)).toBeInTheDocument();
  });
});

describe("an open session", () => {
  it("shows the chat, is in the address, and leads back to its row", async () => {
    show();
    fireEvent.click(within(await openList()).getByRole("link", { name: /Session two/ }));
    expect(screen.getByRole("region", { name: "Agent session" })).toHaveFocus();
    await openChat("Session two");
    expect(window.location.hash).toBe("#session=two");
    expect(sent("GET", "/chat2/sessions/two")[0].token).toBe("Bearer my-token");
    const back = screen.getByRole("button", { name: "All sessions" });
    back.focus();
    fireEvent.click(back);
    expect(screen.queryByRole("heading", { name: "Session two" })).toBeNull();
    expect(window.location.hash).toBe("");
    expect(screen.getByRole("link", { name: /Session two/ })).toHaveFocus();
  });

  it("is opened by its address, and by the browser's Back", async () => {
    window.history.replaceState(null, "", "/#session=one");
    show();
    await openChat("Session one");
    expect(window.location.hash).toBe("#session=one");
    fireEvent.click(await screen.findByRole("link", { name: /Session two/ }));
    await openChat("Session two");
    act(() => window.history.back());
    await openChat("Session one");
    fireEvent.click(screen.getByRole("button", { name: "All sessions" }));
    act(() => window.history.back());
    await openChat("Session one");
  });

  it("says that somebody else's does not exist", async () => {
    window.history.replaceState(null, "", "/#session=foreign");
    show();
    expect(await screen.findByText("This session does not exist.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
    expect(screen.getByRole("button", { name: "All sessions" })).toBeInTheDocument();
  });

  it("gives way to a run opened by its link", async () => {
    window.history.replaceState(null, "", "/#session=one");
    show();
    await openChat("Session one");
    act(() => { window.location.hash = "#run=r1"; });
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Session one" })).toBeNull());
    expect(window.location.hash).toBe("");
    expect(screen.getByRole("complementary", { name: "Runs" })).toBeInTheDocument();
  });

  it("opens links into this Bridge here, and leaves others to the browser", () => {
    expect(openInBridge("https://example.com/#run=r1")).toBe(false);
    expect(openInBridge(`${window.location.origin}/other#run=r1`)).toBe(false);
    expect(window.location.hash).toBe("");
    expect(openInBridge(`${window.location.origin}/#run=r1`)).toBe(true);
    expect(window.location.hash).toBe("#run=r1");
  });

  it("is renamed in the chat and in the list", async () => {
    window.history.replaceState(null, "", "/#session=one");
    show();
    await openChat("Session one");
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Session title" }), { target: { value: "Better name" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Rename" }));
    await openChat("Better name");
    expect(await screen.findByRole("link", { name: /Better name/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is closed only after a question that says what happens", async () => {
    window.history.replaceState(null, "", "/#session=one");
    show();
    await openChat("Session one");
    const close = screen.getByRole("button", { name: "Close session" });
    close.focus();
    fireEvent.click(close);
    const dialog = screen.getByRole("dialog", { name: "Close this session?" });
    expect(dialog).toHaveTextContent(/The agent ends.*stays readable/);
    expect(sent("DELETE", "/chat2/sessions/one")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close session" }));
    expect(await screen.findByText("This session is closed.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Close session" })).toBeNull());
    expect(screen.getByRole("heading", { name: "Session one" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Agent session" })).toHaveFocus();
  });
});

describe("a new session", () => {
  async function openForm() {
    show();
    await openList();
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    return within(await screen.findByRole("dialog", { name: "New agent session" }));
  }
  const start = (form: ReturnType<typeof within>) => fireEvent.click(form.getByRole("button", { name: "Start session" }));
  const attempts = () => sent("POST", "/chat2/sessions").map((r) => r.body!);

  it("offers the agents that can start, with their models, and opens what it made", async () => {
    const form = await openForm();
    expect(await form.findByRole("radio", { name: /Codex.*Its machine is not connected/ })).toBeDisabled();
    expect(form.getByRole("radio", { name: "Claude" })).toBeChecked();
    fireEvent.click(form.getByRole("radio", { name: "Plain" }));
    expect(form.queryByRole("combobox", { name: "Model" })).toBeNull();
    fireEvent.click(form.getByRole("radio", { name: "Claude" }));
    fireEvent.change(form.getByRole("combobox", { name: "Model" }), { target: { value: "opus" } });
    expect(form.getByRole("button", { name: "Start session" })).toBeDisabled();
    fireEvent.change(form.getByRole("textbox", { name: "Title" }), { target: { value: "Tidy up" } });
    fireEvent.change(form.getByRole("textbox", { name: "Goal (optional)" }), { target: { value: "No dead code" } });
    start(form);
    await openChat("Tidy up");
    expect(window.location.hash).toBe("#session=made");
    expect(attempts()).toEqual([
      { op_id: expect.stringMatching(/^[\w-]{1,64}$/), title: "Tidy up", goal: "No dead code", agent: { id: "claude", model: "opus" } },
    ]);
    expect(await screen.findByRole("link", { name: /Tidy up/ })).toBeInTheDocument();
  });

  it("keeps the form and its op_id when it is sent again", async () => {
    createFailures = ["lost", 503];
    const form = await openForm();
    await form.findByRole("radio", { name: "Claude" });
    fireEvent.change(form.getByRole("textbox", { name: "Title" }), { target: { value: "Once" } });
    start(form);
    expect(await form.findByRole("alert")).toHaveTextContent("Failed to fetch");
    start(form);
    await waitFor(() => expect(form.getByRole("alert")).toHaveTextContent("refused with 503"));
    start(form);
    await openChat("Once");
    expect(attempts()).toHaveLength(3);
    expect(new Set(attempts().map((a) => a.op_id)).size).toBe(1);
  });

  it("says so when a changed form follows a request that did arrive", async () => {
    createFailures = ["lost", 409];
    const form = await openForm();
    await form.findByRole("radio", { name: "Claude" });
    const title = form.getByRole("textbox", { name: "Title" });
    fireEvent.change(title, { target: { value: "First" } });
    start(form);
    await form.findByRole("alert");
    fireEvent.change(title, { target: { value: "Second" } });
    start(form);
    await waitFor(() => expect(form.getByRole("alert")).toHaveTextContent(/already begun a session/));
    start(form);
    await openChat("Second");
    const ids = attempts().map((a) => a.op_id);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });
});
