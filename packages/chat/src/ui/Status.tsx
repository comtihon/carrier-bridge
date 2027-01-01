import type { ItemStatus } from "../client";
import type { Look } from "./looks";

export function Status({ look, status }: { look: Look; status: ItemStatus }) {
  return (
    <span className="cc-status" data-status={status}>
      <span aria-hidden="true">{look.icon}</span> {look.word}
    </span>
  );
}
