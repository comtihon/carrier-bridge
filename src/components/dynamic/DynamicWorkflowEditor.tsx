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
import { clsx } from "clsx";
import type { BrainAccess, DynamicStepConfig, EditableWorkflowDefinition } from "@/lib/types";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";
import { BrainAccessSelect, brainAccessOf } from "../BrainAccess";
import { DYNAMIC_STEP_ID, dynamicConfigProblems, dynamicNode, editedDynamicConfig } from "./dynamicWorkflow";
import { DynamicConfigForm, Label, Section } from "./DynamicConfigForm";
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
  const [name, setName] = useState(workflow.name);
  const [description, setDescription] = useState(workflow.description ?? "");
  const [useMetaLlm, setUseMetaLlm] = useState<boolean>(workflow.use_meta_llm ?? true);
  const [brainAccess, setBrainAccess] = useState<BrainAccess>(brainAccessOf(workflow.brain_access));
  const [cfg, setCfg] = useState<DynamicStepConfig>(() => editedDynamicConfig(node?.dynamic));
  const problems = useMemo(() => dynamicConfigProblems(cfg), [cfg]);
  const unsaved = useUnsavedWorkflow(() => [name, description, useMetaLlm, brainAccess, cfg], workflow, !readonly);

  function handleSave() {
    if (!onSave) return;
    const others = workflow.nodes.filter((n) => n.type !== "dynamic");
    const dyn = node ?? { id: DYNAMIC_STEP_ID, type: "dynamic" as const, name: "Orchestrator" };
    unsaved.saveStarted();
    onSave({
      ...workflow,
      name,
      description,
      use_meta_llm: useMetaLlm,
      brain_access: brainAccess,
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
          <span className="text-sm font-semibold text-slate-200 truncate">{name || workflow.id}</span>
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

          <Section title="Workflow">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label>Name</Label>
                <input className={dsFieldCls} value={name} disabled={readonly} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <Label>ID</Label>
                <input className={dsFieldMonoCls} value={workflow.id} disabled />
              </div>
            </div>
            <div>
              <Label>Description</Label>
              <textarea className={clsx(dsFieldCls, "min-h-[60px]")} value={description} disabled={readonly} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input type="checkbox" className="accent-violet-500" checked={useMetaLlm} disabled={readonly} onChange={(e) => setUseMetaLlm(e.target.checked)} />
              Quality-gate every job's output with the meta-LLM (a rejected output is retried like a failure)
            </label>
            <div>
              <Label>Brain access</Label>
              <BrainAccessSelect
                value={brainAccess}
                onChange={setBrainAccess}
                disabled={readonly}
                hint="Agents in this workflow get at most this access."
                hintClassName="mt-1"
                className={clsx(dsFieldCls, "w-60")}
              />
            </div>
          </Section>

          <DynamicConfigForm value={cfg} onChange={setCfg} readonly={readonly} outputKeyPlaceholder={node?.id ?? DYNAMIC_STEP_ID} />
        </div>
      </div>
    </div>
  );
}
