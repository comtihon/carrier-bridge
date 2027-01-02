/** The chat as the user meets it in the Dashboard; the backend is the chat package's fake one behind `fetch`. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import type { Draft, SessionView } from "carrier-chat/client";
import { ASSISTANT, FakeChats, makeEntry, makeItem, makeJob, makePlan, makeWork } from "carrier-chat/fake";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
Element.prototype.scrollIntoView = () => {};
Element.prototype.scrollTo = () => {};
Element.prototype.setPointerCapture = () => {};

vi.mock("@/lib/api", async () => ({
  ...await vi.importActual<typeof import("@/lib/api")>("@/lib/api"),
  getCurrentUser: vi.fn(async () => null),
  countPendingApprovals: vi.fn(async () => 0),
  fetchWorkflows: vi.fn(async () => []),
  getWorkflowDefinition: vi.fn(),
  listWorkflowRuns: vi.fn(async () => ({ runs: [], total: 0 })),
  listAgentSummaries: vi.fn(async () => []),
  listAgents: vi.fn(async () => []),
  listDatasources: vi.fn(async () => []),
  listEvents: vi.fn(async () => []),
  listMcpIntegrations: vi.fn(async () => []),
  listAgentTools: vi.fn(async () => []),
}));
vi.mock("@/lib/oidc", async () => ({
  ...await vi.importActual<typeof import("@/lib/oidc")>("@/lib/oidc"),
  getAccessToken: vi.fn(async () => "my-token"),
}));

import * as api from "@/lib/api";
import type { ChatThread, UsageStanding, WorkflowDraft } from "@/lib/chatApi";
import { Dashboard } from "../Dashboard";
import { openInBridge } from "./OpenChat";

const PLAN = makePlan("Filter the runs", [
  makeItem("1", "Find the query", { status: "done" }),
  makeItem("2", "Which state first?", { status: "needs_human", question: "Which one?" }),
]);

let server: FakeChats;
let threads: ChatThread[];
let drafts: WorkflowDraft[];
let usage: UsageStanding[];
/** Everything else that was asked of `/chat` and `/drafts`. */
let others: Array<{ method: string; path: string; body?: unknown }>;
/** The answer to the next attempt to publish. */
let publish: () => Response;

const json = (body: unknown, status = 200) => Response.json(body, { status });
const added = (id: string, more: Partial<SessionView> = {}, plan = PLAN) =>
  server.add(id, { plan, entries: [makeEntry(1, { kind: "agent", text: `Hello from ${id}`, is_open: false })] }, { title: `Chat ${id}`, ...more });

const backend: typeof fetch = async (input, init) => {
  const path = new URL(String(input)).pathname.replace("/api/v1", "");
  if (path.startsWith("/chat2")) return server.fetch(input, init);
  const method = init?.method ?? "GET";
  if (/^\/(chat|drafts)\b/.test(path)) others.push({ method, path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
  if (path === "/chat/threads") return json({ threads });
  if (path.startsWith("/chat/threads/")) {
    return json({ ...threads[0], messages: [{ role: "user", content: "An old question" }, { role: "assistant", content: "An **old** answer" }] });
  }
  if (path === "/chat/usage") return json({ blocked: usage.some((s) => s.state === "blocked"), usage });
  if (path === "/drafts/workflows") return json({ drafts });
  const id = /^\/drafts\/workflows\/([^/]+)/.exec(path)?.[1];
  const draft = drafts.find((d) => d.workflow_id === id);
  if (!id || !draft) return json({ detail: "Not Found" }, 404);
  if (path.endsWith("/publish")) return publish();
  if (method === "DELETE") {
    drafts = [];
    return new Response(null, { status: 204 });
  }
  return json(draft);
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  server = new FakeChats();
  added("one", { ...ASSISTANT, state: "needs_you", open_entries: ["e9"] });
  added("two", { state: "working" }, makePlan("", [makeItem("1", "Write it", { status: "in_progress" })]));
  threads = [];
  drafts = [];
  usage = [];
  others = [];
  publish = () => { drafts = []; return json({}); };
  vi.stubGlobal("fetch", vi.fn(backend));
});
afterEach(() => {
  vi.mocked(fetch).mockReset();
  vi.stubGlobal("matchMedia", undefined);
});

const show = () => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Dashboard /></SWRConfig>,
);
const showAt = (hash: string) => {
  window.history.replaceState(null, "", `/${hash}`);
  show();
};
const openList = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Open Chat" }));
  return screen.findByRole("list", { name: "Chats" });
};
const opened = (title: string) => screen.findByRole("heading", { name: title, level: 2 });
const chatRequests = () => server.requests.map((r) => r.path);

