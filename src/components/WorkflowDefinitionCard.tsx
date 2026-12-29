"use client";

import { useState } from "react";
import { clsx } from "clsx";
import { Copy, Eye, EyeOff, Loader2, Lock, Pencil, PenTool, Power, PowerOff, Sparkles, Star, Trash2 } from "lucide-react";
import { canEdit } from "./Visibility";
import { VisibilityIcon } from "./VisibilityIcon";
import { IntegrationWorkflowBadge } from "./IntegrationWorkflows";
import { SourceBadge } from "./SourceBadge";
import { SYSTEM_ROW, systemWorkflowLabel } from "@/lib/systemWorkflow";
import { isAutoWorkflow } from "@/lib/workflowKind";
import type { WorkflowDefinition } from "@/lib/types";

/** "Auto" (agents are chosen for every run) or "Manual" (the steps are drawn). */
function KindTag({ auto }: { auto: boolean }) {
  const Icon = auto ? Sparkles : PenTool;
  return (
    <span data-testid="workflow-kind"
      title={auto ? "Auto-workflow: agents are chosen for every run" : "Manual workflow: its steps are drawn in the editor"}
      className={clsx(
        "inline-flex items-center gap-0.5 shrink-0 px-1.5 py-px rounded-sm border text-[9px] font-semibold",
        auto ? "border-violet-700 bg-violet-950/60 text-violet-200" : "border-slate-700 text-slate-400",
      )}>
      <Icon className="w-2.5 h-2.5" aria-hidden />{auto ? "Auto" : "Manual"}
    </span>
  );
}

