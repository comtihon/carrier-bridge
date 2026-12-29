"use client";

import useSWR from "swr";
import { getRunner, listAgentSummaries, type AgentSummary, type Runner } from "@/lib/api";

const NO_AGENTS: AgentSummary[] = [];

/** One machine, read again often enough to follow its state and quota. */
export function useRuntime(id: string) {
  const { data, error, mutate } = useSWR<Runner>(`/acp/runners/${id}`, () => getRunner(id), { refreshInterval: 15_000 });
  return { runner: data ?? null, error: error as Error | undefined, reload: mutate };
}

/** The agents of carrier in brief; `agents` stays empty when they cannot be read. */
export function useAgentSummaries() {
  const { data, error, mutate } = useSWR<AgentSummary[]>("/agents?view=summary", listAgentSummaries, { revalidateOnFocus: false });
  return { agents: data ?? NO_AGENTS, isReady: data !== undefined || error !== undefined, reload: mutate };
}
