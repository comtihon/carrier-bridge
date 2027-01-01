"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Clock,
  AlertTriangle,
  GitBranch,
  ExternalLink,
  MessageSquare,
  Wrench,
  X,
  RotateCcw,
  Square,
  Hourglass,
  Activity,
  Download,
} from "lucide-react";
import { clsx } from "clsx";
import { apiWorkflowToEditable } from "./WorkflowEditor";
import { WorkflowRunCanvas } from "./workflow-canvas/WorkflowRunCanvas";
import { DynamicRunView, hasDynamicDag } from "./dynamic/DynamicRunView";
import { isDynamicWorkflow } from "./dynamic/dynamicWorkflow";
import type { EditableWorkflowDefinition } from "@/lib/types";
import { AgentQuestionCard } from "./AgentQuestionCard";
import { RunApproval, openDynamicGate } from "./RunDecision";
import { StepDetail } from "./StepDetail";
import { RunStatusBadge } from "./StatusBadge";
import { RunDataPanel } from "./RunDataPanel";
import { effectiveStatus, hasPendingQuestion } from "@/lib/types";
import { retryWorkflowRun, getWorkflowDefinition, terminateWorkflowRun, listS3AddonFiles, getS3SignedUrl } from "@/lib/api";
import type { S3FileEntry } from "@/lib/api";
import { useRunTrace } from "@/hooks/useRunTrace";
import type { WorkflowRun } from "@/lib/types";
import { formatWaitDuration as formatWait } from "./workflow-canvas/utils/formatWait";
import { formatTokensK } from "@/lib/formatTokens";

interface Props {
  run: WorkflowRun;
  onUpdate: (run: WorkflowRun) => void;
  onRefresh: () => void;
}

