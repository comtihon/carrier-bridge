"use client";

import useSWR from "swr";
import { listAgentSummaries, listRunners, listRuntimePools, listTeams, listUsers } from "@/lib/api";
import { getAllChatUsage, getChatSettings, isMissingRoute, listChatTools } from "@/lib/chatApi";

const once = { revalidateOnFocus: false, shouldRetryOnError: false };

/** The `chat` settings; `supported` is false on a backend without them. */
export function useChatSettings() {
  // Not again on focus: that would pull the form away under the admin.
  const { data, error, mutate } = useSWR("/settings/chat", getChatSettings, { ...once, revalidateOnReconnect: false });
  return {
    section: data,
    supported: !isMissingRoute(error),
    error: data === undefined && error ? (error instanceof Error ? error.message : "Failed to load") : null,
    reload: mutate,
  };
}

/** What the form offers to choose from. A list that fails to load stays undefined. */
export function useChatSettingsChoices() {
  const { data: tools } = useSWR("/chat/tools", listChatTools, once);
  const { data: usage } = useSWR("/chat/usage/all", getAllChatUsage, once);
  const { data: teams } = useSWR("chat-settings/teams", listTeams, once);
  const { data: users } = useSWR("chat-settings/users", listUsers, once);
  return { tools, usage, teams, users };
}

/** Where a chat can run: agents, machines and pools. */
export function useEngineChoices() {
  const { data: agents } = useSWR("chat-settings/agents", listAgentSummaries, once);
  const { data: runners } = useSWR("chat-settings/runners", listRunners, once);
  const { data: pools } = useSWR("chat-settings/pools", listRuntimePools, once);
  return { agents: agents ?? [], runners: runners ?? [], pools: pools ?? [] };
}
