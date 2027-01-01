/**
 * Small pure helpers for runners (machines connected through acp-web-proxy)
 * and the waits they put on a run: approval numbers, reset times, and the
 * `_quota_wait_<step>` / `_runner_wait_<step>` / `_queue_wait_<step>` keys in
 * a run's state.
 */

/** Digits in an approval number — the machine prints "482 913". */
export const APPROVAL_CODE_LENGTH = 6;

/**
 * The approval number as the backend wants it: "482 913", "482-913" and
 * "482913" are the same number. Null until it is exactly six digits.
 */
export function normalizeApprovalCode(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  return new RegExp(`^\\d{${APPROVAL_CODE_LENGTH}}$`).test(digits) ? digits : null;
}

/** "15:42" for a time today, "Oct 27, 15:42" for any other day. */
export function formatClock(iso: string, now: number = Date.now()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const time = at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  if (at.toDateString() === new Date(now).toDateString()) return time;
  return `${at.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}

/** "1h 12m", "45m", "2d 3h", "under a minute" — for a duration in ms. */
export function formatSpan(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "under a minute";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

/** "5m ago", "just now", or "never". */
export function formatAgo(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "never";
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return iso;
  const ms = now - at;
  return ms < 60_000 ? "just now" : `${formatSpan(ms)} ago`;
}

/** "claude" → "Claude": a machine's agent names are lowercase config keys. */
export function agentDisplayName(name: string): string {
  return name ? name[0].toUpperCase() + name.slice(1) : name;
}

// ─── acp-web-proxy versions ───────────────────────────────────────────────────

const UPDATING = new Set(["requested", "accepted", "waiting", "installing", "restarting"]);
const UPDATE_FAILED = new Set(["failed", "refused", "unsupported"]);

/** Whether a runner follows new acp-web-proxy releases (absent = on). */
export function autoUpdateOf(runner: { proxy_auto_update?: boolean }): boolean {
  return runner.proxy_auto_update ?? true;
}

/**
 * Why the machine itself takes no updates, whatever carrier's switch says;
 * null when it does (or is too old to tell).
 */
export function updatesBlocked(
  proxy: { updates?: { mode: string; supervised: boolean } | null } | null | undefined,
): string | null {
  const updates = proxy?.updates;
  if (!updates) return null;
  if (updates.mode !== "carrier") {
    return "Updates are turned off on this machine, so this switch has no effect. " +
      "To allow them, set updates.mode to carrier in its config.yaml and restart acp-web-proxy.";
  }
  if (!updates.supervised) {
    return "acp-web-proxy cannot replace itself here, so this switch has no effect. " +
      "Start it with \"acp-web-proxy supervise\", or run its install command again.";
  }
  return null;
}

/**
 * One line about a runner's acp-web-proxy update, and how it should look:
 * "updating to v0.6.0 (installing)", "update to v0.6.0 failed: …",
 * "v0.6.0 available", "up to date", or null when there is nothing to say.
 */
export function proxyUpdateText(
  proxy: {
    target: { ref: string } | null;
    up_to_date: boolean | null;
    update_status: { state: string; ref: string | null; error: string | null } | null;
  } | null | undefined,
): { text: string; tone: "ok" | "busy" | "warn" | "muted"; canRetry: boolean } | null {
  if (!proxy) return null;
  const st = proxy.update_status;
  const ref = st?.ref ?? proxy.target?.ref ?? "";
  if (proxy.up_to_date) return { text: "up to date", tone: "ok", canRetry: false };
  if (st && st.ref === (proxy.target?.ref ?? st.ref)) {
    if (UPDATING.has(st.state)) {
      return { text: `updating to ${ref} (${st.state}${st.error ? `: ${st.error}` : ""})`, tone: "busy", canRetry: false };
    }
    if (UPDATE_FAILED.has(st.state)) {
      return { text: `update to ${ref} ${st.state}${st.error ? `: ${st.error}` : ""}`, tone: "warn", canRetry: true };
    }
  }
  if (proxy.target && proxy.up_to_date === false) return { text: `${proxy.target.ref} available`, tone: "muted", canRetry: true };
  return null;
}

// ─── Waits in a run's state ───────────────────────────────────────────────────

/** A step parked because its agent ran out of quota. */
export interface QuotaWait {
  /** When it resumes; null when the limit gave no reset time. */
  resume_at: string | null;
  kind: "usage_limit" | "rate_limited" | "overloaded" | string;
  message: string;
  agent_id: string;
  since: string;
}

/** A step waiting for the machine its agent runs on to come online. */
export interface RunnerWait {
  runner_id: string;
  runner_name: string | null;
  since: string;
}

function entry<T>(state: Record<string, unknown> | null | undefined, key: string): T | null {
  const value = state?.[key];
  return value && typeof value === "object" ? (value as T) : null;
}

export function quotaWaitOf(state: Record<string, unknown> | null | undefined, stepId: string): QuotaWait | null {
  return entry<QuotaWait>(state, `_quota_wait_${stepId}`);
}

/**
 * A step waiting for a slot on a runtime that is at its concurrency limit.
 * `position` is 1-based and moves up as runs ahead of it finish.
 */
export interface QueueWait {
  /** Runtime key: `runner:<runner_id>:<acp_agent>` or `agent:<agent_id>`. */
  key: string;
  limit: number | null;
  position: number;
  /** Runs holding a slot right now. */
  holders: number;
  since: string;
  agent_id?: string | null;
}

export function queueWaitOf(state: Record<string, unknown> | null | undefined, stepId: string): QueueWait | null {
  return entry<QueueWait>(state, `_queue_wait_${stepId}`);
}

/** "Queued for runner:r1:claude: position 2, limit 1, 1 running, since 10:00". */
export function queueWaitText(wait: QueueWait, now: number = Date.now()): string {
  const parts = [
    `position ${wait.position}`,
    `limit ${wait.limit ?? "unlimited"}`,
    `${wait.holders} running`,
  ];
  if (wait.since) parts.push(`since ${formatClock(wait.since, now)}`);
  return `Queued for ${wait.key}: ${parts.join(", ")}`;
}

/** What a runtime key names, for people: "Claude on mbp", "agent pi". */
export function runtimeKeyLabel(
  entry: { key: string; kind: string; runner_id: string | null; acp_agent: string | null; agent_id: string | null },
  runnerName?: string | null,
): string {
  if (entry.kind === "runner" && entry.acp_agent) {
    return `${agentDisplayName(entry.acp_agent)} on ${runnerName || entry.runner_id || "a machine"}`;
  }
  if (entry.kind === "agent" && entry.agent_id) return `agent ${entry.agent_id}`;
  return entry.key;
}

export function runnerWaitOf(state: Record<string, unknown> | null | undefined, stepId: string): RunnerWait | null {
  return entry<RunnerWait>(state, `_runner_wait_${stepId}`);
}

const QUOTA_TITLES: Record<string, string> = {
  usage_limit: "Usage limit reached",
  rate_limited: "Rate limited",
  overloaded: "Agent overloaded",
};

/**
 * "Usage limit reached — resumes at 15:42 (in 1h 12m)", or "… — resumes when
 * the limit resets" when there is no reset time to count down to.
 */
export function quotaWaitText(wait: Pick<QuotaWait, "kind" | "resume_at">, now: number = Date.now()): string {
  const title = QUOTA_TITLES[wait.kind] ?? "Usage limit reached";
  if (!wait.resume_at) return `${title} — resumes when the limit resets`;
  const left = Date.parse(wait.resume_at) - now;
  if (Number.isNaN(left)) return `${title} — resumes when the limit resets`;
  if (left <= 0) return `${title} — resuming now`;
  return `${title} — resumes at ${formatClock(wait.resume_at, now)} (in ${formatSpan(left)})`;
}
