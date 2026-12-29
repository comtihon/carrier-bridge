/**
 * What the chat threads of this browser tab are doing.
 *
 * The backend ends a turn when its connection closes, so the streams are read
 * here and not in a component: opening another thread, panel or item only
 * stops showing an answer. Several threads can work at the same time. Only
 * Stop, deleting the thread, a reload or closing the tab ends one.
 */
import {
  getChatThread, openChatStream,
  type ChatStreamRequest, type ChatThread, type ChatThreadDetail, type DraftChange, type ThreadStatus, type UsageStanding,
} from "./chatApi";
import { readChatEvents, type ChatEvent } from "./chatEvents";

export interface ThreadMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  /** Names of the tools it used. */
  tools?: string[];
  /** Runs it started. */
  runs?: Array<{ run_id: string; workflow_name: string }>;
  questions?: { list: string[]; answers?: Record<string, string> };
  /** Why the answer ended early. */
  error?: string;
}

export interface ThreadSession {
  messages: ThreadMessage[];
  /** The conversation has been read from the backend (or began here). */
  loaded: boolean;
  loading: boolean;
  loadError: string | null;
  /** An answer is arriving in this tab. */
  streaming: boolean;
  /** `updated_at` of the thread the messages stand for. */
  syncedAt: string | null | undefined;
  /** What this tab knows before the thread list says it. */
  status: { status: ThreadStatus; error: string | null } | null;
  /** Workflows drafted since the page was loaded, the latest first. */
  draftIds: string[];
  /** A message the backend did not take, to go back into the input. */
  refused: { text: string; reason: string } | null;
}

/** One edit of a workflow draft, as the chat made it. */
export interface DraftEdit {
  revision: number;
  message: string;
  changes: DraftChange[];
}

export type DraftEvent = Extract<ChatEvent, { type: "workflow_draft" }>;

export interface ChatSessionsListener {
  runStarted?: (runId: string) => void;
  draftChanged?: (event: DraftEvent) => void;
  usageSeen?: (usage: UsageStanding[]) => void;
  /** A turn ended, however it did. */
  turnEnded?: (threadId: string) => void;
}

const NEW_SESSION: ThreadSession = {
  messages: [], loaded: false, loading: false, loadError: null, streaming: false,
  syncedAt: undefined, status: null, draftIds: [], refused: null,
};
const NO_EDITS: DraftEdit[] = [];

export const INTERRUPTED = "The connection was lost before the answer was complete.";
export const STOPPED = "Stopped.";

function textOf(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Something went wrong.";
}

function storedMessages(detail: ChatThreadDetail): ThreadMessage[] {
  const messages: ThreadMessage[] = detail.messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m, i) => ({
      id: `stored-${i}`, role: m.role as ThreadMessage["role"], content: m.content,
      ...(m.tools?.length ? { tools: m.tools } : {}),
    }))
    .filter((m) => m.content || m.tools);
  if (detail.questions?.length) {
    messages.push({ id: "stored-questions", role: "assistant", content: "", questions: { list: detail.questions } });
  }
  return messages;
}

export class ChatSessions {
  private sessions = new Map<string, ThreadSession>();
  private edits = new Map<string, DraftEdit[]>();
  private aborts = new Map<string, AbortController>();
  private statusView: Readonly<Record<string, { status: ThreadStatus; error: string | null }>> = {};
  private subscribers = new Set<() => void>();
  private listener: ChatSessionsListener = {};
  private nextId = 0;

  readonly subscribe = (onChange: () => void): (() => void) => {
    this.subscribers.add(onChange);
    return () => { this.subscribers.delete(onChange); };
  };

  listen(listener: ChatSessionsListener): () => void {
    this.listener = listener;
    return () => { if (this.listener === listener) this.listener = {}; };
  }

  session(threadId: string): ThreadSession {
    return this.sessions.get(threadId) ?? NEW_SESSION;
  }

  /** Statuses this tab knows better than the thread list; the same object until one changes. */
  statuses() {
    return this.statusView;
  }

