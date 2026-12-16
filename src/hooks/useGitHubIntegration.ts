"use client";

import useSWR from "swr";
import { getGitHubPolicy, getGitHubSettings, listGitHubInstallations } from "@/lib/api";
import type { GitHubInstallation, GitHubPolicyView, GitHubSettings } from "@/lib/types";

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

/** Routing rules and auto-merge guards (super admin). */
export function useGitHubPolicy() {
  const { data, error, isLoading, mutate } = useSWR<GitHubPolicyView>("/integrations/github/policy", getGitHubPolicy, OPTIONS);
  return { policy: data ?? null, error, isLoading, mutate };
}
