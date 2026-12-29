import type { QuotaMeter } from "./api";
import { formatAgo, formatClock } from "./runners";

/**
 * What is left of an agent account's quota, for the two windows people plan
 * around: five hours and a week. Carrier reports what was *used*
 * (`used_percent`), so left = 100 - used.
 */

export type QuotaTone = "green" | "yellow" | "orange" | "red" | "unknown";

export interface QuotaLeft {
  label: string;
  /** 0-100; null when nobody knows. */
  left: number | null;
  tone: QuotaTone;
  /** For hovering: what is left, when it resets, when it was last heard of. */
  title: string;
}

const HOUR = 60;
const WEEK = 7 * 24 * HOUR;

/** Minutes of an ISO 8601 duration such as `PT5H`, `P7D` or `P1W`. */
export function windowMinutes(window: string | null | undefined): number | null {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(window ?? "");
  if (!m) return null;
  const [weeks, days, hours, minutes] = m.slice(1).map((n) => Number(n ?? 0));
  return (weeks * WEEK + days * 24 * HOUR + hours * HOUR + minutes) || null;
}

export function quotaTone(left: number | null): QuotaTone {
  if (left === null) return "unknown";
  if (left > 50) return "green";
  if (left >= 20) return "yellow";
  return left >= 5 ? "orange" : "red";
}

function leftOf(meter: QuotaMeter, now: number): number | null {
  // After its reset a meter says nothing about the new window.
  if (meter.resets_at && Date.parse(meter.resets_at) <= now) return null;
  if (meter.used_percent == null) return meter.status === "exceeded" ? 0 : null;
  return Math.min(100, Math.max(0, 100 - meter.used_percent));
}

/** Whole percent; never "0%" or "100%" while that is not quite true. */
export function percentText(left: number): string {
  if (left > 0 && left < 1) return "<1%";
  if (left < 100 && left > 99) return "99%";
  return `${Math.round(left)}%`;
}

function describe(meter: QuotaMeter, now: number): string {
  const left = leftOf(meter, now);
  return `${meter.label}: ${[
    left === null ? "not known" : `${percentText(left)} left`,
    meter.resets_at && Date.parse(meter.resets_at) > now ? `resets ${formatClock(meter.resets_at, now)}` : null,
    `seen ${formatAgo(meter.seen_at, now)}`,
  ].filter(Boolean).join(", ")}`;
}

function pick(label: string, meters: QuotaMeter[], now: number): QuotaLeft {
  // The account's own window first, those of single models (`seven_day_opus`) after it.
  const [main, ...others] = [...meters].sort((a, b) => a.id.length - b.id.length);
  if (!main) {
    return { label, left: null, tone: "unknown", title: `${label}: not known. An agent reports it while it works.` };
  }
  const left = leftOf(main, now);
  return { label, left, tone: quotaTone(left), title: [main, ...others].map((m) => describe(m, now)).join("\n") };
}

export function quotaLeft(meters: QuotaMeter[] | null | undefined, now: number = Date.now()): [QuotaLeft, QuotaLeft] {
  const of = (minutes: number) => (meters ?? []).filter((m) => windowMinutes(m.window) === minutes);
  return [pick("5h", of(5 * HOUR), now), pick("Weekly", of(WEEK), now)];
}
