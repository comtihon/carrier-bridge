import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { RunStatusBadge } from "./StatusBadge";
import { StepStatusReason } from "./StepStatusReason";
import { WorkflowList } from "./WorkflowList";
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

  it("shows failed when outcome is failed though status is completed", () => {
    render(<RunStatusBadge run={makeRun("r", { status: "completed", outcome: "failed" })} />);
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

describe("WorkflowList outcome filters", () => {
  const runs = {
    clean: makeRun("clean", { outcome: "succeeded" }),
    partial: makeRun("partial", { outcome: "completed_with_errors", failed_steps: ["fix"] }),
    broken: makeRun("broken", { status: "completed", outcome: "failed" }),
  };
  const ids = Object.keys(runs);
  const props = { selectedRunId: null, onSelect: vi.fn(), onRemove: vi.fn(), runIds: ids, runs };

  it("Done shows clean and completed-with-errors runs, not failed ones", () => {
    render(<WorkflowList {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Status filter/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Done" }));
    expect(screen.getByText("Workflow clean")).toBeInTheDocument();
    expect(screen.getByText("Workflow partial")).toBeInTheDocument();
    expect(screen.queryByText("Workflow broken")).not.toBeInTheDocument();
  });

  it("Failed shows failed-outcome and completed-with-errors runs", () => {
    render(<WorkflowList {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Status filter/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Failed" }));
    expect(screen.queryByText("Workflow clean")).not.toBeInTheDocument();
    expect(screen.getByText("Workflow partial")).toBeInTheDocument();
    expect(screen.getByText("Workflow broken")).toBeInTheDocument();
  });
});
