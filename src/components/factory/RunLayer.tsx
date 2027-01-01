"use client";

import { useMemo } from "react";
import { clsx } from "clsx";
import { Check, CircleAlert, Hourglass, Play, X } from "lucide-react";
import { spanSince } from "@/lib/concurrencyStages";
import { CHIP_HEIGHT, CHIP_WIDTH, type MoreChip, type PlacedChip } from "@/lib/factory/factoryLayout";
import { runBadgeStatus } from "@/lib/runOutcome";
import { runTitle, trayOf, type RunSpot, type SpotState } from "@/lib/factory/runPlaces";
import { formatAgo } from "@/lib/runners";
import type { WorkflowRun } from "@/lib/types";
import { useGlide } from "./useGlide";

const SPOT_STYLE: Record<SpotState, { icon: typeof Play; className: string }> = {
  decision: { icon: CircleAlert, className: "needs-you border-orange-400 bg-orange-950 text-orange-100 font-semibold" },
  working: { icon: Play, className: "border-sky-600 bg-sky-950 text-sky-100" },
  waiting: { icon: Hourglass, className: "border-dashed border-slate-600 bg-slate-900 text-slate-400" },
};

const CHIP = "nodrag nopan pointer-events-auto absolute flex items-center gap-1.5 rounded-md border px-2 text-left text-[11px] hover:brightness-125 focus-visible:outline-2 focus-visible:outline-sky-400";

/** What a chip says beside the run's name. */
function spotNote(spot: RunSpot, now: number): string | null {
  if (spot.state === "decision") return spot.words;
  if (spot.place !== null) return `place ${spot.place}`;
  return spanSince(spot.since, now);
}

/** What a finished run ended as, where the tray alone does not say it. */
const endedAs = (run: WorkflowRun) => (trayOf(run) === "succeeded" ? "succeeded" : runBadgeStatus(run));

/**
 * The runs on the factory. One layer above the stations rather than parts of them,
 * so that a run that moves is the same button before and after.
 */
export function RunLayer({ chips, more, now, nameOf, onSpot, onFinished, onMore }: {
  chips: PlacedChip[];
  more: MoreChip[];
  now: number;
  /** The name of a station, for people who do not see where a run lies. */
  nameOf: (station: string) => string;
  onSpot: (spot: RunSpot) => void;
  onFinished: (run: WorkflowRun) => void;
  onMore: (station: string) => void;
}) {
  const glide = useGlide(chips);
  // Always in the same order: a mark that is moved in the page would lose the focus.
  const shown = useMemo(() => chips.filter((chip) => chip.shown).sort((a, b) => a.key.localeCompare(b.key)), [chips]);
  return (
    <>
      {shown.map(({ key, x, y, shown: what }) => {
        const place = { left: x, top: y, width: CHIP_WIDTH, height: CHIP_HEIGHT };
        if (what?.kind === "finished") {
          const { run } = what;
          const ok = trayOf(run) === "succeeded";
          const Icon = ok ? Check : X;
          return (
            <button key={key} ref={glide(key)} type="button" style={place} onClick={() => onFinished(run)}
              aria-label={`${runTitle(run)}, ${endedAs(run)} ${formatAgo(run.updated_at, now)}`}
              className={clsx(CHIP, "border-slate-700 bg-slate-900 text-slate-300")}>
              <Icon className={clsx("w-3 h-3 shrink-0", ok ? "text-emerald-400" : "text-red-400")} aria-hidden />
              <span className="flex-1 truncate">{runTitle(run)}</span>
              <span className="shrink-0 text-[10px] text-slate-500">
                {ok || endedAs(run) === "failed" ? formatAgo(run.updated_at, now) : endedAs(run)}
              </span>
            </button>
          );
        }
        if (!what) return null;
        const { spot } = what;
        const { icon: Icon, className } = SPOT_STYLE[spot.state];
        const note = spotNote(spot, now);
        return (
          <button key={key} ref={glide(key)} type="button" style={place} onClick={() => onSpot(spot)}
            aria-label={`${runTitle(spot.run)}, ${spot.words}, at ${nameOf(spot.station)}`} title={`${runTitle(spot.run)}: ${spot.words}`}
            className={clsx(CHIP, className)}>
            <Icon className="w-3 h-3 shrink-0" aria-hidden />
            <span className="flex-1 truncate">{runTitle(spot.run)}</span>
            {note && <span className="shrink-0 text-[10px] opacity-80">{note}</span>}
          </button>
        );
      })}
      {more.map(({ station, x, y, spots }) => {
        const decisions = spots.filter((spot) => spot.state === "decision").length;
        return (
          <button key={station} type="button" style={{ left: x, top: y, width: CHIP_WIDTH, height: CHIP_HEIGHT }}
            onClick={() => onMore(station)} aria-label={`${spots.length} more at ${nameOf(station)}${decisions ? `, ${decisions} need a person` : ""}`}
            className={clsx(CHIP, "justify-center border-slate-700 bg-slate-800 font-semibold",
              decisions ? "text-orange-300" : "text-sky-300")}>
            +{spots.length} more{decisions > 0 && `, ${decisions} need a person`}
          </button>
        );
      })}
    </>
  );
}
