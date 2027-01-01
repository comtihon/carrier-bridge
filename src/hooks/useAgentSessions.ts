"use client";

import { useCallback } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  getSessionFeatures, listAgentSessions, listSessionAgents, type AgentOffer, type SessionView,
} from "@/lib/agentSessionsApi";

const SESSIONS_KEY = "/chat2/sessions";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Failed to load");

export interface SessionsAvailability {
  /** Whether the caller has agent sessions; undefined until the backend has answered. */
  available: boolean | undefined;
  /** Why it is not known yet, when asking failed. */
  error: string | null;
  retry: () => void;
}

/** Asked once per page load, as `/me` is, and again only after a failure. */
export function useSessionsAvailable(): SessionsAvailability {
  const { data, error, mutate } = useSWR<string[], unknown>("/chat2/capabilities", getSessionFeatures, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
  });
  return {
    available: data && data.length > 0,
    error: data === undefined && error ? messageOf(error) : null,
    retry: () => void mutate(),
  };
}

/** The caller's sessions, those that need them first. */
export function useAgentSessions() {
  const { data, error, mutate } = useSWR<SessionView[], unknown>(SESSIONS_KEY, listAgentSessions, {
    refreshInterval: (sessions) => (sessions?.some((s) => s.state === "working") ? 5_000 : 15_000),
  });
  return { sessions: data, error: data === undefined && error ? messageOf(error) : null, reload: mutate };
}

/** Puts what is known of one session into the list, without waiting for the next refresh. */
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

/** The agents a session can be started with. */
export function useSessionAgents() {
  const { data, error } = useSWR<AgentOffer[], unknown>("/chat2/agents", listSessionAgents);
  return { agents: data, error: data === undefined && error ? messageOf(error) : null };
}
