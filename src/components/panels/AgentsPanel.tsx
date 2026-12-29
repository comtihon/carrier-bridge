"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Loader2, Plus, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import { deleteAgent, listAgentSummaries, type AgentSummary } from "@/lib/api";
import { builtinLast, isBuiltinAgent, roleAgents } from "@/lib/agentUsage";
import { PanelShell } from "./dock";
import { PrivateBadge, canEdit } from "../Visibility";
import { accessLabel } from "../ResourceGrants";
import { SourceBadge } from "../SourceBadge";
import { SystemItemsToggle } from "../SystemItemsToggle";
import { useSystemFilter } from "@/hooks/useSystemItems";
import { sourceSaveErrorMessage } from "@/lib/definitionRepos";

/**
 * Pre-configured agents: view, edit, add.
 *
 * Clicking an agent opens it in the centre editor rather than over the app — an
 * agent is a document worth keeping on screen, not a prompt to dismiss.
 *
 * The list is a summary: it holds the four fields drawn below and nothing else.
 * `onOpen` therefore hands out an id, and the caller fetches the full agent
 * before an editor is allowed to touch it.
 */
export function AgentsPanel({
  onClose, onOpen, onNew, selectedId, reloadToken,
}: {
  onClose: () => void;
  onOpen: (id: string) => void;
  onNew: () => void;
  selectedId?: string | null;
  /** Bumped by the centre editor after a save so the list refreshes. */
  reloadToken?: number;
}) {
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<AgentSummary | null>(null);
  const systemFilter = useSystemFilter("agents");
  const { includeSystem } = systemFilter;
  // The answer to an older question (system items shown or not) comes too late.
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    try {
      // Roles only: a machine's own agent (no prompt, added from the Runners
      // panel) is a runtime and is listed under Runtimes.
      const list = await listAgentSummaries({ includeSystem });
      if (request.current === current) setAgents(builtinLast(roleAgents(list)));
    } catch (err) {
      if (request.current !== current) return;
      setError(err instanceof Error ? err.message : "Failed to load agents");
    } finally {
      if (request.current === current) setLoading(false);
    }
  }, [includeSystem]);

  useEffect(() => { load(); }, [load, reloadToken]);

  const handleDelete = useCallback(async (agent: AgentSummary) => {
    setConfirming(null);
    try {
      await deleteAgent(agent.id);
      await load();
    } catch (err) {
      // Deleting a read-write repository's agent removes its file in git first.
      setError(sourceSaveErrorMessage(err, agent.source, "Delete failed"));
    }
  }, [load]);

  return (
    <>
      <PanelShell
        id="agents"
        onClose={onClose}
        actions={<>
          <SystemItemsToggle filter={systemFilter} items="agents" />
          <button onClick={onNew}
            title="New agent"
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-fuchsia-700 hover:bg-fuchsia-600 text-white text-[11px] font-semibold transition-colors">
            <Plus className="w-3 h-3" />New
          </button>
        </>}
      >
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loading && <p className="text-[10px] text-slate-500 text-center py-3">Loading…</p>}
          {error && (
            <p className="text-[10px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1">{error}</p>
          )}
          {!loading && !error && agents.length === 0 && (
            <div className="flex flex-col items-center justify-center h-32 gap-2 text-center">
              <p className="text-2xl">🤖</p>
              <p className="text-xs text-slate-500">No agents yet.</p>
            </div>
          )}
          {agents.map((a) => {
            const builtin = isBuiltinAgent(a);
            return (
            <div key={a.id}
              data-testid={`agent-${a.id}`}
              onClick={() => onOpen(a.id)}
              title={builtin ? "Built into carrier: any provider and model, on the workflow owner's runtime or inside carrier. Auto-workflows fall back to it when no pool agent fits. Read-only." : undefined}
              className={clsx(
                "group rounded-xl border px-3 py-2.5 cursor-pointer transition-all",
                selectedId === a.id
                  ? "border-fuchsia-600 bg-fuchsia-950/30"
                  : builtin
                    ? "border-amber-900/70 bg-amber-950/20 hover:border-amber-800 hover:bg-amber-950/40"
                    : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-800/40",
              )}>
              <div className="flex items-start gap-2">
                <Bot className={clsx("w-4 h-4 mt-0.5 shrink-0", builtin ? "text-amber-400" : "text-fuchsia-400")} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-xs font-semibold text-slate-200 truncate">{a.name || a.id}</p>
                    {builtin ? (
                      <span className="shrink-0 rounded-sm border border-amber-700/70 bg-amber-950/50 px-1 text-[9px] font-semibold uppercase tracking-wide text-amber-200">
                        built-in
                      </span>
                    ) : !a.managed_by && <PrivateBadge resource={a} />}
                    {a.managed_by && (
                      <span title="Shipped with an integration: it works when no agent of yours has the role. Integration admins only: they see and edit it."
                        className="shrink-0 rounded-sm border border-slate-700 bg-slate-800/60 px-1 text-[9px] text-slate-300">
                        shipped
                      </span>
                    )}
                    <SourceBadge source={a.source} />
                    {a.granted_access && (
                      <span
                        title={`Shared with you — ${accessLabel("agent", a.granted_access).toLowerCase()}`}
                        className="shrink-0 rounded-sm border border-sky-800 bg-sky-950/40 px-1 text-[9px] text-sky-300"
                      >
                        shared{a.granted_access === "read_write" ? " · editable" : ""}
                      </span>
                    )}
                  </div>
                  {a.description && (
                    <p className="text-[10px] text-slate-500 line-clamp-2 mt-0.5 leading-relaxed">{a.description}</p>
                  )}
                  <p className="text-[10px] text-slate-600 mt-1 font-mono">
                    {a.default_runtime}{a.default_runtime === "pool" && a.pool_id ? `: ${a.pool_id}` : ""}
                    {a.max_concurrency != null && (
                      <span title="Most runs of this agent at once; more queue"> · max {a.max_concurrency} at once</span>
                    )}
                    {!!a.roles?.length && <span title="Roles"> · {a.roles.join(", ")}</span>}
                  </p>
                </div>
                {!builtin && canEdit(a) && (
                  <button onClick={(e) => { e.stopPropagation(); setConfirming(a); }}
                    className="p-1 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100"
                    title="Delete">
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
            );
          })}
          {loading && agents.length > 0 && (
            <Loader2 className="w-3 h-3 mx-auto text-slate-600 animate-spin" />
          )}
        </div>
      </PanelShell>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setConfirming(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-5 max-w-xs w-full mx-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-semibold text-slate-100 mb-1">Delete agent?</p>
            <p className="text-xs text-slate-400 mb-4">
              <span className="font-mono text-slate-300">{confirming.name || confirming.id}</span> will be permanently removed.
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setConfirming(null)}
                className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors">
                Cancel
              </button>
              <button onClick={() => handleDelete(confirming)}
                className="px-3 py-1.5 text-xs rounded-lg bg-red-700 text-white hover:bg-red-600 transition-colors">
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
