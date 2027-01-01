"use client";

import { RunStatusBadge } from "../StatusBadge";
import { runTitle } from "@/lib/factory/runPlaces";
import type { WorkflowRun } from "@/lib/types";

export const SEARCH_FIELD = "w-full rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-sky-600 focus:outline-hidden";

/** When, in the reader's own way of writing dates. */
function RunDate({ iso }: { iso: string }) {
  const date = new Date(iso);
  return (
    <time dateTime={iso} className="whitespace-nowrap">
      {Number.isNaN(date.getTime()) ? iso : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
    </time>
  );
}

/** Runs as a table. The name is a button; a press anywhere on the row does the same. */
export function RunRows({ label, runs, lastColumn, onPick }: {
  /** Name of the table for those who do not see its surroundings. */
  label: string;
  runs: WorkflowRun[];
  /** Instead of the run's status, e.g. how it left a step. */
  lastColumn?: { title: string; render: (run: WorkflowRun) => React.ReactNode };
  onPick: (run: WorkflowRun) => void;
}) {
  return (
    <table aria-label={label} className="w-full table-fixed text-left text-xs text-slate-300">
      <thead className="text-[10px] uppercase tracking-wide text-slate-500">
        <tr>
          <th scope="col" className="w-36 pb-1 font-medium max-sm:w-24">Started</th>
          <th scope="col" className="pb-1 font-medium">Run</th>
          <th scope="col" className="w-40 pb-1 font-medium max-sm:w-24">{lastColumn?.title ?? "Status"}</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((run) => (
          <tr key={run.id} onClick={() => onPick(run)} className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/50">
            <td className="py-1.5 pr-2 align-top text-slate-500 max-sm:[&>time]:whitespace-normal"><RunDate iso={run.created_at} /></td>
            <td className="py-1.5 pr-2 align-top">
              <button type="button" className="block w-full truncate text-left text-slate-200 hover:underline" title={run.user_request}
                onClick={(e) => { e.stopPropagation(); onPick(run); }}>
                {runTitle(run)}
              </button>
            </td>
            <td className="py-1.5 align-top">{lastColumn ? lastColumn.render(run) : <RunStatusBadge run={run} size="xs" />}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
