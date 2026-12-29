"use client";

import { useState } from "react";
import { clsx } from "clsx";
import { ChevronDown, ChevronRight, GitBranch, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { updateConcurrencyLimit, type ConcurrencyLimit, type LimitKind } from "@/lib/concurrencyApi";
import { limitLabel, limitsOf, spanSince, STAGE_ORDER } from "@/lib/concurrencyStages";
import { useConcurrencyLimits, useNow } from "@/hooks/useConcurrencyLimits";
import { ConcurrencyPanel, EntryRow, type EntryLinks } from "../panels/ConcurrencyPanel";
import { PanelShell } from "../panels/dock";
import { dsFieldCls } from "../fieldStyles";
import { AddLimitDialog, DeleteLimitDialog } from "./LimitDialogs";
import { STAGES } from "./stages";

interface PanelLinks extends EntryLinks {
  onOpenRuntime?: (runnerId: string) => void;
}

/**
 * The limits of workflows, agents and runtimes: what they are, where they are
 * set, and add, change and delete. A carrier without them keeps the panel it had.
 */
export function LimitsPanel({ onClose, ...links }: PanelLinks & { onClose: () => void }) {
  const { limits, error, reload } = useConcurrencyLimits({ live: true });
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<ConcurrencyLimit | null>(null);
  const now = useNow(10_000);

  if (limits === null) return <ConcurrencyPanel onClose={onClose} {...links} />;
  return (
    <PanelShell id="concurrency" onClose={onClose}
      actions={limits ? (
        <button type="button" onClick={() => setAdding(true)}
          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold transition-colors">
          <Plus className="w-3 h-3" />Add limit
        </button>
      ) : !error && <Loader2 className="w-3 h-3 text-slate-500 animate-spin" />}>
      <div className="flex-1 overflow-y-auto p-2 space-y-4">
        {error && (
          <p role="alert" className="text-[10px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1">{error.message}</p>
        )}
        {limits && STAGE_ORDER.map((kind) => (
          <LimitSection key={kind} kind={kind} limits={limitsOf(limits, kind)} now={now} links={links}
            onDelete={setDeleting} onChanged={reload} />
        ))}
      </div>
      {adding && limits && (
        <AddLimitDialog existing={STAGE_ORDER.flatMap((kind) => limitsOf(limits, kind))}
          onClose={() => setAdding(false)} onAdded={() => { setAdding(false); void reload(); }} />
      )}
      {deleting && (
        <DeleteLimitDialog limit={deleting} onClose={() => setDeleting(null)}
          onDeleted={() => { setDeleting(null); void reload(); }} />
      )}
    </PanelShell>
  );
}

function LimitSection({ kind, limits, now, links, onDelete, onChanged }: {
  kind: LimitKind;
  limits: ConcurrencyLimit[];
  now: number;
  links: PanelLinks;
  onDelete: (limit: ConcurrencyLimit) => void;
  onChanged: () => unknown;
}) {
  const { title, icon: Icon, accent, hint } = STAGES[kind];
  return (
    <section aria-label={title} className="space-y-1.5">
      <div>
        <h3 className={clsx("flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide", accent)}>
          <Icon className="w-3.5 h-3.5" aria-hidden />{title}
          <span className="font-normal text-slate-500">{limits.length}</span>
        </h3>
        <p className="text-[10px] text-slate-500">{hint}</p>
      </div>
      {limits.length === 0
        ? <p className="text-[10px] text-slate-600">No limits.</p>
        : limits.map((limit) => (
          <LimitCard key={limit.key} limit={limit} now={now} links={links}
            onDelete={() => onDelete(limit)} onChanged={onChanged} />
        ))}
    </section>
  );
}

function LimitCard({ limit, now, links, onDelete, onChanged }: {
  limit: ConcurrencyLimit;
  now: number;
  links: PanelLinks;
  onDelete: () => void;
  onChanged: () => unknown;
}) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const label = limitLabel(limit);
  const openItem = opener(links, limit.kind === "runtime" ? "runner" : limit.kind, limit.workflow_id ?? limit.agent_id ?? limit.runner_id);
  const runs = limit.holders.length + limit.queue.length;
  return (
    <div data-testid={`limit-${limit.key}`} className={clsx("border px-3 py-2 space-y-1", STAGES[limit.kind].card)}>
      <div className="flex items-center gap-1.5 min-w-0">
        <ItemLink name={label} onOpen={openItem} className="flex-1 min-w-0 truncate text-left text-xs font-semibold text-slate-200" />
        {limit.can_edit && !editing && (
          <>
            <button type="button" onClick={() => setEditing(true)} title="Change the limit" aria-label={`Change the limit of ${label}`}
              className="p-0.5 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200"><Pencil className="w-3 h-3" /></button>
            <button type="button" onClick={onDelete} title="Delete the limit" aria-label={`Delete the limit of ${label}`}
              className="p-0.5 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-red-400"><Trash2 className="w-3 h-3" /></button>
          </>
        )}
      </div>
      {editing ? (
        <LimitForm limit={limit} label={label} onCancel={() => setEditing(false)}
          onSaved={async () => { await onChanged(); setEditing(false); }} />
      ) : (
        <p className="text-[11px] text-slate-400">
          <span className="font-semibold text-slate-200">{limit.used} of {limit.limit}</span> in use
          {limit.queue.length > 0 && <> · <span className="text-amber-300">{limit.queue.length} waiting</span></>}
        </p>
      )}
      <SourceLine limit={limit} links={links} />
      {runs > 0 && (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-0.5 text-[10px] text-slate-500 hover:text-slate-300">
          {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}{open ? "Hide runs" : "Show runs"}
        </button>
      )}
      {open && (
        <ul className="space-y-0.5">
          {limit.holders.map((h, i) => (
            <li key={h.id ?? `private:${i}`}><EntryRow entry={h} {...links} time={since("since", h.acquired_at, now)} /></li>
          ))}
          {[...limit.queue].sort((a, b) => a.position - b.position).map((w) => (
            <li key={w.id ?? `private:${w.position}`} className="flex items-start gap-1">
              <span className="shrink-0 text-[10px] text-amber-300 font-semibold">{w.position}.</span>
              <EntryRow entry={w} {...links} time={since("waiting", w.enqueued_at, now)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function since(word: string, iso: string | null, now: number): string | null {
  const span = spanSince(iso, now);
  return span && `${word} ${span}`;
}

function opener(links: PanelLinks, type: "workflow" | "agent" | "runner", id: string | null): (() => void) | undefined {
  const open = type === "workflow" ? links.onOpenWorkflow : type === "agent" ? links.onOpenAgent : links.onOpenRuntime;
  return open && id ? () => open(id) : undefined;
}

function ItemLink({ name, onOpen, className }: { name: string; onOpen?: () => void; className?: string }) {
  return onOpen
    ? <button type="button" onClick={onOpen} title={`Open ${name}`} className={clsx("hover:underline", className)}>{name}</button>
    : <span className={className} title={name}>{name}</span>;
}

/** Where the number comes from, with a way to the item it is set on. */
function SourceLine({ limit, links }: { limit: ConcurrencyLimit; links: PanelLinks }) {
  const { source } = limit;
  const link = "text-sky-300";
  const copied = source.copied_from;
  return (
    <div className="space-y-0.5 text-[10px] text-slate-500">
      <p>
        {source.type === "agent" && limit.kind === "runtime" ? "Comes from the limit of agent "
          : `Set on the ${source.type === "runner" ? "machine" : source.type} `}
        {source.name || source.id
          ? <ItemLink name={source.name || source.id || ""} onOpen={opener(links, source.type, source.id)} className={link} />
          : "you cannot see"}
      </p>
      {copied && (
        <p>
          Taken over{Number.isNaN(Date.parse(copied.at)) ? "" : ` on ${new Date(copied.at).toLocaleDateString()}`} from the agents on it:{" "}
          {copied.agents.map((agent, i) => (
            <span key={agent.id}>
              {i > 0 && ", "}<ItemLink name={agent.name || agent.id} onOpen={opener(links, "agent", agent.id)} className={link} />
            </span>
          ))}
          {copied.hidden > 0 && `${copied.agents.length > 0 ? " and " : ""}${copied.hidden} you cannot see`}
        </p>
      )}
      {source.repo && (
        <p className="flex items-center gap-1">
          <GitBranch className="w-3 h-3 shrink-0" aria-hidden />
          Managed by repository {source.repo}{!limit.can_edit && ": change it in git"}
        </p>
      )}
    </div>
  );
}

function LimitForm({ limit, label, onCancel, onSaved }: {
  limit: ConcurrencyLimit;
  label: string;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const [text, setText] = useState(String(limit.limit));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = Number(text);
  const valid = Number.isInteger(value) && value >= 1;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      await updateConcurrencyLimit(limit.key, value);
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-1" onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}>
      <div className="flex items-center gap-1.5 text-[11px]">
        <input type="number" min={1} step={1} autoFocus value={text} onChange={(e) => setText(e.target.value)}
          aria-label={`Limit of ${label}`} className={clsx(dsFieldCls, "w-20! px-2! py-1!")} />
        <button type="submit" disabled={busy || !valid}
          className="px-2 py-1 rounded-sm bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40">Save</button>
        <button type="button" onClick={onCancel} className="px-2 py-1 rounded-sm bg-slate-800 text-slate-300 hover:bg-slate-700">Cancel</button>
      </div>
      {value < limit.used && valid && <p className="text-[10px] text-slate-500">Nothing is stopped: the runs at work finish first.</p>}
      {error && <p role="alert" className="text-[10px] text-red-400">{error}</p>}
    </form>
  );
}
