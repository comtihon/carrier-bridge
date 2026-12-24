"use client";

import useSWR from "swr";
import { getGitHubPolicy, getGitHubSettings, listGitHubAppNames, listGitHubApps, listGitHubInstallations } from "@/lib/api";
import type { GitHubAppsView, GitHubInstallation, GitHubPolicyView, GitHubSettings } from "@/lib/types";

const OPTIONS = { revalidateOnFocus: false } as const;

/** The GitHub App settings in effect (super admin). */
export function useGitHubSettings() {
  const { data, error, isLoading, mutate } = useSWR<GitHubSettings>("/integrations/github", getGitHubSettings, OPTIONS);
  return { settings: data ?? null, error, isLoading, mutate };
}

/** Installations carrier is connected to (super admin). */
export function useGitHubInstallations() {
  const { data, error, isLoading, mutate } = useSWR<GitHubInstallation[]>(
    "/integrations/github/installations", listGitHubInstallations, OPTIONS,
  );
  return { installations: data ?? [], error, isLoading, reload: mutate };
}

/** Apps besides the main one (super admin); `view` is null on an older backend. */
export function useGitHubApps() {
  const { data, error, isLoading, mutate } = useSWR<GitHubAppsView | null>("/integrations/github/apps", listGitHubApps, OPTIONS);
  return { view: data, error, isLoading, mutate };
}

/** Names a `github` step may choose from: undefined until loaded, null on an older backend. */
export function useGitHubAppNames() {
  const { data, error } = useSWR<string[] | null>(
    "/integrations/github/app-names", listGitHubAppNames, { ...OPTIONS, shouldRetryOnError: false },
  );
  return { names: data, error };
}

/** Routing rules and auto-merge guards (super admin). */
export function useGitHubPolicy() {
  const { data, error, isLoading, mutate } = useSWR<GitHubPolicyView>("/integrations/github/policy", getGitHubPolicy, OPTIONS);
  return { policy: data ?? null, error, isLoading, mutate };
}