describe("where the chat is off", () => {
  const nowhere = () => {
    expect(screen.queryByRole("button", { name: /chat/i })).toBeNull();
    expect(screen.queryByText(/copilot|agent sessions/i)).toBeNull();
  };

  it("machine sessions alone are no chat: no entry, and nothing more is asked", async () => {
    server.capabilities = { user_id: "me", features: ["permissions", "interrupt"] };
    show();
    nowhere();
    await waitFor(() => expect(chatRequests()).toEqual(["/chat2/capabilities"]));
    await act(async () => {});
    window.dispatchEvent(new Event("focus"));
    await act(async () => {});
    nowhere();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(chatRequests()).toEqual(["/chat2/capabilities"]);
    expect(others.filter(({ path }) => path.startsWith("/chat"))).toEqual([]);
  });

  it.each([403, 404])("a %i means the same", async (status) => {
    server.capabilitiesFail = status;
    show();
    await waitFor(() => expect(chatRequests()).toHaveLength(1));
    await act(async () => {});
    nowhere();
  });

  it("a link to a chat says so, and leads nowhere", async () => {
    server.capabilities = { user_id: "me", features: [] };
    showAt("#session=one");
    expect(await screen.findByText("The chat is not switched on for this deployment.")).toBeInTheDocument();
    nowhere();
    expect(chatRequests()).toEqual(["/chat2/capabilities"]);
  });

  it("a pinned chat does not come back", async () => {
    localStorage.setItem("carrier-bridge.panels.pinned", '["chat"]');
    server.capabilities = { user_id: "me", features: [] };
    show();
    await waitFor(() => expect(chatRequests()).toHaveLength(1));
    await act(async () => {});
    expect(screen.queryByRole("complementary", { name: "Chat" })).toBeNull();
  });
});

it("there is no entry until the backend has answered", async () => {
  let answer = () => {};
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input).endsWith("/capabilities")) await new Promise<void>((resolve) => { answer = resolve; });
    return backend(input, init);
  });
  show();
  await act(async () => {});
  expect(screen.queryByRole("button", { name: "Open Chat" })).toBeNull();
  await act(async () => answer());
  expect(await screen.findByRole("button", { name: "Open Chat" })).toBeInTheDocument();
});

/** A backend that restarts, as it does with every update. */
it.each([502, 503])("a %i to the first question is not taken for a chat that is off", async (status) => {
  server.capabilitiesFail = status;
  showAt("#session=one");
  expect(await screen.findByText(/Could not load the chat: .*refused with/)).toBeInTheDocument();
  expect(screen.queryByText(/not switched on/)).toBeNull();
  server.capabilitiesFail = null;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await opened("Chat one")).toBeInTheDocument();
  expect(screen.queryByText(/Could not load the chat/)).toBeNull();
});

