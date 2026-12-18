"use client";

import useSWR from "swr";
import { listDefinitionRepos, type DefinitionRepo } from "@/lib/api";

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