  /** What the latest turn changed in a draft. */
  draftEdits(workflowId: string): DraftEdit[] {
    return this.edits.get(workflowId) ?? NO_EDITS;
  }

  private notify() {
    for (const onChange of [...this.subscribers]) onChange();
  }

  private update(threadId: string, change: Partial<ThreadSession>) {
    this.sessions.set(threadId, { ...this.session(threadId), ...change });
    if ("status" in change) {
      this.statusView = Object.fromEntries(
        [...this.sessions].flatMap(([id, { status }]) => (status ? [[id, status]] : [])),
      );
    }
    this.notify();
  }

  private updateMessage(threadId: string, messageId: string, change: (message: ThreadMessage) => ThreadMessage) {
    this.update(threadId, {
      messages: this.session(threadId).messages.map((m) => (m.id === messageId ? change(m) : m)),
    });
  }

  // ── Reading a thread ──────────────────────────────────────────────────────

  /** Read the conversation when what is here is not what the thread list speaks of. */
  sync(thread: Pick<ChatThread, "id" | "updated_at">): void {
    const { streaming, loading, loaded, loadError, status, syncedAt } = this.session(thread.id);
    if (streaming || loading || status) return;
    if ((loaded || loadError) && syncedAt === (thread.updated_at ?? null)) return;
    void this.load(thread.id, thread.updated_at ?? null);
  }

  async load(threadId: string, updatedAt: string | null = this.session(threadId).syncedAt ?? null): Promise<void> {
    this.update(threadId, { loading: true, loadError: null });
    try {
      const detail = await getChatThread(threadId);
      // An answer that began meanwhile is newer than what was read.
      if (this.session(threadId).streaming) return this.update(threadId, { loading: false });
      this.update(threadId, { messages: storedMessages(detail), loaded: true, loading: false, syncedAt: updatedAt });
    } catch (err) {
      this.update(threadId, { loading: false, loadError: textOf(err), syncedAt: updatedAt });
    }
  }

  /** The thread list was read after a turn ended: it speaks for the thread again. */
  settle(threadId: string, thread: Pick<ChatThread, "updated_at">): void {
    if (!this.sessions.has(threadId) || this.session(threadId).streaming) return;
    this.update(threadId, { status: null, syncedAt: thread.updated_at ?? null });
  }

  /** Renamed here: the new date does not mean new messages. */
  renamed(thread: ChatThread): void {
    if (this.session(thread.id).loaded) this.update(thread.id, { syncedAt: thread.updated_at ?? null });
  }

  /** The thread was deleted. */
  forget(threadId: string): void {
    this.aborts.get(threadId)?.abort();
    this.sessions.delete(threadId);
    this.statusView = Object.fromEntries(Object.entries(this.statusView).filter(([id]) => id !== threadId));
    this.notify();
  }

  /** The draft was published or discarded. */
  forgetDraft(workflowId: string): void {
    this.edits.delete(workflowId);
    for (const [id, session] of this.sessions) {
      if (session.draftIds.includes(workflowId)) {
        this.sessions.set(id, { ...session, draftIds: session.draftIds.filter((d) => d !== workflowId) });
      }
    }
    this.notify();
  }

  /** The refused message is back in the input; why it was refused stays. */
  refusedTextTaken(threadId: string): void {
    const { refused } = this.session(threadId);
    if (refused) this.update(threadId, { refused: { ...refused, text: "" } });
  }

  // ── Turns ─────────────────────────────────────────────────────────────────

  send(threadId: string, text: string): Promise<void> {
    const before = this.session(threadId).messages;
    // Questions passed over by a message can no longer be answered.
    const closed = before.map((m) => (m.questions && !m.questions.answers
      ? { ...m, content: [m.content, ...m.questions.list].filter(Boolean).join("\n\n"), questions: undefined } : m));
    return this.turn(threadId, { path: "/chat", body: { message: text, thread_id: threadId } },
      [...closed, { id: this.newId(), role: "user", content: text }],
      (reason) => ({ messages: before, refused: { text, reason } }));
  }

