"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { ModalShell } from "../IntegrationWorkflows";
import { useRecentRuns } from "@/hooks/useRunSearch";
import { matchesRun, passedAs } from "@/lib/factory/stepHistory";
import type { StepStatus, WorkflowRun } from "@/lib/types";
import { errorText } from "./errorText";
import { RunRows, SEARCH_FIELD } from "./RunRows";

const SHOWN = 10;

const LEFT: Partial<Record<StepStatus, { words: string; color: string }>> = {
  finished: { words: "finished", color: "text-emerald-400" },
  failed: { words: "failed", color: "text-red-400" },
  skipped: { words: "skipped", color: "text-slate-500" },
};

/** The last runs that passed a step, with a search. Says what was searched: the backend cannot search everything at once. */
export function StepRunsDialog({ workflowId, step, search, onSearch, onPick, onClose }: {
  workflowId: string;
  step: { id: string; name: string };
  /** Kept outside, so that it is still there when coming back from a run. */
  search: string;
  onSearch: (search: string) => void;
  onPick: (run: WorkflowRun) => void;
  onClose: () => void;
}) {
  const { runs, read, looked, total, inputSearched, inputCutOff, loading, error, lookFurther } = useRecentRuns(workflowId, search);
  const [shown, setShown] = useState(SHOWN);
  const found = runs.filter((run) => passedAs(run, step.id) && matchesRun(run, search));
  const everything = looked >= total;
  const searched = everything
    ? `Searched all ${total} runs of this workflow.`
    : `Looked at the newest ${looked} of ${total} runs${!inputSearched ? "" : inputCutOff
      ? ", and at some of those with these words in their input" : ", and at the input of all runs"}.`;
  return (
    <ModalShell title={`Runs that passed ${step.name}`} size="lg" onClose={onClose}>
      <input type="search" autoComplete="off" value={search} onChange={(e) => onSearch(e.target.value)}
        placeholder="Search by date, name or input" aria-label="Search runs by date, name or input" className={SEARCH_FIELD} />
      {error !== undefined && <p role="alert" className="text-xs text-red-400">{errorText(error)}</p>}
      {found.length > 0 && (
        <RunRows label={`Runs that passed ${step.name}`} runs={found.slice(0, shown)} onPick={onPick}
          lastColumn={{ title: "This step", render: (run) => {
            const left = LEFT[passedAs(run, step.id) ?? "finished"];
            return <span className={left?.color}>{left?.words}</span>;
          } }} />
      )}
      {loading && <Loader2 className="mx-auto h-4 w-4 animate-spin text-slate-500 motion-reduce:animate-none" aria-label="Loading" />}
      {!loading && found.length === 0 && error === undefined && (
        <p className="text-xs text-slate-400">{search.trim() ? "No match among the runs searched." : "No run among those looked at has passed this step."}</p>
      )}
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
        {read && !loading && <span>{searched}</span>}
        {found.length > shown && (
          <button type="button" onClick={() => setShown(shown + SHOWN)} className="text-sky-400 hover:underline">Show more</button>
        )}
        {read && !loading && !everything && (
          <button type="button" onClick={lookFurther} className="text-sky-400 hover:underline">Look further back</button>
        )}
      </div>
    </ModalShell>
  );
}
