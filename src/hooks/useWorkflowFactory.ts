"use client";

import { useRef } from "react";
import useSWR from "swr";
import { apiWorkflowToEditable } from "@/components/WorkflowEditor";
import { getWorkflowDefinition, listAgentSummaries, listRunners, listRuntimePools } from "@/lib/api";
import { pollAfter, readFactory, type FactorySnapshot } from "@/lib/factory/factoryFeed";
import type { RuntimeDirectory } from "@/lib/factory/stepLimits";

/** A save in another tab shows after this long; coming back from the editor shows it at once. */
const GRAPH_RELOAD_MS = 60_000;

/** The runs of a workflow, as they move. Stops while the page is hidden and never overlaps. */
export function useFactoryFeed(workflowId: string) {
  const last = useRef<{ workflowId: string; snapshot: FactorySnapshot } | null>(null);
  const { data, error, mutate } = useSWR<FactorySnapshot, unknown>(["workflow-factory", workflowId], async () => {
    const before = last.current?.workflowId === workflowId ? last.current.snapshot : undefined;
    const snapshot = await readFactory(workflowId, before);
    last.current = { workflowId, snapshot };
    return snapshot;
  }, { refreshInterval: pollAfter });
  return { snapshot: data, error, refresh: () => void mutate() };
}

/** The workflow as it is saved now; the editor's unsaved changes are not in it. */
export function useWorkflowGraph(workflowId: string) {
  const { data, error } = useSWR(
    ["workflow-graph", workflowId],
    async () => apiWorkflowToEditable(await getWorkflowDefinition(workflowId) as unknown as Record<string, unknown>),
    { refreshInterval: GRAPH_RELOAD_MS, revalidateOnFocus: false },
  );
  return { workflow: data, error: error as unknown };
}

const NOTHING_KNOWN: RuntimeDirectory = { agents: [], runners: [], pools: [] };

/** Where agents run, read once; what the caller may not list is left out. Only needed where something is limited. */
export function useRuntimeDirectory(needed: boolean): RuntimeDirectory {
  const { data } = useSWR<RuntimeDirectory>(needed ? "runtime-directory" : null, async () => {
    const [agents, runners, pools] = await Promise.all([
      listAgentSummaries().catch(() => []), listRunners().catch(() => []), listRuntimePools().catch(() => []),
    ]);
    return { agents, runners, pools };
  }, { revalidateOnFocus: false });
  return data ?? NOTHING_KNOWN;
}
