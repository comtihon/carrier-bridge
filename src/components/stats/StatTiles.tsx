"use client";

export interface StatTileProps {
  label: string;
  /** Already formatted. */
  value: string;
  /** A short second line, e.g. "12 finished". */
  note?: string;
}

/** Headline numbers in a row that wraps. */
export function StatTiles({ tiles }: { tiles: StatTileProps[] }) {
  return (
    <dl className="grid gap-2 grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))]">
      {tiles.map(({ label, value, note }) => (
        <div key={label} className="rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3">
          <dt className="text-[11px] text-slate-400">{label}</dt>
          <dd className="mt-0.5 text-xl font-semibold text-slate-100">{value}</dd>
          {note && <dd className="text-[11px] text-slate-500">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}
