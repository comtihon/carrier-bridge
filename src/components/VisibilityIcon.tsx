import { Globe, LockKeyhole, PlugZap, Users, Workflow } from "lucide-react";
import type { Ownership } from "@/lib/types";

/** Who sees a resource, as one icon with its meaning in words for hover and screen readers. */
export function VisibilityIcon({ resource, integrationOnly = false, className = "w-3.5 h-3.5" }: {
  resource: Ownership;
  /** Seen by the integration's admins only, whatever `visibility` it stores. */
  integrationOnly?: boolean;
  className?: string;
}) {
  const team = resource.team_name || "the team";
  const [Icon, label, title, colour] = integrationOnly
    ? [PlugZap, "Integration admins only", "Only users who can configure the integration see it", "text-indigo-400"] as const
    : resource.visibility === "private"
      ? [LockKeyhole, "Private", "Private: only you (and admins) can see it", "text-slate-400"] as const
      : resource.visibility === "team"
        ? [Users, `Team: ${team}`, `Team: shared with ${team}`, "text-emerald-500"] as const
        : resource.visibility === "public"
          ? [Globe, "Public", "Public: every user can see it", "text-sky-500"] as const
          // A backend without visibility says nothing, so neither does the icon.
          : [Workflow, "Workflow", "Workflow", "text-slate-500"] as const;
  return (
    <span role="img" aria-label={label} title={title} className="shrink-0">
      <Icon className={`${className} ${colour}`} aria-hidden />
    </span>
  );
}
