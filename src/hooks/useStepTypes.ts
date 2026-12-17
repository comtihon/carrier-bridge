"use client";

import { useMemo } from "react";
import useSWR from "swr";
import { listStepTypes } from "@/lib/api";

/**
 * The backend's step-type catalogue behind one shared SWR key. `available` is
 * the set of offered types, or null while loading / when the backend has no
 * catalogue — integration nodes are then not offered.
 */
export function useStepTypes() {
  const { data, mutate } = useSWR("/step-types", listStepTypes, { revalidateOnFocus: false });
  const available = useMemo(() => (data ? new Set(data.map((t) => t.type)) : null), [data]);
  return { stepTypes: data ?? null, available, reload: mutate };
}
