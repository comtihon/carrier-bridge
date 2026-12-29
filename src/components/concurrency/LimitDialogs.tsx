"use client";

import { useEffect, useId, useState } from "react";
import { clsx } from "clsx";
import { fetchWorkflows, listAgentSummaries, listRunners, type Runner } from "@/lib/api";
import {
  createConcurrencyLimit, deleteConcurrencyLimit,
  type ConcurrencyLimit, type LimitKind, type NewLimit,
} from "@/lib/concurrencyApi";
import { limitLabel, STAGE_ORDER } from "@/lib/concurrencyStages";
import { agentDisplayName } from "@/lib/runners";
import { ModalShell } from "../IntegrationWorkflows";
import { canEdit } from "../Visibility";
import { dsFieldCls } from "../fieldStyles";
import { STAGES } from "./stages";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Request failed");
const cancelBtn = "px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors";

interface Option {
  id: string;
  name: string;
}

type Items = { options: Option[]; runners: Runner[] };

/** What the caller may set a limit on. A machine of a repository is changed in git, in every mode. */
async function loadItems(kind: LimitKind, taken: Set<string>): Promise<Items> {
  if (kind === "runtime") {
    const runners = (await listRunners()).filter((r) => canEdit(r) && !r.source);
    return { options: runners.map((r) => ({ id: r.id, name: r.name })), runners };
  }
  const found = kind === "workflow"
    ? (await fetchWorkflows()).filter((w) => !w.readonly && canEdit(w))
    : (await listAgentSummaries()).filter((a) => !a.builtin && canEdit(a));
  const options = found.filter((item) => !taken.has(`${kind}:${item.id}`))
    .map(({ id, name }) => ({ id, name: name || id }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { options, runners: [] };
}

export function AddLimitDialog({ existing, onClose, onAdded }: {
  existing: ConcurrencyLimit[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const [taken] = useState(() => new Set(existing.map((limit) => limit.key)));
  const [kind, setKind] = useState<LimitKind>("workflow");
  const [items, setItems] = useState<Items | null>(null);
  const [itemId, setItemId] = useState("");
  const [acpAgent, setAcpAgent] = useState("");
  const [limit, setLimit] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [itemField, agentField, limitField] = [useId(), useId(), useId()];

  useEffect(() => {
    let live = true;
    loadItems(kind, taken).then(
      (loaded) => { if (live) setItems(loaded); },
      (err) => { if (live) { setItems({ options: [], runners: [] }); setError(messageOf(err)); } },
    );
    return () => { live = false; };
  }, [kind, taken]);

  function choose(next: LimitKind) {
    if (next === kind) return;
    setKind(next);
    setItems(null);
    setItemId("");
    setAcpAgent("");
    setError(null);
  }

  const freeAgents = (items?.runners.find((r) => r.id === itemId)?.agents ?? []).filter((name) => !taken.has(`runner:${itemId}:${name}`));
  const slots = Number(limit);
  const complete = !!itemId && (kind !== "runtime" || !!acpAgent) && Number.isInteger(slots) && slots >= 1;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!complete) return;
    const body: NewLimit = kind === "workflow" ? { kind, workflow_id: itemId, limit: slots }
      : kind === "agent" ? { kind, agent_id: itemId, limit: slots }
        : { kind, runner_id: itemId, acp_agent: acpAgent, limit: slots };
    setBusy(true);
    setError(null);
    try {
      await createConcurrencyLimit(body);
      onAdded();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  const noun = kind === "runtime" ? "Machine" : kind === "agent" ? "Agent" : "Workflow";
  return (
    <ModalShell title="Add a concurrency limit" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-xs text-slate-300">
        <fieldset className="space-y-1.5">
          <legend className="mb-1 font-medium text-slate-400">Limit for</legend>
          <div className="flex gap-2">
            {STAGE_ORDER.map((option) => {
              const { icon: Icon, accent } = STAGES[option];
              return (
                <label key={option} className={clsx("flex flex-1 items-center gap-1.5 rounded-lg border px-2 py-1.5 cursor-pointer",
                  option === kind ? "border-sky-600 bg-sky-950/40" : "border-slate-700 bg-slate-800/40")}>
                  <input type="radio" name="limit-kind" checked={option === kind} onChange={() => choose(option)} className="accent-sky-500" />
                  <Icon className={clsx("w-3.5 h-3.5", accent)} aria-hidden />
                  {option === "workflow" ? "Workflow" : option === "agent" ? "Agent" : "Runtime"}
                </label>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">{STAGES[kind].hint} More wait in a queue.</p>
        </fieldset>

        <div className="space-y-1">
          <label htmlFor={itemField}>{noun}</label>
          <select id={itemField} value={itemId} disabled={!items} className={dsFieldCls}
            onChange={(e) => { setItemId(e.target.value); setAcpAgent(""); }}>
            <option value="">{items ? "— select —" : "loading…"}</option>
            {items?.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {items && (
            <p className="text-[11px] text-slate-500">
              Only what you may edit{kind === "runtime" ? "." : " and what has no limit yet."}
            </p>
          )}
        </div>

        {kind === "runtime" && (
          <div className="space-y-1">
            <label htmlFor={agentField}>Agent on that machine</label>
            <select id={agentField} value={acpAgent} disabled={!itemId} onChange={(e) => setAcpAgent(e.target.value)} className={dsFieldCls}>
              <option value="">— select —</option>
              {freeAgents.map((name) => <option key={name} value={name}>{agentDisplayName(name)}</option>)}
            </select>
            {itemId && freeAgents.length === 0 && (
              <p className="text-[11px] text-amber-300">Every agent of this machine has a limit already.</p>
            )}
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor={limitField}>At most at once</label>
          <input id={limitField} type="number" min={1} step={1} value={limit} onChange={(e) => setLimit(e.target.value)} className={dsFieldCls} />
        </div>

        {error && <p role="alert" className="text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={cancelBtn}>Cancel</button>
          <button type="submit" disabled={busy || !complete}
            className="px-3 py-1.5 rounded-lg bg-sky-600 font-semibold text-white hover:bg-sky-500 disabled:opacity-40">
            Add limit
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function DeleteLimitDialog({ limit, onClose, onDeleted }: {
  limit: ConcurrencyLimit;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteConcurrencyLimit(limit.key);
      onDeleted();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Delete this limit?" onClose={onClose}>
      <p className="text-xs text-slate-300">
        <span className="font-semibold text-white">{limitLabel(limit)}</span> will take any number of runs at once.
        {limit.queue.length > 0 && ` The ${limit.queue.length} waiting now start within about 20 seconds.`}
      </p>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={cancelBtn}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void remove()}
          className="px-3 py-1.5 text-xs rounded-lg bg-red-700 text-white hover:bg-red-600 disabled:opacity-40 transition-colors">
          Delete limit
        </button>
      </div>
    </ModalShell>
  );
}
