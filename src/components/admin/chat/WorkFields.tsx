"use client";

import type { WorkRules } from "@/lib/chatApi";
import { NumberField } from "./CapsFields";

/** The most the backend takes. */
const MOST_RUNNING = 20;

/** What the chat may have agents do. */
export function WorkFields({ work, onChange }: { work: WorkRules; onChange: (work: WorkRules) => void }) {
  return (
    <div className="space-y-3">
      <div className="sm:w-1/2">
        {/* An empty field is not 0, which switches work off: the browser does not let it be saved. */}
        <NumberField label={`Works at the same time in one chat, at most (0 to ${MOST_RUNNING}; 0 = off)`} required max={MOST_RUNNING}
          value={work.max_running} onChange={(most) => onChange({ ...work, max_running: most ?? 0 })} />
      </div>
      <label className="flex items-center gap-2 text-xs text-slate-300">
        <input type="checkbox" checked={work.approve_plan} className="accent-sky-500"
          onChange={(e) => onChange({ ...work, approve_plan: e.target.checked })} />
        <span>Agents start only after the user has approved the plan, and every change of it</span>
      </label>
    </div>
  );
}