describe("the list", () => {
  it("says what each chat is doing, needs and has done, in the backend's order", async () => {
    added("three", { ...ASSISTANT, title: "", visibility: "team" }, makePlan("", []));
    show();
    const rows = within(await openList()).getAllByRole("link");
    expect(rows).toHaveLength(3);
    for (const text of ["Chat one", "Needs you", "Filter the runs", "Needed: An answer from you: Which state first?", "1 of 2 done"])
      expect(within(rows[0]).getByText(text)).toBeInTheDocument();
    for (const text of ["Chat two", "Working", "Now: Write it", "0 of 1 done"])
      expect(within(rows[1]).getByText(text)).toBeInTheDocument();
    for (const text of ["New chat", "Team"]) expect(within(rows[2]).getByText(text)).toBeInTheDocument();
  });

  it("counts the jobs of its works, not the works besides them", async () => {
    const agent = { id: "coder", name: "Coder" };
    added("works", {
      ...ASSISTANT,
      work: [{ run_id: "r1", title: "First", status: "completed" }, { run_id: "r2", title: "Second", status: "running" }],
    }, makePlan("", [
      makeWork("1", "r1", "First", { status: "done" }), makeJob("2", "1", "r1", "Write", agent, { status: "done" }),
      makeWork("3", "r2", "Second", { status: "in_progress" }), makeJob("4", "3", "r2", "Draw", agent, { status: "done" }),
      makeJob("5", "3", "r2", "Test", agent, { status: "in_progress" }),
    ]));
    show();
    const rows = within(await openList()).getAllByRole("link");
    expect(within(rows[2]).getByText("2 of 3 done")).toBeInTheDocument();
  });

  it("has the earlier chats, which can only be read", async () => {
    threads = [
      { id: "old", title: "Billing", status: "finished", updated_at: "2026-01-01T10:00:00Z" },
      { id: "unused", title: null, status: "not_started" },
    ];
    show();
    await openList();
    const earlier = await screen.findByRole("list", { name: "Earlier chats" });
    expect(within(earlier).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(within(earlier).getByRole("button", { name: /Billing/ }));
    expect(await screen.findByText("An old question")).toBeInTheDocument();
    expect(screen.getByText("old").tagName).toBe("STRONG");
    expect(screen.getByRole("region", { name: "Earlier chat" })).toHaveFocus();
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "All chats" }));
    expect(screen.queryByText("An old question")).toBeNull();
  });
});

