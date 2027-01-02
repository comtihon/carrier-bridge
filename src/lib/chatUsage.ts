/** What to say about the caps of the chat. */
import type { ChatCaps, UsageStanding } from "./chatApi";

export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}

export function formatUsd(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** "41 of 50 messages", "about $4.10 of $5.00"; without caps only what was used. */
export function standingParts({ caps, used }: Pick<UsageStanding, "caps" | "used">): string[] {
  const of = (cap: number | null | undefined, format: (n: number) => string) => (cap == null ? "" : ` of ${format(cap)}`);
  const wanted = (cap: number | null | undefined) => !caps || !hasCap(caps) || cap != null;
  return [
    ...(wanted(caps?.messages) ? [`${formatCount(used.messages)}${of(caps?.messages, formatCount)} messages`] : []),
    ...(wanted(caps?.tokens) ? [`${formatCount(used.tokens)}${of(caps?.tokens, formatCount)} tokens`] : []),
    ...(wanted(caps?.cost_usd)
      ? [`about ${formatUsd(used.cost_usd)}${of(caps?.cost_usd, formatUsd)}${used.cost_incomplete ? " (some models have no price)" : ""}`]
      : []),
  ];
}

export function hasCap(caps: ChatCaps | null | undefined): boolean {
  return !!caps && (caps.tokens != null || caps.cost_usd != null || caps.messages != null);
}
