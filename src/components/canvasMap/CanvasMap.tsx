"use client";

import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  Background, BackgroundVariant, Controls, Handle, Panel, Position, ReactFlow, ReactFlowProvider, getBezierPath, getStraightPath,
  useReactFlow, type Edge, type EdgeProps, type Node, type NodeProps, type Viewport,
} from "@xyflow/react";
import { ChevronDown, ChevronUp, Search } from "lucide-react";
import { clsx } from "clsx";

export type MapView = Viewport;

/** Below this zoom, small text cannot be read. */
const FAR_ZOOM = 0.55;

/**
 * A box at a fixed place. Zoomed far out, `data-far` is set around the map:
 * content can then show its name larger and drop the rest, with
 * `group-data-far/map:` classes. Its content brings its own button or link when it can be opened. */
export interface MapNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  content: React.ReactNode;
  /** What the search finds it by; without it the node is never a match (headings). */
  searchText?: string;
}

export interface MapEdge {
  from: string;
  to: string;
  /** `flow` (default): right side to left side. `spoke`: centre to centre, behind the boxes. */
  shape?: "flow" | "spoke";
  dimmed?: boolean;
}

/** The nodes whose text has every word of the query, in the order given. */
export function matchingNodes(nodes: MapNode[], query: string): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return nodes.filter((n) => {
    const text = n.searchText?.toLowerCase();
    return !!text && words.every((w) => text.includes(w));
  }).map((n) => n.id);
}

type BoxNode = Node<{ content: React.ReactNode; faded: boolean; current: boolean }, "box">;

const HIDDEN_HANDLE = "opacity-0! pointer-events-none!";

const Box = memo(function Box({ data }: NodeProps<BoxNode>) {
  return (
    <div className={clsx(
      "pointer-events-auto h-full w-full rounded-lg font-sans transition-opacity motion-reduce:transition-none",
      data.faded && "opacity-25", data.current && "ring-2 ring-sky-400 ring-offset-2 ring-offset-slate-950",
    )}>
      <Handle type="target" position={Position.Left} isConnectable={false} className={HIDDEN_HANDLE} />
      {data.content}
      <Handle type="source" position={Position.Right} isConnectable={false} className={HIDDEN_HANDLE} />
    </div>
  );
});

type LineEdge = Edge<{ shape: "flow" | "spoke"; dimmed: boolean; from: { x: number; y: number }; to: { x: number; y: number } }, "line">;

const Line = memo(function Line({ sourceX, sourceY, targetX, targetY, data }: EdgeProps<LineEdge>) {
  const [path] = data?.shape === "spoke"
    ? getStraightPath({ sourceX: data.from.x, sourceY: data.from.y, targetX: data.to.x, targetY: data.to.y })
    : getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition: Position.Right, targetPosition: Position.Left });
  return <path d={path} fill="none" strokeWidth={1.5} className={data?.dimmed ? "stroke-slate-800" : "stroke-slate-600"} />;
});

/** Room for the search field and the legend at the top. */
const FIT_PADDING = { top: "56px", bottom: "24px", left: "3%", right: "3%" } as const;

const NODE_TYPES = { box: Box };
const EDGE_TYPES = { line: Line };

export interface CanvasMapProps {
  /** Names the canvas for screen readers. */
  label: string;
  nodes: MapNode[];
  edges: MapEdge[];
  /** Where the user left it (`useScreenState`); null fits everything in. */
  view: MapView | null;
  onViewChange: (view: MapView) => void;
  /** Placeholder of the search field; no field without it. */
  search?: string;
  /** How far the first view may zoom out; smaller maps than the screen are never enlarged. */
  minFitZoom?: number;
  /** Extra controls at the top right, e.g. a legend. */
  children?: React.ReactNode;
}

/**
 * A read-only map of boxes and lines: drag or scroll to pan, Ctrl+scroll or
 * the buttons to zoom, and a search that walks through its matches.
 */
export function CanvasMap(props: CanvasMapProps) {
  return <ReactFlowProvider><MapInner {...props} /></ReactFlowProvider>;
}

