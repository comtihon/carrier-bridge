import { describe, it, expect } from "vitest";
import { matchesStatusFilter, runBadgeStatus, runBadgeTitle, runFailedSteps } from "./runOutcome";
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

  it("shows outcome failed as failed even when status says completed", () => {
    expect(runBadgeStatus(run({ status: "completed", outcome: "failed" }))).toBe("failed");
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

describe("matchesStatusFilter", () => {
  const clean = run({ outcome: "succeeded" });
  const withErrors = run({ outcome: "completed_with_errors" });
  const outcomeFailed = run({ status: "completed", outcome: "failed" });
  const failed = run({ status: "failed", outcome: "failed" });
  const legacyDone = run({ status: "completed" });
  const legacyFailed = run({ status: "failed" });

  it("Done lists runs that reached their end, including completed with errors", () => {
    expect(matchesStatusFilter(clean, "completed")).toBe(true);
    expect(matchesStatusFilter(withErrors, "completed")).toBe(true);
    expect(matchesStatusFilter(legacyDone, "completed")).toBe(true);
    expect(matchesStatusFilter(outcomeFailed, "completed")).toBe(false);
    expect(matchesStatusFilter(failed, "completed")).toBe(false);
  });

  it("Failed lists every run with a failure, including completed with errors", () => {
    expect(matchesStatusFilter(failed, "failed")).toBe(true);
    expect(matchesStatusFilter(outcomeFailed, "failed")).toBe(true);
    expect(matchesStatusFilter(withErrors, "failed")).toBe(true);
    expect(matchesStatusFilter(legacyFailed, "failed")).toBe(true);
    expect(matchesStatusFilter(clean, "failed")).toBe(false);
    expect(matchesStatusFilter(legacyDone, "failed")).toBe(false);
  });

  it("other filters match the status", () => {
    expect(matchesStatusFilter(run({ status: "running", outcome: null }), "running")).toBe(true);
    expect(matchesStatusFilter(clean, "running")).toBe(false);
  });
});
