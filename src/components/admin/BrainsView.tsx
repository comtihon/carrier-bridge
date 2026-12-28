"use client";

import { Brain, X } from "lucide-react";
import { GbrainAdmin } from "./GbrainAdmin";

/**
 * The brain status page for users who are not super admins, opened from the
 * dock's brain icon: the status of every brain they can reach, read-only.
 * Super admins get the same list, plus the configuration, in Administration.
 */
export function BrainsView({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="brains-view">
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-800 bg-slate-900/40 shrink-0">
        <Brain className="w-4 h-4 text-emerald-400" />
        <span className="text-sm font-bold text-white">Shared memory</span>
        <span className="flex-1" />
        <button onClick={onClose} title="Close" className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200">
          <X className="w-4 h-4" />
        </button>
      </div>
      <GbrainAdmin canConfigure={false} />
    </div>
  );
}
