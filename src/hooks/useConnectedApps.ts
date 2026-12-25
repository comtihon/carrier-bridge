"use client";

import useSWR from "swr";
import { listConnectedApps, type ConnectedApp } from "@/lib/api";

const NO_APPS: ConnectedApp[] = [];

/** The apps connected to carrier, behind one shared SWR key. */
export function useConnectedApps() {
  const { data, error, isLoading, mutate } = useSWR<ConnectedApp[]>("/apps", listConnectedApps, {
    revalidateOnFocus: false,
  });
  return { apps: data ?? NO_APPS, error: error as Error | undefined, isLoading, reload: mutate };
}
