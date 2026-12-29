"use client";

import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { isApiStatus, type BrainsOverview } from "@/lib/api";
import { brainsAfter, type GbrainServer, type GbrainServerJob } from "@/lib/gbrainJobsApi";
import { useGbrainServerJobs } from "@/hooks/useGbrainServerJobs";
import { ErrorLine } from "./IntegrationSettingsParts";

/**
 * Which brains each server-wide gbrain job is enabled for. Shows nothing to
 * people who may not see it (403) and on a carrier without these jobs (404).
 */
export function GbrainServerJobs({ overview }: { overview: BrainsOverview }) {
  const { data, error, waiting, failed, change, reload } = useGbrainServerJobs();

  // The overview is read again after a brain was added, moved or removed.
  const seen = useRef(overview);
  useEffect(() => {
    if (seen.current === overview) return;
    seen.current = overview;
    void reload();
  }, [overview, reload]);

  if (isApiStatus(error, 403) || isApiStatus(error, 404)) return null;

  const listed = new Map(data?.servers.flatMap((s) => s.brains).map((b) => [b.id, b.name]));
  const nameOf = (id: string) => listed.get(id)
    ?? overview.brains.find((b) => (b.scope === "global" ? "global" : b.team_id) === id)?.name ?? id;

  return (
    <section className="space-y-3" aria-label="Server-wide jobs" data-testid="gbrain-server-jobs">
      <div className="space-y-1">
        <h2 className="text-xs font-bold uppercase tracking-wide text-slate-400">Server-wide jobs</h2>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          These jobs do the same work for a whole gbrain server, whichever of its brains runs them. Enabling a job only
          allows it: a workflow that is switched on is still needed to run it.
        </p>
      </div>
      {data ? (
        <table className="w-full text-xs text-slate-300 border-collapse">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wide text-slate-500 border-b border-slate-800">
              <th scope="col" className="py-1.5 pr-3 font-semibold">Job</th>
              <th scope="col" className="py-1.5 font-semibold">Enabled for brains</th>
            </tr>
          </thead>
          <tbody>
            {data.jobs.map((job) => (
              <JobRow key={job.key} job={job} servers={data.servers} enabled={brainsAfter(job, waiting)}
                unavailable={job.brains.filter((id) => !listed.has(id))} nameOf={nameOf}
                saving={waiting.some((c) => c.job === job.key)}
                error={failed.filter((f) => f.change.job === job.key)
                  .map((f) => `Not saved for ${nameOf(f.change.brain)}: ${f.message}`).join("\n") || null}
                onChange={(brain, on) => change({ job: job.key, brain, on })} />
            ))}
          </tbody>
        </table>
      ) : error ? (
        <ErrorLine error={error instanceof Error ? error.message : "Could not load the server-wide jobs"} />
      ) : (
        <p className="text-[11px] text-slate-500">Loading the server-wide jobs…</p>
      )}
    </section>
  );
}

function JobRow({ job, servers, enabled, unavailable, nameOf, saving, error, onChange }: {
  job: GbrainServerJob;
  servers: GbrainServer[];
  enabled: string[];
  /** Brains it is enabled for whose settings cannot be read now. */
  unavailable: string[];
  nameOf: (id: string) => string;
  saving: boolean;
  error: string | null;
  onChange: (brain: string, on: boolean) => void;
}) {
  return (
    <tr data-testid={`server-job-${job.key}`} aria-busy={saving} className="align-top border-b border-slate-800">
      <th scope="row" className="py-2 pr-3 w-1/2 text-left font-normal">
        <span title={`Phases: ${job.phases.join(", ")}`} className="font-semibold text-slate-200">{job.name}</span>
        <p className="text-[10px] text-slate-500">{job.description}</p>
      </th>
      <td className="py-2 space-y-1.5">
        {servers.map((s) => (
          <div key={s.server} role="group" aria-label={`${job.name} on ${s.server}`}>
            {servers.length > 1 && <p className="text-[10px] font-mono text-slate-500 break-all">{s.server}</p>}
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {s.brains.map((b) => (
                <label key={b.id} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={enabled.includes(b.id)} aria-label={`${job.name} for ${b.name}`}
                    onChange={(e) => onChange(b.id, e.target.checked)} className="accent-emerald-500" />
                  {b.name}
                </label>
              ))}
            </div>
          </div>
        ))}
        {unavailable.map((id) => (
          <label key={id} title="The settings of this brain cannot be read now. It stays enabled."
            className="flex items-center gap-1.5 text-slate-500">
            <input type="checkbox" checked disabled readOnly aria-label={`${job.name} for ${nameOf(id)} (unavailable)`} />
            {nameOf(id)} (unavailable, stays enabled)
          </label>
        ))}
        {enabled.length === 0 && <p className="text-[10px] text-amber-400">Runs nowhere</p>}
        {saving && (
          <p role="status" className="flex items-center gap-1 text-[10px] text-slate-500">
            <Loader2 className="w-3 h-3 animate-spin" />Saving…
          </p>
        )}
        <ErrorLine error={error} />
      </td>
    </tr>
  );
}
