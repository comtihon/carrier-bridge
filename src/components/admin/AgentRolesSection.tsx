"use client";

import { useId, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { Plus, X } from "lucide-react";
import { isApiStatus, listAgentRoles, type AgentRole } from "@/lib/api";
import { getAgentRolesSection, saveAgentRoles, type AgentRolesSection as Section } from "@/lib/agentRolesApi";
import { dsFieldCls } from "../fieldStyles";
import { GeneralSection } from "./GeneralAdmin";

interface RolesState {
  section: Section;
  used: AgentRole[];
}

/** Null on a carrier that has no list of roles. */
async function loadRoles(): Promise<RolesState | null> {
  try {
    const [section, used] = await Promise.all([getAgentRolesSection(), listAgentRoles()]);
    return { section, used };
  } catch (err) {
    if (isApiStatus(err, 404)) return null;
    throw err;
  }
}

/** Administration > General: the roles an agent can be given. Each change is saved at once. */
export function AgentRolesSection() {
  const { data, error: loadError, mutate } = useSWR("/settings/agents", loadRoles, { revalidateOnFocus: false, shouldRetryOnError: false });
  const { mutate: mutateKey } = useSWRConfig();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  if (data === null || (data === undefined && !loadError)) return null;
  const listed = data?.section.value.roles ?? [];
  const agentsOf = (role: string) => data?.used.find((r) => r.name === role)?.agents ?? 0;
  const dropped = (data?.used ?? []).filter((r) => !listed.includes(r.name) && r.agents > 0);
  const typed = name.trim().toLowerCase();

  async function save(roles: string[]): Promise<boolean> {
    if (!data) return false;
    setBusy(true);
    setError(null);
    try {
      await saveAgentRoles(roles, data.section.version);
      return true;
    } catch (err) {
      setError(isApiStatus(err, 409) ? "Somebody changed the list meanwhile. This is the current one: try again."
        : err instanceof Error ? err.message : "Request failed");
      return false;
    } finally {
      // Also after a refusal: it may be the list on screen that is old.
      await mutate().catch(() => {});
      // What the agent editor offers.
      void mutateKey("/agents/roles");
      setBusy(false);
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (typed && !listed.includes(typed) && await save([...listed, typed])) setName("");
  }

  return (
    <GeneralSection title="Agent roles"
      description="What an agent can be chosen for. A workflow asks for a role, and carrier picks an agent that has it.">
      {loadError && <p role="alert" className="text-[11px] text-red-400">{(loadError as Error).message}</p>}
      {data && (
        <>
          <ul aria-label="Roles" className="flex flex-wrap gap-1.5">
            {listed.map((role) => (
              <li key={role} className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200">
                {role} <AgentCount n={agentsOf(role)} />
                <button type="button" disabled={busy} onClick={() => void save(listed.filter((r) => r !== role))}
                  title={agentsOf(role) > 0 ? "Remove from the list. Agents that have it keep it." : "Remove"} aria-label={`Remove role ${role}`}
                  className="p-0.5 rounded-sm text-slate-500 hover:text-red-400 disabled:opacity-40"><X className="w-3 h-3" /></button>
              </li>
            ))}
            {listed.length === 0 && <li className="text-xs text-slate-500">No roles: agents cannot be given one.</li>}
          </ul>
          {dropped.length > 0 && (
            <div className="space-y-1 text-xs text-slate-400">
              <p>Not on the list any more, but agents still have them. No other agent can get them:</p>
              <ul aria-label="Roles still in use" className="flex flex-wrap gap-1.5">
                {dropped.map((role) => (
                  <li key={role.name} className="flex items-center gap-1.5 rounded-lg border border-dashed border-slate-700 px-2.5 py-1">
                    {role.name} <AgentCount n={role.agents} />
                    <button type="button" disabled={busy} onClick={() => void save([...listed, role.name])}
                      aria-label={`Put role ${role.name} back on the list`} className="text-sky-400 hover:underline disabled:opacity-40">Put back</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <form onSubmit={add} className="flex items-end gap-2">
            <div className="space-y-1">
              <label htmlFor={inputId} className="block text-xs text-slate-400">New role</label>
              <input id={inputId} value={name} maxLength={64} onChange={(e) => setName(e.target.value)} className={`${dsFieldCls} w-56!`} />
            </div>
            <button type="submit" disabled={busy || !typed || listed.includes(typed)}
              className="flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40">
              <Plus className="w-3.5 h-3.5" />Add role
            </button>
            {listed.includes(typed) && <span className="pb-2 text-[11px] text-slate-500">Already on the list</span>}
          </form>
          {error && <p role="alert" className="text-[11px] text-red-400">{error}</p>}
        </>
      )}
    </GeneralSection>
  );
}

function AgentCount({ n }: { n: number }) {
  return <span className="text-[10px] text-slate-500">{n === 1 ? "1 agent" : `${n} agents`}</span>;
}
