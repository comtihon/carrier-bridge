"use client";

import React, { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import type { BrainAccess } from "@/lib/types";
import {
  createAgent, listRunners, listRuntimePools, updateAgent, updateRunner,
  type AgentAddonEntry, type AgentDefinition, type AgentRuntime, type Runner, type RuntimePool,
} from "@/lib/api";
import { effectiveModel, extraConfig, helmValuesText, modelReader, parseExtraConfig, parseHelmValues, withExtraConfig, withKey, withModel } from "@/lib/agentInput";
import { isConfigurableBuiltin } from "@/lib/agentUsage";
import { poolStatus, runnerAgentStatus, runnerStatus } from "@/lib/availability";
import { sourceSaveErrorMessage } from "@/lib/definitionRepos";
import { integrationLabel, integrationOf } from "@/lib/integrationWorkflows";
import { agentDisplayName, autoUpdateOf, proxyUpdateText, updatesBlocked } from "@/lib/runners";
import { useLlmProviders } from "@/hooks/useLlmProviders";
import { AddonsEditor } from "./AddonsEditor";
import { BrainAccessSelect, brainAccessOf } from "./BrainAccess";
import { CodeEditor } from "./CodeEditor";
import { DescriptionField } from "./DescriptionField";
import { dsFieldCls } from "./fieldStyles";
import { NeverCleanToggle } from "./NeverCleanToggle";
import { ResourceEditorFrame, type EditorSurface } from "./ResourceEditorFrame";
import { ResourceGrants } from "./ResourceGrants";
import { RolesField } from "./RolesField";
import { useUnsavedChanges } from "./shell/unsavedChanges";
import { SourceNotice } from "./SourceBadge";
import { AccessSection, IntegrationAccessNote, canEdit, useVisibilityDraft } from "./Visibility";

// ─── Agent modal ──────────────────────────────────────────────────────────────

interface AgentModalProps {
  agent: AgentDefinition | null;
  /** Handed the stored agent, so a centre-pane host can adopt a fresh id. */
  onSave: (saved: AgentDefinition) => void;
  onClose: () => void;
  surface?: EditorSurface;
}

export function AgentModal({ agent, onSave, onClose, surface = "modal" }: AgentModalProps) {
  const isEdit = agent !== null;
  const access = useVisibilityDraft(agent, !isEdit);
  const shippedBy = integrationOf(agent);
  // Carrier refuses another name, description, role or prompt for these.
  const isBuiltin = isConfigurableBuiltin(agent);
  const readOnly = isEdit && !canEdit(agent);
  const [id, setId]                         = useState(agent?.id ?? "");
  const [name, setName]                     = useState(agent?.name ?? "");
  const [description, setDescription]       = useState(agent?.description ?? "");
  const [agentInput, setAgentInput]         = useState<string>(() => {
    const v = agent?.agent_input?.system_prompt;
    return typeof v === "string" ? v : "";
  });
  const [ownRules, setOwnRules]             = useState<string>(() => {
    const v = agent?.agent_input?.additional_instructions;
    return typeof v === "string" ? v : "";
  });
  // null = as stored; what that is depends on the agent that reads it.
  const [chosenModel, setChosenModel]       = useState<string | null>(null);
  const [agentProvider, setAgentProvider]   = useState<string>(() => {
    const v = agent?.agent_input?.llm_provider;
    return typeof v === "string" ? v : "";
  });
  const [storedExtra] = useState(() => {
    const v = extraConfig(agent?.agent_input ?? {});
    return Object.keys(v).length > 0 ? JSON.stringify(v, null, 2) : "";
  });
  const [agentExtra, setAgentExtra]         = useState(storedExtra);
  const { providers, defaultProvider } = useLlmProviders();
  const [defaultRuntime, setDefaultRuntime] = useState<AgentRuntime>(agent?.default_runtime ?? "local");
  const [image, setImage]                   = useState(agent?.image ?? "");
  const [healthTimeout, setHealthTimeout]   = useState<number | "">(agent?.health_timeout ?? "");
  const [protocol, setProtocol]             = useState<"http-poll" | "acp">(agent?.protocol ?? "http-poll");
  const [acpAgent, setAcpAgent]             = useState(agent?.acp_agent ?? "");
  // Runner runtime: the machine, and which of its agents (kept in `acpAgent`).
  const [runnerId, setRunnerId]             = useState(agent?.runner_id ?? "");
  const [brainAccess, setBrainAccess]       = useState<BrainAccess>(brainAccessOf(agent?.brain_access));
  // The agent's own addons: MCP servers, tools, workspace storage, data sources.
  const [addons, setAddons]                 = useState<AgentAddonEntry[]>(agent?.addons ?? []);
  // Empty = unlimited.
  const [maxConcurrency, setMaxConcurrency] = useState<number | "">(agent?.max_concurrency ?? "");
  const [roles, setRoles]                   = useState<string[]>(agent?.roles ?? []);
  const [runners, setRunners]               = useState<Runner[] | null>(null);
  const [runnersError, setRunnersError]     = useState<string | null>(null);
  const onRunner = defaultRuntime === "runner";
  useEffect(() => {
    if (!onRunner || runners) return;
    let live = true;
    listRunners()
      .then((r) => { if (live) setRunners(r); })
      .catch((err) => { if (live) { setRunners([]); setRunnersError(err instanceof Error ? err.message : "Failed to load runners"); } });
    return () => { live = false; };
  }, [onRunner, runners]);
  const runner = runners?.find((r) => r.id === runnerId) ?? null;
  // "Enable proxy autoupdate": a setting of the machine (all its agents), so
  // it shows the runner's value until the user changes it; null = untouched.
  const [proxyAutoUpdate, setProxyAutoUpdate] = useState<boolean | null>(null);
  const blocked = updatesBlocked(runner?.proxy);
  const autoUpdate = proxyAutoUpdate ?? (runner ? autoUpdateOf(runner) : true);
  // Pool runtime: the runtime pool whose members run the agent; the member
  // decides the machine and its ACP agent.
  const [poolId, setPoolId]                 = useState(agent?.pool_id ?? "");
  const [pools, setPools]                   = useState<RuntimePool[] | null>(null);
  const [poolsError, setPoolsError]         = useState<string | null>(null);
  const onPool = defaultRuntime === "pool";
  useEffect(() => {
    if (!onPool || pools) return;
    let live = true;
    listRuntimePools()
      .then((p) => { if (live) setPools(p); })
      .catch((err) => { if (live) { setPools([]); setPoolsError(err instanceof Error ? err.message : "Failed to load runtime pools"); } });
    return () => { live = false; };
  }, [onPool, pools]);
  const pool = pools?.find((p) => p.id === poolId) ?? null;
  const [helmChart, setHelmChart]           = useState(agent?.helm_chart ?? "");
  const [helmLines, setHelmLines]           = useState(() => helmValuesText(agent?.helm_values));
  // A runner agent always speaks ACP: the machine's proxy is an ACP proxy.
  // Pool members are runner agents, so a pool agent speaks ACP too.
  const target = {
    default_runtime: defaultRuntime,
    protocol: onRunner || onPool ? "acp" as const : protocol,
    acp_agent: onPool ? null : onRunner || protocol === "acp" ? (acpAgent.trim() || null) : null,
    runner_id: onRunner ? runnerId : null,
    pool_id: onPool ? poolId : null,
  };
  const reader = modelReader(target, runner, pool);
  const storedReader = agent
    ? modelReader(agent, runners?.find((r) => r.id === agent.runner_id) ?? null, pools?.find((p) => p.id === agent.pool_id) ?? null)
    : reader;
  const storedModel = effectiveModel(agent?.agent_input, storedReader);
  const agentModel = chosenModel ?? storedModel;
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState<string | null>(null);

  const unsaved = useUnsavedChanges(() => [
    id, name, description, agentInput, ownRules, chosenModel === storedModel ? null : chosenModel, agentProvider, agentExtra,
    defaultRuntime, image, healthTimeout, protocol, acpAgent, runnerId, brainAccess, addons, maxConcurrency, roles,
    proxyAutoUpdate, poolId, helmChart, helmLines, access.visibility, access.teamId,
  ], !readOnly);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!agent?.source && access.missingTeam) {
      setError("Choose the team this belongs to.");
      return;
    }
    if (onRunner && !runnerId) {
      setError("Choose the machine this agent runs on.");
      return;
    }
    if (onPool && !poolId) {
      setError("Choose the runtime pool this agent runs on.");
      return;
    }
    if (maxConcurrency !== "" && (!Number.isInteger(maxConcurrency) || maxConcurrency < 1)) {
      setError("Max concurrent runs must be a whole number of at least 1, or empty for unlimited.");
      return;
    }
    let extra: Record<string, unknown> | null = null;
    if (agentExtra !== storedExtra) {
      try {
        extra = parseExtraConfig(agentExtra);
      } catch (err) {
        setError((err as Error).message);
        return;
      }
    }
    const markSaved = unsaved.capture();
    setSaving(true);
    setError(null);
    try {
      // On top of what is stored: the form shows only some of its keys.
      const before = agent?.agent_input ?? {};
      const stored = extra ? withExtraConfig(before, extra) : before;
      let input = isBuiltin
        ? withKey(stored, "additional_instructions", ownRules.trim())
        : withKey(stored, "system_prompt", agentInput.trim());
      input = withKey(input, "llm_provider", agentProvider.trim());
      input = withModel(input, agentModel.trim(), reader, agentModel.trim() !== storedModel || reader !== storedReader);

      const payload = {
        name: isBuiltin ? name : name.trim(),
        description: isBuiltin ? description : description.trim() || null,
        ...target,
        agent_input: input,
        image: image.trim() || null,
        health_timeout: defaultRuntime === "docker" && healthTimeout !== "" ? Number(healthTimeout) : undefined,
        helm_chart: defaultRuntime === "k8s" ? (helmChart.trim() || null) : null,
        helm_values: defaultRuntime === "k8s" ? parseHelmValues(helmLines, agent?.helm_values) : {},
        brain_access: brainAccess,
        max_concurrency: maxConcurrency === "" ? null : maxConcurrency,
        roles,
        addons,
        // A repository's agent gets the repository's visibility: none is sent.
        ...(agent?.source ? {} : access.payload),
      };
      // The machine's setting first: if the caller may not change it, nothing is saved.
      if (onRunner && runner && autoUpdate !== autoUpdateOf(runner)) {
        await updateRunner(runner.id, { proxy_auto_update: autoUpdate });
      }
      const saved = isEdit
        ? await updateAgent(agent.id, payload)
        : await createAgent({ id: id.trim(), ...payload });
      markSaved();
      onSave(saved);
    } catch (err) {
      // A read-write repository's agent is committed first: say why git refused.
      setError(sourceSaveErrorMessage(err, agent?.source, "Failed to save agent"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ResourceEditorFrame
      surface={surface}
      title={isEdit ? "Edit Agent" : "Create Agent"}
      subtitle={isEdit ? agent.id : null}
      icon={<Bot className="w-5 h-5 text-fuchsia-400 shrink-0" />}
      onSubmit={handleSubmit}
      onClose={onClose}
      initialWidth={1100}
      minWidth={380}
      readOnly={readOnly}
      access={
        <>
          {isEdit && <SourceNotice source={agent.source} />}
          {shippedBy ? (
            <IntegrationAccessNote integration={integrationLabel(shippedBy)} kind="agent" />
          ) : (
            <>
              <AccessSection resource={agent} isNew={!isEdit} draft={access} kind="agent" />
              {isEdit && <ResourceGrants kind="agent" resource={agent} />}
            </>
          )}
          {isEdit && <NeverCleanToggle kind="agent" item={agent} />}
        </>
      }
      aside={
        <>
          <label htmlFor="agent-prompt" className="mb-1.5 text-xs font-medium text-slate-400">System prompt</label>
          <textarea
            id="agent-prompt"
            value={agentInput} onChange={(e) => setAgentInput(e.target.value)}
            readOnly={isBuiltin}
            placeholder="Write the agent's system prompt here…"
            className="flex-1 min-h-0 w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 font-mono resize-none focus:outline-hidden focus:border-sky-500 read-only:text-slate-400 read-only:bg-slate-900"
          />
          {isBuiltin && (
            <>
              <label htmlFor="agent-own-rules" className="mt-3 mb-1.5 text-xs font-medium text-slate-400">
                Additional instructions <span className="text-slate-500 font-normal">— your own rules, added after the prompt</span>
              </label>
              <textarea
                id="agent-own-rules"
                value={ownRules} onChange={(e) => setOwnRules(e.target.value)}
                placeholder="What holds for your repositories and machines"
                className="flex-1 min-h-32 w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 font-mono resize-none focus:outline-hidden focus:border-sky-500"
              />
            </>
          )}
        </>
      }
      footer={
        <>
          {error && (
            <p className="text-xs text-red-400 bg-red-950/30 border border-red-800 rounded-lg px-3 py-2">{error}</p>
          )}
          {!readOnly && <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose}
              className="px-6 py-2 rounded-lg border border-slate-700 text-slate-400 hover:text-white hover:border-slate-600 text-sm font-medium transition-colors">
              Cancel
            </button>
            <button type="submit" disabled={saving || (!isEdit && !id.trim())}
              className="flex items-center justify-center gap-2 px-6 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold transition-colors disabled:opacity-50">
              {saving ? "Saving…" : isEdit ? "Save Changes" : "Create Agent"}
            </button>
          </div>}
        </>
      }
    >
      {!isEdit && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">ID <span className="text-red-400">*</span></label>
          <input
            value={id} onChange={(e) => setId(e.target.value)}
            placeholder="my-agent"
            required
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-hidden focus:border-sky-500"
          />
        </div>
      )}
      {isBuiltin && (
        <p className="text-[11px] text-slate-500">
          Name, description, roles and prompt belong to carrier and are updated with it. Everything else is yours.
        </p>
      )}
      <div className="space-y-1.5">
        <label htmlFor="agent-name" className="text-xs font-medium text-slate-400">Name</label>
        <input
          id="agent-name"
          disabled={isBuiltin}
          value={name} onChange={(e) => setName(e.target.value)}
          placeholder="My Agent"
          className="disabled:opacity-60 w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-hidden focus:border-sky-500"
        />
      </div>
      <DescriptionField
        kind="agent"
        value={description}
        onChange={setDescription}
        hint="(human-readable only)"
        placeholder="What does this agent do?"
        disabled={isBuiltin}
      />
      <div className="space-y-1.5">
        <label htmlFor="agent-runtime" className="text-xs font-medium text-slate-400">
          Default Runtime <span className="text-slate-500 font-normal">— where it runs; decides the settings below</span>
        </label>
        <select
          id="agent-runtime"
          aria-label="Default Runtime"
          value={defaultRuntime} onChange={(e) => setDefaultRuntime(e.target.value as AgentRuntime)}
          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 focus:outline-hidden focus:border-sky-500"
        >
          <option value="local">local</option>
          <option value="docker">docker</option>
          <option value="k8s">k8s</option>
          <option value="runner">runner (a connected machine)</option>
          <option value="pool">pool (the next free machine of a runtime pool)</option>
        </select>
      </div>
      {onPool && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">
            Runtime pool <span className="text-slate-500 font-normal">— each run keeps one member for all its steps</span>
          </label>
          <select
            aria-label="Runtime pool"
            value={poolId}
            onChange={(e) => setPoolId(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 focus:outline-hidden focus:border-sky-500"
          >
            <option value="">{pools ? "— select a pool —" : "loading…"}</option>
            {(pools ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.name || p.id} ({poolStatus(p).text})</option>
            ))}
            {poolId && pools && !pool && <option value={poolId}>{poolId} (unknown)</option>}
          </select>
          {poolsError && <p className="text-[11px] text-red-400">{poolsError}</p>}
          {pool && pool.member_count === 0 && (
            <p className="text-[11px] text-amber-300">This pool has no members yet: owners add their machines&apos; agents in the Pools panel.</p>
          )}
        </div>
      )}
      {onRunner && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">
            Machine <span className="text-slate-500 font-normal">— connect one from the Runners panel</span>
          </label>
          <select
            aria-label="Runner"
            value={runnerId}
            onChange={(e) => {
              const next = runners?.find((r) => r.id === e.target.value);
              setRunnerId(e.target.value);
              // Start on the machine's default agent; the user can pick another.
              if (next) setAcpAgent(next.default_agent ?? next.agents[0] ?? "");
            }}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 focus:outline-hidden focus:border-sky-500"
          >
            <option value="">{runners ? "— select a machine —" : "loading…"}</option>
            {(runners ?? []).map((r) => (
              <option key={r.id} value={r.id}>{r.name} ({runnerStatus(r).short})</option>
            ))}
            {runnerId && runners && !runner && <option value={runnerId}>{runnerId} (unknown)</option>}
          </select>
          {runnersError && <p className="text-[11px] text-red-400">{runnersError}</p>}
        </div>
      )}
      {onRunner && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">Agent on that machine</label>
          <select
            aria-label="Agent on that machine"
            value={acpAgent}
            disabled={!runnerId}
            onChange={(e) => setAcpAgent(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 focus:outline-hidden focus:border-sky-500 disabled:opacity-50"
          >
            <option value="">machine default{runner?.default_agent ? ` (${agentDisplayName(runner.default_agent)})` : ""}</option>
            {runner?.agents.map((a) => (
              <option key={a} value={a}>{agentDisplayName(a)} ({runnerAgentStatus(runner, a).short})</option>
            ))}
            {acpAgent && runner && !runner.agents.includes(acpAgent) && (
              <option value={acpAgent}>{acpAgent} (not on this machine)</option>
            )}
            {acpAgent && !runner && <option value={acpAgent}>{acpAgent}</option>}
          </select>
        </div>
      )}
      {onRunner && runnerId && (
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-400">
            <input
              type="checkbox"
              aria-label="Enable proxy autoupdate"
              checked={autoUpdate}
              disabled={!runner || runner.can_edit === false}
              onChange={(e) => setProxyAutoUpdate(e.target.checked)}
              className="accent-sky-500"
            />
            Enable proxy autoupdate
          </label>
          <p className="text-[11px] text-slate-500">
            Carrier moves {runner?.name ?? "the machine"} to each new acp-web-proxy release when its agents are idle.
            Applies to every agent on that machine.
            {runner?.version && <> Now v{runner.version}{(() => {
              const st = proxyUpdateText(runner.proxy);
              return st ? ` — ${st.text}` : "";
            })()}.</>}
          </p>
          {blocked && <p className="text-[11px] text-amber-300">{blocked}</p>}
        </div>
      )}
      {!onRunner && !onPool && (
        <div className="space-y-1.5">
          <label htmlFor="agent-provider" className="text-xs font-medium text-slate-400">Provider</label>
          <select
            id="agent-provider"
            value={agentProvider}
            onChange={(e) => setAgentProvider(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 focus:outline-hidden focus:border-sky-500"
          >
            <option value="">— use default ({defaultProvider ?? "none configured"})</option>
            {providers.map((p) => (
              <option key={p.name} value={p.name}>{p.name}</option>
            ))}
            {agentProvider && !providers.some((p) => p.name === agentProvider) && (
              <option value={agentProvider}>{agentProvider} (unknown)</option>
            )}
          </select>
        </div>
      )}
      {!onRunner && !onPool && <div className="space-y-1.5">
        <label className="text-xs font-medium text-slate-400">
          Protocol <span className="text-slate-500 font-normal">— how carrier talks to the agent process</span>
        </label>
        <select
          aria-label="Protocol"
          value={protocol} onChange={(e) => setProtocol(e.target.value as "http-poll" | "acp")}
          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 focus:outline-hidden focus:border-sky-500"
        >
          <option value="http-poll">HTTP poll (pi-cloud-agent)</option>
          <option value="acp">ACP over WebSocket (acp-web-proxy)</option>
        </select>
      </div>}
      {!onRunner && !onPool && protocol === "acp" && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">
            ACP agent <span className="text-slate-500 font-normal">— name in the proxy config, e.g. pi, claude, codex; empty = proxy default</span>
          </label>
          <input
            aria-label="ACP agent"
            value={acpAgent} onChange={(e) => setAcpAgent(e.target.value)}
            placeholder="pi"
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 font-mono focus:outline-hidden focus:border-sky-500"
          />
        </div>
      )}
      {defaultRuntime === "docker" && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">Image</label>
          <input
            value={image} onChange={(e) => setImage(e.target.value)}
            placeholder="myregistry/my-agent:latest"
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-hidden focus:border-sky-500"
          />
        </div>
      )}
      {defaultRuntime === "docker" && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">
            Health timeout (s) <span className="text-slate-500 font-normal">— default 300</span>
          </label>
          <input
            type="number" min={10}
            value={healthTimeout}
            onChange={(e) => setHealthTimeout(e.target.value === "" ? "" : Number(e.target.value))}
            placeholder="300"
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-hidden focus:border-sky-500"
          />
        </div>
      )}
      {defaultRuntime === "k8s" && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">Helm Chart</label>
          <input
            value={helmChart} onChange={(e) => setHelmChart(e.target.value)}
            placeholder="oci://registry/chart:1.0.0"
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-hidden focus:border-sky-500"
          />
        </div>
      )}
      {defaultRuntime === "k8s" && (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">
            Helm Values <span className="text-slate-500 font-normal">(key=value, one per line)</span>
          </label>
          <textarea
            value={helmLines} onChange={(e) => setHelmLines(e.target.value)}
            placeholder={"replicaCount=1\nimage.tag=latest"}
            rows={3}
            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 font-mono resize-none focus:outline-hidden focus:border-sky-500"
          />
        </div>
      )}
      <div className="space-y-1.5">
        <label htmlFor="agent-model" className="text-xs font-medium text-slate-400">
          Model <span className="text-slate-500 font-normal">{target.protocol === "acp" ? "— empty = the agent's own default" : "— overrides provider default"}</span>
        </label>
        <input
          id="agent-model"
          value={agentModel} onChange={(e) => setChosenModel(e.target.value)}
          placeholder={reader === "other" ? "gpt-5" : "claude-sonnet-4-6"}
          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 font-mono focus:outline-hidden focus:border-sky-500"
        />
      </div>
      <RolesField value={roles} onChange={setRoles} disabled={readOnly || isBuiltin} />
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-slate-400">Brain access</label>
        <BrainAccessSelect
          value={brainAccess}
          onChange={setBrainAccess}
          hint="Shared memory (gbrain). Capped by the workflow's setting."
          className={dsFieldCls}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="agent-max-concurrency" className="text-xs font-medium text-slate-400">
          Max concurrent runs <span className="text-slate-500 font-normal">— across all workflows and users; empty = unlimited, more runs queue</span>
        </label>
        <input
          id="agent-max-concurrency"
          type="number" min={1} step={1}
          value={maxConcurrency}
          onChange={(e) => setMaxConcurrency(e.target.value === "" ? "" : Number(e.target.value))}
          placeholder="unlimited"
          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-hidden focus:border-sky-500"
        />
        {(onRunner || onPool) && (
          <p className="text-[11px] text-slate-500">
            The machine&apos;s own limit for this agent (Concurrency panel) also applies.
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-slate-400">
          Addons <span className="text-slate-500 font-normal">— MCP servers, tools, workspace storage and data sources this agent gets everywhere; a workflow can override them per use</span>
        </label>
        <AddonsEditor value={addons} onChange={setAddons} disabled={readOnly} />
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-slate-400">
          Extra config <span className="text-slate-500 font-normal">— JSON, e.g. {'{"max_steps": 100}'}</span>
        </label>
        {agent?.agent_input?.extra !== undefined && (
          <p className="text-xs text-amber-400">
            Options inside &quot;extra&quot; have no effect. Move them one level up, out of &quot;extra&quot;.
          </p>
        )}
        <CodeEditor
          value={agentExtra} onChange={setAgentExtra}
          language="json"
          placeholder={'{"max_steps": 100}'}
          minHeight={72}
        />
      </div>
    </ResourceEditorFrame>
  );
}

/** The agent editor hosted in the main window instead of over the canvas. */
export function AgentEditor(props: Omit<AgentModalProps, "surface">) {
  return <AgentModal {...props} surface="center" />;
}
