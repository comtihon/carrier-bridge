"use client";

import { createContext, useContext, useMemo, useState } from "react";
import {
  Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider,
  type Edge, type Node, type NodeProps, type NodeTypes, type Viewport,
} from "@xyflow/react";
import { clsx } from "clsx";
import { ArrowRight, EyeOff, ListOrdered, Loader2, Plus } from "lucide-react";
import type { ConcurrencyLimit, ConcurrencyLimits, LimitEntry, LimitKind } from "@/lib/concurrencyApi";
import {
  entryName, isBusy, limitLabel, limitsOf, placeStages, poolLinks, POOL_WIDTH, ROW_HEIGHT, ROWS_SHOWN, spanSince,
  STAGE_HEIGHT, STAGE_ORDER, type PlacedStage,
} from "@/lib/concurrencyStages";
import { useConcurrencyLimits, useNow } from "@/hooks/useConcurrencyLimits";
import { useScreenState, useShellNav, type ItemRef } from "../shell/nav";
import { AddLimitDialog } from "./LimitDialogs";
import { STAGES } from "./stages";

/**
 * The way of a run through the limits, drawn like a workflow: the workflow's
 * limit, then the agent's, then the runtime's, each with who holds a slot and
 * who waits. It follows the server; the user's zoom and position stay.
 */
export function ConcurrencyScreen() {
  const { limits, error, reload } = useConcurrencyLimits({ live: true });
  const [onlyBusy, setOnlyBusy] = useScreenState("concurrency.onlyBusy", false);
  const [adding, setAdding] = useState(false);
  const all = useMemo(() => (limits ? STAGE_ORDER.flatMap((kind) => limitsOf(limits, kind)) : []), [limits]);

  if (limits === undefined && !error) {
    return <Message><Loader2 className="w-5 h-5 animate-spin text-slate-500" aria-label="Loading" /></Message>;
  }
  if (limits === null) {
    // A carrier without limits per stage: the panel has all there is.
    return <Message>Who holds a slot and who waits for one. Pick a run or a workflow in the panel to open it.</Message>;
  }
  const waiting = all.reduce((sum, limit) => sum + limit.queue.length, 0);
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-3 px-4 py-2 border-b border-slate-800 shrink-0 text-xs text-slate-400">
        <h2 className="text-sm font-semibold text-slate-200">Concurrency</h2>
        <p className="flex-1 min-w-0 truncate">
          {all.length > 0 && `${all.filter(isBusy).length} of ${all.length} limits in use · ${waiting} waiting`}
        </p>
        {all.length > 0 && (
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" className="accent-sky-500" checked={onlyBusy} onChange={(e) => setOnlyBusy(e.target.checked)} />
            Only busy
          </label>
        )}
        {limits && <AddButton onClick={() => setAdding(true)} />}
      </div>
      {error && (
        <p role="alert" className="mx-4 mt-2 text-[11px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1">
          {error.message}{limits && " (what you see may be out of date)"}
        </p>
      )}
      {limits && (all.length === 0 ? (
        <Message>
          <p className="font-semibold text-slate-200">Nothing is limited</p>
          <p className="max-w-md">
            Every run starts at once. Set a limit on a workflow, an agent or a machine&apos;s agent, and the runs above it
            wait here in order.
          </p>
        </Message>
      ) : onlyBusy && !all.some(isBusy) ? (
        <Message>
          <p>Nothing runs or waits at a limit right now.</p>
          <button type="button" onClick={() => setOnlyBusy(false)} className="text-sky-400 hover:underline">Show all limits</button>
        </Message>
      ) : (
        <ReactFlowProvider><StageCanvas limits={limits} onlyBusy={onlyBusy} /></ReactFlowProvider>
      ))}
      {adding && (
        <AddLimitDialog existing={all} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); void reload(); }} />
      )}
    </div>
  );
}

function AddButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 font-semibold text-slate-200">
      <Plus className="w-3.5 h-3.5" />Add limit
    </button>
  );
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-2 px-8 text-center text-xs text-slate-500">{children}</div>
  );
}

// ─── Canvas ───────────────────────────────────────────────────────────────────

interface CanvasActions {
  now: number;
  open: (item: ItemRef) => void;
  toggle: (key: string) => void;
}

/** Beside the nodes, not in them: the time must not make every node a new one. */
const CanvasContext = createContext<CanvasActions>({ now: 0, open: () => {}, toggle: () => {} });

type StageNode = Node<{ kind: LimitKind; count: number }, "stage">;
type PoolNode = Node<{ limit: ConcurrencyLimit; expanded: boolean }, "pool">;

const NODE_TYPES: NodeTypes = { stage: StageHeader, pool: Pool };

