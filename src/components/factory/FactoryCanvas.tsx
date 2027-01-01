"use client";

import { useMemo, useRef, useState } from "react";
import {
  Background, BackgroundVariant, Controls, Position, ReactFlow, ViewportPortal,
  type EdgeTypes, type NodeTypes, type Viewport,
} from "@xyflow/react";
import { useNow } from "@/hooks/useConcurrencyLimits";
import { firstViewport, placeChips, STATION_WIDTH, type FactoryPlan } from "@/lib/factory/factoryLayout";
import { ELSEWHERE, type FinishTray, type RunSpot } from "@/lib/factory/runPlaces";
import type { WorkflowRun } from "@/lib/types";
import { useScreenState } from "../shell/nav";
import { BeltEdge, type BeltEdgeType } from "./BeltEdge";
import { RunLayer } from "./RunLayer";
import { BELT_Y, StationNode, type StationNodeType } from "./StationNode";

const NODE_TYPES: NodeTypes = { station: StationNode };
const EDGE_TYPES: EdgeTypes = { belt: BeltEdge };

const handle = { y: BELT_Y, width: 1, height: 1 };
/** Size and handles are given, so a poll that replaces a node redraws it in place. */
const HANDLES = [
  { ...handle, type: "target" as const, position: Position.Left, x: 0 },
  { ...handle, type: "source" as const, position: Position.Right, x: STATION_WIDTH },
];

/** The factory: stations that stand still, belts between them, and the runs moving over both. */
export function FactoryCanvas({ workflowId, plan, spots, finished, station, onSpot, onFinished, onMore }: {
  workflowId: string;
  plan: FactoryPlan;
  spots: RunSpot[];
  finished: Record<FinishTray, WorkflowRun[]>;
  /** What a station says about itself. */
  station: (id: string) => Omit<StationNodeType["data"], "kind">;
  onSpot: (spot: RunSpot) => void;
  onFinished: (run: WorkflowRun) => void;
  onMore: (station: string) => void;
}) {
  const now = useNow(15_000);
  const [viewport, setViewport] = useScreenState<Viewport | null>(`factory.viewport.${workflowId}`, null);
  const paneRef = useRef<HTMLDivElement>(null);
  const [initialViewport] = useState(viewport);
  const occupied = useMemo(() => new Set(spots.map((spot) => spot.station)), [spots]);
  const { chips, more } = useMemo(() => placeChips(plan, spots, finished), [plan, spots, finished]);

  const nodes = useMemo(() => plan.stations
    .filter((s) => s.id !== ELSEWHERE || occupied.has(ELSEWHERE))
    .map(({ id, kind, x, y, height }): StationNodeType => ({
      id, type: "station", position: { x, y }, width: STATION_WIDTH, height, measured: { width: STATION_WIDTH, height }, handles: HANDLES,
      data: { kind, ...station(id) },
    })), [plan, occupied, station]);
  const edges = useMemo(() => plan.belts.map(({ id, source, target, below }): BeltEdgeType => (
    { id, source, target, type: "belt", data: { moving: occupied.has(source), below } })), [plan, occupied]);

  return (
    <div ref={paneRef} className="flex-1 min-h-0" role="region" aria-label="Runs on the workflow">
      <ReactFlow
        nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} edgeTypes={EDGE_TYPES}
        nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} elementsSelectable={false}
        // Chosen once; from then on where the user looks is theirs, also after Back.
        defaultViewport={initialViewport ?? undefined}
        onInit={(flow) => {
          const { clientWidth = 0, clientHeight = 0 } = paneRef.current ?? {};
          if (!initialViewport) void flow.setViewport(firstViewport(plan, occupied, clientWidth, clientHeight));
        }}
        onMoveEnd={(_event, next) => setViewport(next)}
        forceColorMode="light" panOnScroll minZoom={0.15} maxZoom={2} proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#1e293b" />
        <ViewportPortal>
          <RunLayer chips={chips} more={more} now={now} nameOf={(id) => station(id).name}
            onSpot={onSpot} onFinished={onFinished} onMore={onMore} />
        </ViewportPortal>
        <Controls showInteractive={false} fitViewOptions={{ maxZoom: 1 }}
          className="[&>button]:bg-slate-800 [&>button]:border-slate-700 [&>button]:text-slate-300 [&>button:hover]:bg-slate-700" />
      </ReactFlow>
    </div>
  );
}
