"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Laptop, Loader2, Unplug, X } from "lucide-react";
import { clsx } from "clsx";
import {
  addRunnerAgent, deleteAgent, deleteRunner, fetchWorkflows, isSuperAdmin, listRuntimePools, retryRunnerUpdate, updateRunner,
  type AgentSummary, type Runner, type RuntimePool,
} from "@/lib/api";
import { useAgentSummaries, useRuntime } from "@/hooks/useRuntime";
import { runnerAgentStatus, runnerStatus } from "@/lib/availability";
import { workflowsUsingAgents, workflowsUsingRunner } from "@/lib/resourceUsage";
import { agentDisplayName, proxyUpdateText, updatesBlocked } from "@/lib/runners";
import {
  hasChanges, lowerLimits, machineAgents, parseLimit, runtimeChanges, runtimeDraftOf,
  type MachineAgent, type RuntimeDraft,
} from "@/lib/runtimeConfig";
import type { WorkflowDefinition } from "@/lib/types";
import { AgentStatusLine, StatusText } from "./AgentStatusLine";
import { ModalShell } from "./IntegrationWorkflows";
import { SourceNotice } from "./SourceBadge";
import { UsageBars } from "./UsageBars";
import { RuntimeUsage } from "./screens/RuntimesScreen";
import { useUnsavedFlag } from "./shell/unsavedChanges";
import { VisibilityControl, canEdit, useCurrentUser, useTeams } from "./Visibility";
import { dsFieldCls } from "./fieldStyles";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Request failed");

const secondaryBtn = "px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 hover:bg-slate-700 disabled:opacity-50";
const dangerBtn =
  "flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-800 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50";

/**
 * The configuration of a connected machine, in the main area: everything that
 * was chosen when it was connected (name, visibility, team, agents), plus the
 * limit of each agent, proxy updates and disconnecting. Whoever may not edit
 * the machine sees the same page read-only.
 */
export function RuntimeConfig({ runnerId, onClose, onChanged, onOpenAgent }: {
  runnerId: string;
  onClose: () => void;
  /** After every change, so that lists of machines and agents can reload. */
  onChanged: () => void;
  onOpenAgent: (id: string) => void;
}) {
  const { runner, error, reload } = useRuntime(runnerId);
  const { agents, isReady, reload: reloadAgents } = useAgentSummaries();
  if (!runner || !isReady) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500">
        {error && !runner
          ? <><p role="alert" className="text-sm text-red-400">{error.message}</p>
            <button type="button" onClick={onClose} className={secondaryBtn}>Close</button></>
          : <Loader2 className="w-5 h-5 animate-spin" aria-label="Loading" />}
      </div>
    );
  }
  return <RuntimeForm runner={runner} summaries={agents} onClose={onClose} onOpenAgent={onOpenAgent} onChanged={onChanged}
    reload={async () => { await Promise.all([reload(), reloadAgents()]); }} />;
}

/** What unticking an agent would break; `workflows: null` when nobody could tell. */
interface Untick {
  agent: MachineAgent;
  workflows: WorkflowDefinition[] | null;
  pools: RuntimePool[];
}

