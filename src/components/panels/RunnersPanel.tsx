"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, Laptop, Loader2, Plus } from "lucide-react";
import { clsx } from "clsx";
import { listRunners, type CurrentUser, type Runner } from "@/lib/api";
import { runnerAgentStatus, runnerStatus } from "@/lib/availability";
import { agentDisplayName, proxyUpdateText } from "@/lib/runners";
import { PanelOrSection } from "./dock";
import { VisibilityBadge, useCurrentUser } from "../Visibility";
import { SourceBadge } from "../SourceBadge";
import { AgentStatusLine, StatusDot, StatusText } from "../AgentStatusLine";
import { UsageBars } from "../UsageBars";

/**
 * Runners: the caller's machines (and ones shared with them) connected through
 * acp-web-proxy, each offering its local ACP agents to workflows.
 *
 * A row shows whether each agent can start work now or why not (signed out,
 * out of quota, busy, offline) and what is left of its quota. Clicking a
 * machine opens its configuration in the main area (`RuntimeConfig`): name,
 * visibility, agents, limits, updates and disconnecting are all there.
 *
 * Connecting a new machine happens in a dialog the caller owns (`onConnect`),
 * so `#approve-runner` can open it without this panel. Online state changes
 * on its own, so the list reloads on a slow interval.
 */

const RELOAD_MS = 15_000;

export function RunnersPanel({ onClose, onConnect, onOpen, selectedId, reloadToken, embedded }: {
  onClose: () => void;
  onConnect: () => void;
  /** Open a machine's configuration in the main area. */
  onOpen: (id: string) => void;
  /** The machine whose configuration is open. */
  selectedId?: string | null;
  /** Bumped after an approval or a change so the list is read again. */
  reloadToken?: number;
  /** Shown as a section of the Runtimes panel rather than a panel of its own. */
  embedded?: boolean;
}) {
  const me = useCurrentUser();
  const [runners, setRunners] = useState<Runner[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      setRunners(await listRunners());
      setNow(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load runners");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, reloadToken]);
  useEffect(() => {
    const id = setInterval(() => load(true), RELOAD_MS);
    return () => clearInterval(id);
  }, [load]);

  return (
    <PanelOrSection
      id="runners"
      title="Machines"
      embedded={embedded}
      onClose={onClose}
      actions={
        <button onClick={onConnect}
          title="Connect a machine"
          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-[11px] font-semibold transition-colors">
          <Plus className="w-3 h-3" />Connect
        </button>
      }
    >
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {error && (
          <p role="alert" className="text-[10px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1">{error}</p>
        )}
        {loading && runners.length === 0 && (
          <p className="text-[10px] text-slate-500 text-center py-3">Loading…</p>
        )}
        {!loading && !error && runners.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 text-center py-6">
            <Laptop className="w-6 h-6 text-slate-600" />
            <p className="text-xs text-slate-500">No machines connected.</p>
            <button onClick={onConnect} className="text-[11px] text-teal-400 hover:underline">Connect a machine</button>
          </div>
        )}
        {runners.map((r) => (
          <RunnerCard key={r.id} runner={r} me={me} now={now} selected={r.id === selectedId} onOpen={() => onOpen(r.id)} />
        ))}
        {loading && runners.length > 0 && <Loader2 className="w-3 h-3 mx-auto text-slate-600 animate-spin" />}
      </div>
    </PanelOrSection>
  );
}

function RunnerCard({ runner, me, now, selected, onOpen }: {
  runner: Runner;
  me: CurrentUser | null;
  now: number;
  selected: boolean;
  onOpen: () => void;
}) {
  const owner = runner.owner_id && me?.sub === runner.owner_id ? "You" : (runner.owner_name || runner.owner_id);
  const status = runnerStatus(runner, now);
  const update = proxyUpdateText(runner.proxy);
  const limits = runner.agent_concurrency ?? {};

  return (
    <div data-testid={`runner-${runner.id}`}
      className={clsx("relative rounded-xl border px-3 py-2.5 space-y-2 transition-colors",
        selected ? "border-teal-700 bg-slate-800/60" : "border-slate-800 bg-slate-900/40 hover:border-slate-600")}>
      <div className="flex items-center gap-1.5 min-w-0">
        <StatusDot status={status} testId="runner-status" />
        {/* The button covers the card; what has a hint of its own lies above it. */}
        <button type="button" onClick={onOpen} aria-label={`Configure ${runner.name}`} aria-current={selected || undefined}
          className="flex-1 min-w-0 text-left text-xs font-semibold text-slate-200 truncate after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden focus-visible:after:ring-1 focus-visible:after:ring-teal-500">
          {runner.name}
        </button>
        <VisibilityBadge resource={runner} />
        <SourceBadge source={runner.source} />
      </div>

      <p className="text-[10px] text-slate-500">
        <StatusText status={status} />
        {" · "}{runner.os}/{runner.arch}
        {runner.version && <> · v{runner.version}</>}
      </p>
      {update && update.tone !== "ok" && (
        <p className={clsx("text-[10px] truncate", update.tone === "warn" ? "text-amber-300" : "text-slate-400")}>
          acp-web-proxy: {update.text}
        </p>
      )}
      {owner && <p className="text-[10px] text-slate-500">Owned by <span className="text-slate-300">{owner}</span></p>}

      <ul className="space-y-3">
        {runner.agents.length === 0 && <li className="text-[10px] text-slate-600 italic">No agents found on this machine</li>}
        {runner.agents.map((agent) => (
          <li key={agent} className="space-y-0.5" data-testid={`agent-${agent}`}>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-300 min-w-0">
              <Bot className="w-3 h-3 shrink-0 text-fuchsia-400" />
              <span className="truncate flex-1">{agentDisplayName(agent)}</span>
              {limits[agent] != null && (
                <span className="shrink-0 px-1 rounded-sm border border-violet-800 text-[10px] text-violet-300">max {limits[agent]}</span>
              )}
            </div>
            <AgentStatusLine status={runnerAgentStatus(runner, agent, now)} title={runner.limits?.[agent]?.message} />
            <UsageBars quota={runner.quota?.[agent]} now={now} onClick={onOpen}
              name={`${agentDisplayName(agent)} on ${runner.name}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}
