"use client";

/**
 * Designer for a dynamic workflow: no canvas, only the orchestration config.
 *
 * The agent DAG does not exist until a run starts — the dispatcher (meta-LLM)
 * reads the request and the pool below and fills job slots with agents. What
 * the author decides here is *which* agents may take part (each with its own
 * addons: tools, datasources, MCP servers), how many jobs of each category the
 * run may hold, and how much of it a human signs off.
 */

import React, { useMemo, useState } from "react";
import { ArrowLeft, Save, Loader2, Lock, Workflow } from "lucide-react";
import type { DynamicStepConfig, EditableWorkflowDefinition } from "@/lib/types";
import { brainAccessOf } from "../BrainAccess";
import { WorkflowSettingsFields, type WorkflowSettings } from "../WorkflowSettings";
import { DYNAMIC_STEP_ID, dynamicConfigProblems, dynamicNode, editedDynamicConfig } from "./dynamicWorkflow";
import { DynamicConfigForm, Section } from "./DynamicConfigForm";
import { useUnsavedWorkflow } from "../shell/unsavedChanges";

export { addonBadges } from "./DynamicConfigForm";

export interface DynamicWorkflowEditorProps {
  workflow: EditableWorkflowDefinition;
  onSave?: (updated: EditableWorkflowDefinition) => void;
  onCancel?: () => void;
  saving?: boolean;
  saveError?: string | null;
  readonly?: boolean;
  hideHeader?: boolean;
}

export function DynamicWorkflowEditor({ workflow, onSave, onCancel, saving, saveError, readonly, hideHeader }: DynamicWorkflowEditorProps) {
  const node = dynamicNode(workflow);
  const [settings, setSettings] = useState<WorkflowSettings>({
    id: workflow.id,
    name: workflow.name,
    description: workflow.description ?? "",
    use_meta_llm: workflow.use_meta_llm ?? true,
    use_storage: workflow.use_storage ?? false,
    brain_access: brainAccessOf(workflow.brain_access),
    approvers: workflow.approvers,
    max_concurrency: workflow.max_concurrency,
  });
  const [cfg, setCfg] = useState<DynamicStepConfig>(() => editedDynamicConfig(node?.dynamic));
  const problems = useMemo(() => dynamicConfigProblems(cfg), [cfg]);
  const unsaved = useUnsavedWorkflow(() => [settings, cfg], workflow, !readonly);

  function handleSave() {
    if (!onSave) return;
    const others = workflow.nodes.filter((n) => n.type !== "dynamic");
    const dyn = node ?? { id: DYNAMIC_STEP_ID, type: "dynamic" as const, name: "Orchestrator" };
    unsaved.saveStarted();
    onSave({
      ...workflow,
      name: settings.name,
      description: settings.description,
      use_meta_llm: settings.use_meta_llm,
      brain_access: settings.brain_access,
      approvers: settings.approvers,
      max_concurrency: settings.max_concurrency,
      nodes: [...others, { ...dyn, dynamic: cfg }],
    });
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {!hideHeader && (
        <div className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-800 bg-slate-950">
          {onCancel && (
            <button onClick={onCancel} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400" title="Close">
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <Workflow className="w-4 h-4 text-violet-400" />
          <span className="text-sm font-semibold text-slate-200 truncate">{settings.name || workflow.id}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-violet-900/50 border border-violet-700/60 text-violet-200">Auto</span>
          {readonly && <Lock className="w-3.5 h-3.5 text-slate-500" />}
          <div className="flex-1" />
          {saveError && <span className="text-xs text-red-400 truncate max-w-md" title={saveError}>{saveError}</span>}
          {!readonly && onSave && (
            <button
              onClick={handleSave}
              disabled={saving || problems.length > 0}
              title={problems.join("\n") || "Save"}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save
            </button>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="max-w-4xl mx-auto space-y-4">
          {problems.length > 0 && !readonly && (
            <div className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-200 space-y-0.5" role="alert">
              {problems.map((p) => <div key={p}>• {p}</div>)}
            </div>
          )}

          <Section title="Settings">
            <WorkflowSettingsFields value={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
              kind="auto" readonly={readonly} />
          </Section>

          <DynamicConfigForm value={cfg} onChange={setCfg} readonly={readonly} outputKeyPlaceholder={node?.id ?? DYNAMIC_STEP_ID} />
        </div>
      </div>
    </div>
  );
}
