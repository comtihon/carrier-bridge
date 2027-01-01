"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { clsx } from "clsx";
import { TYPE_COLORS } from "../workflow-canvas/constants";
import { TYPE_ICONS } from "../workflow-canvas/utils/typeIcons";
import type { StationKind } from "@/lib/factory/factoryLayout";
import type { StepLoad } from "@/lib/factory/stepLimits";

export type StationNodeType = Node<{
  kind: StationKind;
  name: string;
  /** The step's type, for its icon and colour; absent at Start and Finish. */
  stepType?: string;
  load: StepLoad | null;
  /** What to say where there is no limit to speak of. */
  note: string | null;
  /** Of the newest failed runs, those that failed here. */
  failed: number;
  failedOf: number;
  /** What pressing the name opens; no button without it. */
  opens?: string;
  onOpen?: () => void;
}, "station">;

/** Height at which belts reach a station: beside its name, whatever lies below. */
export const BELT_Y = 20;

const FRAME: Record<StationKind, string> = {
  step: "border-slate-700 bg-slate-900/80",
  operator: "border-dashed border-slate-700 bg-slate-950/80",
  start: "border-sky-800 bg-sky-950/30",
  tray: "border-slate-700 bg-slate-900/50",
  elsewhere: "border-dashed border-amber-800 bg-amber-950/20",
};

/** A step, or an end of the factory: its name, how full it is, and room for the runs on it. */
export function StationNode({ data: { kind, name, stepType, load, note, failed, failedOf, opens, onOpen } }: NodeProps<StationNodeType>) {
  const jammed = load?.level === "jammed";
  const heldUp = jammed || load?.level === "full";
  const title = <span className="truncate">{name}</span>;
  return (
    // The canvas switches the pointer off for nodes that cannot be selected.
    <section aria-label={name} style={stepType && kind === "step" ? { borderLeftColor: TYPE_COLORS[stepType]?.border } : undefined}
      className={clsx("pointer-events-auto h-full rounded-lg border px-2 pt-1.5 font-sans", FRAME[kind],
        kind === "step" && "border-l-4", heldUp && "border-amber-500!", jammed && "ring-2 ring-amber-500/60")}>
      <Handle type="target" position={Position.Left} className="opacity-0!" />
      <Handle type="source" position={Position.Right} className="opacity-0!" />
      <div className="flex h-6 items-center gap-1.5 text-xs font-semibold text-slate-100">
        {stepType && <span className="shrink-0" aria-hidden>{TYPE_ICONS[stepType] ?? "⚙️"}</span>}
        {onOpen ? (
          <button type="button" onClick={onOpen} title={opens} aria-label={`${name}: ${opens}`}
            className="nodrag nopan flex min-w-0 flex-1 rounded-sm text-left hover:underline">{title}</button>
        ) : <h3 className="flex min-w-0 flex-1">{title}</h3>}
        {failed > 0 && (
          <span className="shrink-0 rounded-sm bg-red-950 px-1 text-[10px] text-red-300" title={`${failed} of the last ${failedOf} failed runs failed here`}>
            {failed} failed
          </span>
        )}
      </div>
      <p title={load ? `${load.name}: ${load.words}` : undefined}
        className={clsx("line-clamp-2 text-[11px] leading-[14px]", heldUp ? "text-amber-300" : "text-slate-500")}>
        {jammed && <strong>Bottleneck: </strong>}
        {load?.level === "full" && <strong>Full: </strong>}
        {load?.words ?? note}
      </p>
    </section>
  );
}
