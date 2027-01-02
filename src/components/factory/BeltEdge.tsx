"use client";

import { BaseEdge, type Edge, type EdgeProps } from "@xyflow/react";
import { wayPath, type Point } from "@/lib/factory/beltWays";

export type BeltEdgeType = Edge<{ moving: boolean; points: Point[] }, "belt">;

/** The way between two stations, as a belt; it runs while a run is at the station before it. */
export function BeltEdge({ id, data }: EdgeProps<BeltEdgeType>) {
  const path = wayPath(data?.points ?? []);
  return (
    <>
      <BaseEdge id={id} path={path} style={{ stroke: "#1e293b", strokeWidth: 10 }} />
      <path d={path} className={data?.moving ? "belt belt-moving" : "belt"} />
    </>
  );
}
