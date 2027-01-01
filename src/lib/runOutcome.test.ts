import { describe, it, expect } from "vitest";
import { runBadgeStatus, runBadgeTitle, runFailedSteps } from "./runOutcome";
import { trayOf } from "./factory/runPlaces";
import type { WorkflowRun } from "./types";

type R = Parameters<typeof runBadgeStatus>[0];
const run = (o: Partial<WorkflowRun>): R => ({ status: "completed", steps: [], ...o });

describe("runBadgeStatus", () => {
  it("renders runs without outcome as before", () => {
    expect(runBadgeStatus(run({ status: "completed" }))).toBe("completed");
    expect(runBadgeStatus(run({ status: "failed" }))).toBe("failed");
    expect(runBadgeStatus(run({ status: "waiting_approval", interrupt_payload: { type: "ask_context" } }))).toBe("asking_context");
  });

  it("shows a completed run that carried a failure as completed with errors", () => {
    expect(runBadgeStatus(run({ outcome: "completed_with_errors" }))).toBe("completed_with_errors");
  });

  it("shows a failed run as failed", () => {
    expect(runBadgeStatus(run({ status: "failed", outcome: "failed" }))).toBe("failed");
  });

  // No backend sends this: a completed run is "succeeded" or "completed_with_errors". Should one ever, then
  // badge, trays, totals and filters still agree, since all of them go by the status.
  it("goes by the status should a completed run ever come with the outcome failed", () => {
    const impossible = run({ status: "completed", outcome: "failed" });
    expect(runBadgeStatus(impossible)).toBe("completed");
    expect(trayOf(impossible)).toBe("succeeded");
  });

  it("keeps a clean success green", () => {
    expect(runBadgeStatus(run({ outcome: "succeeded" }))).toBe("completed");
  });
});

describe("runBadgeTitle / runFailedSteps", () => {
  it("names the failed steps from failed_steps", () => {
    expect(runBadgeTitle(run({ outcome: "completed_with_errors", failed_steps: ["fix", "notify"] }))).toBe(
      "Failed steps: fix, notify",
    );
  });

  it("falls back to step statuses when failed_steps is absent", () => {
    const r = run({
      outcome: "completed_with_errors",
      steps: [
        { id: "a", type: "agent", status: "finished" },
        { id: "b", type: "agent", status: "failed" },
      ],
    });
    expect(runFailedSteps(r)).toEqual(["b"]);
    expect(runBadgeTitle(r)).toBe("Failed steps: b");
  });

  it("has no title for a clean run", () => {
    expect(runBadgeTitle(run({ outcome: "succeeded" }))).toBeUndefined();
  });
});
