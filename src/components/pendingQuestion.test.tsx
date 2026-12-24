/** The agent's question form shows whenever a question is pending, whatever the live run's status says. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getWorkflowDefinition: vi.fn(async () => { throw new Error("no definition"); }),
    agentReply: vi.fn(async () => undefined),
  };
});
vi.mock("@/hooks/useRunTrace", () => ({ useRunTrace: () => null }));

import * as api from "@/lib/api";
import type { WorkflowRun, WorkflowStatus } from "@/lib/types";
import { WorkflowDetail } from "./WorkflowDetail";

function run(status: WorkflowStatus, question: string | null = "Which branch?"): WorkflowRun {
  return {
    id: "r1", workflow_id: "w", workflow_name: "W", user_request: "x", status, current_step: "fix",
    steps: [{ id: "fix", type: "agent", status: "running" }], approval_status: "not_required", approval_gates: [],
    tool_call_results: [], llm_agent_results: [], action_results: [], execution_results: [],
    intermediate_outputs: {}, metadata: {}, created_at: "", updated_at: "",
    pending_question: question ? { question, options: null } : null,
  };
}

const show = (r: WorkflowRun, onUpdate = vi.fn()) => render(<WorkflowDetail run={r} onUpdate={onUpdate} onRefresh={vi.fn()} />);
const indicator = () => screen.queryByRole("button", { name: "Agent needs clarification" });

beforeEach(() => vi.clearAllMocks());

describe("pending agent question", () => {
  it.each<WorkflowStatus>(["running", "waiting_agent"])("can be answered while the run is %s", async (status) => {
    const onUpdate = vi.fn();
    show(run(status), onUpdate);
    fireEvent.click(screen.getByRole("button", { name: "Agent needs clarification" }));
    expect(screen.getByText("Which branch?")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Type your answer…"), { target: { value: "main" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ pending_question: null })));
    expect(api.agentReply).toHaveBeenCalledWith("r1", "main");
  });

  it("is not offered without a question or on an ended run", async () => {
    const { unmount } = show(run("running", null));
    expect(indicator()).toBeNull();
    unmount();
    show(run("failed"));
    await act(async () => {}); // the definition's failed load settles
    expect(indicator()).toBeNull();
  });
});
