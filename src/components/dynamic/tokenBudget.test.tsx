/** The token budget of a dynamic step: its field in the designer, and what a run's result says about it. */
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, listAgents: vi.fn(async () => []) };
});

import { apiWorkflowToEditable, editableToApiPayload } from "../WorkflowEditor";
import type { DynamicStepConfig, WorkflowRun } from "@/lib/types";
import { DynamicConfigForm } from "./DynamicConfigForm";
import { DynamicRunView } from "./DynamicRunView";
import { dynamicConfigProblems } from "./dynamicWorkflow";

const PROBLEM = "Token budget must be a whole number of at least 1.";

/** The form over a config that lives as long as the test; `last()` is the newest one. */
function renderForm(limits: DynamicStepConfig["limits"]) {
  let latest: DynamicStepConfig = { agent_pool: [], limits };
  function Host() {
    const [cfg, setCfg] = useState(latest);
    latest = cfg;
    return <DynamicConfigForm value={cfg} onChange={setCfg} />;
  }
  render(<Host />);
  const field = screen.getByLabelText("Token budget per pull request");
  return { field, last: () => latest, type: (value: string) => fireEvent.change(field, { target: { value } }) };
}

function roundTrip(limits: Record<string, unknown>) {
  const raw = {
    id: "w", name: "W",
    steps: [{ id: "fix", type: "dynamic", agent_pool: [{ agent_id: "coder" }], limits, next: "END" }],
  };
  return (editableToApiPayload(apiWorkflowToEditable(raw)).steps as Record<string, unknown>[])[0].limits;
}

describe("token budget field", () => {
  it("is empty without a budget, and other edits do not add one", async () => {
    const { field, last } = renderForm({ max_parallel: 2 });
    expect(field).toHaveValue("");
    expect(field).toHaveAccessibleDescription(/all runs, jobs and resumes of the same pull request/);
    fireEvent.change(screen.getByLabelText("Limit Parallel jobs"), { target: { value: "3" } });
    expect(last().limits).not.toHaveProperty("token_budget");
    await screen.findByText(/No agents defined yet/);
  });

  it("sets the budget next to the other limits, and clearing removes the key", async () => {
    const { field, last, type } = renderForm({ max_parallel: 2 });
    type("2000000");
    expect(field).toHaveValue("2000000");
    expect(last().limits).toEqual({ max_parallel: 2, token_budget: 2000000 });
    type("");
    expect(field).toHaveValue("");
    expect(last().limits).toEqual({ max_parallel: 2 });
    await screen.findByText(/No agents defined yet/);
  });

  it.each(["0", "-5", "1.5", "lots"])("keeps %s as typed and refuses it", async (text) => {
    const { field, last, type } = renderForm({});
    type(text);
    expect(field).toHaveValue(text);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(PROBLEM)).toBeInTheDocument();
    expect(dynamicConfigProblems(last())).toContain(PROBLEM);
    await screen.findByText(/No agents defined yet/);
  });

  it("shows a stored budget once, and none for null", async () => {
    const { field } = renderForm({ token_budget: 500 });
    expect(field).toHaveValue("500");
    expect(screen.queryByLabelText("Limit token_budget")).toBeNull();
    expect(dynamicConfigProblems({ agent_pool: [], limits: { token_budget: null } })).toEqual([]);
    await screen.findByText(/No agents defined yet/);
  });

  it("round-trips through load and save, present or not", () => {
    expect(roundTrip({ max_parallel: 2, token_budget: 500 })).toEqual({ max_parallel: 2, token_budget: 500 });
    expect(roundTrip({ max_parallel: 2 })).toEqual({ max_parallel: 2 });
  });
});

function showRun(result: Record<string, unknown>) {
  const run = {
    id: "r1", workflow_id: "w", workflow_name: "w", user_request: "x", status: "completed",
    // The result is stored under the step's output key, not necessarily its id.
    steps: [{ id: "fix", type: "dynamic", status: "finished", output: { fix_result: result } }],
    intermediate_outputs: {},
    dynamic: {
      fix: { step_id: "fix", status: "completed", jobs: [], decisions: [], events: [], replans: 0, delegations: 0, expanded: true, usage: {} },
    },
  } as unknown as WorkflowRun;
  render(<DynamicRunView run={run} onUpdate={vi.fn()} />);
}

describe("token usage in the run view", () => {
  it("shows tokens against the budget and what blocked the step", () => {
    showRun({
      status: "needs_human",
      tokens_used: { input: 5000, cached_input: 4000, output: 200, total: 5200 },
      token_budget: 5000, budget_exceeded: true, usage_unknown_jobs: ["qa"], blocked_by_repository: true,
    });
    expect(screen.getByText("5,200 of 5,000 tokens (input 5,000, cached 4,000, output 200)")).toBeInTheDocument();
    expect(screen.getByText("Token budget exceeded")).toBeInTheDocument();
    expect(screen.getByText("Usage unknown for: qa")).toBeInTheDocument();
    expect(screen.getByText("Blocked by the repository")).toBeInTheDocument();
  });

  it("reads a count of unknown jobs and a reason", () => {
    showRun({ usage_unknown_jobs: 2, blocked_by_repository: "CI is red on main" });
    expect(screen.getByText("Usage unknown for 2 jobs")).toBeInTheDocument();
    expect(screen.getByText("Blocked by the repository: CI is red on main")).toBeInTheDocument();
  });

  it("shows only the tokens without a budget or blockers", () => {
    showRun({
      tokens_used: { input: 10, cached_input: 0, output: 2, total: 12 },
      token_budget: null, budget_exceeded: false, usage_unknown_jobs: [], blocked_by_repository: false,
    });
    expect(screen.getByTestId("dynamic-usage")).toHaveTextContent(/^12 tokens \(input 10, cached 0, output 2\)$/);
  });

  it("shows nothing for a result without these fields", () => {
    showRun({ status: "completed", summary: "done" });
    expect(screen.queryByTestId("dynamic-usage")).toBeNull();
  });
});
