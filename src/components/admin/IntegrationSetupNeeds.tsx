"use client";

import { CheckCircle2, CircleAlert, Info, Wrench } from "lucide-react";
import type { SetupNeed, SetupNeedStatus } from "@/lib/types";

const STATUS: Record<SetupNeedStatus, { label: string; cls: string; Icon: typeof Wrench }> = {
  done: { label: "Done", cls: "text-emerald-400", Icon: CheckCircle2 },
  carrier: { label: "carrier can do it", cls: "text-sky-300", Icon: Wrench },
  user: { label: "For you to do", cls: "text-amber-300", Icon: CircleAlert },
};

/** Nothing to do, but its detail says for each repository what will happen there. */
const INFORMING = ["researcher", "forks"];
const TO_KNOW = { label: "Good to know", cls: "text-slate-300", Icon: Info };

/** Links come from other services; anything but https is not opened. */
function safeLink(url: string | null): string | null {
  return url && /^https:\/\//i.test(url) ? url : null;
}

/** Prerequisites with who gets them done, and the files to add. */
export function SetupNeeds({ needs }: { needs: SetupNeed[] }) {
  if (needs.length === 0) return null;
  return (
    <ul aria-label="Prerequisites" className="divide-y divide-slate-800 border border-slate-800 rounded-lg">
      {needs.map((need, i) => {
        const { label, cls, Icon } = INFORMING.includes(need.key) && need.status === "done" ? TO_KNOW : STATUS[need.status];
        const link = safeLink(need.link);
        return (
          <li key={`${need.key} ${need.target ?? ""} ${i}`} data-status={need.status} className="px-3 py-2 space-y-1">
            <div className="flex items-center gap-1.5 text-xs">
              <Icon aria-hidden className={`w-3.5 h-3.5 shrink-0 ${cls}`} />
              <span className="font-semibold text-slate-200">{need.title}</span>
              {need.target && <span className="font-mono text-[10px] text-slate-500 truncate">{need.target}</span>}
              <span className="flex-1" />
              <span className={`text-[10px] shrink-0 ${cls}`}>
                {label}{need.required && need.status !== "done" ? " (required)" : ""}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              {need.detail}
              {link && (
                <> <a href={link} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">Open</a></>
              )}
            </p>
            {need.files.map((file) => (
              <details key={file.path} className="text-[11px] text-slate-400">
                <summary className="cursor-pointer font-mono">{file.path}</summary>
                <pre className="mt-1 max-h-48 overflow-auto rounded-sm bg-slate-950 p-2 text-[10px] text-slate-300">{file.content}</pre>
              </details>
            ))}
          </li>
        );
      })}
    </ul>
  );
}
