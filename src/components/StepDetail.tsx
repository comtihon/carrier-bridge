"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronsDown, ChevronUp, X } from "lucide-react";
import { clsx } from "clsx";
import { RunDecision } from "./RunDecision";
import { StepChange } from "./StepChange";
import { StepStatusReason } from "./StepStatusReason";
import { StepWaitNotice } from "./StepWaitNotice";
import { StoredOutputRef } from "./StoredOutputRef";
import { TracePanel } from "./TracePanel";
import { MarkdownView } from "./Markdown";
import { CombinedPartsList } from "./workflow-canvas/nodes/CombinedPartsList";
import type { useRunTrace } from "@/hooks/useRunTrace";
import { restartFromStep } from "@/lib/api";
import { formatTokensK } from "@/lib/formatTokens";
import { isOutputRef } from "@/lib/outputRef";
import { needsDecision, type EditableNodeConfig, type WorkflowRun } from "@/lib/types";

const STEP_TYPE_LABELS: Record<string, string> = {
  llm: "LLM",
  fetch: "Fetch",
  approval: "Approval",
  execute: "Execute",
  workflow: "Workflow",
  plan: "Plan",
  action: "Action",
  http: "HTTP Trigger",
  cron: "Cron Trigger",
  sentry_trigger: "Sentry Issue",
  sentry: "Sentry Action",
  gbrain_events: "gbrain Events",
  gbrain_maintenance: "gbrain Maintenance",
  gbrain_call: "gbrain Call",
  gbrain_next_item: "gbrain Next Item",
  result: "Result",
};

/** Best-effort: return the subset of intermediate_outputs that this step wrote. */
function getStepOutput(
  stepId: string,
  outputs: Record<string, unknown>,
): { key: string; value: unknown }[] | null {
  // 1. Direct key match (e.g. step "plan" → outputs["plan"])
  if (stepId in outputs) return [{ key: stepId, value: outputs[stepId] }];

  // 2. Common suffixed variants
  const suffixes = ["_result", "_output", "_context", "_data", "_summary"];
  for (const suffix of suffixes) {
    const k = `${stepId}${suffix}`;
    if (k in outputs) return [{ key: k, value: outputs[k] }];
  }

  // 3. Prefix match — step "fetch_jira" → outputs["jira_context"]
  const prefix = stepId.replace(/^(fetch_|resolve_|analyze_|deliver_)/, "");
  const prefixMatches = Object.entries(outputs).filter(([k]) =>
    k.startsWith(prefix) && k !== "request" && k !== "approved" && k !== "reject_reason",
  );
  if (prefixMatches.length > 0) return prefixMatches.map(([k, v]) => ({ key: k, value: v }));

  return null;
}

function LiveProgressView({ progress, title = "Full context" }: { progress: string[]; title?: string }) {
  const [autoScroll, setAutoScroll] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!autoScroll || !containerRef.current) return;
    containerRef.current.scrollTop = containerRef.current.scrollHeight;
  }, [progress, autoScroll]);

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-0.5">
      <div className="flex items-center justify-between mb-1.5">
        <p className="text-[9px] text-slate-600 uppercase font-medium">{title}</p>
        <button
          onClick={() => setAutoScroll(v => !v)}
          title={autoScroll ? "Disable autoscroll" : "Enable autoscroll"}
          className={clsx(
            "flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm text-[9px] font-medium transition-colors",
            autoScroll
              ? "text-sky-400 bg-sky-900/30 hover:bg-sky-900/50"
              : "text-slate-600 hover:text-slate-400"
          )}
        >
          <ChevronsDown className="w-3 h-3" />
          {autoScroll ? "auto" : "manual"}
        </button>
      </div>
      <div ref={containerRef} className="max-h-48 overflow-y-auto space-y-0.5">
        {progress.map((msg, i) => (
          <p key={i} className="text-[10px] text-slate-400 font-mono leading-relaxed whitespace-pre-wrap wrap-break-word">{msg}</p>
        ))}
      </div>
    </div>
  );
}

/** What the step was given. Folded: it is often long, and the output is what people look for first. */
function StepInput({ input, renderValue }: {
  input: Record<string, unknown> | null | undefined;
  renderValue: (value: unknown) => React.ReactNode;
}) {
  const entries = Object.entries(input ?? {}).filter(([key, value]) => !key.startsWith("_") && value !== null && value !== "");
  if (entries.length === 0) return null;
  return (
    <details className="group">
      <summary className="cursor-pointer text-[10px] text-slate-500 hover:text-slate-300 uppercase font-medium tracking-wide">
        Input ({entries.length} {entries.length === 1 ? "field" : "fields"})
      </summary>
      <div className="mt-2 space-y-2">
        {entries.map(([key, value]) => (
          <div key={key}>
            <p className="text-[10px] text-slate-500 font-mono mb-0.5">{key}</p>
            {renderValue(value)}
          </div>
        ))}
      </div>
    </details>
  );
}

