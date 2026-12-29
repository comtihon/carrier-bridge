"use client";

import { useEffect, useState } from "react";
import { KeyRound, Loader2, Pencil, RefreshCw, Unplug } from "lucide-react";
import {
  disconnectApp, listAgents, fetchWorkflows, updateConnectedApp, type ConnectedApp,
} from "@/lib/api";
import { useConnectedApps } from "@/hooks/useConnectedApps";
import { CreateAppKeyDialog } from "../AppDialogs";
import { useUnsavedFlag, useUnsavedGuard } from "../shell/unsavedChanges";
import { formatLastSeen } from "./UsersAdmin";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Request failed");

/**
 * Apps that start workflows with a credential of their own (Immich): what each
 * may start and use, disconnecting one, and keys for connecting another.
 */
export function AppsAdmin() {
  const { apps, error: loadError, isLoading, reload } = useConnectedApps();
  const [makingKey, setMakingKey] = useState(false);
  const guard = useUnsavedGuard();
  const [editing, setEditing] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function disconnect(app: ConnectedApp) {
    setBusy(app.id);
    setError(null);
    try {
      await disconnectApp(app.id);
      setLeaving(null);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(null);
      await reload();
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-2 px-4 py-2 border-b border-slate-800 shrink-0">
        <p className="text-[11px] text-slate-500 flex-1">
          To connect Immich, open Administration → Carrier there and enter this address.
        </p>
        <button onClick={() => reload()} title="Reload apps" aria-label="Reload apps"
          className="p-1.5 rounded hover:bg-slate-800 text-slate-500 hover:text-slate-200">
          {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
        <button onClick={() => setMakingKey(true)}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold">
          <KeyRound className="w-3 h-3" />Create connection key
        </button>
      </div>

      <div className="flex-1 overflow-auto px-4 py-3 space-y-3">
        {(error ?? loadError) && (
          <p role="alert" className="text-[11px] text-red-400 bg-red-950/30 border border-red-800 rounded px-2 py-1">
            {error ?? loadError?.message}
          </p>
        )}
        {isLoading && apps.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">Loading…</p>
        ) : apps.length === 0 && !loadError ? (
          <p className="text-xs text-slate-500 text-center py-6">No connected apps yet.</p>
        ) : (
          <ul className="space-y-2">
            {apps.map((app) => (
              <li key={app.id} aria-label={app.name} className="border border-slate-800 rounded-lg px-3 py-2.5 space-y-2">
                <div className="flex items-center gap-3 text-xs">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-slate-100">
                      {app.name} <span className="font-mono text-[10px] font-normal text-slate-500">{app.id}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 break-words">
                      {[app.url, app.version, app.owner_name && `connected by ${app.owner_name}`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {app.connected ? `last seen ${formatLastSeen(app.last_seen)}` : "key not used yet"}
                  </span>
                  <button onClick={() => guard(() => setEditing(editing === app.id ? null : app.id))} aria-expanded={editing === app.id}
                    title="Choose workflows and agents" aria-label={`Choose workflows and agents of ${app.name}`}
                    className="p-1 rounded hover:bg-slate-800 text-slate-500 hover:text-slate-200">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => setLeaving(app.id)} title="Disconnect" aria-label={`Disconnect ${app.name}`}
                    className="p-1 rounded hover:bg-slate-800 text-slate-500 hover:text-red-300">
                    <Unplug className="w-3.5 h-3.5" />
                  </button>
                </div>
                {leaving === app.id && (
                  <div className="flex items-center gap-2 text-[11px] text-amber-300/90">
                    <p className="flex-1">
                      {app.name} loses its access, and the agents and workflows made for it are deleted.
                    </p>
                    <button onClick={() => setLeaving(null)} className="px-2 py-1 rounded bg-slate-800 text-slate-300">Keep</button>
                    <button onClick={() => disconnect(app)} disabled={busy === app.id}
                      className="px-2 py-1 rounded bg-red-900/60 text-red-200 hover:bg-red-800 disabled:opacity-50">
                      Disconnect
                    </button>
                  </div>
                )}
                {editing === app.id && (
                  <AppAccess app={app} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload(); }} />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {makingKey && <CreateAppKeyDialog onClose={() => setMakingKey(false)} onCreated={() => void reload()} />}
    </div>
  );
}

type Option = { id: string; name: string };

const sameIds = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((id) => b.has(id));

/** Which workflows an app may start and which agents it may use. */
function AppAccess({ app, onClose, onSaved }: { app: ConnectedApp; onClose: () => void; onSaved: () => void }) {
  const [options, setOptions] = useState<{ workflows: Option[]; agents: Option[] } | null>(null);
  const [workflows, setWorkflows] = useState(() => new Set(app.workflows));
  const [agents, setAgents] = useState(() => new Set(app.agents));
  // The app's lists are re-read now and then; the edits are against those it opened with.
  const [initial] = useState({ workflows: new Set(app.workflows), agents: new Set(app.agents) });
  useUnsavedFlag(!sameIds(workflows, initial.workflows) || !sameIds(agents, initial.agents));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    Promise.all([fetchWorkflows(), listAgents()]).then(
      ([allWorkflows, allAgents]) => { if (current) setOptions({ workflows: allWorkflows, agents: allAgents }); },
      (err) => { if (current) setError(messageOf(err)); },
    );
    return () => { current = false; };
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await updateConnectedApp(app.id, { workflows: [...workflows], agents: [...agents] });
      onSaved();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <div className="border-t border-slate-800 pt-2 space-y-2">
      {error && <p role="alert" className="text-[11px] text-red-400">{error}</p>}
      {!options && !error && <p className="text-[11px] text-slate-500">Loading…</p>}
      {options && (
        <>
          <div className="grid sm:grid-cols-2 gap-4">
            <Choices label="Workflows it may start" options={options.workflows} chosen={workflows} onChange={setWorkflows} />
            <Choices label="Agents it may use" options={options.agents} chosen={agents} onChange={setAgents} />
          </div>
          <p className="text-[11px] text-amber-300/90">
            Workflows and agents that you add here keep their own tools and secrets. The app decides what they are asked.
          </p>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className="px-2.5 py-1 text-[11px] rounded bg-slate-800 text-slate-300">Cancel</button>
            <button onClick={save} disabled={busy}
              className="px-2.5 py-1 text-[11px] font-semibold rounded bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50">
              Save
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Choices({ label, options, chosen, onChange }: {
  label: string;
  options: Option[];
  chosen: Set<string>;
  onChange: (chosen: Set<string>) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-[11px] font-medium text-slate-400 mb-1">{label}</legend>
      <div className="max-h-48 overflow-auto space-y-1">
        {options.map(({ id, name }) => (
          <label key={id} className="flex items-center gap-2 text-[11px] text-slate-300">
            <input type="checkbox" checked={chosen.has(id)}
              onChange={(e) => {
                const next = new Set(chosen);
                if (e.target.checked) next.add(id); else next.delete(id);
                onChange(next);
              }} />
            <span className="truncate">{name || id}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
