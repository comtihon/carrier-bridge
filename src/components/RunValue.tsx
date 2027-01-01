"use client";

import { MarkdownView } from "./Markdown";
import { StoredOutputRef } from "./StoredOutputRef";
import { isOutputRef } from "@/lib/outputRef";

/** One value of a run's state: a stored output as its link, text as Markdown, the rest as JSON. */
export function RunValue({ value }: { value: unknown }) {
  if (isOutputRef(value)) return <StoredOutputRef value={value} />;
  if (typeof value === "string") return <MarkdownView text={value} />;
  return (
    <pre className="text-xs text-slate-200 whitespace-pre-wrap wrap-break-word bg-slate-800/60 rounded-lg px-3 py-2 max-h-64 overflow-y-auto">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** Named values, one below the other. */
export function RunFields({ fields }: { fields: [name: string, value: unknown][] }) {
  return (
    <div className="space-y-2">
      {fields.map(([name, value]) => (
        <div key={name}>
          <p className="text-[10px] text-slate-500 font-mono mb-0.5">{name}</p>
          <RunValue value={value} />
        </div>
      ))}
    </div>
  );
}

/** What is worth showing of a part of the run's state: no bookkeeping (`_…`), nothing empty. */
export function shownFields(values: Record<string, unknown> | null | undefined): [name: string, value: unknown][] {
  return Object.entries(values ?? {}).filter(([name, value]) => !name.startsWith("_") && value !== null && value !== "");
}
