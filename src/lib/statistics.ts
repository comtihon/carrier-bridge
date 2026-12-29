/** What every `/statistics/…` answer has in common, and how its numbers are written. */

export const PERIODS = ["24h", "7d", "30d"] as const;
export type Period = (typeof PERIODS)[number];
export const DEFAULT_PERIOD: Period = "7d";

export const PERIOD_LABELS: Record<Period, string> = {
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};

export interface StatsHead {
  period: Period;
  from: string;
  to: string;
  /** The value the backend applied: always false for anyone but super admins. */
  include_system: boolean;
  /** When recording began; null while nothing is recorded. */
  recorded_since: string | null;
}

export interface Tokens {
  /** Includes `cached_input`. */
  input: number;
  cached_input: number;
  output: number;
  total: number;
}

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** 1,284 / 12.9K / 4.2M. */
export function formatCount(n: number): string {
  return Math.abs(n) < 10_000 ? whole.format(n) : compact.format(n);
}

/** Bytes as megabytes (1 MB = 1,000,000 bytes); something small is never shown as nothing. */
export function formatMegabytes(bytes: number): string {
  const mb = bytes / 1_000_000;
  if (mb <= 0) return "0 MB";
  if (mb < 0.1) return "<0.1 MB";
  return `${mb < 10 ? mb.toFixed(1) : formatCount(mb)} MB`;
}

/** An average per hour: 0.24, 3.5, 120. */
export function formatRate(n: number): string {
  if (n <= 0) return "0";
  if (n < 0.01) return "<0.01";
  return n < 10 ? String(Number(n.toFixed(n < 1 ? 2 : 1))) : formatCount(n);
}

/** 45 s / 3 min / 1 h 5 min. */
export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}

export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** The day recording began when that is later than the start of the period, else null. */
export function recordedLate(head: Pick<StatsHead, "from" | "recorded_since">): string | null {
  const { from, recorded_since: since } = head;
  return since && new Date(since) > new Date(from) ? formatDay(since) : null;
}
