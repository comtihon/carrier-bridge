"use client";

import { useCallback, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { useFactoryFeed, useRuntimeDirectory, useWorkflowGraph } from "@/hooks/useWorkflowFactory";
import { isApiStatus } from "@/lib/api";
import { countVisits, finishStation, planFactory, stepNodes, STATION_WIDTH, type FactoryPlan } from "@/lib/factory/factoryLayout";
import { FAILED_LOOKED_AT, type FactorySnapshot } from "@/lib/factory/factoryFeed";
import { ELSEWHERE, START, failuresByStep, keepKeys, placeRuns, type RunSpot } from "@/lib/factory/runPlaces";
import { stepLoad, workflowLoad } from "@/lib/factory/stepLimits";
import { runFailedSteps } from "@/lib/runOutcome";
import type { EditableWorkflowDefinition, WorkflowRun } from "@/lib/types";
import { AllRunsDialog, type RunsQuery } from "./AllRunsDialog";
import { errorText } from "./errorText";
import { FactoryCanvas } from "./FactoryCanvas";
import { FactoryHeader, type Bottleneck } from "./FactoryHeader";
import { RunDialog } from "./RunDialog";
import { SpotsDialog } from "./SpotsDialog";
import { StepRunsDialog } from "./StepRunsDialog";

interface Props {
  workflowId: string;
  onOpenRun: (runId: string) => void;
  /** Left out for a workflow nobody edits. */
  onEdit?: () => void;
  /** To the list of workflows, which a phone has no room for beside this. */
  onList: () => void;
}

/** A workflow as a factory: its graph between Start and Finish, with the runs where they are. */
export function WorkflowRunsScreen(props: Props) {
  const { workflow, error: graphError } = useWorkflowGraph(props.workflowId);
  const { snapshot, error, refresh } = useFactoryFeed(props.workflowId);
  const gone = isApiStatus(graphError, 404) && !workflow;
  if (!snapshot || (!workflow && graphError === undefined)) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 text-sm text-slate-500">
        {error !== undefined && !snapshot
          ? <p role="alert" className="text-red-400">{errorText(error)}</p>
          : <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-label="Loading" />}
      </div>
    );
  }
  return (
    <section aria-label="Runs of the workflow" className="flex min-h-0 flex-1 flex-col">
      <ReactFlowProvider>
        <Factory {...props} workflow={workflow ?? null} snapshot={snapshot} onChanged={refresh} gone={gone}
          notices={[
            ...(error !== undefined ? [`${errorText(error)} (what you see may be out of date)`] : []),
            ...(gone ? ["This workflow does not exist any more: its runs are shown without its steps."]
              : graphError !== undefined ? [`The steps could not be read: ${errorText(graphError)}`] : []),
            ...(snapshot.unread > 0 ? [`${snapshot.unread} more unfinished runs are not shown.`] : []),
            ...(snapshot.limits === undefined ? ["The limits could not be read: who waits for a slot is not shown."] : []),
          ]} />
      </ReactFlowProvider>
    </section>
  );
}

/** What lies over the graph. `back` is the list a run was picked from. */
type ListDialog = { kind: "station"; station: string } | { kind: "step"; stepId: string } | { kind: "all" };
type Dialog = ListDialog | { kind: "run"; row: WorkflowRun; stepId: string | null; back: ListDialog | null };

/** The places of the runs, with marks that stay theirs from poll to poll. */
function useSpots(workflowId: string, plan: FactoryPlan, snapshot: FactorySnapshot): RunSpot[] {
  const placed = useMemo(() => placeRuns({
    workflowId, runs: snapshot.unfinished, limits: snapshot.limits,
    steps: new Set(plan.stations.filter((s) => s.kind === "step" || s.kind === "operator").map((s) => s.id)),
  }), [workflowId, plan, snapshot]);
  const [last, setLast] = useState({ placed, kept: placed });
  if (last.placed === placed) return last.kept;
  const kept = keepKeys(last.kept, placed);
  setLast({ placed, kept });
  return kept;
}

