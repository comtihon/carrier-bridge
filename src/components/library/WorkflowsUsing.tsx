"use client";

import { useId, useState } from "react";
import { Workflow } from "lucide-react";
import type { ScriptUsage } from "@/lib/libraryApi";
import { useShellNav } from "../shell/nav";

/** "3 workflows": hovering or focusing it lists them, as far as the user may see them. */
export function WorkflowsUsing({ usage }: { usage: ScriptUsage }) {
  const nav = useShellNav();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const count = usage.workflow_count;
  const label = count === 1 ? "1 workflow" : `${count} workflows`;
  if (count === 0) {
    return <span className="flex items-center gap-1 text-[10px] text-slate-600"><Workflow className="w-3 h-3" aria-hidden />Not used</span>;
  }
  return (
    <div className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <button type="button" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(true)}
        className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-violet-300 transition-colors">
        <Workflow className="w-3 h-3" aria-hidden />{label}
      </button>
      {open && (
        // Padding, not a margin: the pointer must not leave on its way to the list.
        <div id={listId} className="absolute left-0 top-full z-20 pt-1 w-56 max-w-[80vw]">
          <ul aria-label="Workflows using this script"
            className="max-h-48 overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-xl">
            {usage.workflows.map((wf) => (
              <li key={wf.id}>
                <button type="button" onClick={() => nav.openItem({ kind: "workflow", id: wf.id })} title="Open this workflow"
                  className="block w-full truncate rounded-sm px-2 py-1 text-left text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white">
                  {wf.name || wf.id}
                </button>
              </li>
            ))}
            {usage.hidden_workflows > 0 && (
              <li className="px-2 py-1 text-[11px] text-slate-500" title="Workflows you cannot see">+{usage.hidden_workflows} private</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
