"use client";

/**
 * MCP access controls.
 *
 * - `McpServersEditor`: an agent's MCP addon — per server on/off and an access
 *   level (Full / Read & write / Read-only / Issues only / Custom; Full/Off
 *   only for a server carrier does not broker).
 * - `McpAccessNarrowing`: a workflow's narrowing of an agent's access for one
 *   use (static agent step, dynamic step, dynamic pool entry). It can only
 *   restrict: Inherit / Read & write / Read-only / Issues only / Custom / Deny
 *   (Inherit/Deny for an unbrokered server).
 * - `McpCustomAccessEditor`: the Custom editor both share — GitHub App
 *   permissions (capped by the App's own), tool globs and read-only clone.
 */

import React, { useEffect, useState } from "react";
import useSWR from "swr";
import { AlertTriangle } from "lucide-react";
import { getAgent, type McpIntegration } from "@/lib/api";
import type {
  McpAccessLimit,
  McpAccessMap,
  McpPermissionLevel,
  McpPreset,
  McpServerSetting,
} from "@/lib/types";
import {
  PERMISSION_LEVELS,
  PRESET_LABELS,
  STEP_CHOICE_LABELS,
  accessSummary,
  agentPresetOptions,
  agentSetting,
  effectiveLimit,
  enabledServers,
  isGithubApp,
  serverEnabled,
  serverPreset,
  stepChoice,
  stepChoiceOptions,
  withEnabled,
  withPreset,
  withStepChoice,
  withheldReason,
  type McpServerInfo,
  type StepAccessChoice,
} from "@/lib/mcpAccess";
import { mergeAddons } from "@/lib/agentUsage";
import { useMcpAccessPresets } from "@/hooks/useMcpAccessPresets";
import { useUsageScope } from "./Visibility";

const field = "bg-slate-800 border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-500";

const LEVEL_RANK: Record<string, number> = { none: 0, read: 1, write: 2 };

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1 text-[10px] text-amber-400" role="alert">
      <AlertTriangle className="w-3 h-3 shrink-0" />{children}
    </p>
  );
}

// ─── Custom editor ───────────────────────────────────────────────────────────────

export function McpCustomAccessEditor({ server, value, info, disabled, onChange }: {
  server: string;
  value: McpAccessLimit;
  info: McpServerInfo;
  disabled?: boolean;
  onChange: (next: McpAccessLimit) => void;
}) {
  const githubApp = isGithubApp(info);
  const perms = value.permissions ?? null;
  const app = info.app_permissions;
  // Names stored but not offered (the App lacks them) stay listed so they can be removed.
  const names = [
    ...info.permissions_available,
    ...Object.keys(perms ?? {}).filter((n) => !info.permissions_available.includes(n)),
  ];
  const tools = value.tools ?? null;
  // Typed text is kept as is; the list is what it parses to.
  const [toolsText, setToolsText] = useState((tools ?? []).join("\n"));
  useEffect(() => {
    setToolsText((t) => (sameList(parseLines(t), tools ?? []) ? t : (tools ?? []).join("\n")));
  }, [tools]);
  const withheld = withheldReason(value, githubApp);

  return (
    <div className="rounded border border-slate-700/70 bg-slate-950/40 p-2 space-y-2" data-testid={`mcp-custom-${server}`}>
      {githubApp && (
        <div className="space-y-1">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
            <input type="checkbox" checked={perms !== null} disabled={disabled}
              aria-label={`Limit GitHub App permissions for ${server}`}
              onChange={(e) => onChange({ ...value, permissions: e.target.checked ? { metadata: "read" } : null })} />
            Limit GitHub App permissions
            {perms === null && <span className="text-[10px] text-slate-500">(off: everything the App has)</span>}
          </label>
          {perms !== null && (
            <div className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1 pl-5 w-fit">
              {names.map((n) => {
                // With the installation's permissions known, a level above the App's is not offered.
                const cap = app ? (app[n] ?? "none") : "write";
                const lacks = app !== null && !(n in app);
                return (
                  <React.Fragment key={n}>
                    <span className="text-[11px] font-mono text-slate-300 self-center">
                      {n}{lacks && <span className="text-[9px] text-amber-400 ml-1">(App lacks it)</span>}
                    </span>
                    <select aria-label={`${n} permission for ${server}`} disabled={disabled} className={field}
                      value={perms[n] ?? "none"}
                      onChange={(e) => {
                        const next = { ...perms };
                        if (e.target.value === "none") delete next[n];
                        else next[n] = e.target.value as McpPermissionLevel;
                        onChange({ ...value, permissions: next });
                      }}>
                      {PERMISSION_LEVELS.map((l) => (
                        <option key={l} value={l} disabled={LEVEL_RANK[l] > LEVEL_RANK[cap] && perms[n] !== l}>{l}</option>
                      ))}
                    </select>
                  </React.Fragment>
                );
              })}
            </div>
          )}
          {app && <p className="text-[10px] text-slate-500 pl-5">Levels are capped at what the GitHub App installation has.</p>}
        </div>
      )}
      <div className="space-y-1">
        <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
          <input type="checkbox" checked={tools !== null} disabled={disabled}
            aria-label={`Limit tools for ${server}`}
            onChange={(e) => onChange({ ...value, tools: e.target.checked ? [] : null })} />
          Limit tools
          {tools === null && <span className="text-[10px] text-slate-500">(off: every tool the integration allows)</span>}
        </label>
        {tools !== null && (
          <textarea aria-label={`Tool patterns for ${server}`} disabled={disabled} rows={3}
            placeholder={"one glob per line, e.g.\nget_*\nlist_*"}
            className={`${field} w-full font-mono`}
            value={toolsText}
            onChange={(e) => { setToolsText(e.target.value); onChange({ ...value, tools: parseLines(e.target.value) }); }} />
        )}
      </div>
      {githubApp && (
        <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
          <input type="checkbox" checked={value.git_read !== false} disabled={disabled}
            onChange={(e) => onChange({ ...value, git_read: e.target.checked })} />
          Allow read-only clone
        </label>
      )}
      {withheld && <Warning>{withheld} Carrier will not hand it to the agent.</Warning>}
    </div>
  );
}

