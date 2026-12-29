"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { dsFieldCls } from "../../fieldStyles";

export interface Entry {
  id: string;
  name: string;
  /** One line about what is set. */
  summary: string;
}

const MANY = 8;
const MATCHES = 20;

const matches = (query: string, ...texts: string[]) => texts.some((t) => t.toLowerCase().includes(query.trim().toLowerCase()));

/** The teams or users that have a setting of their own, and a picker to add one. */
export function EntryList({ kind, entries, candidates, onAdd, onRemove, children }: {
  /** "team" or "user", for the labels. */
  kind: string;
  entries: Entry[];
  /** Everybody who could get one; undefined while (or when it cannot be) loaded. */
  candidates: Array<{ id: string; name: string; hint?: string }> | undefined;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  /** The form of one entry. */
  children: (id: string) => React.ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const shown = entries.filter((e) => matches(filter, e.name, e.id));
  return (
    <div className="space-y-2">
      {entries.length > MANY && (
        <input type="search" aria-label={`Filter ${kind}s with a setting`} placeholder={`Filter ${entries.length} ${kind}s…`}
          value={filter} onChange={(e) => setFilter(e.target.value)} className={dsFieldCls} />
      )}
      {entries.length === 0 && <p className="text-xs text-slate-500">No {kind} has settings of its own.</p>}
      <ul className="space-y-1.5 max-h-128 overflow-y-auto">
        {shown.map((entry) => {
          const expanded = open === entry.id;
          const Icon = expanded ? ChevronDown : ChevronRight;
          return (
            <li key={entry.id} className="rounded-lg border border-slate-800 bg-slate-900/40">
              <div className="flex items-center gap-2 px-2 py-1.5">
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : entry.id)}
                  className="flex-1 min-w-0 flex items-center gap-2 text-left">
                  <Icon aria-hidden className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                  <span className="truncate text-xs font-semibold text-slate-200">{entry.name}</span>
                  <span className="truncate text-[11px] text-slate-500">{entry.summary}</span>
                </button>
                <button type="button" onClick={() => onRemove(entry.id)} title="Remove" aria-label={`Remove the settings of ${entry.name}`}
                  className="p-1 rounded-sm text-slate-500 hover:text-red-400 hover:bg-slate-800"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
              {expanded && <div className="space-y-4 border-t border-slate-800 p-3">{children(entry.id)}</div>}
            </li>
          );
        })}
      </ul>
      {adding ? (
        <Picker kind={kind} candidates={candidates?.filter((c) => !entries.some((e) => e.id === c.id))}
          onPick={(id) => { onAdd(id); setFilter(""); setOpen(id); setAdding(false); }} onCancel={() => setAdding(false)} />
      ) : (
        <button type="button" onClick={() => setAdding(true)}
          className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-[11px] font-semibold text-slate-300 transition-colors">
          <Plus className="w-3 h-3" />Add {kind}
        </button>
      )}
    </div>
  );
}

function Picker({ kind, candidates, onPick, onCancel }: {
  kind: string;
  candidates: Array<{ id: string; name: string; hint?: string }> | undefined;
  onPick: (id: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const found = candidates?.filter((c) => matches(query, c.name, c.hint ?? "", c.id)) ?? [];
  return (
    <div className="rounded-lg border border-slate-700 p-2 space-y-2">
      <label htmlFor={id} className="block text-[11px] text-slate-400">Find a {kind}</label>
      <div className="flex gap-2">
        <input id={id} autoFocus type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }} className={dsFieldCls} />
        <button type="button" onClick={onCancel} className="px-2 text-xs text-slate-400 hover:text-slate-200">Cancel</button>
      </div>
      {!candidates && <p className="text-[11px] text-slate-500">The {kind}s are not loaded.</p>}
      {candidates && found.length === 0 && <p className="text-[11px] text-slate-500">No other {kind} matches.</p>}
      <ul className="max-h-48 overflow-y-auto">
        {found.slice(0, MATCHES).map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onPick(c.id)} className="w-full flex items-baseline gap-2 px-2 py-1 rounded-md hover:bg-slate-800 text-left">
              <span className="truncate text-xs text-slate-200">{c.name}</span>
              {c.hint && <span className="truncate text-[11px] text-slate-500">{c.hint}</span>}
            </button>
          </li>
        ))}
      </ul>
      {found.length > MATCHES && <p className="text-[11px] text-slate-500">{found.length - MATCHES} more: type to narrow the list.</p>}
    </div>
  );
}
