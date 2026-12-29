"use client";

import { useEffect, useMemo, useRef } from "react";
import { Panel, ReactFlowProvider, ViewportPortal, useNodesState, useReactFlow, type Edge, type Node } from "@xyflow/react";
import type { DraftChangeKind } from "@/lib/chatApi";
import type { DraftEdit } from "@/lib/chatSessions";
import { canvasNotes, changedSteps, draftPositions } from "@/lib/draftCanvas";
import { apiWorkflowToEditable } from "../WorkflowEditor";
import { BaseCanvas } from "../workflow-canvas/BaseCanvas";
import { configToRFNode, isAddonNodeType } from "../workflow-canvas/utils/nodeUtils";

const CHANGE: Record<DraftChangeKind, { label: string; outline: string; badge: string }> = {
  added: { label: "New", outline: "outline-emerald-400", badge: "bg-emerald-900 text-emerald-200" },
  changed: { label: "Changed", outline: "outline-amber-400", badge: "bg-amber-900 text-amber-200" },
  removed: { label: "Removed", outline: "outline-red-400", badge: "bg-red-900 text-red-200" },
};

/** Up to this many steps the whole draft stays in view; in a larger one the changed part is shown. */
const SMALL = 10;

interface Props {
  definition: Record<string, unknown>;
  /** What the latest turn changed. */
  edits: DraftEdit[];
  /** Said in the corner when no edit was seen (the draft was opened again). */
  lastNote?: string | null;
  onStepClick: (stepId: string | null) => void;
}

function DraftCanvasInner({ definition, edits, lastNote, onStepClick }: Props) {
  const { fitView } = useReactFlow();
  const { drawn, edges } = useMemo(() => {
    const workflow = apiWorkflowToEditable(definition);
    // Addons hang on steps; here only the steps and their order matter.
    const steps = workflow.nodes.filter((n) => !isAddonNodeType(n.type as string));
    const at = draftPositions(steps.map((n) => n.id), workflow.edges, workflow.layout);
    return {
      drawn: steps.map((n) => configToRFNode(n, at[n.id])),
      edges: workflow.edges.map((e): Edge => ({ id: e.id, source: e.source, target: e.target, type: "editableEdge", data: e.data })),
    };
  }, [definition]);

  const changes = useMemo(() => changedSteps(edits), [edits]);
  const wanted = useMemo(() => drawn.map((node): Node => {
    const change = changes.get(node.id);
    return change ? { ...node, className: `rounded-lg outline-2 outline-offset-4 ${CHANGE[change].outline}` } : node;
  }), [drawn, changes]);

  const [nodes, setNodes, onNodesChange] = useNodesState(wanted);
  useEffect(() => {
    // Keep the measured sizes: without them every node would blink on each edit.
    setNodes((shown) => {
      const sizes = new Map(shown.map((n) => [n.id, n.measured]));
      return wanted.map((n) => ({ ...n, measured: sizes.get(n.id) }));
    });
  }, [wanted, setNodes]);

  // Bring the latest edit into view.
  const latest = edits[edits.length - 1];
  const shownRevision = useRef<number | null>(null);
  useEffect(() => {
    if (!latest || shownRevision.current === latest.revision) return;
    const ids = new Set(drawn.map((n) => n.id));
    const touched = latest.changes.flatMap((c) => (c.in === "steps" && ids.has(c.step_id) ? [{ id: c.step_id }] : []));
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    // After React Flow has measured the new nodes.
    const timer = setTimeout(() => {
      shownRevision.current = latest.revision;
      void fitView({
        nodes: drawn.length > SMALL && touched.length > 0 ? touched : undefined,
        padding: 0.25, maxZoom: 1, duration: still ? 0 : 400,
      });
    }, 80);
    return () => clearTimeout(timer);
  }, [latest, drawn, fitView]);

  const place = useMemo(() => new Map(drawn.map((n) => [n.id, n.position])), [drawn]);
  const notes = useMemo(() => canvasNotes(edits, new Set(place.keys())), [edits, place]);
  const corner = notes.corner ?? (edits.length === 0 ? lastNote : null);
  const removed = [...changes].filter(([, change]) => change === "removed").map(([id]) => id);

  return (
    <BaseCanvas nodes={nodes} edges={edges} onNodesChange={onNodesChange}
      onNodeClick={(_, node) => onStepClick(node.id)} onPaneClick={() => onStepClick(null)}
      nodesDraggable={false} nodesConnectable={false} readonly>
      <ViewportPortal>
        {[...changes].map(([id, change]) => {
          const at = place.get(id);
          const note = notes.steps.find((n) => n.stepId === id);
          return at && (
            <div key={id} data-testid={`draft-note-${id}`} className="absolute w-44 pb-2 flex flex-col items-start gap-1 pointer-events-none"
              style={{ transform: `translate(${at.x}px, ${at.y}px) translateY(-100%)` }}>
              {note && (
                <p className="rounded-md border border-sky-700 bg-slate-900 px-2 py-1 text-[10px] leading-snug text-sky-100 shadow-lg wrap-break-word line-clamp-4">{note.text}</p>
              )}
              <span className={`rounded-sm px-1 py-px text-[9px] font-semibold ${CHANGE[change].badge}`}>{CHANGE[change].label}</span>
            </div>
          );
        })}
      </ViewportPortal>
      {(corner || removed.length > 0) && (
        <Panel position="top-left">
          <div className="max-w-64 rounded-md border border-sky-700 bg-slate-900 px-2 py-1 text-[11px] text-sky-100 shadow-lg space-y-0.5">
            {corner && <p className="wrap-break-word line-clamp-4">{corner}</p>}
            {removed.length > 0 && <p className="text-red-200">Removed: {removed.join(", ")}</p>}
          </div>
        </Panel>
      )}
    </BaseCanvas>
  );
}

/** A workflow draft, drawn as the assistant edits it. Not editable here. */
export function DraftCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <DraftCanvasInner {...props} />
      {/* The same messages for a screen reader. */}
      <p aria-live="polite" className="sr-only">{props.edits[props.edits.length - 1]?.message}</p>
    </ReactFlowProvider>
  );
}
