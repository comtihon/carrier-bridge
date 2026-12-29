"use client";

import { clsx } from "clsx";
import { FileCode2, Trash2 } from "lucide-react";
import type { FoundScript, ScriptUsage } from "@/lib/libraryApi";
import { PrivateBadge, canEdit } from "../Visibility";
import { WorkflowsUsing } from "./WorkflowsUsing";

/** One script of the library. The whole card opens it; the controls on it lie above that button. */
export function ScriptCard({ script, usage, selected, onOpen, onDelete }: {
  script: FoundScript;
  /** Absent while unknown, or on a backend that does not count. */
  usage?: ScriptUsage;
  selected: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const { match } = script;
  const name = script.name || script.id;
  return (
    <li className={clsx(
      "group relative flex flex-col rounded-xl border px-3 py-2.5 transition-colors",
      selected
        ? "border-amber-600 bg-amber-950/30"
        : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-800/40",
    )}>
      <div className="flex items-start gap-2">
        <FileCode2 className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <button type="button" onClick={onOpen} aria-current={selected || undefined} title={name}
              className="min-w-0 truncate text-left text-xs font-semibold text-slate-200 after:absolute after:inset-0 after:rounded-xl focus:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-amber-500">
              {name}
            </button>
            <PrivateBadge resource={script} />
          </div>
          {script.description && (
            <p className="text-[10px] text-slate-500 line-clamp-2 mt-0.5 leading-relaxed">{script.description}</p>
          )}
          {match?.line != null && (
            <p className="mt-1 truncate rounded-sm bg-slate-950/70 px-1.5 py-0.5 font-mono text-[10px] text-amber-200/90" title={match.excerpt}>
              <span className="text-slate-500">line {match.line}: </span>{match.excerpt}
            </p>
          )}
          <p className="text-[10px] text-slate-600 mt-1 font-mono truncate">{script.id}</p>
        </div>
        {canEdit(script) && (
          <button type="button" onClick={onDelete} title="Delete" aria-label={`Delete ${name}`}
            className="relative z-10 p-1 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
            <Trash2 className="w-3 h-3" />
          </button>
        )}
      </div>
      {usage && (
        // Above the next cards while its list is open.
        <div className="relative z-10 mt-auto w-fit pt-2 hover:z-20 focus-within:z-20"><WorkflowsUsing usage={usage} /></div>
      )}
    </li>
  );
}
