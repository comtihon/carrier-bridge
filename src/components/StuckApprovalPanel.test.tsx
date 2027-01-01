import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, approveWorkflowRun: vi.fn(async () => ({}) as never), rejectWorkflowRun: vi.fn(async () => ({}) as never) };
});

import { approveWorkflowRun, rejectWorkflowRun } from "@/lib/api";
import { runAsk } from "@/lib/listsApi";
import { ApprovalPanel } from "./ApprovalPanel";
import { DynamicDecisionPanel } from "./dynamic/DynamicDecisionPanel";
import type { DynamicRunState, WorkflowRun } from "@/lib/types";

const CARD = {
  type: "stuck",
  repository: "acme/api",
  pull_request: "https://github.com/acme/api/pull/7",
  head_sha: "abc123def456",
  question: "The tests need a key.",
  do_first: "Add the key",
  solution: "Use the key in the tests",
  then: "The checks run again",
};

function run(card: Record<string, unknown>, more: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: "run-1", workflow_id: "wf", workflow_name: "Fix", user_request: "", status: "waiting_approval", steps: [],
    approval_status: "pending", approval_gates: [], interrupt_payload: card, approval_request: "r1", metadata: {},
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...more,
  } as unknown as WorkflowRun;
}

const show = (card: Record<string, unknown>) => render(<ApprovalPanel run={run(card)} onUpdate={vi.fn()} />);

beforeEach(() => vi.clearAllMocks());

describe("a run that needs a person", () => {
  it("says what to do first and what carrier does then, and sends only the note", async () => {
    show(CARD);
    for (const text of ["The tests need a key.", "Add the key", "Use the key in the tests", "The checks run again"]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByText(/acme\/api · commit abc123d/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open pull request/ }).getAttribute("href")).toBe(CARD.pull_request);
    fireEvent.change(screen.getByLabelText(/Note/), { target: { value: " it is there " } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(approveWorkflowRun).toHaveBeenCalledWith("run-1", { reason: "it is there", request: "r1" }));
  });

  it("offers another try when nobody knows a solution", async () => {
    show({ ...CARD, do_first: "", solution: "", then: "" });
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(approveWorkflowRun).toHaveBeenCalledWith("run-1", { request: "r1" }));
  });

  it("shows the exact change and why Slack heard nothing", () => {
    show({ ...CARD, diff: "-run: a\n+run: b", notification_error: "not_in_channel" });
    const diff = screen.getByLabelText("Exact change");
    expect(diff.textContent).toContain("-run: a");
    expect(diff.textContent).toContain("+run: b");
    expect(screen.getByRole("note").textContent).toContain("not_in_channel");
  });

  it("makes no link of anything but a web address", () => {
    show({ ...CARD, pull_request: "javascript:alert(1)" });
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows a refusal and lets the person try again", async () => {
    vi.mocked(rejectWorkflowRun).mockRejectedValueOnce(new Error("You may not decide this approval"));
    show(CARD);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect((await screen.findByRole("alert")).textContent).toBe("You may not decide this approval");
    expect((screen.getByRole("button", { name: "Reject" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("can be answered again when the run still waits with the same request", async () => {
    show(CARD);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(approveWorkflowRun).toHaveBeenCalledTimes(1));
    await waitFor(() => expect((screen.getByRole("button", { name: "Apply" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("answers what it shows, and starts afresh when the run asks something else", async () => {
    const { rerender } = show(CARD);
    fireEvent.change(screen.getByLabelText(/Note/), { target: { value: "for the first" } });
    rerender(<ApprovalPanel run={run({ ...CARD, question: "Another?" }, { approval_request: "r2" })} onUpdate={vi.fn()} />);
    expect((screen.getByLabelText(/Note/) as HTMLTextAreaElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(rejectWorkflowRun).toHaveBeenCalledWith("run-1", { request: "r2" }));
  });

  it("is listed with its question", () => {
    expect(runAsk(run(CARD))).toBe("The tests need a key.");
  });
});

describe("a dynamic step that is stuck", () => {
  const state = {
    step_id: "repair", status: "waiting_approval", jobs: [],
    decisions: [{
      id: "d1", kind: "stuck", summary: "Out of tokens", created_at: "", resolved: false,
      payload: { question: "Out of tokens", solution: { do_first: "", solution: "Allow 600 tokens more", then: "" }, tokens: 600 },
    }],
    events: [], replans: 0, delegations: 0, expanded: false, usage: {},
  } as unknown as DynamicRunState;

  it("is applied with the reason", async () => {
    render(<DynamicDecisionPanel run={run({})} state={state} onUpdate={vi.fn()} />);
    expect(screen.getByText("Allow 600 tokens more")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "worth it" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(approveWorkflowRun).toHaveBeenCalledWith("run-1", { reason: "worth it", request: "r1" }));
  });

  it("is tried again when there is only something to do first", () => {
    const [decision] = state.decisions;
    const solution = { do_first: "Raise the limit", solution: "", then: "" };
    const unsolved = { ...state, decisions: [{ ...decision, payload: { ...decision.payload, solution } }] };
    render(<DynamicDecisionPanel run={run({})} state={unsolved} onUpdate={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });
});

describe("another request while the panel is open", () => {
  it("shows and sends the new content of the generic card", async () => {
    const at = (request: string, plan: string) => <ApprovalPanel run={run({ plan }, { approval_request: request })} onUpdate={vi.fn()} />;
    const { rerender } = render(at("r1", "OLD plan"));
    expect(screen.getByText("OLD plan")).toBeTruthy();
    rerender(at("r2", "NEW plan"));
    expect(screen.queryByText("OLD plan")).toBeNull();
    expect(screen.getByText("NEW plan")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    await waitFor(() => expect(approveWorkflowRun).toHaveBeenCalledWith("run-1", { corrections: { plan: "NEW plan" }, request: "r2" }));
  });

  it("drops what was typed into the dynamic step's panel", async () => {
    const at = (request: string, feedback: string) => {
      const state = {
        step_id: "repair", status: "waiting_approval", jobs: [], events: [], replans: 0, delegations: 0, expanded: false, usage: {},
        decisions: [{ id: request, kind: "handback", summary: "test → code", created_at: "", resolved: false, payload: { by: "test", targets: ["code"], feedback } }],
      } as unknown as DynamicRunState;
      return <DynamicDecisionPanel run={run({}, { approval_request: request })} state={state} onUpdate={vi.fn()} />;
    };
    const { rerender } = render(at("r1", "first"));
    fireEvent.change(screen.getByDisplayValue("first"), { target: { value: "typed for the first" } });
    rerender(at("r2", "second"));
    expect(screen.getByDisplayValue("second")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(approveWorkflowRun).toHaveBeenCalledWith("run-1", { request: "r2" }));
  });
});
