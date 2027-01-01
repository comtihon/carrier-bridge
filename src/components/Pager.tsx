"use client";

/** Previous / next under a list that is read page by page. */
export function Pager({ page, pageSize, total, noun, onPrev, onNext }: {
  page: number;
  pageSize: number;
  total: number;
  /** What the list shows, e.g. "runs". */
  noun: string;
  onPrev: () => void;
  onNext: () => void;
}) {
  const last = Math.min((page + 1) * pageSize, total);
  const button = "px-2 py-0.5 rounded-sm hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed";
  return (
    <div className="flex items-center justify-between px-1 py-1 text-[10px] text-slate-500">
      <button type="button" onClick={onPrev} disabled={page === 0} aria-label={`Previous ${noun}`} className={button}>← Prev</button>
      <span>{page * pageSize + 1}–{last} of {total}</span>
      <button type="button" onClick={onNext} disabled={last >= total} aria-label={`Next ${noun}`} className={button}>Next →</button>
    </div>
  );
}
