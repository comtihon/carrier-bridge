import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RunStatusBadge } from "./StatusBadge";
import { StepStatusReason } from "./StepStatusReason";
import type { WorkflowRun } from "@/lib/types";

function makeRun(id: string, overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id,
    workflow_id: "wf-1",
    workflow_name: `Workflow ${id}`,
    user_request: "do something",
    status: "completed",
    steps: [],
    approval_status: "not_required",
    approval_gates: [],
    tool_call_results: [],
    llm_agent_results: [],
    action_results: [],
    execution_results: [],
    intermediate_outputs: {},
    metadata: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("RunStatusBadge", () => {
  it("shows an amber 'completed with errors' badge naming the failed steps", () => {
    render(<RunStatusBadge run={makeRun("r", { outcome: "completed_with_errors", failed_steps: ["fix"] })} />);
    const badge = screen.getByText("completed with errors");
    expect(badge).toHaveAttribute("title", "Failed steps: fix");
    expect(badge.className).toContain("amber");
  });

  it.each(["failed", "completed"] as const)("shows a failed run in red, also with status %s", (status) => {
    render(<RunStatusBadge run={makeRun("r", { status, outcome: "failed" })} />);
    expect(screen.getByText("failed").className).toContain("red");
  });

  it("renders an old run without outcome as before", () => {
    render(<RunStatusBadge run={makeRun("r")} />);
    const badge = screen.getByText("completed");
    expect(badge.className).toContain("emerald");
    expect(badge).not.toHaveAttribute("title");
  });
});

describe("StepStatusReason", () => {
  it("shows why a step was skipped", () => {
    render(<StepStatusReason step={{ status: "skipped", status_reason: "skipped: when 'go' was falsy" }} />);
    expect(screen.getByText("Why it was skipped")).toBeInTheDocument();
    expect(screen.getByText("skipped: when 'go' was falsy")).toBeInTheDocument();
  });

  it("shows why a step failed", () => {
    render(<StepStatusReason step={{ status: "failed", status_reason: "failed (no error was recorded)" }} />);
    expect(screen.getByText("Why it failed")).toBeInTheDocument();
    expect(screen.getByText("failed (no error was recorded)")).toBeInTheDocument();
  });

  it("does not repeat a reason already shown as the error", () => {
    const { container } = render(
      <StepStatusReason step={{ status: "failed", status_reason: "missing pr_url" }} alreadyShown={["missing pr_url"]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing for a finished step or an old backend", () => {
    const { container, rerender } = render(<StepStatusReason step={{ status: "finished", status_reason: null }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<StepStatusReason step={{ status: "skipped" }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
