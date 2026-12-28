"use client";

import useSWR from "swr";
import { getIntegrationSetups } from "@/lib/api";
import type { IntegrationSetupsView } from "@/lib/types";

/** What an integration offers to set up (super admin); `view` is null when it offers nothing. */
export function useIntegrationSetups(integration: string) {
  const { data, error, mutate } = useSWR<IntegrationSetupsView | null>(
    `/integrations/${integration}/setups`, () => getIntegrationSetups(integration),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  return { view: data, error: error as unknown, reload: mutate };
}