function MapInner({ label, nodes, edges, view, onViewChange, search, minFitZoom = 0.2, children }: CanvasMapProps) {
  const flow = useReactFlow();
  const frame = useRef<HTMLDivElement>(null);
  const [far, setFar] = useState(false);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState(0);
  const matches = useMemo(() => matchingNodes(nodes, query), [nodes, query]);
  const current = matches[position];
  const searching = query.trim() !== "";

  const showNode = useCallback((node: MapNode, onlyIfHidden: boolean) => {
    const { x, y, zoom } = flow.getViewport();
    const { clientWidth: width, clientHeight: height } = frame.current ?? { clientWidth: 0, clientHeight: 0 };
    const left = node.x * zoom + x;
    const top = node.y * zoom + y;
    const visible = left >= 0 && top >= 0 && left + node.width * zoom <= width && top + node.height * zoom <= height;
    if (onlyIfHidden && visible) return;
    void flow.setCenter(node.x + node.width / 2, node.y + node.height / 2, { zoom: Math.max(zoom, 0.8), duration: 0 });
  }, [flow]);

  function go(ids: string[], index: number) {
    const next = ids.length ? (index + ids.length) % ids.length : 0;
    setPosition(next);
    const node = nodes.find((n) => n.id === ids[next]);
    if (node) showNode(node, false);
  }

  const flowNodes = useMemo<BoxNode[]>(() => {
    const found = new Set(matches);
    return nodes.map((n) => ({
      id: n.id, type: "box", position: { x: n.x, y: n.y }, width: n.width, height: n.height,
      data: { content: n.content, faded: searching && !!n.searchText && !found.has(n.id), current: n.id === current },
    }));
  }, [nodes, matches, searching, current]);

  const flowEdges = useMemo<LineEdge[]>(() => {
    const centres = new Map(nodes.map((n) => [n.id, { x: n.x + n.width / 2, y: n.y + n.height / 2 }]));
    return edges.flatMap(({ from, to, shape = "flow", dimmed = false }) => {
      const a = centres.get(from);
      const b = centres.get(to);
      return a && b ? [{ id: `${from} ${to}`, type: "line", source: from, target: to, data: { shape, dimmed: dimmed || searching, from: a, to: b } } satisfies LineEdge] : [];
    });
  }, [nodes, edges, searching]);

  /** Tab to a box outside the view brings it in. */
  function onFocus(e: React.FocusEvent) {
    const id = (e.target as Element).closest(".react-flow__node")?.getAttribute("data-id");
    const node = id ? nodes.find((n) => n.id === id) : undefined;
    if (node && (e.target as Element).matches(":focus-visible")) showNode(node, true);
  }

  return (
    <div ref={frame} role="region" aria-label={label} data-far={far || undefined} className="group/map relative h-full min-h-0 w-full flex-1" onFocus={onFocus}>
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        defaultViewport={view ?? undefined}
        fitView={view === null}
        fitViewOptions={{ padding: FIT_PADDING, minZoom: minFitZoom, maxZoom: 1 }}
        onMove={(_event, next) => setFar(next.zoom < FAR_ZOOM)}
        onInit={(instance) => setFar(instance.getZoom() < FAR_ZOOM)}
        onMoveEnd={(_event, next) => onViewChange(next)}
        forceColorMode="dark"
        className="bg-transparent!"
        panOnScroll
        minZoom={0.1}
        maxZoom={2}
        deleteKeyCode={null}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#1e293b" bgColor="transparent" />
        <Controls showInteractive={false} fitViewOptions={{ padding: FIT_PADDING, minZoom: 0.1, maxZoom: 1 }}
          className="[&>button]:bg-slate-800 [&>button]:border-slate-700 [&>button]:text-slate-300 [&>button:hover]:bg-slate-700" />
        {search !== undefined && (
          <Panel position="top-left">
            <form role="search" onSubmit={(e) => { e.preventDefault(); go(matches, position + 1); }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 font-sans">
              <Search aria-hidden className="h-3.5 w-3.5 text-slate-500" />
              <input type="search" value={query} placeholder={search} aria-label={search}
                onChange={(e) => {
                  setQuery(e.target.value);
                  go(matchingNodes(nodes, e.target.value), 0);
                }}
                className="w-44 bg-transparent text-xs text-slate-200 placeholder-slate-500 focus:outline-hidden" />
              {searching && (
                <>
                  <span role="status" className="text-[11px] tabular-nums text-slate-400">
                    {matches.length ? `${position + 1} of ${matches.length}` : "none"}
                  </span>
                  <button type="button" aria-label="Previous match" disabled={matches.length < 2} onClick={() => go(matches, position - 1)}
                    className="rounded-sm p-0.5 text-slate-400 hover:bg-slate-800 disabled:opacity-40"><ChevronUp className="h-3 w-3" /></button>
                  <button type="submit" aria-label="Next match" disabled={matches.length < 2}
                    className="rounded-sm p-0.5 text-slate-400 hover:bg-slate-800 disabled:opacity-40"><ChevronDown className="h-3 w-3" /></button>
                </>
              )}
            </form>
          </Panel>
        )}
        {children && <Panel position="top-right">{children}</Panel>}
      </ReactFlow>
    </div>
  );
}
