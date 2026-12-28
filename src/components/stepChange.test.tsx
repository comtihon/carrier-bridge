/** What a run shows of a proposed change and of carrier's verdict on it. */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, getWorkflowDefinition: vi.fn(async () => ({ id: "w", name: "W", steps: [{ id: "check", type: "github", next: "END" }] })) };
});
vi.mock("@/hooks/useRunTrace", () => ({ useRunTrace: () => null }));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
vi.stubGlobal("DOMMatrixReadOnly", class { m22 = 1; constructor(_t?: string) {} });

import type { WorkflowRun } from "@/lib/types";
import { StepChange } from "./StepChange";
import { WorkflowDetail } from "./WorkflowDetail";

const CHECKED = {
  ok: true, operation: "check_change", repo: "acme/api", number: 7,
  result: { status: "refused", reason: "scripts are not allowed", diff: "-run: a\n+run: <img src=x onerror=alert(1)>" },
};

describe("StepChange", () => {
  it("shows status, reason and diff of a check as text", () => {
    const { container } = render(<StepChange value={CHECKED} />);
    const box = screen.getByTestId("change-verdict");
    expect(box).toHaveTextContent("Change: refused");
    expect(box).toHaveTextContent("scripts are not allowed");
    expect(screen.getByText("+run: <img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows the reason and edits of a proposed change", () => {
    render(<StepChange value={{
      status: "completed",
      proposed_change: { reason: "Node 24", edits: [{ path: ".github/workflows/ci.yml", find: "node: 22", replace: "node: 24", all: true }] },
    }} />);
    const box = screen.getByTestId("proposed-change");
    expect(box).toHaveTextContent("Node 24");
    expect(box).toHaveTextContent(".github/workflows/ci.yml (every occurrence)");
    expect(screen.getByText("-node: 22")).toBeInTheDocument();
    expect(screen.getByText("+node: 24")).toBeInTheDocument();
  });

  it.each([null, "text", { proposed_change: null }, { operation: "merge", result: { status: "x" } }, { operation: "check_change", error: "no" }])(
    "adds nothing to %j", (value) => {
      expect(render(<StepChange value={value} />).container).toBeEmptyDOMElement();
    },
  );

  it("is part of the step's details in a run", async () => {
    const run: WorkflowRun = {
      id: "r1", workflow_id: "w", workflow_name: "W", user_request: "x", status: "completed", current_step: "check",
      steps: [{ id: "check", type: "action", status: "finished", output: { check: CHECKED } }], approval_status: "not_required",
      approval_gates: [], tool_call_results: [], llm_agent_results: [], action_results: [], execution_results: [],
      intermediate_outputs: {}, metadata: {}, created_at: "", updated_at: "",
    };
    const { container } = render(<WorkflowDetail run={run} onUpdate={vi.fn()} onRefresh={vi.fn()} />);
    await vi.waitFor(() => expect(container.querySelector('.react-flow__node[data-id="check"]')).not.toBeNull());
    fireEvent.click(container.querySelector('.react-flow__node[data-id="check"]') as HTMLElement);
    expect(await screen.findByTestId("change-verdict")).toHaveTextContent("scripts are not allowed");
  });
});