/** Size and handles are given, so a poll that replaces a node redraws it in place. */
function placed(x: number, y: number, height: number) {
  const handle = { y: height / 2, width: 1, height: 1 };
  return {
    position: { x, y },
    width: POOL_WIDTH,
    height,
    measured: { width: POOL_WIDTH, height },
    handles: [
      { ...handle, type: "target" as const, position: Position.Left, x: 0 },
      { ...handle, type: "source" as const, position: Position.Right, x: POOL_WIDTH },
    ],
  };
}

function toNodes(stages: PlacedStage[]): Array<StageNode | PoolNode> {
  return stages.flatMap(({ kind, x, pools }) => [
    { id: `stage:${kind}`, type: "stage" as const, ...placed(x, 0, STAGE_HEIGHT), data: { kind, count: pools.length } },
    ...pools.map(({ limit, expanded, y, height }) => (
      { id: limit.key, type: "pool" as const, ...placed(x, y, height), data: { limit, expanded } })),
  ]);
}

function toEdges(stages: PlacedStage[]): Edge[] {
  const arrow = (color: string) => ({ style: { stroke: color, strokeWidth: 1.5 }, markerEnd: { type: MarkerType.ArrowClosed, color } });
  return [
    ...stages.slice(1).map(({ kind }, i) => (
      { id: `then:${kind}`, source: `stage:${stages[i].kind}`, target: `stage:${kind}`, ...arrow("#64748b") })),
    ...poolLinks(stages).map(({ from, to, runs }) => ({
      id: `${from}>${to}`, source: from, target: to, ...arrow("#38bdf8"),
      label: `${runs} ${runs === 1 ? "run" : "runs"}`,
      labelStyle: { fill: "#cbd5e1", fontSize: 11 }, labelBgStyle: { fill: "#0f172a" },
    })),
  ];
}

function StageCanvas({ limits, onlyBusy }: { limits: ConcurrencyLimits; onlyBusy: boolean }) {
  const nav = useShellNav();
  const now = useNow(5_000);
  const [viewport, setViewport] = useScreenState<Viewport | null>("concurrency.viewport", null);
  const [initialViewport] = useState(viewport);
  const [expanded, setExpanded] = useScreenState<string[]>("concurrency.expanded", []);
  const stages = useMemo(() => placeStages(limits, { onlyBusy, expanded }), [limits, onlyBusy, expanded]);
  const nodes = useMemo(() => toNodes(stages), [stages]);
  const edges = useMemo(() => toEdges(stages), [stages]);
  const actions = useMemo<CanvasActions>(() => ({
    now,
    open: nav.openItem,
    toggle: (key) => setExpanded(expanded.includes(key) ? expanded.filter((k) => k !== key) : [...expanded, key]),
  }), [now, nav, expanded, setExpanded]);

  return (
    <CanvasContext.Provider value={actions}>
      <div className="flex-1 min-h-0" role="region" aria-label="Runs at each concurrency limit">
        <ReactFlow
          nodes={nodes} edges={edges} nodeTypes={NODE_TYPES}
          nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} elementsSelectable={false}
          // Fitted once; from then on where the user looks is theirs, also after Back.
          fitView={!initialViewport} fitViewOptions={{ maxZoom: 1 }}
          defaultViewport={initialViewport ?? undefined}
          onMoveEnd={(_event, next) => setViewport(next)}
          forceColorMode="light" panOnScroll minZoom={0.2} maxZoom={2} proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#1e293b" />
          <Controls showInteractive={false} fitViewOptions={{ maxZoom: 1 }}
            className="[&>button]:bg-slate-800 [&>button]:border-slate-700 [&>button]:text-slate-300 [&>button:hover]:bg-slate-700" />
        </ReactFlow>
      </div>
    </CanvasContext.Provider>
  );
}

function Handles() {
  return (
    <>
      <Handle type="target" position={Position.Left} className="opacity-0!" />
      <Handle type="source" position={Position.Right} className="opacity-0!" />
    </>
  );
}

function StageHeader({ data: { kind, count } }: NodeProps<StageNode>) {
  const { title, counts, icon: Icon, accent } = STAGES[kind];
  return (
    <div className="h-full flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 font-sans">
      <Handles />
      <Icon className={clsx("w-5 h-5 shrink-0", accent)} aria-hidden />
      <div className="min-w-0">
        <h3 className={clsx("text-sm font-bold", accent)}>{title} <span className="font-normal text-slate-500">{count}</span></h3>
        <p className="text-[11px] text-slate-500 truncate">Counts {counts}</p>
      </div>
    </div>
  );
}

