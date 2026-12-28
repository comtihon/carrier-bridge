"use client";

import type { EditableNodeConfig } from "@/lib/types";

/** codex-acp's reasoning_effort values; offered as suggestions, any value (or a {state} template) is kept. */
export const REASONING_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

const inputCls =
  "w-full px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-slate-500 transition-colors font-mono";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline gap-1.5">
        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</span>
        {hint && <span className="text-[9px] text-slate-600 normal-case">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

type Patch = Partial<Pick<EditableNodeConfig, "model" | "reasoning_effort" | "acp_config_options">>;

/**
 * Agent-step fields for the ACP session this step opens: model and reasoning
 * effort (codex-acp's `model` / `reasoning_effort` config options). They apply
 * to this step only and leave the agent's own default alone; empty = the
 * agent's default. Values may be `{state}` templates, so a run can choose the
 * model at runtime. The backend lays them over the agent's
 * `agent_input.acp_config_options`; other options already saved on the step
 * (`acp_config_options`) are kept as they are.
 */
export function AgentSessionFields({
  stepId, model, reasoningEffort, readonly, onChange,
}: {
  stepId: string;
  model?: string;
  reasoningEffort?: string;
  readonly?: boolean;
  onChange: (patch: Patch) => void;
}) {
  const listId = `reasoning-efforts-${stepId}`;
  return (
    <>
      <Field label="Model" hint="ACP agents: session model for this step only. Empty = agent default">
        <input
          type="text"
          aria-label="Agent model"
          value={model ?? ""}
          disabled={readonly}
          onChange={(e) => onChange({ model: e.target.value || undefined })}
          placeholder="agent default, e.g. gpt-6-sol or {mode[model]}"
          className={inputCls}
        />
      </Field>
      <Field label="Reasoning effort" hint="ACP agents: low | medium | high | xhigh | max. Empty = agent default">
        <input
          type="text"
          aria-label="Agent reasoning effort"
          list={listId}
          value={reasoningEffort ?? ""}
          disabled={readonly}
          onChange={(e) => onChange({ reasoning_effort: e.target.value || undefined })}
          placeholder="agent default"
          className={inputCls}
        />
        <datalist id={listId}>
          {REASONING_EFFORTS.map((v) => <option key={v} value={v} />)}
        </datalist>
      </Field>
    </>
  );
}