describe("a new chat", () => {
  const begins = () => server.sent("POST", "/chat2/sessions").map((r) => r.body!);
  async function begin() {
    show();
    await openList();
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    return screen.findByRole("textbox", { name: "Message" });
  }

  it("is a message field, and exists with the first message", async () => {
    const field = await begin();
    expect(field).toHaveFocus();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(begins()).toEqual([]);
    fireEvent.change(field, { target: { value: "Why did the import fail?" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await opened("Why did the import fail?");
    expect(window.location.hash).toBe("#session=new-1");
    expect(begins()).toEqual([{ op_id: expect.any(String), visibility: "private" }]);
    expect(server.requests.find((r) => r.method === "POST")?.token).toBe("Bearer my-token");
    expect(await screen.findByRole("link", { name: /Why did the import fail/ })).toBeInTheDocument();
    // The next message can be typed at once.
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("");
  });

  it("has an example of work only where the backend can have it done", async () => {
    await begin();
    const examples = () => within(screen.getByRole("list", { name: "Examples" })).getAllByRole("button");
    expect(examples()).toHaveLength(2);
    cleanup();
    server.capabilities = { ...server.capabilities, features: [...server.capabilities.features, "work"] };
    await begin();
    expect(examples()).toHaveLength(3);
  });

  it("asks who can see it where there is a choice", async () => {
    server.capabilities = { ...server.capabilities, visibility: ["private", "team", "public"] };
    const field = await begin();
    fireEvent.change(screen.getByRole("combobox", { name: "Who can see it" }), { target: { value: "team" } });
    fireEvent.change(field, { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await opened("Hello");
    expect(begins()).toMatchObject([{ visibility: "team" }]);
  });

  it("keeps what was typed while another panel is open", async () => {
    const field = await begin();
    fireEvent.change(field, { target: { value: "half a thought" } });
    fireEvent.click(screen.getByRole("button", { name: "Open Agents" }));
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
    await openList();
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(await screen.findByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
  });
});

describe("an open chat", () => {
  it("is in the address, and leads back to its row", async () => {
    show();
    fireEvent.click(within(await openList()).getByRole("link", { name: /Chat two/ }));
    await opened("Chat two");
    expect(screen.getByRole("region", { name: "Chat" })).toHaveFocus();
    expect(window.location.hash).toBe("#session=two");
    expect(server.sent("GET", "/chat2/sessions/two")[0].token).toBe("Bearer my-token");
    const back = screen.getByRole("button", { name: "All chats" });
    back.focus();
    fireEvent.click(back);
    expect(screen.queryByRole("heading", { name: "Chat two" })).toBeNull();
    expect(window.location.hash).toBe("");
    expect(screen.getByRole("link", { name: /Chat two/ })).toHaveFocus();
  });

  it("is opened by its address, and by the browser's Back", async () => {
    showAt("#session=one");
    await opened("Chat one");
    expect(window.location.hash).toBe("#session=one");
    fireEvent.click(await screen.findByRole("link", { name: /Chat two/ }));
    await opened("Chat two");
    act(() => window.history.back());
    await opened("Chat one");
    fireEvent.click(screen.getByRole("button", { name: "All chats" }));
    act(() => window.history.back());
    await opened("Chat one");
  });

  it("says that somebody else's does not exist", async () => {
    showAt("#session=foreign");
    expect(await screen.findByText("This chat does not exist.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
    expect(screen.getByRole("button", { name: "All chats" })).toBeInTheDocument();
  });

  it("gives way to a run opened by its link", async () => {
    showAt("#session=one");
    await opened("Chat one");
    act(() => { window.location.hash = "#run=r1"; });
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Chat one" })).toBeNull());
    expect(window.location.hash).toBe("");
    expect(screen.getByRole("complementary", { name: "Runs" })).toBeInTheDocument();
  });

  it("leads from an item of its plan to the run, and back", async () => {
    added("work", ASSISTANT, makePlan("", [makeItem("1", "Fix it", { agent: { id: "coder", name: "Coder" }, run_id: "r1" })]));
    showAt("#session=work");
    await opened("Chat work");
    expect(screen.getByText("Coder")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Open run: Fix it" }));
    expect(screen.queryByRole("heading", { name: "Chat work" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to chat" }));
    await opened("Chat work");
  });

  it("opens links into this Bridge here, and leaves others to the browser", () => {
    const openRun = vi.fn();
    expect(openInBridge("https://example.com/#run=r1", openRun)).toBe(false);
    expect(openInBridge(`${window.location.origin}/other#run=r1`, openRun)).toBe(false);
    expect(openRun).not.toHaveBeenCalled();
    expect(openInBridge(`${window.location.origin}/#run=r1`, openRun)).toBe(true);
    expect(openRun).toHaveBeenCalledWith("r1");
    expect(window.location.hash).toBe("");
    expect(openInBridge(`${window.location.origin}/#session=s`, openRun)).toBe(true);
    expect(window.location.hash).toBe("#session=s");
  });

  it("is renamed in the chat and in the list", async () => {
    showAt("#session=one");
    await opened("Chat one");
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Name of the chat" }), { target: { value: "Better name" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Rename" }));
    await opened("Better name");
    expect(await screen.findByRole("link", { name: /Better name/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is ended only after a question that says what happens", async () => {
    showAt("#session=two");
    await opened("Chat two");
    const end = screen.getByRole("button", { name: "End chat" });
    end.focus();
    fireEvent.click(end);
    const dialog = screen.getByRole("dialog", { name: "End this chat?" });
    expect(dialog).toHaveTextContent(/its agent ends.*stays readable/);
    expect(server.sent("DELETE", "/chat2/sessions/two")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "End chat" }));
    expect(await screen.findByText("This chat is closed.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "End chat" })).toBeNull());
    expect(screen.getByRole("heading", { name: "Chat two" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Chat" })).toHaveFocus();
  });

  it("warns of a limit, and asks again when a turn has ended", async () => {
    const limit: UsageStanding = {
      scope: "user", id: "me", period: "day", resets_at: "2030-01-01T00:00:00Z", part: 0.82, state: "warning",
      caps: { period: "day", messages: 50, tokens: null, cost_usd: null }, used: { messages: 41, tokens: 0, cost_usd: 0 },
    };
    usage = [limit];
    const chat = added("busy", { ...ASSISTANT, state: "working" });
    showAt("#session=busy");
    expect(await screen.findByText(/daily chat limit is 82% used \(41 of 50 messages\)/)).toBeInTheDocument();
    usage = [{ ...limit, state: "blocked", part: 1, used: { messages: 50, tokens: 0, cost_usd: 0 } }];
    act(() => chat.setState("idle"));
    expect(await screen.findByText(/limit is used up \(50 of 50 messages\)\. New messages are possible from/)).toBeInTheDocument();
  });
});

describe("a workflow draft", () => {
  /** The chat waits about a second before it loads a session again. */
  const RELOAD = { timeout: 4_000 };
  const definition = (...ids: string[]) => ({
    name: "Invoices", steps: ids.map((id, i) => ({ id, type: "llm", name: `Step ${id}`, next: ids[i + 1] ?? "END" })),
  });
  const draft = (over: Partial<WorkflowDraft> = {}): WorkflowDraft => ({
    workflow_id: "inv", name: "Invoices", is_new: false, revision: 3, live_changed: false, definition: definition("a", "b"),
    notes: [{ revision: 3, text: "Add a check" }], problems: [], ...over,
  });
  const edited = (revision: number, message: string, stepId: string, ...ids: string[]): Draft => ({
    workflow_id: "inv", is_new: false, revision, message,
    changes: [{ in: "steps", step_id: stepId, change: "added" }], definition: definition(...ids),
  });
  const pane = () => screen.findByRole("region", { name: "Workflow draft" });
  const published = () => others.filter(({ path }) => path.endsWith("/publish")).map(({ body }) => body);

  async function openWithDraft() {
    drafts = [draft()];
    const chat = added("made", { ...ASSISTANT, drafts: ["inv"] });
    showAt("#session=made");
    await opened("Chat made");
    return chat;
  }

  it("appears next to the chat while it is edited, with its messages at the steps", async () => {
    const chat = added("busy", { ...ASSISTANT, state: "working" });
    showAt("#session=busy");
    await opened("Chat busy");
    expect(screen.queryByRole("region", { name: "Workflow draft" })).toBeNull();
    drafts = [draft({ revision: 1, definition: definition("a") })];
    act(() => chat.publish({ event: "draft", data: edited(1, "Add the first step", "a", "a") }));
    const shown = await pane();
    expect(within(shown).getByText("Draft, not live")).toBeInTheDocument();
    expect(await within(await screen.findByRole("link", { name: /Chat busy/ })).findByText("Draft")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Other workflow drafts" })).toBeNull();
    expect(await within(shown).findByText("Step a")).toBeInTheDocument();
    drafts = [draft({ revision: 2 })];
    act(() => chat.publish({ event: "draft", data: edited(2, "Add a node to resolve it", "b", "a", "b") }));
    expect(within(await within(shown).findByTestId("draft-note-b")).getByText("Add a node to resolve it")).toBeInTheDocument();
    expect(within(shown).getByTestId("draft-note-a")).toBeInTheDocument();
    expect(within(shown).getByRole("button", { name: "Publish" })).toBeDisabled();
    act(() => chat.setState("idle"));
    await waitFor(() => expect(within(shown).getByRole("button", { name: "Publish" })).toBeEnabled());

    // The next turn marks only what it changed itself.
    act(() => chat.setState("working"));
    act(() => chat.publish({ event: "draft", data: edited(3, "And one more", "c", "a", "b", "c") }));
    await within(shown).findByTestId("draft-note-c");
    expect(within(shown).queryByTestId("draft-note-a")).toBeNull();
    expect(published()).toEqual([]);
  });

  it("marks only what the latest turn changed, also when the end of the one before was not seen", async () => {
    const chat = added("busy", { ...ASSISTANT, state: "working" });
    showAt("#session=busy");
    await opened("Chat busy");
    drafts = [draft({ revision: 1, definition: definition("a") })];
    act(() => chat.publish({ event: "draft", data: edited(1, "First", "a", "a") }));
    const shown = await pane();
    await within(shown).findByTestId("draft-note-a");
    drafts = [draft({ revision: 2 })];
    // A message waited, so the next turn began while the chat was away.
    chat.skip(() => { chat.setState("idle"); chat.setState("working"); });
    const connections = () => chat.requests.filter((path) => path.startsWith("/events?cursor=2.")).length;
    act(() => chat.restart());
    await waitFor(() => expect(connections()).toBe(1), RELOAD);
    act(() => chat.publish({ event: "draft", data: edited(2, "Second", "b", "a", "b") }));
    await within(shown).findByTestId("draft-note-b");
    expect(within(shown).queryByTestId("draft-note-a")).toBeNull();
  });

  it("is up to date again after an edit that was missed", async () => {
    const chat = await openWithDraft();
    const shown = await pane();
    await within(shown).findByText("Step b");
    drafts = [draft({ revision: 4, definition: definition("a", "b", "c") })];
    chat.skip(() => chat.publish({ event: "draft", data: edited(4, "Missed", "c", "a", "b", "c") }));
    act(() => chat.restart());
    expect(await within(shown).findByText("Step c", undefined, RELOAD)).toBeInTheDocument();
  });

  it("counts an edit once that is told twice", async () => {
    const chat = await openWithDraft();
    const shown = await pane();
    await within(shown).findByText("1 edit");
    act(() => chat.publish({ event: "draft", data: edited(3, "Add a check again", "b", "a", "b") }));
    await within(shown).findByTestId("draft-note-b");
    expect(within(shown).getByText("1 edit")).toBeInTheDocument();
  });

  it.each(["Publish", "Discard"])("asks for the chats again after %s, which no event tells of", async (action) => {
    await openWithDraft();
    const button = await within(await pane()).findByRole("button", { name: action });
    await screen.findByRole("link", { name: /Chat made/ });
    const asked = server.sent("GET", "/chat2/sessions").length;
    fireEvent.click(button);
    if (action === "Discard") fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    await waitFor(() => expect(server.sent("GET", "/chat2/sessions").length).toBeGreaterThan(asked));
  });

  it("is found again with its chat, can be hidden, and the chat goes on", async () => {
    await openWithDraft();
    await pane();
    const field = screen.getByRole("textbox", { name: "Message" });
    const divider = screen.getByRole("separator", { name: "Resize chat and draft" });
    fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(divider).toHaveAttribute("aria-valuenow", "47");
    fireEvent.click(screen.getByRole("button", { name: "Hide draft" }));
    expect(screen.queryByRole("region", { name: "Workflow draft" })).toBeNull();
    expect(screen.getByText(/Not live yet: this chat has a draft of "Invoices"/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show draft" }));
    await pane();
    expect(screen.getByRole("textbox", { name: "Message" })).toBe(field);
    expect(server.sent("GET", "/chat2/sessions/made")).toHaveLength(1);
  });

  it("waits behind a button on a phone, which has room for one of the two", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width"), addEventListener() {}, removeEventListener() {} }));
    await openWithDraft();
    fireEvent.click(await screen.findByRole("button", { name: "Show draft" }));
    await pane();
    expect(screen.queryByRole("separator", { name: "Resize chat and draft" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hide draft" }));
    expect(screen.queryByRole("region", { name: "Workflow draft" })).toBeNull();
  });

  it("goes live with Publish only, and asks before it overwrites a newer live version", async () => {
    await openWithDraft();
    publish = () => { drafts = [draft({ live_changed: true })]; return json({ detail: "The live workflow changed" }, 409); };
    fireEvent.click(await within(await pane()).findByRole("button", { name: "Publish" }));
    const dialog = await screen.findByRole("dialog", { name: "The live workflow has changed" });
    expect(within(dialog).getByText("The live workflow changed")).toBeInTheDocument();
    publish = () => { drafts = []; return json({}); };
    fireEvent.click(within(dialog).getByRole("button", { name: "Publish and overwrite" }));
    expect(await screen.findByText(/"Invoices" is published/)).toBeInTheDocument();
    expect(published()).toEqual([{ revision: 3 }, { revision: 3, overwrite: true }]);
  });

  it("does not publish one that was edited meanwhile", async () => {
    await openWithDraft();
    publish = () => { drafts = [draft({ revision: 4 })]; return json({ detail: "outdated" }, 409); };
    fireEvent.click(await within(await pane()).findByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/The draft was edited meanwhile/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows why an invalid one cannot be published", async () => {
    await openWithDraft();
    publish = () => {
      drafts = [draft({ problems: [{ severity: "error", workflow_id: "inv", step_id: "b", message: "has no prompt" }] })];
      return json({ detail: "The workflow is not valid" }, 422);
    };
    fireEvent.click(await within(await pane()).findByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/Not published\. The workflow is not valid/)).toBeInTheDocument();
    const problems = screen.getByRole("list", { name: "Problems of the draft" });
    expect(problems).toHaveTextContent("Error in b: has no prompt");
    fireEvent.click(within(problems).getByRole("button", { name: "b" }));
    expect(screen.getByRole("heading", { name: "b" })).toBeInTheDocument();
  });

  it("is discarded after a question", async () => {
    await openWithDraft();
    fireEvent.click(await within(await pane()).findByRole("button", { name: "Discard" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Discard this draft?" })).getByRole("button", { name: "Discard draft" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Workflow draft" })).toBeNull());
    expect(others).toContainEqual({ method: "DELETE", path: "/drafts/workflows/inv" });
  });

  it("no chat leads to is in the list", async () => {
    drafts = [draft()];
    show();
    await openList();
    fireEvent.click(within(await screen.findByRole("list", { name: "Other workflow drafts" })).getByRole("button", { name: "Invoices" }));
    await pane();
    expect(screen.queryByRole("button", { name: "Open its chat" })).toBeNull();
  });

  describe("found from the live workflow", () => {
    beforeEach(() => {
      const live = { id: "inv", name: "Invoices", description: "", steps: definition("a").steps, can_edit: true };
      vi.mocked(api.fetchWorkflows).mockResolvedValue([live] as never);
      vi.mocked(api.getWorkflowDefinition).mockResolvedValue(live as never);
      drafts = [draft()];
      added("made", { ...ASSISTANT, drafts: ["inv"] });
    });
    const openDraft = async () => {
      show();
      fireEvent.click(screen.getByRole("button", { name: "Open Workflows" }));
      fireEvent.click(await screen.findByText("Invoices"));
      fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
      await pane();
      expect(screen.getByRole("button", { name: "Back to Invoices" })).toBeInTheDocument();
    };

    it("leads on to the chat that made it", async () => {
      await openDraft();
      fireEvent.click(await screen.findByRole("button", { name: "Open its chat" }));
      await opened("Chat made");
    });

    it("leads to no chat where that is off", async () => {
      server.capabilities = { user_id: "me", features: [] };
      await openDraft();
      await act(async () => {});
      expect(screen.queryByRole("button", { name: /chat/i })).toBeNull();
      expect(chatRequests()).toEqual(["/chat2/capabilities"]);
    });
  });
});
