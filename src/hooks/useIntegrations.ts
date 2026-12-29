"use client";

import useSWR from "swr";
import {
  fetchWorkflows, getGbrainSettings, getGitHubSettings, getIntegrationDependents, getSentrySettings, isApiStatus,
} from "@/lib/api";
import { workflowsUsingIntegration } from "@/lib/resourceUsage";
import type { IntegrationDependents } from "@/lib/types";

/** The integrations this UI has a page for, in the order they are shown. */
export type IntegrationId = "github" | "sentry" | "gbrain";

/** What the settings of every integration have in common. */
interface CommonSettings {
  configured: boolean;
  source: "env" | "ui" | null;
  env_configured: boolean;
  editable: boolean;
  status: "not_configured" | "unavailable" | "ok" | string;
  detail: string | null;
}

export interface IntegrationState {
  settings: CommonSettings | null;
  /** Null on a backend that cannot turn integrations off. */
  dependents: IntegrationDependents | null;
}

const SETTINGS: Record<IntegrationId, () => Promise<CommonSettings>> = {
  github: getGitHubSettings,
  sentry: getSentrySettings,
  gbrain: getGbrainSettings,
};

/** `settings: null` when the backend does not have this integration. */
async function loadState(id: IntegrationId): Promise<IntegrationState> {
  const [settings, dependents] = await Promise.all([
    SETTINGS[id]().catch((err) => {
      if (isApiStatus(err, 404)) return null;
      throw err;
    }),
    // Without it an integration still shows and opens; it only cannot be turned off here.
    getIntegrationDependents(id).catch(() => null),
  ]);
  return { settings, dependents };
}

/** An integration as the list shows it. Read again on every visit: its page changes it. */
export function useIntegration(id: IntegrationId) {
  const { data, error, mutate } = useSWR<IntegrationState>(`/integrations/${id}/state`, () => loadState(id), {
    revalidateOnFocus: false, dedupingInterval: 0,
  });
  return { state: data ?? null, error: error as Error | undefined, reload: mutate };
}

export type Dependents = Pick<IntegrationDependents, "workflows" | "agents">;

/** What stops working without the integration; an older backend leaves it to the workflows the caller sees. */
export async function loadIntegrationDependents(id: string): Promise<Dependents> {
  const known = await getIntegrationDependents(id);
  if (known) return known;
  const workflows = workflowsUsingIntegration(await fetchWorkflows(), id);
  return { workflows: workflows.map(({ id: workflow, name }) => ({ id: workflow, name })), agents: [] };
}
