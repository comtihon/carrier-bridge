import { Bot, Laptop, Workflow } from "lucide-react";
import type { LimitKind } from "@/lib/concurrencyApi";

/** How each kind of limit looks, in the panel and on the canvas. */
export const STAGES: Record<LimitKind, {
  title: string;
  /** What a limit of this kind counts. */
  counts: string;
  icon: typeof Bot;
  accent: string;
  card: string;
  hint: string;
}> = {
  workflow: {
    title: "Workflows", counts: "runs of the workflow", icon: Workflow, accent: "text-violet-300",
    card: "border-violet-800/70 border-l-4 border-l-violet-500 bg-violet-950/20 rounded-lg",
    hint: "How many runs of one workflow go on at once.",
  },
  agent: {
    title: "Agents", counts: "steps of the agent, wherever it runs", icon: Bot, accent: "text-fuchsia-300",
    card: "border-fuchsia-800/70 border-dashed bg-fuchsia-950/20 rounded-2xl",
    hint: "How many steps one agent works on at once, wherever it runs.",
  },
  runtime: {
    title: "Runtimes", counts: "steps on this agent of the machine", icon: Laptop, accent: "text-teal-300",
    card: "border-teal-800/70 border-t-4 border-t-teal-500 bg-teal-950/20 rounded-sm",
    hint: "How many steps one agent of a machine works on at once.",
  },
};
