"use client";

import { useCallback } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  getChatThread, getChatUsage, isMissingRoute, listChatThreads, type ChatThread, type ChatThreadDetail, type ChatUsage,
} from "@/lib/chatApi";
import { getChatCapabilities, listChats, type Capabilities, type SessionView, type Visibility } from "@/lib/chatSessionsApi";

export const SESSIONS_KEY = "/chat2/sessions";
export const CHAT_USAGE_KEY = "/chat/usage";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Failed to load");
/** An older backend stays one: asking again would only fill its log. */
const retry = { shouldRetryOnError: (err: unknown) => !isMissingRoute(err) };

export interface ChatAvailability {
  /** Whether the chat is on for the caller; undefined until the backend has answered. */
  available: boolean | undefined;
  /** What the backend answered. */
  capabilities: Capabilities | undefined;
  /** Who a new chat can be open to. */
  visibilities: Visibility[];
  /** Whether it can have agents do work. */
  canWork: boolean;
  /** Why it is not known yet, when asking failed. */
  error: string | null;
  retry: () => void;
}

const NONE: Visibility[] = [];

/** Asked once per page load, as `/me` is, and again only after a failure. */
export function useChatAvailable(): ChatAvailability {
  const { data, error, mutate } = useSWR<Capabilities, unknown>("/chat2/capabilities", getChatCapabilities, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
  });
  return {
    available: data && (data.features ?? []).includes("assistant"),
    capabilities: data,
    visibilities: data?.visibility ?? NONE,
    canWork: !!data?.features?.includes("work"),
    error: data === undefined && error ? messageOf(error) : null,
    retry: () => void mutate(),
  };
}

/** The caller's chats, those that need them first. */
export function useChats() {
  const { data, error, mutate } = useSWR<SessionView[], unknown>(SESSIONS_KEY, listChats, {
    refreshInterval: (sessions) => (sessions?.some((s) => s.state === "working") ? 5_000 : 15_000),
  });
  return { sessions: data, error: data === undefined && error ? messageOf(error) : null, reload: mutate };
}

/** Puts what is known of one chat into the list, without waiting for the next refresh. */
export function useStoreSession(): (session: SessionView) => void {
  const { cache, mutate } = useSWRConfig();
  return useCallback((session: SessionView) => {
    const known = cache.get(SESSIONS_KEY)?.data as SessionView[] | undefined;
    // A list on its way will have it, and a change now would throw that away.
    if (!known) return;
    const before = known.find((s) => s.id === session.id);
    if (before && before.rev > session.rev) return;
    void mutate(
      SESSIONS_KEY,
      before ? known.map((s) => (s === before ? session : s)) : [session, ...known],
      // The state decides the order, which is the backend's.
      { revalidate: before?.state !== session.state },
    );
  }, [cache, mutate]);
}

/** Takes a chat out of the list that the caller cannot see any more. */
export function useForgetSession(): (id: string) => void {
  const { mutate } = useSWRConfig();
  return useCallback((id: string) => {
    void mutate<SessionView[]>(SESSIONS_KEY, (known) => known?.filter((s) => s.id !== id));
  }, [mutate]);
}

/** Conversations from before the chat had sessions, the latest first; none on a backend without them. */
export function useEarlierChats() {
  const { data, error } = useSWR<ChatThread[], unknown>("/chat/threads", listChatThreads, retry);
  return {
    // One nobody wrote in has nothing to read.
    threads: (data ?? []).filter((thread) => thread.status !== "not_started"),
    error: data === undefined && error && !isMissingRoute(error) ? messageOf(error) : null,
  };
}

export function useEarlierChat(id: string) {
  const { data, error, mutate } = useSWR<ChatThreadDetail, unknown>(`/chat/threads/${id}`, () => getChatThread(id), retry);
  return { thread: data, error: data === undefined && error ? messageOf(error) : null, reload: mutate };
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
