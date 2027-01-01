/** The chat of a backend with threads and drafts, as the user meets it in the Dashboard. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
Element.prototype.scrollIntoView = () => {};
Element.prototype.setPointerCapture = () => {};

// A backend without agent sessions.
vi.mock("@/lib/agentSessionsApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/agentSessionsApi")>("@/lib/agentSessionsApi"),
  getSessionFeatures: vi.fn(async () => []),
}));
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
vi.mock("@/lib/chatApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/chatApi")>("@/lib/chatApi"),
  listChatThreads: vi.fn(),
  createChatThread: vi.fn(),
  getChatThread: vi.fn(),
  renameChatThread: vi.fn(),
  deleteChatThread: vi.fn(async () => undefined),
  getChatUsage: vi.fn(),
  listWorkflowDrafts: vi.fn(),
  getWorkflowDraft: vi.fn(),
  publishWorkflowDraft: vi.fn(async () => undefined),
  discardWorkflowDraft: vi.fn(async () => undefined),
  openChatStream: vi.fn(),
}));

import * as api from "@/lib/api";
import * as chat from "@/lib/chatApi";
import type { ChatThread, UsageStanding, WorkflowDraft } from "@/lib/chatApi";
import type { ChatEvent } from "@/lib/chatEvents";
import { Dashboard } from "../Dashboard";

/** What the pretend backend holds. */
let threads: ChatThread[];
let drafts: WorkflowDraft[];
/** The open answers, by thread. */
let turns: Map<string, { say: (...events: ChatEvent[]) => Promise<void>; end: () => Promise<void>; signal: AbortSignal }>;

const thread = (id: string, over: Partial<ChatThread> = {}): ChatThread =>
  ({ id, title: `Thread ${id}`, status: "finished", workflows: [], updated_at: "2026-01-01T10:00:00Z", ...over });
const definition = (...ids: string[]) => ({
  name: "Invoices", steps: ids.map((id, i) => ({ id, type: "llm", name: `Step ${id}`, next: ids[i + 1] ?? "END" })),
});
const draft = (over: Partial<WorkflowDraft> = {}): WorkflowDraft => ({
  workflow_id: "inv", name: "Invoices", is_new: false, revision: 3, live_changed: false, definition: definition("a", "b"),
  notes: [{ revision: 3, text: "Add a check" }], problems: [], ...over,
});
const drafted = (revision: number, message: string, stepId: string, ...ids: string[]): ChatEvent => ({
  type: "workflow_draft", workflow_id: "inv", is_new: false, revision, message,
  changes: [{ in: "steps", step_id: stepId, change: "added" }], definition: definition(...ids),
});
const standing = (over: Partial<UsageStanding>): UsageStanding => ({
  scope: "user", id: "me", period: "day", resets_at: "2030-01-01T00:00:00Z", part: 0.82, state: "warning",
  caps: { period: "day", messages: 50, tokens: null, cost_usd: null }, used: { messages: 41, tokens: 0, cost_usd: 0 }, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  threads = [thread("one"), thread("two", { status: "waiting_for_input" })];
  drafts = [];
  turns = new Map();
  vi.mocked(chat.listChatThreads).mockImplementation(async () => [...threads]);
  vi.mocked(chat.getChatThread).mockImplementation(async (id) => ({
    ...threads.find((t) => t.id === id)!, messages: [{ role: "user", content: `question ${id}` }, { role: "assistant", content: `answer ${id}` }],
  }));
  vi.mocked(chat.getChatUsage).mockResolvedValue({ blocked: false, usage: [] });
  vi.mocked(chat.listWorkflowDrafts).mockImplementation(async () => [...drafts]);
  vi.mocked(chat.getWorkflowDraft).mockImplementation(async (id) => drafts.find((d) => d.workflow_id === id) ?? null);
  vi.mocked(chat.openChatStream).mockImplementation(async ({ body }, signal) => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
    signal.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
    turns.set(body.thread_id, {
      signal,
      say: async (...events) => {
        await act(async () => {
          for (const event of events) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
          await new Promise((r) => setTimeout(r, 0));
        });
      },
      end: async () => { await act(async () => { controller.close(); await new Promise((r) => setTimeout(r, 0)); }); },
    });
    return stream;
  });
});