function Section({
  title,
  icon,
  count,
  children,
  defaultOpen = false,
}: {
  title: string;
  icon: React.ReactNode;
  count?: number;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-slate-800">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-slate-800/50 transition-colors rounded-xl"
      >
        <span className="text-slate-400">{icon}</span>
        <span className="text-sm font-semibold text-slate-200 flex-1">{title}</span>
        {count !== undefined && (
          <span className="text-xs text-slate-500 px-1.5 py-0.5 bg-slate-800 rounded-sm">
            {count}
          </span>
        )}
        {open ? (
          <ChevronUp className="w-4 h-4 text-slate-500" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-500" />
        )}
      </button>
      {open && <div className="px-4 pb-4 space-y-2">{children}</div>}
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return <p className="text-xs text-slate-600 italic">{label}</p>;
}

// ─── Waiting-transition banner ────────────────────────────────────────────────

function WaitingTransitionBanner({
  waiting,
}: {
  waiting: NonNullable<WorkflowRun["waiting_transition"]>;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const startedMs = Date.parse(waiting.started_at);
  const remaining = Number.isNaN(startedMs)
    ? waiting.wait_seconds
    : Math.max(0, waiting.wait_seconds - (nowMs - startedMs) / 1000);
  return (
    <div className="flex items-center gap-2 rounded-xl border border-amber-700/50 bg-amber-900/20 px-4 py-2 text-sm text-amber-200">
      <Hourglass className="w-4 h-4 animate-pulse" />
      <span>
        Waiting <span className="font-semibold tabular-nums">{formatWait(remaining)}</span>{" "}
        before transitioning <span className="font-mono text-xs">{waiting.source}</span> →{" "}
        <span className="font-mono text-xs">{waiting.target}</span>
      </span>
    </div>
  );
}

// ─── S3 File Browser Modal ────────────────────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function S3FileBrowserModal({
  agentId,
  runId,
  bucket,
  path,
  onClose,
}: {
  agentId: string;
  runId: string;
  bucket: string;
  path: string;
  onClose: () => void;
}) {
  const [files, setFiles] = useState<S3FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listS3AddonFiles(agentId, runId)
      .then(res => { if (!cancelled) { setFiles(res.files); setLoading(false); } })
      .catch(err => { if (!cancelled) { setError(String(err)); setLoading(false); } });
    return () => { cancelled = true; };
  }, [agentId, runId]);

  async function handleDownload(filePath: string) {
    setDownloadingPath(filePath);
    try {
      const { url } = await getS3SignedUrl(agentId, runId, filePath);
      window.open(url, "_blank");
    } catch (err) {
      setError(String(err));
    } finally {
      setDownloadingPath(null);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">S3 Storage</h2>
          <p className="text-xs text-slate-400 font-mono mt-0.5">{bucket}/{path}</p>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-10">
          <div className="w-6 h-6 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {!loading && error && (
        <div className="flex items-start gap-2 bg-red-950/60 border border-red-800 rounded-lg px-4 py-3">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <p className="text-sm text-red-300">{error}</p>
        </div>
      )}

      {!loading && !error && files.length === 0 && (
        <p className="text-sm text-slate-500 text-center py-8">No files found at this path.</p>
      )}

      {!loading && !error && files.length > 0 && (
        <div className="divide-y divide-slate-800">
          {files.map(f => (
            <div key={f.path} className="flex items-center gap-3 py-2.5">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-200 truncate">{f.name}</p>
                <p className="text-xs text-slate-500 font-mono truncate">{f.path}</p>
              </div>
              <span className="text-xs text-slate-400 shrink-0">{formatBytes(f.size)}</span>
              {f.updated && (
                <span className="text-xs text-slate-500 shrink-0 hidden sm:block">
                  {new Date(f.updated).toLocaleDateString()}
                </span>
              )}
              <button
                onClick={() => handleDownload(f.path)}
                disabled={downloadingPath === f.path}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-900/40 hover:bg-sky-900/70 border border-sky-700/50 text-sky-300 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              >
                {downloadingPath === f.path ? (
                  <div className="w-3 h-3 border border-sky-400 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <ExternalLink className="w-3 h-3" />
                )}
                Download
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Popup modal ──────────────────────────────────────────────────────────────

function PopupModal({ open, onClose, children, size = "md" }: { open: boolean; onClose: () => void; children: React.ReactNode; size?: "md" | "lg" }) {
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={onClose}>
      <div
        className={clsx(
          "bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-y-auto max-h-[85vh]",
          size === "lg" ? "w-full max-w-2xl" : "w-full max-w-lg"
        )}
        onClick={e => e.stopPropagation()}
      >
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

// ─── Action indicator ─────────────────────────────────────────────────────────

function ActionIndicator({ color, label, onClick }: { color: "amber" | "sky"; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "flex items-center gap-2 px-3 py-2 rounded-full text-xs font-semibold border shadow-lg backdrop-blur-xs transition-transform hover:scale-105",
        color === "amber"
          ? "bg-amber-900/80 border-amber-600/60 text-amber-200"
          : "bg-sky-900/80 border-sky-600/60 text-sky-200"
      )}
    >
      <span className={clsx(
        "w-2 h-2 rounded-full shrink-0",
        color === "amber" ? "bg-amber-400 animate-pulse" : "bg-sky-400 animate-pulse"
      )} />
      {label}
    </button>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export function WorkflowDetail({ run, onUpdate, onRefresh }: Props) {
  const [showRaw, setShowRaw] = useState(false);
  const [selectedStep, setSelectedStep] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [terminating, setTerminating] = useState(false);
  const [editableWf, setEditableWf] = useState<EditableWorkflowDefinition | null>(null);
  const [layoutReady, setLayoutReady] = useState(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [questionOpen, setQuestionOpen] = useState(false);
  const [s3Browser, setS3Browser] = useState<{ agentId: string; bucket: string; path: string } | null>(null);
  // Opened on demand rather than fetched on mount: most runs have no data
  // step, and an empty manifest is not worth a request on every run view.
  const [dataOpen, setDataOpen] = useState(false);
  const showRawEnv = process.env.NEXT_PUBLIC_SHOW_RAW_JSON === "true";
  // Dynamic workflows: the designer has no graph, so the run shows the agent
  // DAG the dispatcher built. A static workflow with a dynamic stage gets both.
  const [view, setView] = useState<"agents" | "steps">("agents");

  // Poll trace endpoint during active runs; also fetches once for completed runs
  const traceResponse = useRunTrace(run.id, run.status);

  // Fetch workflow definition to build the editable workflow for the run canvas
  useEffect(() => {
    let cancelled = false;
    getWorkflowDefinition(run.workflow_id)
      .then(wf => {
        if (cancelled) return;
        try {
          const editable = apiWorkflowToEditable(wf as unknown as Record<string, unknown>);
          setEditableWf(editable);
        } catch {
          // editableWf stays null; canvas will not render
        }
        setLayoutReady(true);
      })
      .catch(() => { if (!cancelled) setLayoutReady(true); });
    return () => { cancelled = true; };
  }, [run.workflow_id]);

  const pureDynamic = !!editableWf && isDynamicWorkflow(editableWf);
  const mixedDynamic = !pureDynamic && hasDynamicDag(run);
  const showAgentDag = pureDynamic || (mixedDynamic && view === "agents");

  async function handleRetry() {
    setRetrying(true);
    try {
      const updated = await retryWorkflowRun(run.id);
      onUpdate(updated);
    } catch (err) {
      console.error("Retry failed:", err);
    } finally {
      setRetrying(false);
    }
  }

  async function handleTerminate() {
    if (!confirm("Terminate this agent run?")) return;
    setTerminating(true);
    try {
      const updated = await terminateWorkflowRun(run.id);
      onUpdate(updated);
    } catch (err) {
      console.error("Terminate failed:", err);
    } finally {
      setTerminating(false);
    }
  }

  return (
    <div className="flex flex-col h-full relative overflow-hidden">
      {/* Floating header */}
      <div className="absolute top-0 left-0 right-0 z-10 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 px-4 py-2 bg-slate-950/80 backdrop-blur-xs border-b border-slate-800">
          <span className="flex items-baseline gap-2 flex-1 min-w-0">
            <span className="text-sm font-semibold text-slate-200 truncate">{run.workflow_name ?? run.workflow_id}</span>
            <span className="text-[10px] font-mono text-slate-500 truncate shrink-0">ID: {run.id}</span>
          </span>
          <RunStatusBadge run={run} />
          {(() => {
            const judgeUsage = (run.intermediate_outputs as Record<string, unknown> | undefined)
              ?._judge_token_usage as { total_tokens?: number } | undefined;
            if (!judgeUsage?.total_tokens) return null;
            return (
              <span className="text-[10px] text-slate-500 font-mono shrink-0">
                judge: {formatTokensK(judgeUsage.total_tokens)} tok
              </span>
            );
          })()}
          {run.current_step && (
            <span className="text-[10px] text-slate-500 font-mono truncate max-w-[120px]">{run.current_step}</span>
          )}
          {(run.status === "running" || run.status === "waiting_agent") && (
            <button
              onClick={handleTerminate}
              disabled={terminating}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-900/40 hover:bg-red-900/70 border border-red-700/50 text-red-300 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              title="Terminate running agent"
            >
              <Square className={clsx("w-3.5 h-3.5", terminating && "animate-pulse")} />
              {terminating ? "Stopping…" : "Terminate"}
            </button>
          )}
          {run.status === "failed" && (
            <button
              onClick={handleRetry}
              disabled={retrying}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-900/40 hover:bg-amber-900/70 border border-amber-700/50 text-amber-300 text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              title="Retry from last completed step"
            >
              <RotateCcw className={clsx("w-3.5 h-3.5", retrying && "animate-spin")} />
              {retrying ? "Retrying…" : "Retry"}
            </button>
          )}
          <button
            onClick={() => setDataOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/60 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-medium transition-colors shrink-0"
            title="Files this run's data steps captured"
          >
            <Download className="w-3.5 h-3.5" />
            Data
          </button>
          <button
            onClick={onRefresh}
            className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors shrink-0"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
        {/* User request - collapsed hint */}
        <div className="mx-4 mt-1 pointer-events-auto">
          <p className="text-xs text-slate-500 truncate">{run.user_request}</p>
        </div>
      </div>

      {/* Graph — fills remaining space; gate on layoutReady so ReactFlow mounts
          with the real saved positions and its built-in fitView fires correctly */}
      <div className={clsx("flex-1 min-h-0 flex flex-col", (pureDynamic || mixedDynamic) && "pt-16")}>
        {mixedDynamic && (
          <div className="flex gap-1 px-4 pb-1">
            {(["agents", "steps"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={clsx("text-xs px-2.5 py-1 rounded-lg", view === v ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200")}
              >
                {v === "agents" ? "Agents" : "Workflow"}
              </button>
            ))}
          </div>
        )}
        <div className="flex-1 min-h-0">
          {showAgentDag ? (
            <DynamicRunView run={run} onUpdate={onUpdate} />
          ) : (
            layoutReady && editableWf && (
              <WorkflowRunCanvas
                workflow={editableWf}
                run={run}
                selectedStepId={selectedStep}
                onStepClick={setSelectedStep}
                onS3AddonClick={setS3Browser}
              />
            )
          )}
        </div>
      </div>

      {/* Bottom-right: action indicators */}
      <div className="absolute bottom-4 right-4 z-10 flex flex-col gap-2">
        {effectiveStatus(run) === "asking_context" && (
          <ActionIndicator color="sky" label="Needs Clarification" onClick={() => setApprovalOpen(true)} />
        )}
        {effectiveStatus(run) !== "asking_context" && (run.status === "waiting_approval" || run.approval_status === "pending" || (run.approval_gates ?? []).length > 0) && (
          <ActionIndicator color="amber" label="Approval Required" onClick={() => setApprovalOpen(true)} />
        )}
        {hasPendingQuestion(run) && (
          <ActionIndicator color="sky" label="Agent needs clarification" onClick={() => setQuestionOpen(true)} />
        )}
        {run.waiting_transition && (
          <WaitingTransitionBanner waiting={run.waiting_transition} />
        )}
      </div>

      {/* Bottom-right: error (sits above action indicators) */}
      {run.error && (
        <div className="absolute bottom-24 right-4 z-10 max-w-sm">
          <div className="flex items-start gap-2 bg-red-950/80 border border-red-800 rounded-xl px-4 py-3 backdrop-blur-xs">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <p className="text-sm text-red-300">{run.error}</p>
          </div>
        </div>
      )}

      {/* Popups */}
      <PopupModal open={!!selectedStep} onClose={() => setSelectedStep(null)} size="lg">
        {selectedStep && (
          <StepDetail run={run} stepId={selectedStep} definition={editableWf?.nodes.find((n) => n.id === selectedStep)} onClose={() => setSelectedStep(null)} onUpdate={onUpdate} traceResponse={traceResponse ?? undefined} />
        )}
      </PopupModal>

      <PopupModal open={approvalOpen} onClose={() => setApprovalOpen(false)} size={openDynamicGate(run) ? "lg" : "md"}>
        <RunApproval run={run} onUpdate={(r) => { onUpdate(r); setApprovalOpen(false); }} />
      </PopupModal>

      <PopupModal open={questionOpen} onClose={() => setQuestionOpen(false)}>
        <AgentQuestionCard run={run} onUpdate={(r) => { onUpdate(r); setQuestionOpen(false); }} />
      </PopupModal>

      <PopupModal open={dataOpen} onClose={() => setDataOpen(false)} size="lg">
        {dataOpen && <RunDataPanel runId={run.id} onClose={() => setDataOpen(false)} />}
      </PopupModal>

      <PopupModal open={s3Browser !== null} onClose={() => setS3Browser(null)} size="lg">
        {s3Browser !== null && (
          <S3FileBrowserModal
            agentId={s3Browser.agentId}
            runId={run.id}
            bucket={s3Browser.bucket}
            path={s3Browser.path}
            onClose={() => setS3Browser(null)}
          />
        )}
      </PopupModal>
    </div>
  );
}
