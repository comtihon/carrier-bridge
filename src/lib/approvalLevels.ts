import type { ApprovalLevel } from "./types";

export const APPROVAL_LEVELS: Array<{ value: ApprovalLevel; label: string; hint: string }> = [
  { value: "all", label: "All", hint: "Every approval of the workflows they can see" },
  { value: "team", label: "Team", hint: "Approvals of their team's and their own workflows, and those that name them" },
  { value: "personal", label: "Personal only", hint: "Only approvals of workflows and steps that name them" },
  { value: "none", label: "None", hint: "No approvals: the Approvals panel is hidden" },
];
