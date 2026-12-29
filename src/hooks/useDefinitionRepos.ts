"use client";

import useSWR from "swr";
import { listDefinitionRepos, supportsRepoBackup, type DefinitionRepo } from "@/lib/api";

const NO_REPOS: DefinitionRepo[] = [];

/** While a repository syncs, look again this often so its status settles on screen. */
const SYNCING_REFRESH_MS = 3_000;

/** The definition repositories (super admins), behind one shared SWR key. */
export function useDefinitionRepos() {
  const { data, error, isLoading, mutate } = useSWR<DefinitionRepo[]>(
    "/definition-repos",
    listDefinitionRepos,
    {
      revalidateOnFocus: false,
      refreshInterval: (latest) =>
        latest?.some((r) => r.status?.state === "syncing") ? SYNCING_REFRESH_MS : 0,
    },
  );
  return { repos: data ?? NO_REPOS, error: error as Error | undefined, isLoading, reload: mutate };
}

/** Whether repositories have a "Source of truth" here: they say so, or, with none yet, the backend is asked. */
export function useSourceOfTruthSupport(repos: DefinitionRepo[], isLoading: boolean): boolean {
  const { data } = useSWR(!isLoading && repos.length === 0 ? "/backup-state?support" : null, supportsRepoBackup, {
    revalidateOnFocus: false, shouldRetryOnError: false,
  });
  return repos.some((r) => r.source_of_truth !== undefined) || (repos.length === 0 && data === true);
}
