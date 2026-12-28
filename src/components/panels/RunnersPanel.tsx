"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, Gauge, Laptop, Loader2, Pencil, Plus, Unplug } from "lucide-react";
import { clsx } from "clsx";
import {
  addRunnerAgent, deleteRunner, isSuperAdmin, listRunners, retryRunnerUpdate, updateRunner,
  type CurrentUser, type Runner, type Visibility,
} from "@/lib/api";
import { agentDisplayName, autoUpdateOf, formatAgo, formatClock, proxyUpdateText } from "@/lib/runners";
import { PanelOrSection } from "./dock";
import { VisibilityBadge, VisibilityControl, canEdit, useCurrentUser, useTeams } from "../Visibility";
import { SourceBadge, SourceNotice } from "../SourceBadge";

/**
 * Runners: the caller's machines (and ones shared with them) connected through
 * acp-web-proxy, each offering its local ACP agents to workflows.
 *
 * A row shows whether the machine is online, what it runs, and which of its
 * agents are already carrier agents — the rest get an "Add as agent" button.
 * An agent that hit its usage limit says until when; steps using it wait.
 * Each agent can carry a concurrency cap (`agent_concurrency`): the most runs
 * of it on this machine at once, across all workflows and users — the rest
 * queue. Whoever can edit the machine can set or clear it.
 *
 * Under the machine line: its acp-web-proxy update state ("up to date",
 * "v0.6.0 available", "updating …", "update … failed" with a Retry), and an
 * "auto-update" toggle — on, carrier moves the machine to each new release.
 *
 * Connecting a new machine happens in a dialog the caller owns (`onConnect`),
 * so `#approve-runner` can open it without this panel. Online state changes
 * on its own, so the list reloads on a slow interval.
 */

const RELOAD_MS = 15_000;

export function RunnersPanel({ onClose, onConnect, onOpenAgent, onAgentAdded, reloadToken, embedded }: {
  onClose: () => void;
  onConnect: () => void;
  /** Open a carrier agent definition in the centre editor. */
  onOpenAgent?: (id: string) => void;
  /** After "Add as agent", so the Agents panel can reload. */
  onAgentAdded?: () => void;
  /** Bumped after an approval so the new machine shows up. */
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

  /** Run a change, then reload; the backend's refusal is shown as is. */
  const act = useCallback(async (change: () => Promise<unknown>) => {
    setError(null);
    try {
      await change();
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    }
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
          <RunnerCard key={r.id} runner={r} me={me} now={now} act={act} onOpenAgent={onOpenAgent} onAgentAdded={onAgentAdded} />
        ))}
        {loading && runners.length > 0 && <Loader2 className="w-3 h-3 mx-auto text-slate-600 animate-spin" />}
      </div>
    </PanelOrSection>
  );
}