  answer(threadId: string, messageId: string, answers: Record<string, string>): Promise<void> {
    const before = this.session(threadId).messages;
    return this.turn(threadId, { path: "/chat/resume", body: { thread_id: threadId, answers } },
      before.map((m) => (m.id === messageId && m.questions ? { ...m, questions: { ...m.questions, answers } } : m)),
      () => ({ messages: before }));
  }

  stop(threadId: string): void {
    this.aborts.get(threadId)?.abort();
  }

  private newId(): string {
    this.nextId += 1;
    return `live-${this.nextId}`;
  }

  private async turn(
    threadId: string, request: ChatStreamRequest, messages: ThreadMessage[],
    undo: (reason: string) => Partial<ThreadSession>,
  ): Promise<void> {
    if (this.session(threadId).streaming) return;
    const abort = new AbortController();
    this.aborts.set(threadId, abort);
    const answerId = this.newId();
    this.update(threadId, {
      messages: [...messages, { id: answerId, role: "assistant", content: "", streaming: true }],
      loaded: true, streaming: true, refused: null, status: { status: "working", error: null },
    });
    // The first edit of a draft in this turn replaces what the last turn changed.
    const drafted = new Set<string>();
    let end: { status: ThreadStatus; error: string | null } | null = null;
    let refused: Partial<ThreadSession> | null = null;
    try {
      for await (const event of readChatEvents(await openChatStream(request, abort.signal))) {
        if (abort.signal.aborted) break;
        switch (event.type) {
          case "token":
            this.updateMessage(threadId, answerId, (m) => ({ ...m, content: m.content + event.content }));
            break;
          case "workflow_started":
            this.updateMessage(threadId, answerId, (m) => ({
              ...m, runs: [...(m.runs ?? []), { run_id: event.run_id, workflow_name: event.workflow_name }],
            }));
            this.listener.runStarted?.(event.run_id);
            break;
          case "ask_context":
            this.updateMessage(threadId, answerId, (m) => ({ ...m, questions: { list: event.questions } }));
            end = { status: "waiting_for_input", error: null };
            break;
          case "workflow_draft":
            this.drafted(threadId, event, !drafted.has(event.workflow_id));
            drafted.add(event.workflow_id);
            break;
          case "usage_warning":
            this.listener.usageSeen?.(event.usage);
            break;
          case "done":
            end = { status: "finished", error: null };
            break;
          case "error":
            if (event.usage) this.listener.usageSeen?.([event.usage]);
            if (event.code === "chat_limit") refused = undo(event.message);
            else end = { status: "failed", error: event.message };
            break;
        }
      }
      if (!refused) end ??= { status: "failed", error: abort.signal.aborted ? STOPPED : INTERRUPTED };
    } catch (err) {
      end = { status: "failed", error: abort.signal.aborted ? STOPPED : textOf(err) };
    }
    if (this.aborts.get(threadId) === abort) this.aborts.delete(threadId);
    // Deleted meanwhile.
    if (!this.sessions.has(threadId)) return;
    if (refused) {
      this.update(threadId, { streaming: false, status: null, ...refused });
    } else {
      const error = end?.status === "failed" ? end.error : null;
      this.updateMessage(threadId, answerId, (m) => ({ ...m, streaming: false, ...(error ? { error } : {}) }));
      this.update(threadId, { streaming: false, status: end });
    }
    this.listener.turnEnded?.(threadId);
  }

  private drafted(threadId: string, event: DraftEvent, first: boolean) {
    const id = event.workflow_id;
    const edit: DraftEdit = { revision: event.revision, message: event.message, changes: event.changes ?? [] };
    this.edits.set(id, first ? [edit] : [...this.draftEdits(id), edit]);
    this.listener.draftChanged?.(event);
    this.update(threadId, { draftIds: [id, ...this.session(threadId).draftIds.filter((d) => d !== id)] });
  }
}