function Factory({ workflowId, workflow, snapshot, gone, notices, onChanged, onOpenRun, onEdit, onList }: Props & {
  workflow: EditableWorkflowDefinition | null;
  snapshot: FactorySnapshot;
  gone: boolean;
  notices: string[];
  onChanged: () => void;
}) {
  const { limits, finished } = snapshot;
  const { totals } = finished;
  const flow = useReactFlow();
  // The way work goes when all is well: a jam must not bend it. Read once, as later runs must not move the stations.
  const [visits] = useState(() => countVisits(finished.succeeded));
  const plan = useMemo(() => planFactory(workflow, visits), [workflow, visits]);
  const nodes = useMemo(() => new Map(stepNodes(workflow).map((node) => [node.id, node])), [workflow]);
  const spots = useSpots(workflowId, plan, snapshot);
  const directory = useRuntimeDirectory(!!limits && limits.agents.length + limits.runtimes.length > 0);
  const loads = useMemo(() => new Map([
    [START, workflowLoad(workflowId, limits)] as const,
    ...[...nodes.values()].map((node) => [node.id, stepLoad(node, workflowId, limits, directory)] as const),
  ]), [nodes, workflowId, limits, directory]);
  const failures = useMemo(() => failuresByStep(finished.failed), [finished]);

  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [query, setQuery] = useState<RunsQuery>({ status: undefined, search: "", page: 0 });
  const [stepSearch, setStepSearch] = useState("");

  const openTray = (status: RunsQuery["status"]) => {
    setQuery({ status, search: "", page: 0 });
    setDialog({ kind: "all" });
  };
  const openStep = (stepId: string) => {
    setStepSearch("");
    setDialog({ kind: "step", stepId });
  };
  const openSpot = (spot: RunSpot, back: ListDialog | null = null) => setDialog({ kind: "run", row: spot.run, stepId: spot.stepId, back });
  // Where it went wrong is what one looks for in a failed run.
  const openFinished = (run: WorkflowRun, back: ListDialog | null = null) =>
    setDialog({ kind: "run", row: run, stepId: runFailedSteps(run)[0] ?? null, back });
  /** From the list of all runs: one that is not finished opens where it is, as on the graph. */
  const openListed = (run: WorkflowRun, back: ListDialog) => {
    const [spot] = placeRuns({ workflowId, runs: [run], limits, steps: new Set(nodes.keys()) });
    if (spot) openSpot(spot, back);
    else openFinished(run, back);
  };

  const station = useCallback((id: string) => {
    const plain = { load: loads.get(id) ?? null, note: null, failed: 0, failedOf: 0 };
    if (id === START) return { ...plain, name: "Start", note: "No limit: runs start at once" };
    if (id === ELSEWHERE) return { ...plain, name: "Steps not in this version", note: "Runs of an older version of the workflow" };
    if (id === finishStation("succeeded")) {
      return { ...plain, name: "Succeeded", note: `${totals.completed.toLocaleString()} in all`, opens: "list them", onOpen: () => openTray("completed") };
    }
    if (id === finishStation("failed")) {
      const stopped = totals.cancelled + totals.rejected;
      // The list has one status at a time: the first that has runs.
      const status = totals.failed || !stopped ? "failed" : totals.cancelled ? "cancelled" : "rejected";
      return {
        ...plain, name: "Failed or stopped", note: `${totals.failed.toLocaleString()} failed, ${stopped.toLocaleString()} stopped`,
        opens: `list the ${status} ones`, onOpen: () => openTray(status),
      };
    }
    const node = nodes.get(id);
    return {
      ...plain, name: node?.name || id, stepType: node?.type, failed: failures.get(id) ?? 0, failedOf: Math.min(FAILED_LOOKED_AT, finished.failed.length),
      opens: "runs that passed it", onOpen: () => openStep(id),
    };
  }, [loads, nodes, failures, finished, totals]);

  const nameOf = (spot: RunSpot) => (spot.station === ELSEWHERE && spot.stepId
    ? spot.run.steps.find((s) => s.id === spot.stepId)?.name ?? spot.stepId : station(spot.station).name);
  // Only where runs of this workflow wait: a shared limit may be full because of others.
  const jammed = new Set(spots.filter((spot) => spot.state === "waiting").map((spot) => spot.station));
  const bottlenecks = [...loads].flatMap(([id, load]): Bottleneck[] =>
    (load?.level === "jammed" && jammed.has(id) ? [{ station: id, name: station(id).name, load }] : []));
  const count = (state: RunSpot["state"]) => new Set(spots.filter((spot) => spot.state === state).map((spot) => spot.run.id)).size;

  const show = (id: string) => {
    const at = plan.stations.find((s) => s.id === id);
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (at) void flow.setCenter(at.x + STATION_WIDTH / 2, at.y + at.height / 2, { zoom: 1, duration: still ? 0 : 500 });
  };
  const close = () => setDialog(null);

  return (
    <>
      <FactoryHeader name={workflow?.name || finished.succeeded[0]?.workflow_name || workflowId}
        counts={{ working: count("working"), waiting: count("waiting"), decision: count("decision") }}
        bottlenecks={bottlenecks} onShow={show} onSearch={() => openTray(undefined)} onEdit={gone ? undefined : onEdit} onList={onList} />
      {notices.map((notice) => (
        <p key={notice} role="status" className="shrink-0 border-b border-slate-800 bg-amber-950/20 px-4 py-1 text-[11px] text-amber-200">{notice}</p>
      ))}
      <FactoryCanvas key={workflowId} workflowId={workflowId} plan={plan} spots={spots} finished={finished} station={station}
        onSpot={openSpot} onFinished={openFinished} onMore={(id) => setDialog({ kind: "station", station: id })} />
      {dialog?.kind === "station" && (
        <SpotsDialog title={station(dialog.station).name} spots={spots.filter((spot) => spot.station === dialog.station)}
          onPick={(spot) => openSpot(spot, dialog)} onClose={close} />
      )}
      {dialog?.kind === "step" && (
        <StepRunsDialog workflowId={workflowId} step={{ id: dialog.stepId, name: station(dialog.stepId).name }}
          search={stepSearch} onSearch={setStepSearch}
          onPick={(row) => setDialog({ kind: "run", row, stepId: dialog.stepId, back: dialog })} onClose={close} />
      )}
      {dialog?.kind === "all" && (
        <AllRunsDialog workflowId={workflowId} query={query} onQuery={setQuery} onPick={(run) => openListed(run, dialog)} onClose={close} />
      )}
      {dialog?.kind === "run" && (
        <RunDialog key={dialog.row.id} row={dialog.row} stepId={dialog.stepId}
          definition={dialog.stepId ? nodes.get(dialog.stepId) : undefined}
          spots={spots.filter((spot) => spot.run.id === dialog.row.id)} nameOf={nameOf}
          onBack={dialog.back ? () => setDialog(dialog.back) : undefined}
          onOpenRun={() => onOpenRun(dialog.row.id)} onChanged={onChanged} onClose={close} />
      )}
    </>
  );
}
