"use client";

import useSWR from "swr";
import {
  getAutocleanOverview, getAutocleanSettings, listAutocleanLog, listAutocleanTrash, listCleanPins,
} from "@/lib/autocleanApi";

const ONCE = { revalidateOnFocus: false, shouldRetryOnError: false };

/** The stored rules: undefined while loading, null on a carrier without automatic cleanup. */
export const useAutocleanSettings = () => useSWR("/autoclean/settings", getAutocleanSettings, ONCE);
export const useAutocleanOverview = () => useSWR("/autoclean", getAutocleanOverview, ONCE);
export const useAutocleanLog = () => useSWR("/autoclean/log", listAutocleanLog, ONCE);
export const useAutocleanTrash = () => useSWR("/autoclean/trash", listAutocleanTrash, ONCE);
/** What is never cleaned. Only super admins may ask, so `enabled` says whether to. */
export const useCleanPins = (enabled = true) => useSWR(enabled ? "/autoclean/pins" : null, listCleanPins, ONCE);