function RunnerCard({ runner, me, now, act, onOpenAgent, onAgentAdded }: {
  runner: Runner;
  me: CurrentUser | null;
  now: number;
  act: (change: () => Promise<unknown>) => Promise<void>;
  onOpenAgent?: (id: string) => void;
  onAgentAdded?: () => void;
}) {
  const editable = canEdit(runner);
  // A runner from a definition repository takes its name, visibility, labels
  // and agent limits from its file; only the proxy update stays adjustable here.
  const settable = editable && !runner.source;
  const [editing, setEditing] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const owner = runner.owner_id && me?.sub === runner.owner_id ? "You" : (runner.owner_name || runner.owner_id);
  // A definition without an agent name runs the machine's default agent.
  const definitionFor = (agent: string) =>
    runner.agent_definitions.find((d) => (d.acp_agent ?? runner.default_agent) === agent);
  const caps = runner.agent_concurrency ?? {};
  // A cap may name an agent the machine no longer reports; it still applies.
  const agentNames = [...runner.agents, ...Object.keys(caps).filter((a) => !runner.agents.includes(a))];
  const [capEditing, setCapEditing] = useState<string | null>(null);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/40 px-3 py-2.5 space-y-2" data-testid={`runner-${runner.id}`}>
      <div className="flex items-center gap-1.5 min-w-0">
        <span
          data-testid="runner-status"
          title={runner.online ? "Online" : "Offline"}
          aria-label={runner.online ? "Online" : "Offline"}
          className={clsx("w-2 h-2 rounded-full shrink-0", runner.online ? "bg-emerald-400" : "bg-slate-600")}
        />
        <p className="flex-1 text-xs font-semibold text-slate-200 truncate" title={runner.hostname}>{runner.name}</p>
        <VisibilityBadge resource={runner} />
        <SourceBadge source={runner.source} />
        {settable && (
          <>
            <button onClick={() => setEditing((v) => !v)} title="Rename / visibility"
              className="p-0.5 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-slate-200"><Pencil className="w-3 h-3" /></button>
            <button onClick={() => setConfirmRevoke(true)} title="Disconnect / revoke"
              className="p-0.5 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-red-400"><Unplug className="w-3 h-3" /></button>
          </>
        )}
      </div>

      <p className="text-[10px] text-slate-500">
        {runner.online ? <span className="text-emerald-400">online</span> : <>last seen {formatAgo(runner.last_seen, now)}</>}
        {" · "}{runner.os}/{runner.arch}
        {runner.version && <> · v{runner.version}</>}
      </p>
      <ProxyUpdateLine runner={runner} editable={editable} act={act} />
      {owner && <p className="text-[10px] text-slate-500">Owned by <span className="text-slate-300">{owner}</span></p>}
      <SourceNotice source={runner.source} duplicable={false} className="text-[10px]! px-2! py-1!" />

      {confirmRevoke && (
        <div className="text-[10px] text-slate-400 bg-red-950/20 border border-red-900/60 rounded-sm px-2 py-1.5 space-y-1.5">
          <p>
            Disconnect <span className="text-slate-200">{runner.name}</span>? The machine&apos;s credential is revoked and it
            stops reconnecting; steps using its agents fail until it is connected again.
          </p>
          <div className="flex gap-1.5 justify-end">
            <button onClick={() => setConfirmRevoke(false)} className="px-2 py-0.5 rounded-sm bg-slate-800 text-slate-300 hover:bg-slate-700">Cancel</button>
            <button onClick={() => { setConfirmRevoke(false); act(() => deleteRunner(runner.id)); }}
              className="px-2 py-0.5 rounded-sm bg-red-700 text-white hover:bg-red-600">Disconnect</button>
          </div>
        </div>
      )}

      {editing && (
        <RunnerSettings runner={runner} me={me}
          onCancel={() => setEditing(false)}
          onSave={(payload) => act(() => updateRunner(runner.id, payload)).then(() => setEditing(false))} />
      )}

      <ul className="space-y-1">
        {agentNames.length === 0 && <li className="text-[10px] text-slate-600 italic">No agents found on this machine</li>}
        {agentNames.map((agent) => {
          const def = definitionFor(agent);
          const limit = runner.limits?.[agent];
          const onMachine = runner.agents.includes(agent);
          const cap = caps[agent] ?? null;
          return (
            <li key={agent} className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-300 min-w-0">
                <Bot className="w-3 h-3 shrink-0 text-fuchsia-400" />
                <span className="truncate flex-1">
                  {agentDisplayName(agent)}
                  {!onMachine && <span className="text-slate-500"> (not on this machine)</span>}
                </span>
                {settable ? (
                  <button onClick={() => setCapEditing((a) => (a === agent ? null : agent))}
                    aria-label={`Concurrency cap for ${agent}`}
                    title={cap != null ? `At most ${cap} run(s) of ${agentDisplayName(agent)} at once — click to change` : "No concurrency cap — click to set one"}
                    className={clsx("shrink-0 px-1 rounded-sm border text-[10px] hover:bg-slate-800",
                      cap != null ? "border-violet-800 text-violet-300" : "border-slate-800 text-slate-500")}>
                    {cap != null ? `max ${cap}` : "no cap"}
                  </button>
                ) : cap != null ? (
                  <span title={`At most ${cap} run(s) of ${agentDisplayName(agent)} at once`}
                    className="shrink-0 px-1 rounded-sm border border-violet-800 text-[10px] text-violet-300">max {cap}</span>
                ) : null}
                {!onMachine ? null : def ? (
                  <button onClick={() => onOpenAgent?.(def.id)} title={`Open agent ${def.id}`}
                    className="truncate max-w-28 text-[10px] text-fuchsia-300 hover:underline">
                    {def.name || def.id}
                  </button>
                ) : editable ? (
                  <button onClick={() => act(async () => { await addRunnerAgent(runner.id, { acp_agent: agent }); onAgentAdded?.(); })}
                    className="shrink-0 px-1.5 py-0.5 rounded-sm border border-slate-700 hover:bg-slate-800 text-[10px] text-slate-300">
                    Add as agent
                  </button>
                ) : null}
              </div>
              {settable && capEditing === agent && (
                <CapEditor agent={agent} value={cap}
                  onCancel={() => setCapEditing(null)}
                  onSave={(next) => act(() => updateRunner(runner.id, { agent_concurrency: { [agent]: next } }))
                    .then(() => setCapEditing(null))} />
              )}
              {limit && (
                <p className="flex items-center gap-1 pl-4 text-[10px] text-amber-300" title={limit.message}>
                  <Gauge className="w-3 h-3 shrink-0" />
                  {agentDisplayName(agent)} limited{limit.until ? ` until ${formatClock(limit.until, now)}` : ""}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The machine's acp-web-proxy update state, a retry, and its auto-update toggle. */
function ProxyUpdateLine({ runner, editable, act }: {
  runner: Runner;
  editable: boolean;
  act: (change: () => Promise<unknown>) => Promise<void>;
}) {
  const status = proxyUpdateText(runner.proxy);
  const auto = autoUpdateOf(runner);
  return (
    <div className="flex items-center gap-1.5 text-[10px] text-slate-500 min-w-0" data-testid="runner-proxy">
      {status && (
        <span title={status.text} className={clsx("truncate", {
          "text-emerald-400": status.tone === "ok",
          "text-sky-300": status.tone === "busy",
          "text-amber-300": status.tone === "warn",
        })}>{status.text}</span>
      )}
      {status?.canRetry && editable && (
        <button onClick={() => act(() => retryRunnerUpdate(runner.id))}
          className="shrink-0 px-1 rounded-sm border border-slate-700 hover:bg-slate-800 text-slate-300">
          {status.tone === "warn" ? "Retry" : "Update"}
        </button>
      )}
      <label className="ml-auto flex items-center gap-1 shrink-0"
        title="On: carrier moves this machine to each new acp-web-proxy release (when its agents are idle)">
        <input type="checkbox" aria-label="Auto-update acp-web-proxy" checked={auto} disabled={!editable}
          onChange={(e) => { const next = e.target.checked; void act(() => updateRunner(runner.id, { proxy_auto_update: next })); }}
          className="accent-teal-500" />
        auto-update
      </label>
    </div>
  );
}

/** Set or clear one agent's concurrency cap on a machine; empty = no cap. */
function CapEditor({ agent, value, onSave, onCancel }: {
  agent: string;
  value: number | null;
  onSave: (next: number | null) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(value != null ? String(value) : "");
  const parsed = text.trim() === "" ? null : Number(text);
  const invalid = parsed !== null && (!Number.isInteger(parsed) || parsed < 1);
  return (
    <form className="ml-4 flex items-center gap-1 rounded-sm border border-slate-800 bg-slate-950/40 p-1"
      onSubmit={(e) => { e.preventDefault(); if (!invalid) onSave(parsed); }}>
      <input type="number" min={1} step={1} aria-label={`Max concurrent runs of ${agent}`}
        value={text} onChange={(e) => setText(e.target.value)} placeholder="no cap"
        className="w-16 bg-slate-800 border border-slate-700 rounded-sm px-1 py-0.5 text-[11px] text-slate-200 focus:outline-hidden focus:border-teal-500" />
      <button type="submit" disabled={invalid}
        className="px-1.5 py-0.5 rounded-sm bg-teal-700 text-[10px] text-white hover:bg-teal-600 disabled:opacity-40">Save</button>
      {value != null && (
        <button type="button" onClick={() => onSave(null)}
          className="px-1.5 py-0.5 rounded-sm bg-slate-800 text-[10px] text-slate-300 hover:bg-slate-700">No cap</button>
      )}
      <button type="button" onClick={onCancel}
        className="px-1.5 py-0.5 rounded-sm text-[10px] text-slate-500 hover:text-slate-300">Cancel</button>
    </form>
  );
}

/** Name and visibility of a machine. */
function RunnerSettings({ runner, me, onCancel, onSave }: {
  runner: Runner;
  me: CurrentUser | null;
  onCancel: () => void;
  onSave: (payload: { name?: string; visibility?: Visibility; team_id?: string }) => void;
}) {
  const superAdmin = isSuperAdmin(me);
  const [name, setName] = useState(runner.name);
  const [visibility, setVisibility] = useState<Visibility>(runner.visibility ?? "private");
  const [teamId, setTeamId] = useState(runner.team_id ?? "");
  const teams = useTeams(superAdmin && visibility === "team");
  const noTeam = !superAdmin && !me?.team && runner.visibility !== "team";

  return (
    <form className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/40 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSave({
          name: name.trim(),
          visibility,
          ...(visibility === "team" && superAdmin && teamId ? { team_id: teamId } : {}),
        });
      }}>
      <input aria-label="Runner name" value={name} onChange={(e) => setName(e.target.value)}
        className="w-full bg-slate-800 border border-slate-700 rounded-sm px-1.5 py-1 text-xs text-slate-200 focus:outline-hidden focus:border-teal-500" />
      <VisibilityControl
        value={visibility}
        onChange={setVisibility}
        withTeam={(!!me && "team" in me) || runner.visibility === "team"}
        teamLabel={!superAdmin && me?.team?.name ? me.team.name : "Team"}
        teamUnavailable={noTeam ? "You're not in a team" : undefined}
      />
      {superAdmin && visibility === "team" && (
        <select aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}
          className="w-full rounded-sm bg-slate-800 border border-slate-600 px-1.5 py-1 text-[11px] text-slate-100 focus:outline-hidden">
          <option value="">{teams ? "— select a team —" : "loading…"}</option>
          {(teams ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      )}
      <div className="flex gap-1.5 justify-end">
        <button type="button" onClick={onCancel} className="px-2 py-0.5 rounded-sm bg-slate-800 text-[11px] text-slate-300 hover:bg-slate-700">Cancel</button>
        <button type="submit" disabled={!name.trim() || (visibility === "team" && superAdmin && !teamId)}
          className="px-2 py-0.5 rounded-sm bg-teal-700 text-[11px] text-white hover:bg-teal-600 disabled:opacity-40">Save</button>
      </div>
    </form>
  );
}
