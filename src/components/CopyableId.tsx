"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** A resource's id with a button that copies it. */
export function CopyableId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" title="Copy the id" aria-label={`Copy id ${id}`}
      onClick={() => {
        void navigator.clipboard?.writeText(id).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
      }}
      className="flex items-center gap-1 min-w-0 text-slate-500 hover:text-slate-200 transition-colors">
      <span className="font-mono truncate max-w-56">{id}</span>
      {copied ? <Check className="w-3 h-3 shrink-0 text-emerald-400" /> : <Copy className="w-3 h-3 shrink-0" />}
    </button>
  );
}
