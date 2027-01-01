"use client";

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { useSWRConfig } from "swr";
import { CHAT_USAGE_KEY, DRAFTS_KEY, THREADS_KEY, draftKey } from "@/hooks/useChatThreads";
import { RUN_COUNTS_KEY } from "@/hooks/useWorkflowRows";
import { listChatThreads, type ChatThread, type ChatUsage, type WorkflowDraft, type WorkflowDraftSummary } from "@/lib/chatApi";
import { ChatSessions, type DraftEdit, type DraftEvent, type ThreadSession } from "@/lib/chatSessions";
import { withStandings } from "@/lib/chatUsage";

const ChatContext = createContext(new ChatSessions());
export const ChatSessionsProvider = ChatContext.Provider;

/** The draft as an event of the chat describes it, on top of what was known. */
function draftOf(event: DraftEvent, before: WorkflowDraft | null | undefined): WorkflowDraft {
  const { workflow_id, is_new, revision, definition } = event;
  return {
    live_changed: false,
    ...before,
    workflow_id, is_new, revision, definition,
    name: typeof definition.name === "string" && definition.name ? definition.name : workflow_id,
    notes: [...(before?.notes ?? []), { revision, text: event.message }],
    // They were about the revision before; read again when the turn ends.
    problems: [],
  };
}

/**
 * The conversations of this page, for the one component that lives as long as
 * the page does; it hands them down with `ChatSessionsProvider`.
 */
export function useChatSessionsRoot(): ChatSessions {
  const [sessions] = useState(() => new ChatSessions());
  const { mutate, cache } = useSWRConfig();

  useEffect(() => {
    const drafted = new Set<string>();
    return sessions.listen({
      // The Runs panel counts it at once.
      runStarted: () => void mutate((key) => Array.isArray(key) && key[0] === RUN_COUNTS_KEY),
      draftChanged: (event) => {
        const id = event.workflow_id;
        drafted.add(id);
        void mutate<WorkflowDraft | null>(draftKey(id), (before) => draftOf(event, before), { revalidate: false });
        const known = cache.get(DRAFTS_KEY)?.data as WorkflowDraftSummary[] | undefined;
        if (!known?.some((draft) => draft.workflow_id === id)) void mutate(DRAFTS_KEY);
      },
      usageSeen: (usage) =>
        void mutate<ChatUsage>(CHAT_USAGE_KEY, (before) => withStandings(before, usage), { revalidate: false }),
      turnEnded: async (threadId) => {
        void mutate(CHAT_USAGE_KEY);
        if (drafted.size > 0) void mutate(DRAFTS_KEY);
        for (const id of drafted) void mutate(draftKey(id));
        drafted.clear();
        // Read, not only marked stale: the panel that shows the list may be closed.
        const read = async () => (await mutate<ChatThread[]>(THREADS_KEY, () => listChatThreads(), { revalidate: false })
          .catch(() => undefined))?.find((t) => t.id === threadId);
        let thread = await read();
        // After Stop the backend needs a moment to notice the closed connection.
        for (let tries = 0; thread?.status === "working" && tries < 3; tries += 1) {
          await new Promise((resolve) => setTimeout(resolve, 1_500));
          thread = await read();
        }
        if (thread) sessions.settle(threadId, thread);
      },
    });
  }, [sessions, mutate, cache]);

  return sessions;
}

export function useChatSessions(): ChatSessions {
  return useContext(ChatContext);
}

export function useThreadSession(threadId: string): ThreadSession {
  const sessions = useChatSessions();
  const read = () => sessions.session(threadId);
  return useSyncExternalStore(sessions.subscribe, read, read);
}

/** One field of it, for what need not be drawn again with every word of an answer. */
export function useThreadSessionField<K extends keyof ThreadSession>(threadId: string, field: K): ThreadSession[K] {
  const sessions = useChatSessions();
  const read = () => sessions.session(threadId)[field];
  return useSyncExternalStore(sessions.subscribe, read, read);
}

/** What the latest turn changed in a draft. */
export function useDraftEdits(workflowId: string): DraftEdit[] {
  const sessions = useChatSessions();
  const read = () => sessions.draftEdits(workflowId);
  return useSyncExternalStore(sessions.subscribe, read, read);
}

/** Threads with the status this tab knows better than the list. */
export function useLiveThreads(threads: ChatThread[]): ChatThread[] {
  const sessions = useChatSessions();
  const read = () => sessions.statuses();
  const live = useSyncExternalStore(sessions.subscribe, read, read);
  return threads.map((thread) => (live[thread.id] ? { ...thread, ...live[thread.id] } : thread));
}

/** After a draft was published or discarded: it is gone everywhere on this page. */
export function useForgetDraft(): (workflowId: string) => void {
  const sessions = useChatSessions();
  const { mutate } = useSWRConfig();
  return useCallback((workflowId) => {
    sessions.forgetDraft(workflowId);
    void mutate<WorkflowDraft | null>(draftKey(workflowId), null, { revalidate: false });
    void mutate<WorkflowDraftSummary[]>(DRAFTS_KEY, (drafts) => drafts?.filter((d) => d.workflow_id !== workflowId));
  }, [sessions, mutate]);
}