function parseLines(text: string): string[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean);
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

// ─── Agent's own MCP servers ─────────────────────────────────────────────────────

/** The MCP addon of an agent (or a per-use override): servers on/off with an access level each. */
export function McpServersEditor({ integrations, value, onChange, disabled }: {
  /** null while loading. */
  integrations: McpIntegration[] | null;
  value: Record<string, McpServerSetting>;
  onChange: (next: Record<string, McpServerSetting>) => void;
  disabled?: boolean;
}) {
  const { infoFor } = useMcpAccessPresets();
  if (integrations === null) return <p className="text-[10px] text-slate-500">loading…</p>;
  const offered = integrations.map((m) => m.name);
  // Servers stored on the addon but no longer offered stay visible so they can be switched off.
  const all = [...offered, ...Object.keys(value).filter((n) => !offered.includes(n))];
  if (!all.length) return <p className="text-[10px] text-slate-500">None available.</p>;
  return (
    <div className="space-y-1.5">
      {all.map((name) => {
        const setting = value[name];
        const on = serverEnabled(setting);
        const info = infoFor(name, integrations.find((m) => m.name === name)?.auth);
        const preset = serverPreset(setting);
        const options = agentPresetOptions(info);
        // A stored level this server does not offer stays selectable so it is visible.
        const shown: McpPreset[] = options.includes(preset) ? options : [...options, preset];
        const limit = effectiveLimit(setting, info);
        const narrowedUnbrokered = !info.brokered && preset !== "full";
        return (
          <div key={name} className="space-y-1" data-testid={`mcp-server-${name}`}>
            <div className="flex items-center gap-2 flex-wrap">
              <label className="flex items-center gap-1 text-[11px] text-slate-300 min-w-[7rem]">
                <input type="checkbox" checked={on} disabled={disabled}
                  onChange={(e) => onChange({ ...value, [name]: withEnabled(setting, e.target.checked) })} />
                {name}
              </label>
              {on && shown.length > 1 && (
                <select aria-label={`Access for ${name}`} value={preset} disabled={disabled} className={field}
                  onChange={(e) => onChange({ ...value, [name]: withPreset(setting, e.target.value as McpPreset, info) })}>
                  {shown.map((p) => <option key={p} value={p}>{PRESET_LABELS[p]}</option>)}
                </select>
              )}
              {on && shown.length === 1 && (
                <span className="text-[10px] text-slate-500" title="Carrier does not broker this server, so it cannot narrow it">
                  Full (not brokered: cannot be narrowed)
                </span>
              )}
            </div>
            {on && (
              <p className="text-[10px] text-slate-500 pl-5" data-testid={`mcp-summary-${name}`}>
                {accessSummary(limit, isGithubApp(info))}
              </p>
            )}
            {on && narrowedUnbrokered && (
              <div className="pl-5"><Warning>Not brokered: carrier withholds a narrowed level. Set Full or switch it off.</Warning></div>
            )}
            {on && preset === "custom" && info.brokered && typeof setting === "object" && (
              <div className="pl-5">
                <McpCustomAccessEditor server={name} value={setting} info={info} disabled={disabled}
                  onChange={(next) => onChange({ ...value, [name]: { ...setting, ...next, enabled: true, preset: "custom" } })} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Narrowing per workflow use ──────────────────────────────────────────────────

/**
 * Narrows MCP access for one use of one or more agents. `servers` are the ones
 * the agent(s) have; keys already in `value` are listed too, so a narrowing for
 * a server the agent lost can still be cleared.
 */
export function McpAccessNarrowing({ servers, settingFor, value, onChange, disabled, label }: {
  servers: string[];
  /** The agent's own setting for a server, for the "agent has" line; omit for several agents. */
  settingFor?: (server: string) => McpServerSetting | undefined;
  value: McpAccessMap | undefined;
  onChange: (next: McpAccessMap | undefined) => void;
  disabled?: boolean;
  /** Suffix for the select labels, e.g. "this step". */
  label: string;
}) {
  const { infoFor } = useMcpAccessPresets();
  const all = [...servers, ...Object.keys(value ?? {}).filter((s) => !servers.includes(s))];
  return (
    <div className="space-y-2" data-testid="mcp-access-narrowing">
      <p className="text-[10px] text-slate-500">
        Can only restrict: a step never gets more than the agent has. Deny takes the server away for this use.
      </p>
      {all.length === 0 && <p className="text-[10px] text-slate-500">The agent has no MCP servers.</p>}
      {all.map((server) => {
        const info = infoFor(server);
        const choice = stepChoice(value, server);
        const options = stepChoiceOptions(info);
        const shown: StepAccessChoice[] = options.includes(choice) ? options : [...options, choice];
        const limit = value?.[server];
        const own = settingFor?.(server);
        const ownOn = settingFor ? serverEnabled(own) : true;
        return (
          <div key={server} className="space-y-1" data-testid={`mcp-narrow-${server}`}>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono text-slate-300 min-w-[6rem]">{server}</span>
              <select aria-label={`Access for ${server} in ${label}`} value={choice} disabled={disabled} className={field}
                onChange={(e) => onChange(withStepChoice(value, server, e.target.value as StepAccessChoice, info))}>
                {shown.map((c) => <option key={c} value={c}>{STEP_CHOICE_LABELS[c]}</option>)}
              </select>
              {!info.brokered && <span className="text-[10px] text-slate-500">not brokered: only Deny narrows it</span>}
            </div>
            {settingFor && (
              <p className="text-[10px] text-slate-500 pl-1">
                {ownOn
                  ? <>Agent has: {PRESET_LABELS[serverPreset(own)]} ({accessSummary(effectiveLimit(own, info), isGithubApp(info))})</>
                  : <>The agent does not have this server: nothing to narrow.</>}
              </p>
            )}
            {!info.brokered && choice !== "inherit" && choice !== "deny" && (
              <Warning>Not brokered: carrier withholds a narrowed server. Use Inherit or Deny.</Warning>
            )}
            {choice === "custom" && limit && info.brokered && (
              <McpCustomAccessEditor server={server} value={limit} info={info} disabled={disabled}
                onChange={(next) => onChange({ ...(value ?? {}), [server]: { ...limit, ...next, preset: "custom" } })} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The narrowing control of a static agent step: servers come from the step's agent. */
export function AgentStepMcpAccess({ agentId, overrides, value, onChange, disabled }: {
  agentId: string | undefined;
  /** The step's addon overrides; an MCP one replaces the agent's own. */
  overrides: Parameters<typeof mergeAddons>[1] | undefined;
  value: McpAccessMap | undefined;
  onChange: (next: McpAccessMap | undefined) => void;
  disabled?: boolean;
}) {
  const workflowId = useUsageScope()?.workflowId ?? null;
  const id = agentId?.trim() || null;
  const { data: agent, error } = useSWR(
    id ? ["/agents", id, workflowId] : null,
    () => getAgent(id as string, workflowId ?? undefined),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  if (!id) return <p className="text-[10px] text-slate-500">Set the agent first.</p>;
  const addons = mergeAddons(agent?.addons ?? [], overrides ?? []);
  return (
    <>
      {error && <p className="text-[10px] text-amber-400">Could not load the agent&apos;s MCP servers: {String((error as Error).message ?? error)}</p>}
      {!agent && !error && <p className="text-[10px] text-slate-500">loading…</p>}
      <McpAccessNarrowing
        servers={enabledServers(addons)}
        settingFor={agent ? (s) => agentSetting(addons, s) : undefined}
        value={value}
        onChange={onChange}
        disabled={disabled}
        label="this step"
      />
    </>
  );
}