async function openCopilot() {
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Dashboard /></SWRConfig>);
  fireEvent.click(screen.getByRole("button", { name: "Open Copilot" }));
  return screen.findByRole("list", { name: "Threads" });
}
const row = (id: string) => within(screen.getByRole("list", { name: "Threads" })).getByText(`Thread ${id}`).closest("li")!;
async function openThread(id: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Thread ${id}`) }));
  await screen.findByText(`answer ${id}`);
}
async function ask(id: string, text: string) {
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(turns.has(id)).toBe(true));
  return turns.get(id)!;
}

describe("threads", () => {
  it("opens on the history with statuses in words, and a click fills the main area", async () => {
    threads.push(thread("three", { status: "failed", error: "interrupted" }), thread("four", { status: "not_started" }), thread("five", { status: "working" }));
    await openCopilot();
    expect(screen.queryByLabelText("Message")).toBeNull();
    for (const [id, status] of [["one", "Finished"], ["two", "Waiting for you"], ["three", "Failed"], ["four", "Not started"], ["five", "Working"]]) {
      expect(within(row(id)).getByText(status)).toBeInTheDocument();
    }
    await openThread("one");
    expect(within(screen.getByRole("main")).getByRole("region", { name: "Chat" })).toBeInTheDocument();
    expect(row("two")).toBeInTheDocument();
  });

  it("goes on with an answer while other threads and panels are open", async () => {
    await openCopilot();
    await openThread("one");
    const first = await ask("one", "do it");
    expect(chat.openChatStream).toHaveBeenCalledWith({ path: "/chat", body: { message: "do it", thread_id: "one" } }, expect.anything());
    expect(screen.getByText(/closing or reloading this browser tab stops it/)).toBeInTheDocument();
    await openThread("two");
    const second = await ask("two", "and this");
    await first.say({ type: "token", content: "half " });
    expect(within(row("one")).getByText("Working")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open Agents" }));
    expect(screen.queryByRole("region", { name: "Chat" })).toBeNull();
    await first.say({ type: "token", content: "done" }, { type: "done", thread_id: "one" });
    await first.end();
    expect(first.signal.aborted).toBe(false);
    expect(second.signal.aborted).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Open Copilot" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Thread one/ }));
    expect(await screen.findByText("half done")).toBeInTheDocument();
    expect(within(row("two")).getByText("Working")).toBeInTheDocument();
  });

  it("says when the connection is lost before the answer is complete", async () => {
    await openCopilot();
    await openThread("one");
    const turn = await ask("one", "do it");
    await turn.say({ type: "token", content: "half" });
    await turn.end();
    expect(await screen.findByText(/connection was lost before the answer was complete/)).toBeInTheDocument();
  });

  it("answers the questions of a thread that waits", async () => {
    vi.mocked(chat.getChatThread).mockResolvedValue({ ...threads[1], messages: [], questions: ["Which team?"] });
    await openCopilot();
    fireEvent.click(screen.getByRole("button", { name: /^Thread two/ }));
    await screen.findByText("Which team?");
    fireEvent.change(screen.getByPlaceholderText("Your answer…"), { target: { value: "Sales" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(chat.openChatStream)
      .toHaveBeenCalledWith({ path: "/chat/resume", body: { thread_id: "two", answers: { "0": "Sales" } } }, expect.anything()));
    expect(screen.getByText("Context provided")).toBeInTheDocument();
  });

  it("takes a message instead of answers, and then no longer offers to answer", async () => {
    vi.mocked(chat.getChatThread).mockResolvedValue({ ...threads[1], messages: [], questions: ["Which team?"] });
    await openCopilot();
    fireEvent.click(screen.getByRole("button", { name: /^Thread two/ }));
    await screen.findByText("Which team?");
    await ask("two", "never mind");
    expect(screen.getByText("Which team?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
  });

  it("starts, renames and deletes one, asking first in the app", async () => {
    vi.mocked(chat.createChatThread).mockImplementation(async () => {
      const made = thread("new", { status: "not_started" });
      threads = [made, ...threads];
      return made;
    });
    // Kept, as a backend does: the list can be read again at any time.
    vi.mocked(chat.renameChatThread).mockImplementation(async (id, title) => {
      threads = threads.map((t) => (t.id === id ? { ...t, title } : t));
      return threads.find((t) => t.id === id)!;
    });
    vi.mocked(chat.deleteChatThread).mockImplementation(async (id) => { threads = threads.filter((t) => t.id !== id); });
    await openCopilot();
    fireEvent.click(within(screen.getByRole("complementary", { name: "Copilot" })).getByRole("button", { name: "New thread" }));
    expect(await screen.findByLabelText("Message")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Rename Thread one" }));
    fireEvent.change(screen.getByLabelText("Thread name"), { target: { value: "Billing" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(await screen.findByRole("button", { name: "Rename Billing" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete Thread new" }));
    const dialog = screen.getByRole("dialog", { name: "Delete this thread?" });
    expect(chat.deleteChatThread).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete thread" }));
    await waitFor(() => expect(screen.queryByLabelText("Message")).toBeNull());
    expect(chat.deleteChatThread).toHaveBeenCalledWith("new");
    expect(screen.getByTestId("screen-copilot")).toBeInTheDocument();
  });
});

describe("limits", () => {
  it("warns from 80% on, and blocks with the reset time while nothing typed is lost", async () => {
    vi.mocked(chat.getChatUsage).mockResolvedValue({ blocked: false, usage: [standing({})] });
    await openCopilot();
    await openThread("one");
    expect(await screen.findByText(/daily chat limit is 82% used \(41 of 50 messages\)/)).toBeInTheDocument();

    const blocked = standing({ state: "blocked", part: 1, used: { messages: 50, tokens: 0, cost_usd: 0 } });
    vi.mocked(chat.getChatUsage).mockResolvedValue({ blocked: true, usage: [blocked] });
    const turn = await ask("one", "one more");
    await turn.say({ type: "error", code: "chat_limit", message: "The limit is reached", resets_at: blocked.resets_at, usage: blocked });
    await turn.end();
    expect(await screen.findByText(/limit is used up \(50 of 50 messages\)\. New messages are possible from/)).toBeInTheDocument();
    expect(screen.getByLabelText("Message")).toHaveValue("one more");
    expect(screen.getByLabelText("Message")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });
});

describe("a workflow draft", () => {
  const pane = () => screen.findByRole("region", { name: "Workflow draft" });

  it("appears next to the chat as the agent edits it, with its messages at the steps", async () => {
    await openCopilot();
    await openThread("one");
    expect(screen.queryByRole("region", { name: "Workflow draft" })).toBeNull();
    const turn = await ask("one", "build it");
    drafts = [draft({ revision: 1, definition: definition("a") })];
    await turn.say(drafted(1, "Add the first step", "a", "a"));
    const shown = await pane();
    expect(within(shown).getByText("Draft, not live")).toBeInTheDocument();
    expect(await within(shown).findByText("Step a")).toBeInTheDocument();
    drafts = [draft({ revision: 2 })];
    await turn.say(drafted(2, "Add a node to resolve it", "b", "a", "b"));
    expect(await within(shown).findByText("Step b")).toBeInTheDocument();
    expect(within(await within(shown).findByTestId("draft-note-b")).getByText("Add a node to resolve it")).toBeInTheDocument();
    expect(within(shown).getByRole("button", { name: "Publish" })).toBeDisabled();

    threads[0] = thread("one", { workflows: ["inv"], updated_at: "2026-01-01T11:00:00Z" });
    await turn.say({ type: "done", thread_id: "one" });
    await turn.end();
    await waitFor(() => expect(within(shown).getByRole("button", { name: "Publish" })).toBeEnabled());
    expect(chat.publishWorkflowDraft).not.toHaveBeenCalled();
  });

  it("can be hidden, resized, and is found again with its thread", async () => {
    drafts = [draft()];
    threads[0] = thread("one", { workflows: ["inv"] });
    await openCopilot();
    await openThread("one");
    await pane();
    const divider = screen.getByRole("separator", { name: "Resize chat and canvas" });
    fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(divider).toHaveAttribute("aria-valuenow", "47");
    expect(localStorage.getItem("carrier-bridge.chat.split")).toBe("47");
    fireEvent.click(screen.getByRole("button", { name: "Hide canvas" }));
    expect(screen.queryByRole("region", { name: "Workflow draft" })).toBeNull();
    expect(screen.getByText(/Not live yet: this thread has a draft of "Invoices"/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show canvas" }));
    await pane();
  });

  it("goes live with Publish only, and asks before it overwrites a newer live version", async () => {
    drafts = [draft()];
    threads[0] = thread("one", { workflows: ["inv"] });
    await openCopilot();
    await openThread("one");
    vi.mocked(chat.publishWorkflowDraft).mockImplementationOnce(async () => {
      drafts = [draft({ live_changed: true })];
      throw new api.ApiError(409, "The live workflow changed");
    });
    fireEvent.click(within(await pane()).getByRole("button", { name: "Publish" }));
    const dialog = await screen.findByRole("dialog", { name: "The live workflow has changed" });
    expect(within(dialog).getByText("The live workflow changed")).toBeInTheDocument();
    expect(chat.publishWorkflowDraft).toHaveBeenLastCalledWith("inv", { revision: 3 });
    vi.mocked(chat.publishWorkflowDraft).mockImplementationOnce(async () => { drafts = []; });
    fireEvent.click(within(dialog).getByRole("button", { name: "Publish and overwrite" }));
    expect(await screen.findByText(/"Invoices" is published/)).toBeInTheDocument();
    expect(chat.publishWorkflowDraft).toHaveBeenLastCalledWith("inv", { revision: 3, overwrite: true });
  });

  it("does not publish a draft that was edited meanwhile", async () => {
    drafts = [draft()];
    threads[0] = thread("one", { workflows: ["inv"] });
    await openCopilot();
    await openThread("one");
    vi.mocked(chat.publishWorkflowDraft).mockImplementationOnce(async () => {
      drafts = [draft({ revision: 4 })];
      throw new api.ApiError(409, "outdated");
    });
    fireEvent.click(within(await pane()).getByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/The draft was edited meanwhile/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows why an invalid one cannot be published", async () => {
    drafts = [draft()];
    threads[0] = thread("one", { workflows: ["inv"] });
    await openCopilot();
    await openThread("one");
    vi.mocked(chat.publishWorkflowDraft).mockImplementationOnce(async () => {
      drafts = [draft({ problems: [{ severity: "error", workflow_id: "inv", step_id: "b", message: "has no prompt" }] })];
      throw new api.ApiError(422, "The workflow is not valid");
    });
    fireEvent.click(within(await pane()).getByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/Not published\. The workflow is not valid/)).toBeInTheDocument();
    const problems = screen.getByRole("list", { name: "Problems of the draft" });
    expect(problems).toHaveTextContent("Error in b: has no prompt");
    fireEvent.click(within(problems).getByRole("button", { name: "b" }));
    expect(screen.getByRole("heading", { name: "b" })).toBeInTheDocument();
  });

  it("is discarded after a question", async () => {
    drafts = [draft()];
    threads[0] = thread("one", { workflows: ["inv"] });
    await openCopilot();
    await openThread("one");
    fireEvent.click(within(await pane()).getByRole("button", { name: "Discard" }));
    drafts = [];
    fireEvent.click(within(screen.getByRole("dialog", { name: "Discard this draft?" })).getByRole("button", { name: "Discard draft" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Workflow draft" })).toBeNull());
    expect(chat.discardWorkflowDraft).toHaveBeenCalledWith("inv");
  });

  it("is found from the live workflow", async () => {
    drafts = [draft()];
    const live = { id: "inv", name: "Invoices", description: "", steps: definition("a").steps, can_edit: true };
    vi.mocked(api.fetchWorkflows).mockResolvedValue([live] as never);
    vi.mocked(api.getWorkflowDefinition).mockResolvedValue(live as never);
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Dashboard /></SWRConfig>);
    fireEvent.click(screen.getByRole("button", { name: "Open Workflows" }));
    fireEvent.click(await screen.findByText("Invoices"));
    fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
    await pane();
    expect(screen.getByRole("button", { name: "Back to Invoices" })).toBeInTheDocument();
  });
});