function Pool({ data: { limit, expanded } }: NodeProps<PoolNode>) {
  const { open, toggle } = useContext(CanvasContext);
  const { icon: Icon, accent, card } = STAGES[limit.kind];
  const label = limitLabel(limit);
  const queue = [...limit.queue].sort((a, b) => a.position - b.position);
  const rows = expanded ? Infinity : ROWS_SHOWN;
  const id = limit.workflow_id ?? limit.agent_id ?? limit.runner_id;
  const free = Math.max(0, limit.limit - limit.used);
  return (
    // The canvas switches the pointer off for nodes that cannot be selected.
    <section aria-label={label} className={clsx("pointer-events-auto h-full border px-3 py-2 flex flex-col font-sans", card)}>
      <Handles />
      <div className="flex items-center gap-2 h-9 shrink-0">
        <Icon className={clsx("w-4 h-4 shrink-0", accent)} aria-hidden />
        <button type="button" disabled={!id} title={`Open ${label}`}
          onClick={() => { if (id) open({ kind: limit.kind, id }); }}
          className="nodrag flex-1 min-w-0 truncate text-left text-sm font-semibold text-slate-100 enabled:hover:underline">
          {label}
        </button>
        <SlotMeter used={limit.used} limit={limit.limit} />
      </div>
      <div className="flex-1 min-h-0 grid grid-cols-[1fr_auto_1fr] gap-2">
        <div className="min-w-0">
          <p className="h-6 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-amber-300">
            <ListOrdered className="w-3 h-3" aria-hidden />Waiting ({queue.length})
          </p>
          {queue.length === 0 && <p className="text-[11px] text-slate-600">Nobody waits</p>}
          <ol>
            {queue.slice(0, rows).map((entry) => (
              <EntryRow key={entry.id ?? `private:${entry.position}`} entry={entry} place={entry.position} since={entry.enqueued_at} verb="waiting" />
            ))}
          </ol>
        </div>
        <ArrowRight className="mt-7 w-4 h-4 text-slate-600" aria-hidden />
        <div className="min-w-0">
          <p className="h-6 flex items-center text-[10px] font-bold uppercase tracking-wide text-emerald-300">
            Running ({limit.used} of {limit.limit})
          </p>
          <ul>
            {limit.holders.slice(0, rows).map((entry, i) => (
              <EntryRow key={entry.id ?? `private:${i}`} entry={entry} since={entry.acquired_at} verb="running" />
            ))}
          </ul>
          {limit.holders.length === 0 && <p className="text-[11px] text-slate-600">{free} free</p>}
        </div>
      </div>
      {Math.max(limit.holders.length, queue.length) > ROWS_SHOWN && (
        <button type="button" onClick={() => toggle(limit.key)} aria-expanded={expanded}
          className="nodrag shrink-0 h-6 text-[11px] text-sky-400 hover:underline">
          {expanded ? "Show fewer" : `Show all (${queue.length} waiting, ${limit.holders.length} running)`}
        </button>
      )}
    </section>
  );
}

/** "2/3" with a box for each slot while they fit; the number says it either way. */
function SlotMeter({ used, limit }: { used: number; limit: number }) {
  return (
    <span className="flex items-center gap-1.5 shrink-0" title={used > limit ? "More than the limit until some finish" : undefined}>
      {limit <= 10 && (
        <span className="flex gap-0.5" aria-hidden>
          {Array.from({ length: limit }, (_, i) => (
            <span key={i} className={clsx("w-2 h-3 rounded-[2px] border", i < used ? "bg-emerald-500 border-emerald-400" : "border-slate-600")} />
          ))}
        </span>
      )}
      <span className={clsx("text-xs font-semibold", used >= limit ? "text-amber-300" : "text-slate-300")}>
        <span className="sr-only">Slots used: </span>{used}/{limit}
      </span>
    </span>
  );
}

function EntryRow({ entry, place, since, verb }: {
  entry: LimitEntry;
  place?: number;
  since: string | null;
  verb: "waiting" | "running";
}) {
  const { now, open } = useContext(CanvasContext);
  const span = spanSince(since, now);
  const name = entryName(entry);
  const runId = entry.hidden ? null : entry.run_id;
  const step = runId && entry.step_id ? ` · ${entry.step_id}` : "";
  return (
    <li style={{ height: ROW_HEIGHT }} className="flex items-center gap-1 text-[11px] min-w-0">
      {place !== undefined && <span className="shrink-0 font-semibold text-amber-300">{place}.</span>}
      {runId ? (
        <button type="button" onClick={() => open({ kind: "run", id: runId })} title={`Open run ${runId}: ${name}${step}`}
          className="nodrag min-w-0 truncate text-left text-sky-300 hover:underline">
          {name}<span className="text-slate-500">{step}</span>
        </button>
      ) : (
        <span className="flex items-center gap-1 min-w-0 italic text-slate-500"><EyeOff className="w-3 h-3 shrink-0" aria-hidden />{name}</span>
      )}
      {span && <span className="ml-auto shrink-0 text-slate-500" title={`${verb} for ${span}`}>{span}</span>}
    </li>
  );
}
