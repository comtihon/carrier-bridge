"use client";

import { BaseEdge, getSmoothStepPath, type Edge, type EdgeProps } from "@xyflow/react";

export type BeltEdgeType = Edge<{ moving: boolean; below?: number }, "belt">;

/** The way between two stations, as a belt; it runs while a run is at the station before it. */
export function BeltEdge({ id, data, sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition }: EdgeProps<BeltEdgeType>) {
  const [path] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 14, centerY: data?.below });
  return (
    <>
      <BaseEdge id={id} path={path} style={{ stroke: "#1e293b", strokeWidth: 10 }} />
      <path d={path} className={data?.moving ? "belt belt-moving" : "belt"} />
    </>
  );
}
