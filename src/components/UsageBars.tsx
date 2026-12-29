import { clsx } from "clsx";
import type { QuotaMeter } from "@/lib/api";
import { percentText, quotaLeft, type QuotaTone } from "@/lib/quota";

const FILL: Record<QuotaTone, string> = {
  green: "bg-emerald-500",
  yellow: "bg-yellow-400",
  orange: "bg-orange-500",
  red: "bg-red-500",
  unknown: "bg-slate-600",
};

const TEXT: Record<QuotaTone, string> = {
  green: "text-emerald-300",
  yellow: "text-yellow-300",
  orange: "text-orange-300",
  red: "text-red-300",
  unknown: "text-slate-500",
};

/**
 * What is left of an agent's quota: one full-width bar for five hours, one for
 * the week. With `onClick` the bars are a button, so that they stay clickable
 * (and still say when they reset on hover) on top of a clickable card.
 */
export function UsageBars({ quota, now, name, onClick }: {
  quota: QuotaMeter[] | undefined;
  now?: number;
  /** Whose usage, for screen readers. */
  name: string;
  onClick?: () => void;
}) {
  const bars = quotaLeft(quota, now);
  const said = bars.map((b) => `${b.label} ${b.left === null ? "not known" : `${percentText(b.left)} left`}`).join(", ");
  const content = bars.map(({ label, left, tone, title }) => (
    <span key={label} title={title} data-testid={`usage-${label}`} data-tone={tone} className="block w-full">
      <span className="flex justify-between text-[10px] leading-4">
        <span className="text-slate-400">{label}</span>
        <span className={TEXT[tone]}>{left === null ? "unknown" : `${percentText(left)} left`}</span>
      </span>
      <span className="block h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
        <span className={clsx("block h-full rounded-full", FILL[tone], left === null && "opacity-40")}
          style={{ width: `${left ?? 100}%` }} />
      </span>
    </span>
  ));
  const cls = "w-full flex flex-col gap-2.5 pt-1 text-left";
  if (onClick) {
    return <button type="button" onClick={onClick} aria-label={`Usage of ${name}: ${said}`} className={clsx(cls, "relative z-10")}>{content}</button>;
  }
  return <div role="group" aria-label={`Usage of ${name}: ${said}`} className={cls}>{content}</div>;
}
