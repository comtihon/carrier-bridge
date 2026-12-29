import { clsx } from "clsx";
import { RISK_BADGE_BASE_CLS, RISK_LEVEL_CLS, methodLevel } from "@/lib/datasourceRisk";

// Read-only verbs are green, writes orange, deletes red — so the risk of an
// operation is visible in the folded list without opening it. The colours come
// from @/lib/datasourceRisk, shared with the aggregate risk badge so one colour
// means one thing everywhere.
export function MethodBadge({ method, className }: { method?: string | null; className?: string }) {
  const label = (method ?? "").trim().toUpperCase();
  return (
    <span
      title={label ? `HTTP method: ${label}` : "No HTTP method"}
      className={clsx(
        RISK_BADGE_BASE_CLS,
        // Unknown or missing (e.g. a GraphQL op carrying only a query) stays neutral.
        RISK_LEVEL_CLS[methodLevel(label)],
        className,
      )}
    >
      {label || "—"}
    </span>
  );
}
