import type { Look } from "./looks";
import type { ShownStatus } from "./plan";

export function Status({ look, status }: { look: Look; status: ShownStatus }) {
  return (
    <span className="cc-status" data-status={status}>
      <span aria-hidden="true">{look.icon}</span> {look.word}
    </span>
  );
}