function RuntimeForm({ runner, summaries, onClose, onOpenAgent, onChanged, reload }: {
  runner: Runner;
  summaries: AgentSummary[];
  onClose: () => void;
  onOpenAgent: (id: string) => void;
  onChanged: () => void;
  reload: () => Promise<void>;
}) {
  const me = useCurrentUser();
  const superAdmin = isSuperAdmin(me);
  const editable = canEdit(runner);
  // A machine from a definition repository takes everything but its proxy updates from its file.
  const settable = editable && !runner.source;
  const machine = machineAgents(runner, summaries);
  // Only what the user touched, so that the rest follows the machine.
  const [edits, setEdits] = useState<Partial<RuntimeDraft>>({});
  const draft: RuntimeDraft = { ...runtimeDraftOf(runner, machine), ...edits };
  const edit = (change: Partial<RuntimeDraft>) => { setEdits((e) => ({ ...e, ...change })); setNotice(null); };
  const teams = useTeams(superAdmin && draft.visibility === "team");
  const changes = runtimeChanges(runner, machine, draft, superAdmin);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [untick, setUntick] = useState<Untick | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  const badLimit = machine.some((a) => parseLimit(draft.limits[a.name]) === undefined);
  const missingTeam = superAdmin && draft.visibility === "team" && !draft.teamId;
  const dirty = hasChanges(changes) || badLimit || !draft.name.trim();
  // Whoever closes or replaces this page asks first.
  useUnsavedFlag(dirty);
  const canSave = hasChanges(changes) && !badLimit && !missingTeam && !!draft.name.trim();
  const proxy = proxyUpdateText(runner.proxy);
  const blocked = updatesBlocked(runner.proxy);
  const noTeam = !superAdmin && !me?.team && runner.visibility !== "team";
  const owner = runner.owner_id && me?.sub === runner.owner_id ? "You" : (runner.owner_name || runner.owner_id);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    let failed = false;
    try {
      if (Object.keys(changes.patch).length > 0) await updateRunner(runner.id, changes.patch);
      for (const agent of changes.add) await addRunnerAgent(runner.id, { acp_agent: agent });
      for (const id of changes.remove) await deleteAgent(id);
    } catch (err) {
      failed = true;
      setError(messageOf(err));
    }
    // Also after a failure: what was saved before it is no longer a change.
    await reload().catch(() => undefined);
    onChanged();
    if (!failed) {
      setEdits({});
      setNotice("Saved.");
    }
    setSaving(false);
  }

  async function retryUpdate() {
    setError(null);
    try {
      await retryRunnerUpdate(runner.id);
      await reload();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  async function toggleAgent(agent: MachineAgent, on: boolean) {
    const others = draft.added.filter((a) => a !== agent.name);
    if (on || agent.own.length === 0) {
      edit({ added: on ? [...others, agent.name] : others });
      return;
    }
    setChecking(agent.name);
    const ids = agent.own.map((d) => d.id);
    const [workflows, pools] = await Promise.all([
      fetchWorkflows().then((all) => workflowsUsingAgents(all, ids), () => null),
      listRuntimePools().then((all) => all.filter((p) => p.members.some((m) => ids.includes(m.agent_id))), () => []),
    ]);
    setChecking(null);
    if (workflows?.length === 0 && pools.length === 0) edit({ added: others });
    else setUntick({ agent, workflows, pools });
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-800 shrink-0">
        <Laptop className="w-4 h-4 text-teal-400" />
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-bold text-white truncate">{runner.name}</h1>
          <p className="text-[11px] text-slate-500 truncate">
            <StatusText status={runnerStatus(runner)} /> · {runner.hostname} · {runner.os}/{runner.arch}
            {owner && <> · owned by {owner}</>}
          </p>
        </div>
        <button type="button" onClick={onClose}
          title="Close runtime" aria-label="Close runtime"
          className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-500 hover:text-slate-200">
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={save} aria-label={`Configuration of ${runner.name}`} className="flex-1 overflow-y-auto px-6 py-4 space-y-6 max-w-3xl">
        <SourceNotice source={runner.source} duplicable={false} />
        {!editable && !runner.source && (
          <p className="text-[11px] text-amber-300/90 bg-amber-950/30 border border-amber-800/60 rounded-lg px-3 py-2">
            Read-only: this machine belongs to {owner ?? "someone else"}. Only its owner or an admin can change it.
          </p>
        )}

        <section className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="runtime-name" className="text-xs font-medium text-slate-400">Name</label>
            <input id="runtime-name" value={draft.name} maxLength={80} disabled={!settable}
              onChange={(e) => edit({ name: e.target.value })} className={dsFieldCls} />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-400">Visibility</p>
            <VisibilityControl value={draft.visibility} onChange={(visibility) => edit({ visibility })} disabled={!settable}
              withTeam={(!!me && "team" in me) || runner.visibility === "team"}
              teamLabel={(!superAdmin && (runner.team_name || me?.team?.name)) || "Team"}
              teamUnavailable={noTeam ? "You're not in a team" : undefined} />
            {superAdmin && draft.visibility === "team" && (
              <select aria-label="Team" value={draft.teamId} disabled={!settable} onChange={(e) => edit({ teamId: e.target.value })}
                className={clsx(dsFieldCls, "block w-64!")}>
                <option value="">{teams ? "— select a team —" : "loading…"}</option>
                {(teams ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            )}
            <p className="text-[10px] text-slate-500">
              {draft.visibility === "private" ? "Only you can run agents on this machine."
                : `${draft.visibility === "team" ? "The team" : "Everyone"} can run agents on this machine, on its owner's subscription.`}
            </p>
          </div>
        </section>

        <section className="space-y-2" aria-labelledby="runtime-agents">
          <h2 id="runtime-agents" className="text-xs font-semibold text-slate-300">Agents</h2>
          <p className="text-[11px] text-slate-500">
            Ticked agents can be chosen in workflows. The limit is how many runs of an agent this machine takes at once, across
            all workflows and users; more runs wait in a queue. Empty means no limit.
          </p>
          {machine.length === 0 && <p className="text-[11px] text-slate-500 italic">No agents found on this machine.</p>}
          <ul className="space-y-2">
            {machine.map((agent) => (
              <AgentRow key={agent.name} agent={agent} runner={runner} draft={draft} settable={settable} editable={editable}
                checking={checking === agent.name} onOpenAgent={onOpenAgent}
                onToggle={(on) => void toggleAgent(agent, on)}
                onLimit={(text) => edit({ limits: { ...draft.limits, [agent.name]: text } })} />
            ))}
          </ul>
        </section>

        <section className="space-y-2" aria-labelledby="runtime-updates">
          <h2 id="runtime-updates" className="text-xs font-semibold text-slate-300">Updates</h2>
          <div className="flex items-center gap-2 text-[11px] text-slate-400" data-testid="runtime-proxy">
            <span>acp-web-proxy{runner.version && ` v${runner.version}`}{proxy && `: ${proxy.text}`}</span>
            {proxy?.canRetry && editable && (
              <button type="button" onClick={() => void retryUpdate()}
                className="px-1.5 py-0.5 rounded-sm border border-slate-700 hover:bg-slate-800 text-slate-300">
                {proxy.tone === "warn" ? "Retry" : "Update"}
              </button>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={draft.autoUpdate} disabled={!editable}
              onChange={(e) => edit({ autoUpdate: e.target.checked })} className="accent-teal-500" />
            Update acp-web-proxy automatically
          </label>
          {blocked ? <p className="text-[10px] text-amber-300">{blocked}</p>
            : <p className="text-[10px] text-slate-500">Carrier moves this machine to each new release while its agents are idle.</p>}
        </section>

        <RuntimeUsage runnerId={runner.id} />

        {error && <p role="alert" className="text-xs text-red-400 bg-red-950/30 border border-red-800 rounded-lg px-3 py-2">{error}</p>}
        {editable && (
          <div className="flex items-center gap-2">
            <button type="submit" disabled={saving || !canSave}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 text-xs font-semibold text-white hover:bg-teal-600 disabled:opacity-40">
              {saving && <Loader2 className="w-3 h-3 animate-spin" />}Save
            </button>
            {dirty && <span className="text-[11px] text-amber-400">Unsaved changes</span>}
            {missingTeam && <span className="text-[11px] text-amber-400">Choose the team.</span>}
            {notice && !dirty && <span role="status" className="text-[11px] text-emerald-400">{notice}</span>}
            <span className="flex-1" />
            {settable && (
              <button type="button" onClick={() => setDisconnecting(true)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-900 text-xs text-red-300 hover:bg-red-950/50">
                <Unplug className="w-3.5 h-3.5" />Disconnect
              </button>
            )}
          </div>
        )}
      </form>

      {untick && (
        <ModalShell title={`Remove ${agentDisplayName(untick.agent.name)} from carrier?`} onClose={() => setUntick(null)}>
          {untick.workflows === null
            ? <p className="text-xs text-slate-300">Could not check which workflows use it.</p>
            : <UsedBy workflows={untick.workflows} />}
          {untick.pools.length > 0 && (
            <p className="text-xs text-slate-300">Member of: {untick.pools.map((p) => p.name || p.id).join(", ")}</p>
          )}
          <p className="text-xs text-slate-400">
            After you save, {untick.agent.own.map((d) => d.name).join(", ")} is deleted from carrier and steps that use it fail.
            Workflows you cannot see may use it too. Nothing changes on the machine.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setUntick(null)} className={secondaryBtn}>Keep it</button>
            <button type="button" className={dangerBtn} onClick={() => {
              edit({ added: draft.added.filter((a) => a !== untick.agent.name) });
              setUntick(null);
            }}>Untick</button>
          </div>
        </ModalShell>
      )}
      {disconnecting && (
        <DisconnectDialog runner={runner} onCancel={() => setDisconnecting(false)} onDone={() => {
          // The machine is gone, and its unsaved edits with it: nothing left to ask about.
          flushSync(() => setEdits({}));
          onChanged();
          onClose();
        }} />
      )}
    </div>
  );
}

function AgentRow({ agent, runner, draft, settable, editable, checking, onToggle, onLimit, onOpenAgent }: {
  agent: MachineAgent;
  runner: Runner;
  draft: RuntimeDraft;
  settable: boolean;
  editable: boolean;
  checking: boolean;
  onToggle: (on: boolean) => void;
  onLimit: (text: string) => void;
  onOpenAgent: (id: string) => void;
}) {
  const label = agentDisplayName(agent.name);
  const text = draft.limits[agent.name] ?? "";
  const limit = parseLimit(text);
  const ticked = draft.added.includes(agent.name);
  const fixed = agent.own.length > 0 && !agent.own.every((d) => d.removable);
  const removing = !ticked && agent.own.length > 0;
  return (
    <li className="rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2.5 space-y-1.5" data-testid={`runtime-agent-${agent.name}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-200"
          title={fixed ? "Its carrier agent is not yours to delete" : undefined}>
          <input type="checkbox" checked={ticked} onChange={(e) => onToggle(e.target.checked)} className="accent-teal-500"
            disabled={!editable || checking || fixed || (!agent.onMachine && agent.own.length === 0)} />
          {label}
        </label>
        {checking && <Loader2 className="w-3 h-3 animate-spin text-slate-500" aria-label="Checking what uses it" />}
        {!agent.onMachine && <span className="text-[11px] text-slate-500">not on this machine</span>}
        {agent.name === runner.default_agent && <span className="text-[10px] text-slate-500">default</span>}
        <span className="flex-1" />
        <label className="flex items-center gap-2 text-[11px] text-slate-400">
          Runs at once
          <input type="number" min={1} step={1} value={text} placeholder="no limit" disabled={!settable}
            aria-label={`Runs of ${label} at once`} aria-invalid={limit === undefined || undefined}
            onChange={(e) => onLimit(e.target.value)} className={clsx(dsFieldCls, "w-24!")} />
        </label>
      </div>
      {limit === undefined && <p className="text-[11px] text-red-400">A whole number of 1 or more, or empty for no limit.</p>}
      {limit !== undefined && lowerLimits(agent, limit).map((d) => (
        <p key={d.id} className="text-[11px] text-amber-300">
          {d.name} has a lower limit of its own: {d.limit}. That one applies to it; change it in the agent.
        </p>
      ))}
      {removing && <p className="text-[11px] text-amber-300">Deleted from carrier when you save: {agent.own.map((d) => d.name).join(", ")}</p>}
      {agent.own.length + agent.roles.length > 0 && (
        <p className="text-[11px] text-slate-500">
          In carrier as{" "}
          {[...agent.own, ...agent.roles].map((d, i) => (
            <span key={d.id}>{i > 0 && ", "}
              <button type="button" onClick={() => onOpenAgent(d.id)} className="text-fuchsia-300 hover:underline">{d.name}</button>
            </span>
          ))}
        </p>
      )}
      {agent.onMachine && (
        <>
          <AgentStatusLine status={runnerAgentStatus(runner, agent.name)} title={runner.limits?.[agent.name]?.message} />
          <UsageBars quota={runner.quota?.[agent.name]} name={label} />
        </>
      )}
    </li>
  );
}

function UsedBy({ workflows }: { workflows: WorkflowDefinition[] }) {
  if (workflows.length === 0) return null;
  return (
    <div className="text-xs text-slate-300 space-y-1">
      <p>Used by {workflows.length} workflow{workflows.length === 1 ? "" : "s"}:</p>
      <ul className="list-disc pl-5 max-h-40 overflow-y-auto">
        {workflows.map((w) => <li key={w.id}>{w.name || w.id}</li>)}
      </ul>
    </div>
  );
}

function DisconnectDialog({ runner, onCancel, onDone }: { runner: Runner; onCancel: () => void; onDone: () => void }) {
  const [used, setUsed] = useState<WorkflowDefinition[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { id, agent_definitions: definitions } = runner;
  useEffect(() => {
    let live = true;
    // Only extra information: without it the dialog still says what happens.
    fetchWorkflows().then((all) => {
      if (live) setUsed(workflowsUsingRunner(all, id, definitions.map((d) => d.id)));
    }, () => undefined);
    return () => { live = false; };
    // The machine is re-read every few seconds; what uses it is asked once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function disconnect() {
    setBusy(true);
    setError(null);
    try {
      await deleteRunner(id);
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <ModalShell title={`Disconnect ${runner.name}?`} onClose={onCancel}>
      <p className="text-xs text-slate-300">
        The machine&apos;s credential is revoked and it stops reconnecting. Steps that use its agents fail until it is connected again.
      </p>
      {used && <UsedBy workflows={used} />}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={secondaryBtn}>Cancel</button>
        <button type="button" onClick={() => void disconnect()} disabled={busy} className={dangerBtn}>
          {busy && <Loader2 className="w-3 h-3 animate-spin" />}Disconnect
        </button>
      </div>
    </ModalShell>
  );
}
