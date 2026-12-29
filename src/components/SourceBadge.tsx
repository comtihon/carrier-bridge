"use client";

import { GitBranch, Info } from "lucide-react";
import { clsx } from "clsx";
import type { ItemSource } from "@/lib/types";
import { isSourceReadOnly, sourceHint, sourceRepoName, sourceTooltip } from "@/lib/definitionRepos";

/**
 * Text badge with the repository an agent, workflow, pool or runner comes
 * from. Tooltip: file path, commit and mode. Renders nothing for an ordinary item.
 */
export function SourceBadge({ source, className }: {
  source: ItemSource | null | undefined;
  className?: string;
}) {
  if (!source) return null;
  const tip = sourceTooltip(source);
  return (
    <span data-testid="source-badge" title={tip} aria-label={`From repository ${sourceRepoName(source)}: ${tip}`}
      className={clsx(
        "inline-flex items-center gap-0.5 shrink-0 max-w-36 px-1 py-px rounded-sm border text-[9px] font-semibold",
        !isSourceReadOnly(source)
          ? "border-sky-800 bg-sky-950/40 text-sky-300"
          : "border-slate-600 bg-slate-800/60 text-slate-300",
        className,
      )}>
      <GitBranch className="w-2.5 h-2.5 shrink-0" aria-hidden />
      <span className="truncate">{sourceRepoName(source)}</span>
    </span>
  );
}

/**
 * The line over an editor of a repository item: read-only (duplicate it) or
 * "saving commits to repository X".
 */
export function SourceNotice({ source, duplicable = true, className }: {
  source: ItemSource | null | undefined;
  /** Agents and workflows can be duplicated; pools and runners cannot. */
  duplicable?: boolean;
  className?: string;
}) {
  if (!source) return null;
  return (
    <p role="note" data-testid="source-notice"
      className={clsx(
        "flex items-start gap-1.5 text-[11px] rounded-lg px-3 py-2 border",
        !isSourceReadOnly(source)
          ? "text-sky-200 bg-sky-950/30 border-sky-800/60"
          : "text-amber-300/90 bg-amber-950/30 border-amber-800/60",
        className,
      )}>
      <Info className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden />
      <span>
        {sourceHint(source, duplicable)}
        <span className="text-slate-500"> ({sourceTooltip(source)})</span>
      </span>
    </p>
  );
}
