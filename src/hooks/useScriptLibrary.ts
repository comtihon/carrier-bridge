"use client";

import useSWR from "swr";
import { aiSearchAvailable, getScriptBackup, getScriptUsage, listScriptUsage, searchScripts } from "@/lib/libraryApi";

export const AI_SEARCH_KEY = "/scripts/ai-search";
/** Every list of the library, whatever was searched for. */
export const isScriptListKey = (key: unknown) => Array.isArray(key) && key[0] === "/scripts";

const QUIET = { revalidateOnFocus: false, shouldRetryOnError: false } as const;

/** The scripts that match `query`; the ones found before stay while it loads. */
export function useScripts(query: string) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    ["/scripts", query], () => searchScripts(query), { ...QUIET, keepPreviousData: true },
  );
  return { scripts: data ?? [], error, isLoading, isValidating, reload: mutate };
}

export function useAiSearchAvailable(): boolean {
  return useSWR(AI_SEARCH_KEY, aiSearchAvailable, QUIET).data ?? false;
}

/** Which workflows use which script. Without an answer (older backend) the cards say nothing about it. */
export function useAllScriptUsage() {
  const { data, mutate } = useSWR("/statistics/scripts", listScriptUsage, QUIET);
  return { usage: data?.scripts ?? null, reload: mutate };
}

export function useScriptFacts(id: string) {
  const usage = useSWR(["/statistics/scripts", id], () => getScriptUsage(id), QUIET);
  const backup = useSWR(["/backup-state", "script", id], () => getScriptBackup(id), QUIET);
  return { usage: usage.data ?? null, backup: backup.data ?? null, reload: () => { void usage.mutate(); void backup.mutate(); } };
}
