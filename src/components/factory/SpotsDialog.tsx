"use client";

import { useState } from "react";
import { ModalShell } from "../IntegrationWorkflows";
import { matchesRun } from "@/lib/factory/stepHistory";
import type { RunSpot } from "@/lib/factory/runPlaces";
import type { WorkflowRun } from "@/lib/types";
import { RunRows, SEARCH_FIELD } from "./RunRows";

/** Everyone at one station, when they are too many for it. Follows the runs while it is open. */
export function SpotsDialog({ title, spots, onPick, onClose }: {
  title: string;
  spots: RunSpot[];
  onPick: (spot: RunSpot) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  // A run is at one step once; only among the steps that are not on the graph it may be twice.
  const byRun = new Map(spots.map((spot) => [spot.run.id, spot]));
  const found = [...byRun.values()].map((spot) => spot.run).filter((run) => matchesRun(run, search));
  const pick = (run: WorkflowRun) => {
    const spot = byRun.get(run.id);
    if (spot) onPick(spot);
  };
  return (
    <ModalShell title={`${title}: ${byRun.size} ${byRun.size === 1 ? "run" : "runs"}`} size="lg" onClose={onClose}>
      <input type="search" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by date, name or input" aria-label="Search runs by date, name or input" className={SEARCH_FIELD} />
      {found.length > 0 ? (
        <RunRows label={title} runs={found} onPick={pick}
          lastColumn={{ title: "State", render: (run) => {
            const spot = byRun.get(run.id);
            return <span className={spot?.state === "decision" ? "font-semibold text-orange-300" : "text-slate-400"}>{spot?.words}</span>;
          } }} />
      ) : <p className="text-xs text-slate-400">{search.trim() ? "No run here matches." : "Nobody is here any more."}</p>}
    </ModalShell>
  );
}
