"use client";

import { useEffect, useRef } from "react";
import { clsx } from "clsx";
import { Loader2 } from "lucide-react";
import { ModalShell } from "../IntegrationWorkflows";
import { Pager } from "../Pager";
import { useRunPage } from "@/hooks/useRunSearch";
import type { WorkflowRun, WorkflowStatus } from "@/lib/types";
import { errorText } from "./errorText";
import { RunRows, SEARCH_FIELD } from "./RunRows";

const PAGE_SIZE = 20;

/** What the list shows; the backend filters by one status at a time. */
const FILTERS = [
  { value: undefined, label: "All" },
  { value: "completed", label: "Succeeded" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "rejected", label: "Rejected" },
] as const satisfies readonly { value: WorkflowStatus | undefined; label: string }[];

export interface RunsQuery {
  status: (typeof FILTERS)[number]["value"];
  search: string;
  page: number;
}

/** Every run of the workflow, page by page: the way to one that is not on the graph any more. */
export function AllRunsDialog({ workflowId, query, onQuery, onPick, onClose }: {
  workflowId: string;
  /** Kept outside, so that it is still there when coming back from a run. */
  query: RunsQuery;
  onQuery: (query: RunsQuery) => void;
  onPick: (run: WorkflowRun) => void;
  onClose: () => void;
}) {
  const { status, search, page } = query;
  const { runs, total, error, isLoading } = useRunPage({ workflowId, page, pageSize: PAGE_SIZE, status, search });
  // Opened to search: the field has the focus.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  return (
    <ModalShell title="Runs of this workflow" size="lg" onClose={onClose}>
      <input ref={field} type="search" autoComplete="off" value={search} onChange={(e) => onQuery({ status, search: e.target.value, page: 0 })}
        placeholder="Search by input" aria-label="Search runs by input" className={SEARCH_FIELD} />
      <div role="group" aria-label="Status" className="flex flex-wrap gap-1">
        {FILTERS.map(({ value, label }) => (
          <button key={label} type="button" aria-pressed={status === value} onClick={() => onQuery({ status: value, search, page: 0 })}
            className={clsx("rounded-md px-2 py-1 text-[11px]",
              status === value ? "bg-sky-900 text-sky-100" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200")}>
            {label}
          </button>
        ))}
      </div>
      {error !== undefined && <p role="alert" className="text-xs text-red-400">{errorText(error)}</p>}
      {runs.length > 0 ? <RunRows label="Runs" runs={runs} onPick={onPick} />
        : isLoading ? <Loader2 className="mx-auto h-4 w-4 animate-spin text-slate-500 motion-reduce:animate-none" aria-label="Loading" />
        : error === undefined && <p className="text-xs text-slate-400">{search.trim() ? "No run has this in its input." : "No runs."}</p>}
      {total > PAGE_SIZE && (
        <Pager page={page} pageSize={PAGE_SIZE} total={total} noun="runs"
          onPrev={() => onQuery({ status, search, page: page - 1 })} onNext={() => onQuery({ status, search, page: page + 1 })} />
      )}
    </ModalShell>
  );
}