/** One step of a run: its status, what it was given and what it said, as it works or afterwards. */
export function StepDetail({
  run,
  stepId,
  onClose,
  onUpdate,
  traceResponse,
  definition,
}: {
  run: WorkflowRun;
  stepId: string;
  /** The step as the workflow defines it, when the definition loaded. */
  definition?: EditableNodeConfig;
  /** Left out where the surrounding dialog has the Close button. */
  onClose?: () => void;
  onUpdate?: (run: WorkflowRun) => void;
  traceResponse?: ReturnType<typeof useRunTrace>;
}) {
  const [showAll, setShowAll] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);

  async function handleRestart() {
    setShowRestartConfirm(false);
    setRestarting(true);
    try {
      const updated = await restartFromStep(run.id, stepId);
      onUpdate?.(updated);
      onClose?.();
    } finally {
      setRestarting(false);
    }
  }
  const step = run.steps?.find((s) => s.id === stepId);
  if (!step) return null;

  // Use the per-step output stored by the backend during streaming.
  // Fall back to the heuristic lookup for runs created before this was added.
  // Strip internal sentinel keys (__ prefix) and bookkeeping-only keys.
  // _meta_llm_rejection → shown in the amber verdict box below.
  // error               → shown via stepError.
  const _HIDDEN_OUTPUT_KEYS = new Set(["_meta_llm_rejection", "_meta_llm_result", "error"]);
  const directOutput = step.output && Object.keys(step.output).filter(k => !k.startsWith("__") && !_HIDDEN_OUTPUT_KEYS.has(k)).length > 0
    ? Object.entries(step.output).filter(([k]) => !k.startsWith("__") && !_HIDDEN_OUTPUT_KEYS.has(k))
    : null;
  const fallbackOutput = !directOutput
    ? getStepOutput(stepId, run.intermediate_outputs ?? {})
    : null;
  const stepOutputEntries = directOutput ?? (fallbackOutput?.map(({ key, value }) => [key, value]) ?? null);

  // Entries to show when "show all" is toggled (exclude boring fields)
  const allEntries = Object.entries(run.intermediate_outputs ?? {}).filter(
    ([k, v]) => v !== null && v !== "" && !["metadata"].includes(k),
  );

  // Meta-LLM rejection verdict — present when quality gate rejected the output
  const metaLLMRejection = (step.output as Record<string, unknown> | undefined)?._meta_llm_rejection as string | undefined;
  // Full meta-LLM evaluation result — present on every agent step (pass or fail)
  const metaLLMResult = (step.output as Record<string, unknown> | undefined)?._meta_llm_result as { passed: boolean; reason: string } | undefined;

  // Error to show for failed steps: prefer per-step error, fall back to run-level.
  // When the failure came from a meta-LLM rejection, the backend's error string
  // is identical to the rejection reason already rendered in the quality-gate
  // box below — skip the generic Error box entirely to avoid showing the same
  // text twice.
  const isMetaLLMFailure = !!metaLLMRejection || (!!metaLLMResult && !metaLLMResult.passed);
  const stepError = step.status === "failed" && !isMetaLLMFailure
    ? (step.error ?? (run.intermediate_outputs as Record<string, unknown>)?.error as string | undefined ?? null)
    : null;
  // Full agent output — every tool invocation and turn of text the spawned
  // k8s agent produced (jira/github MCP calls, results, final answer), not
  // just a truncated final snippet. Same field the live view polls while running.
  const agentProgress = step.type === "agent"
    ? (run.intermediate_outputs as Record<string, unknown> | undefined)?.[`_agent_progress_${step.id}`] as string[] | undefined
    : undefined;

  const renderValue = (value: unknown) => {
    if (isOutputRef(value)) {
      return <StoredOutputRef value={value} />;
    }
    if (typeof value === "string") {
      return <MarkdownView text={value} />;
    }
    return (
      <pre className="text-xs text-slate-200 whitespace-pre-wrap wrap-break-word bg-slate-800/60 rounded-lg px-3 py-2 max-h-64 overflow-y-auto">
        {JSON.stringify(value, null, 2)}
      </pre>
    );
  };

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/80">
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-800">
        <span className="text-sm font-semibold text-slate-200 flex-1">
          {step.name ?? step.id}
        </span>
        <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-slate-800 text-slate-400 font-mono uppercase">
          {STEP_TYPE_LABELS[step.type] ?? step.type}
        </span>
        {step.type === "agent" && (() => {
          const io = run.intermediate_outputs as Record<string, unknown> | undefined;
          const usage = io?.[`_agent_token_usage_${step.id}`] as { input_tokens?: number; output_tokens?: number; total_tokens?: number } | undefined;
          if (!usage?.total_tokens) return null;
          const metaUsage = io?.[`_meta_token_usage_${step.id}`] as { total_tokens?: number } | undefined;
          return (
            <span className="text-[10px] text-slate-500 font-mono ml-1">
              {formatTokensK(usage.total_tokens)}
              {metaUsage?.total_tokens ? `; ${formatTokensK(metaUsage.total_tokens)}` : ""}
              {" tok"}
            </span>
          );
        })()}
        {step.status && (
          <span
            className={clsx(
              "text-[10px] px-1.5 py-0.5 rounded-sm font-medium",
              step.status === "finished" && "bg-emerald-900/50 text-emerald-300",
              step.status === "failed"   && "bg-red-900/50 text-red-300",
              step.status === "skipped"  && "bg-slate-800 text-slate-500",
              step.status === "running"  && "bg-sky-900/50 text-sky-300",
              step.status === "pending"  && "bg-slate-800 text-slate-500",
              step.status.startsWith("waiting") && "bg-amber-900/50 text-amber-300",
            )}
          >
            {step.status.replace(/_/g, " ")}
          </span>
        )}
        <button
          onClick={() => setShowRestartConfirm(true)}
          disabled={restarting}
          className="flex items-center gap-1 px-2 py-1 text-xs text-orange-600 border border-orange-300 rounded-sm hover:bg-orange-50 disabled:opacity-50"
        >
          ↺ Restart from here
        </button>
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close"
            className="ml-1 p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-300 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="px-4 py-3 space-y-3">
        {/* Restart confirmation */}
        {showRestartConfirm && (
          <div className="flex items-center gap-2 mb-3 p-3 bg-yellow-50 border border-yellow-200 rounded-sm">
            <span className="text-sm text-yellow-800 flex-1">
              Restart from this step? All results from this step onwards will be cleared.
            </span>
            <button
              onClick={handleRestart}
              disabled={restarting}
              className="px-3 py-1 text-sm bg-yellow-600 text-white rounded-sm hover:bg-yellow-700 disabled:opacity-50"
            >
              {restarting ? 'Restarting…' : 'Confirm'}
            </button>
            <button
              onClick={() => setShowRestartConfirm(false)}
              className="px-3 py-1 text-sm border rounded-sm hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        )}
        {/* Parked on a usage limit or an offline machine: say why nothing is
            moving. A step that already ended has nothing left to wait for. */}
        {step.type === "agent" && !["finished", "failed", "skipped"].includes(step.status ?? "") && (
          <StepWaitNotice state={run.intermediate_outputs} stepId={step.id} />
        )}
        <StepInput input={step.input} renderValue={renderValue} />
        {step.status === "running" && (() => {
          const progress = (run.intermediate_outputs as Record<string, unknown>)?.[`_agent_progress_${step.id}`] as string[] | undefined;
          const liveTokens = (run.intermediate_outputs as Record<string, unknown>)?.[`_live_token_usage_${step.id}`] as { input_tokens?: number; output_tokens?: number; total_tokens?: number } | undefined;
          if (!progress?.length && !liveTokens) return null;
          return (
            <div className="space-y-2 mb-4">
              {liveTokens && (
                <div className="flex gap-3 text-[10px] font-mono text-slate-400 bg-slate-800/60 rounded-sm px-3 py-1.5">
                  <span>in: {liveTokens.input_tokens?.toLocaleString() ?? 0}</span>
                  <span>out: {liveTokens.output_tokens?.toLocaleString() ?? 0}</span>
                  <span className="text-slate-300 font-semibold">total: {liveTokens.total_tokens?.toLocaleString() ?? 0}</span>
                </div>
              )}
              {progress && progress.length > 0 && (
                <LiveProgressView progress={progress} />
              )}
            </div>
          );
        })()}
        <StepStatusReason
          step={step}
          alreadyShown={[stepError, metaLLMRejection, metaLLMResult && !metaLLMResult.passed ? metaLLMResult.reason : undefined]}
        />
        {stepError && (
          <div className="rounded-lg border border-red-800/60 bg-red-950/40 px-3 py-2.5">
            <p className="text-[10px] text-red-400 uppercase font-semibold tracking-wide mb-1">Error</p>
            <pre className="text-xs text-red-300 whitespace-pre-wrap wrap-break-word font-mono">
              {stepError}
            </pre>
          </div>
        )}

        {/* Quality gate verdict — shown whenever meta-LLM ran (pass or fail) */}
        {metaLLMResult && (
          <div className={`rounded-lg border px-3 py-2 space-y-1 ${metaLLMResult.passed ? "border-emerald-800/50 bg-emerald-950/30" : "border-amber-800/50 bg-amber-950/30"}`}>
            <p className={`text-[10px] uppercase font-semibold tracking-wide ${metaLLMResult.passed ? "text-emerald-400" : "text-amber-400"}`}>
              Quality gate — {metaLLMResult.passed ? "passed ✓" : "rejected ✗"}
            </p>
            <pre className={`text-xs whitespace-pre-wrap wrap-break-word font-mono ${metaLLMResult.passed ? "text-emerald-300" : "text-amber-300"}`}>{metaLLMResult.reason}</pre>
          </div>
        )}
        {/* Legacy rejection field (before _meta_llm_result was added) */}
        {!metaLLMResult && metaLLMRejection && (
          <div className="rounded-lg border border-amber-800/50 bg-amber-950/30 px-3 py-2 space-y-1">
            <p className="text-[10px] text-amber-400 uppercase font-semibold tracking-wide">Quality gate — rejected</p>
            <pre className="text-xs text-amber-300 whitespace-pre-wrap wrap-break-word font-mono">{metaLLMRejection}</pre>
          </div>
        )}

        {step.status !== "running" && agentProgress && agentProgress.length > 0 && (
          <LiveProgressView progress={agentProgress} title="Full context" />
        )}

        {(step.parts?.length || definition?.type === "combined_datasource") && (
          <div className="space-y-1" data-testid="step-detail-parts">
            <p className="text-[10px] text-slate-500 uppercase font-medium tracking-wide">Parts</p>
            <CombinedPartsList
              parts={definition?.parts}
              output={definition?.output_part}
              runParts={step.parts}
              runOutputPart={step.output_part}
              showErrors
            />
          </div>
        )}

        {stepOutputEntries ? (
          <>
            <p className="text-[10px] text-slate-500 uppercase font-medium tracking-wide">
              {metaLLMRejection ? "Agent output (before rejection)" : "Output"}
            </p>
            {stepOutputEntries.map(([key, value]) => {
              const displayKey = (key as string).startsWith("_mcp_output_") ? "Tool output" : (key as string);
              const showKey = stepOutputEntries.length > 1 || (key as string).startsWith("_mcp_output_");
              return (
                <div key={key as string}>
                  {showKey && (
                    <p className="text-[10px] text-slate-500 font-mono mb-1">{displayKey}</p>
                  )}
                  <StepChange value={value} />
                  {renderValue(value)}
                </div>
              );
            })}
          </>
        ) : (
          <p className="text-xs text-slate-500 italic">
            {step.status === "pending" || step.status === "running"
              ? "Step has not produced output yet."
              : "No output recorded for this step."}
          </p>
        )}

        {/* Full context toggle */}
        {allEntries.length > 0 && (
          <div>
            <button
              onClick={() => setShowAll((v) => !v)}
              className="text-[10px] text-slate-600 hover:text-slate-400 transition-colors flex items-center gap-1"
            >
              {showAll ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              {showAll ? "Hide" : "Show"} full context ({allEntries.length} fields)
            </button>
            {showAll && (
              <div className="mt-2 space-y-2">
                {allEntries.map(([k, v]) => (
                  <div key={k}>
                    <p className="text-[10px] text-slate-500 font-mono mb-0.5">{k}</p>
                    {renderValue(v)}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Trace panel — shown for LLM/agent steps while active or after completion */}
        {traceResponse &&
          (step.type === "llm" || step.type === "action") && (
            <div className="border-t border-slate-800 pt-3">
              <TracePanel
                trace={traceResponse}
                live={step.status === "running" || step.status === "pending"}
              />
            </div>
          )}

        {/* What the step waits for, where it is asked. */}
        {run.current_step === stepId && needsDecision(run) && (
          <div className="border-t border-slate-700 pt-3 mt-3">
            <RunDecision run={run} onUpdate={(r) => onUpdate?.(r)} />
          </div>
        )}
      </div>
    </div>
  );
}
