"use client";

import { proposalLink } from "@/lib/integrationSetups";
import type { AppliedSetups, SetupOutcome } from "@/lib/types";
import { SetupNeeds } from "./IntegrationSetupNeeds";

const OUTCOME: Record<SetupOutcome, string> = {
  created: "created",
  kept: "was there already, unchanged",
  updated: "was there already and was updated: its options, or to a newer version",
  switched_off: "was there already and is switched off: switch it on yourself",
};

/** What a setup did, and what is left for a person. */
export function SetupResult({ applied, onClose }: { applied: AppliedSetups; onClose: () => void }) {
  return (
    <div role="status" className="space-y-2 rounded-lg border border-emerald-900 p-3 text-[11px] text-slate-300">
      <p className="text-xs font-semibold text-emerald-300">Set up</p>
      <ul className="space-y-0.5">
        {[...applied.agents, ...applied.workflows].map((item) => (
          <li key={item.id}><span className="font-mono">{item.id}</span> {OUTCOME[item.outcome] ?? item.outcome}</li>
        ))}
        {applied.rules.map((rule) => <li key={rule}>Routing rule &quot;{rule}&quot; added or extended</li>)}
        {applied.proposals.map((proposal, i) => (
          <li key={`${proposal.target} ${i}`}>
            <span className="font-mono">{proposal.target}</span>: {proposal.detail}
            {proposal.url?.startsWith("https://") && (
              <> <a href={proposal.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">{proposalLink(proposal, applied.proposals)}</a></>
            )}
          </li>
        ))}
      </ul>
      {applied.open_needs.length > 0 && <p>Still to be done:</p>}
      <SetupNeeds needs={applied.open_needs} />
      <button type="button" onClick={onClose}
        className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs">Close</button>
    </div>
  );
}
