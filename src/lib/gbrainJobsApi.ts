/** Server-wide gbrain jobs and the brains each is enabled for (super admins only). */
import { request } from "./api";

export interface GbrainServerJob {
  key: string;
  name: string;
  description: string;
  /** The gbrain maintenance phases the job stands for. */
  phases: string[];
  /** Ids ("global" or a team id) on every server, also of brains that no server lists now. */
  brains: string[];
}

/** Brains that share one gbrain server. */
export interface GbrainServer {
  server: string;
  brains: Array<{ id: string; name: string }>;
}

export interface GbrainServerJobs {
  jobs: GbrainServerJob[];
  /** Without the brains whose settings cannot be read now. */
  servers: GbrainServer[];
}

const PATH = "/integrations/gbrain/server-jobs";

/** 403 for anyone but super admins, 404 on a carrier without server-wide jobs. */
export async function getGbrainServerJobs(): Promise<GbrainServerJobs> {
  return request<GbrainServerJobs>(PATH);
}

/** Enable the job for exactly *brains*, across all servers; an empty list switches it off everywhere. */
export async function saveGbrainServerJob(key: string, brains: string[]): Promise<GbrainServerJobs> {
  return request<GbrainServerJobs>(`${PATH}/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify({ brains }) });
}

/** One box somebody clicked. */
export interface BrainChange {
  job: string;
  brain: string;
  on: boolean;
}

/** The job's brains after *changes*; every other brain stays as it is. */
export function brainsAfter(job: GbrainServerJob, changes: BrainChange[]): string[] {
  return changes.filter((c) => c.job === job.key).reduce((brains, c) => {
    const others = brains.filter((id) => id !== c.brain);
    return c.on ? [...others, c.brain] : others;
  }, job.brains);
}
