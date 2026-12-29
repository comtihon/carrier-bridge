"use client";

import { useEffect, useRef } from "react";
import { CloudCheck, CloudOff, History, UserRound } from "lucide-react";
import { clsx } from "clsx";
import { useScriptFacts } from "@/hooks/useScriptLibrary";
import type { BackupState } from "@/lib/libraryApi";
import { WorkflowsUsing } from "./WorkflowsUsing";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
const moment = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const REASONS: Record<string, string> = {
  private: "private scripts are not backed up",
  shipped: "it is shipped with carrier",
  no_repository: "no repository takes it",
};

/** Whether the script is in git, in words. */
export function backupText(backup: BackupState): string {
  const repo = backup.repo_name ?? "git";
  const reason = backup.reason && (REASONS[backup.reason] ?? backup.reason);
  switch (backup.state) {
    case "backed_up": return `Backed up in ${repo}`;
    case "pending": return `Backup to ${repo} is pending`;
    case "carrier_only": return `Carrier only${reason ? `: ${reason}` : ""}`;
    case "failed": return `Backup to ${repo} failed${reason ? `: ${reason}` : ""}`;
    case "conflict": return `Changed both here and in ${repo}: an admin has to choose`;
  }
}

/** Who made a script, when it last ran and whether it is backed up: what the backend can tell of it. */
export function ScriptFacts({ id, version }: {
  id: string;
  /** Changes with every save, after which the backup may be another. */
  version: unknown;
}) {
  const { usage, backup, reload } = useScriptFacts(id);
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    reload();
  }, [version, reload]);
  if (!usage && !backup) return null;
  const by = usage?.creator?.name;
  const problem = backup?.state === "failed" || backup?.state === "conflict";
  const BackupIcon = backup?.state === "backed_up" ? CloudCheck : CloudOff;
  return (
    <div data-testid="script-facts" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-800 px-6 py-2 text-[11px] text-slate-400 shrink-0">
      {by && (
        <span className="flex items-center gap-1">
          <UserRound className="w-3 h-3" aria-hidden />Created by {by}{usage?.created_at ? ` on ${day(usage.created_at)}` : ""}
        </span>
      )}
      {usage && (usage.last_used_at || usage.recorded_since) && (
        <span className="flex items-center gap-1">
          <History className="w-3 h-3" aria-hidden />
          {usage.last_used_at ? `Last used ${moment(usage.last_used_at)}` : `Not used since ${day(usage.recorded_since ?? "")}`}
        </span>
      )}
      {backup && (
        <span className={clsx("flex items-center gap-1", problem && "text-red-300")}
          title={[backup.path, backup.synced_at && `synced ${moment(backup.synced_at)}`].filter(Boolean).join(", ") || undefined}>
          <BackupIcon className="w-3 h-3" aria-hidden />{backupText(backup)}
        </span>
      )}
      {usage && <WorkflowsUsing usage={usage} />}
    </div>
  );
}
