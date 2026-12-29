"use client";

import useSWR from "swr";
import {
  getChatUsage, getWorkflowDraft, isMissingRoute, listChatThreads, listWorkflowDrafts,
  type ChatThread, type ChatUsage, type WorkflowDraft, type WorkflowDraftSummary,
} from "@/lib/chatApi";

export const THREADS_KEY = "/chat/threads";
export const DRAFTS_KEY = "/drafts/workflows";
export const CHAT_USAGE_KEY = "/chat/usage";
export const draftKey = (workflowId: string) => `${DRAFTS_KEY}/${workflowId}`;

/** An older backend stays one: asking again would only fill its log. */
const retry = { shouldRetryOnError: (err: unknown) => !isMissingRoute(err) };

/** False on a backend without the feature; undefined until it answered. */
function supportOf(data: unknown, error: unknown): boolean | undefined {
  return data !== undefined ? true : isMissingRoute(error) ? false : undefined;
}

/** The caller's conversations, the latest first. */
export function useChatThreads() {
  const { data, error, mutate } = useSWR<ChatThread[], unknown>(THREADS_KEY, listChatThreads, {
    ...retry,
    // Also for one that works in another tab, which nothing here hears of.
    refreshInterval: (threads) => (threads?.some((t) => t.status === "working") ? 5_000 : 0),
  });
  return {
    threads: data ?? [],
    supported: supportOf(data, error),
    error: data === undefined && error && !isMissingRoute(error) ? (error instanceof Error ? error.message : "Failed to load") : null,
    reload: mutate,
  };
}

/** The caller's workflow drafts; empty on a backend without them. */
export function useWorkflowDrafts(): WorkflowDraftSummary[] {
  const { data } = useSWR<WorkflowDraftSummary[], unknown>(DRAFTS_KEY, listWorkflowDrafts, retry);
  return data ?? [];
}

/** One draft; `draft` is null when there is none (any more). */
export function useWorkflowDraft(workflowId: string) {
  const { data, error, mutate } = useSWR<WorkflowDraft | null, unknown>(draftKey(workflowId), () => getWorkflowDraft(workflowId));
  return { draft: data, error: data === undefined && error ? (error instanceof Error ? error.message : "Failed to load") : null, reload: mutate };
}

/** How much of their caps the caller and their team used; undefined when unknown. */
export function useChatUsage(): ChatUsage | undefined {
  const { data } = useSWR<ChatUsage, unknown>(CHAT_USAGE_KEY, getChatUsage, {
    ...retry,
    // Blocked: notice the reset, or a raised cap.
    refreshInterval: (usage) => (usage?.blocked ? 60_000 : 0),
  });
  return data;
}
