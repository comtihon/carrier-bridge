"use client";

/**
 * A `dynamic` step's configuration in the canvas node panel: the same form as
 * the dynamic designer, single-column, with the problems the backend would
 * refuse listed above it.
 */

import React, { useMemo } from "react";
import type { DynamicStepConfig } from "@/lib/types";
import { DynamicConfigForm } from "./DynamicConfigForm";
import { defaultDynamicConfig, dynamicConfigProblems } from "./dynamicWorkflow";

export function DynamicStepFields({ stepId, value, onChange, readonly }: {
  stepId: string;
  value: DynamicStepConfig | undefined;
  onChange: (next: DynamicStepConfig) => void;
  readonly?: boolean;
}) {
  // Defaults fill what the stored step leaves out, as in the dynamic designer.
  const cfg = useMemo(() => ({ ...defaultDynamicConfig(), ...(value ?? {}) }), [value]);
  const problems = useMemo(() => dynamicConfigProblems(cfg), [cfg]);
  return (
    <div className="space-y-3" data-testid="dynamic-step-fields">
      {problems.length > 0 && !readonly && (
        <div className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-200 space-y-0.5" role="alert">
          {problems.map((p) => <div key={p}>• {p}</div>)}
        </div>
      )}
      <DynamicConfigForm value={cfg} onChange={onChange} readonly={readonly} compact outputKeyPlaceholder={stepId} />
    </div>
  );
}