/** One workflow in the workflows panel. */
export function WorkflowDefinitionCard({ workflow, selected, loading, hidden, disabled, onEdit, onDelete, onToggleHidden, onToggleEnabled, onDuplicate, onToggleStar }: {
  workflow: WorkflowDefinition; selected: boolean; loading: boolean; hidden: boolean; disabled: boolean;
  onEdit: () => void; onDelete: () => void; onToggleHidden: () => void; onToggleEnabled: () => void;
  /** Absent: no Duplicate action (e.g. older callers). */
  onDuplicate?: () => void;
  onToggleStar?: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  // Someone else's workflow behaves like a read-only one: no edit, no delete.
  const locked = !!workflow.readonly || !canEdit(workflow);
  const system = systemWorkflowLabel(workflow);
  const auto = isAutoWorkflow(workflow);

  return (
    <>
      {/* Three states have to be readable at a glance:
            enabled + visible  — solid frame (violet when selected)
            enabled + hidden   — solid frame, dimmed to 50%
            disabled           — dotted frame, dimmed to 70%
          Disabled owns the border style and hidden owns the opacity, so a
          workflow that is both still reads as dotted rather than picking one. */}
      <div
        className={clsx(
          "group relative rounded-xl border px-3 py-2.5 cursor-pointer transition-all",
          disabled
            ? "border-dotted border-slate-600 bg-slate-900/20"
            : hidden
              ? "border-slate-800 bg-slate-900/20"
              : selected
                ? "border-violet-600 bg-violet-950/40"
                : system
                  ? SYSTEM_ROW
                  : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-800/40",
          disabled && system && "bg-indigo-950/20",
          // An auto-workflow has a thick violet edge; the tag says it in words.
          auto && "border-l-4 border-l-violet-600",
          hidden ? "opacity-50" : disabled && "opacity-70",
        )}
        onClick={onEdit}
      >
        {/* Name, badges and description get the full width; the actions sit
            in the footer, never on top of the name. */}
        <div className="flex items-start gap-2">
          {loading
            ? <Loader2 className="w-4 h-4 mt-0.5 shrink-0 text-violet-400 animate-spin" />
            : <span className="mt-0.5 shrink-0 flex"><VisibilityIcon resource={workflow} integrationOnly={!!system} className="w-4 h-4" /></span>
          }
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-200 truncate" title={workflow.name}>{workflow.name}</p>
            <div className="flex flex-wrap items-center gap-1 mt-0.5">
              <KindTag auto={auto} />
              <IntegrationWorkflowBadge workflow={workflow} />
              <SourceBadge source={workflow.source} />
            </div>
            {workflow.description && (
              <p className="text-[10px] text-slate-500 line-clamp-2 mt-0.5 leading-relaxed">
                {workflow.description}
              </p>
            )}
          </div>
        </div>
        <div className="flex justify-end mt-1" data-testid="workflow-actions">
          <div className="shrink-0 -mr-1 flex items-center gap-0.5">
            {/* Whoever may not switch it on still sees that it is off. */}
            {locked && disabled && (
              <span role="img" aria-label="Disabled" title="Disabled" className="p-1">
                <PowerOff className="w-3 h-3 text-amber-500" />
              </span>
            )}
            {/* Enable/disable toggle — always visible while disabled, like the eye */}
            {!locked && (
              <button
                onClick={(e) => { e.stopPropagation(); onToggleEnabled(); }}
                className={clsx(
                  "p-1 rounded-sm transition-colors",
                  disabled
                    ? "text-amber-500 hover:text-amber-400"
                    : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-slate-500 hover:text-emerald-400",
                )}
                title={disabled ? "Enable workflow" : "Disable workflow (blocks all triggers)"}
                aria-label={`${disabled ? "Enable" : "Disable"} ${workflow.name}`}
              >
                {disabled ? <PowerOff className="w-3 h-3" /> : <Power className="w-3 h-3" />}
              </button>
            )}
            {/* Duplicate — a copy is the safe way to change an integration default */}
            {onDuplicate && (
              <button
                onClick={(e) => { e.stopPropagation(); onDuplicate(); }}
                className="p-1 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-violet-400 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                title="Duplicate" aria-label={`Duplicate ${workflow.name}`}
              >
                <Copy className="w-3 h-3" />
              </button>
            )}
            {/* Star: always visible once set. A backend without stars sends no `starred`. */}
            {onToggleStar && workflow.starred !== undefined && (
              <button
                onClick={(e) => { e.stopPropagation(); onToggleStar(); }}
                className={clsx(
                  "p-1 rounded-sm transition-colors",
                  workflow.starred
                    ? "text-amber-400 hover:text-amber-300"
                    : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-slate-500 hover:text-amber-400",
                )}
                aria-pressed={workflow.starred}
                title={workflow.starred ? "Starred: click to remove the star" : "Star: keep it on top"}
                aria-label={`Star ${workflow.name}`}
              >
                <Star className={clsx("w-3 h-3", workflow.starred && "fill-current")} />
              </button>
            )}
            {/* Eye toggle — always visible */}
            <button
              onClick={(e) => { e.stopPropagation(); onToggleHidden(); }}
              className={clsx(
                "p-1 rounded-sm transition-colors",
                hidden
                  ? "text-slate-500 hover:text-slate-300"
                  : "opacity-0 group-hover:opacity-100 text-slate-500 hover:text-slate-300",
              )}
              title={hidden ? "Show runs" : "Hide runs"}
              aria-label={`${hidden ? "Show" : "Hide"} runs of ${workflow.name}`}
            >
              {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            </button>
            {!locked && (
              <>
                <button onClick={(e) => { e.stopPropagation(); onEdit(); }}
                  className="p-1 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-violet-400 transition-colors opacity-0 group-hover:opacity-100" title="Edit">
                  <Pencil className="w-3 h-3" />
                </button>
                <button onClick={(e) => { e.stopPropagation(); setConfirming(true); }}
                  className="p-1 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100" title="Delete">
                  <Trash2 className="w-3 h-3" />
                </button>
              </>
            )}
            {locked && (
              <span title="Read-only"><Lock className="w-3 h-3 text-slate-600" /></span>
            )}
          </div>
        </div>
      </div>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setConfirming(false)}>
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-5 max-w-xs w-full mx-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-semibold text-slate-100 mb-1">Delete workflow?</p>
            <p className="text-xs text-slate-400 mb-4">
              <span className="font-mono text-slate-300">{workflow.name}</span> will be permanently removed.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setConfirming(false)}
                className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => { setConfirming(false); onDelete(); }}
                className="px-3 py-1.5 text-xs rounded-lg bg-red-700 text-white hover:bg-red-600 transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
