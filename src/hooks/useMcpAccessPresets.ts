"use client";

import { useCallback } from "react";
import useSWR from "swr";
import { listMcpAccessPresets } from "@/lib/api";
import type { McpAccessCatalogue } from "@/lib/types";
import { serverInfo, type McpServerInfo } from "@/lib/mcpAccess";

/**
 * The MCP access catalogue (presets per server, the GitHub App's
 * permissions) behind one shared SWR key. A backend without the endpoint (or
 * one that fails) gets the built-in fallback, so the controls work either way.
 */
export function useMcpAccessPresets() {
  const { data, error, isLoading } = useSWR<McpAccessCatalogue | null>(
    "/integrations/mcp/access-presets",
    listMcpAccessPresets,
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const infoFor = useCallback(
    (name: string, auth?: string | null): McpServerInfo => serverInfo(data, name, auth),
    [data],
  );
  return { infoFor, loading: isLoading, fallback: data === null || !!error };
}
