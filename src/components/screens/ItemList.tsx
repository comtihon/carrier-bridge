"use client";

import { useState } from "react";

export interface ListedItem {
  id: string;
  label: string;
  note?: React.ReactNode;
  onOpen?: () => void;
}

/** A titled card with names that open what they name; a long one shows its beginning. */
export function ItemList({ title, items, empty, limit = 8 }: { title: string; items: ListedItem[]; empty: string; limit?: number }) {
  const [all, setAll] = useState(false);
  return (
    <section aria-label={title} className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3">
      <h3 className="text-xs font-semibold text-slate-200">
        {title} <span className="font-normal text-slate-500">{items.length}</span>
      </h3>
      {items.length === 0 && <p className="mt-2 text-xs text-slate-500">{empty}</p>}
      <ul className="mt-2 space-y-1.5">
        {(all ? items : items.slice(0, limit)).map(({ id, label, note, onOpen }) => (
          <li key={id} className="flex items-center gap-2 text-xs">
            {onOpen ? (
              <button type="button" onClick={onOpen} title={label}
                className="min-w-0 flex-1 truncate text-left text-slate-200 hover:text-sky-300 hover:underline">{label}</button>
            ) : <span title={label} className="min-w-0 flex-1 truncate text-slate-300">{label}</span>}
            {note && <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-500">{note}</span>}
          </li>
        ))}
      </ul>
      {items.length > limit && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="mt-2 text-[11px] text-sky-400 hover:underline">
          {all ? `Show the first ${limit}` : `Show all ${items.length}`}
        </button>
      )}
    </section>
  );
}
