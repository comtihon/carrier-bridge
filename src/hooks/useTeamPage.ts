"use client";

import useSWR from "swr";
import { fetchWorkflows, listAgentSummaries, listEventSummaries, listScriptSummaries, listTeams, type Team } from "@/lib/api";
import type { VisibleResources } from "@/lib/teamResources";

/** The teams the caller may open: every one for super admins, else their own. */
export function useVisibleTeams() {
  const { data, error } = useSWR<Team[], Error>("/teams", listTeams, { revalidateOnFocus: false });
  return { teams: data, error: error?.message ?? null };
}

/** Everything the caller may see that a team can share. A list that fails is empty, the others still show. */
export function useVisibleResources() {
  const { data } = useSWR<VisibleResources>("/team-page/resources", async () => {
    const orEmpty = <T,>(list: Promise<T[]>) => list.catch(() => []);
    const [agents, workflows, scripts, events] = await Promise.all([
      orEmpty(listAgentSummaries()), orEmpty(fetchWorkflows()), orEmpty(listScriptSummaries()), orEmpty(listEventSummaries()),
    ]);
    return { agents, workflows, scripts, events };
  }, { revalidateOnFocus: false });
  return data;
}
