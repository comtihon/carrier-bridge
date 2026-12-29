"use client";

import useSWR from "swr";
import { isApiStatus, listAgentRoles, listAgentSummaries } from "@/lib/api";

/** What a carrier without a list of roles is taken to have, besides the roles in use. */
export const DEFAULT_ROLES = ["coder", "reviewer", "validator", "researcher"];

async function offeredRoles(): Promise<string[]> {
  try {
    // One that is only in use, not listed, would be refused for another agent.
    return (await listAgentRoles()).filter((role) => role.listed).map((role) => role.name);
  } catch (err) {
    if (!isApiStatus(err, 404)) throw err;
  }
  const used = (await listAgentSummaries()).flatMap((agent) => agent.roles ?? []);
  return [...DEFAULT_ROLES, ...[...new Set(used)].filter((role) => !DEFAULT_ROLES.includes(role)).sort()];
}

/** The roles an agent can be given. */
export function useAgentRoles(): string[] {
  const { data } = useSWR("/agents/roles", offeredRoles, { revalidateOnFocus: false, shouldRetryOnError: false });
  return data ?? DEFAULT_ROLES;
}
