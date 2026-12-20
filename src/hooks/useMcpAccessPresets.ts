"use client";

import { useCallback } from "react";
import useSWR from "swr";
import { listMcpAccessPresets } from "@/lib/api";
import type { McpServerPresets } from "@/lib/types";
import { fallbackServerPresets } from "@/lib/mcpAccess";

/**
 * MCP access presets per server, behind one shared SWR key. A backend without
 * the endpoint (or one that fails) gets the built-in copy, so the access
 * controls work either way.
 */
export function useMcpAccessPresets() {
  const { data, error, isLoading } = useSWR<McpServerPresets[] | null>(
    "/integrations/mcp/access-presets",
    listMcpAccessPresets,
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const presetsFor = useCallback(
    (name: string, auth?: string | null): McpServerPresets => {
      const found = data?.find((p) => p.name === name);
      return found ?? fallbackServerPresets(name, auth);
    },
    [data],
  );
  return { presetsFor, loading: isLoading, fallback: data === null || !!error };
}
