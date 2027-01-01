import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()), getWorkflowRun: vi.fn(), getRunTrace: vi.fn(),
}));

import { getRunTrace, getWorkflowRun } from "@/lib/api";
import { makeRun } from "@/test/factoryFixtures";
import type { RunTraceResponse, WorkflowRun } from "@/lib/types";
import { RunDialog } from "./RunDialog";

/** In small steps: within one `act` nothing is rendered before its end. */
const wait = async (ms: number) => {
  for (let past = 0; past < ms; past += 250) await act(async () => { await vi.advanceTimersByTimeAsync(250); });
};

beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Its trace is read every two seconds and renders the dialog each time. */
it("follows a run that is at a step with a trace", async () => {
  const at = (over: Partial<WorkflowRun>, status: "running" | "finished") => {
    const run = makeRun("a", { think: status }, over);
    return { ...run, steps: run.steps.map((step) => ({ ...step, type: "llm" as const })) };
  };
  const row = at({}, "running");
  vi.mocked(getWorkflowRun).mockResolvedValue(row);
  vi.mocked(getRunTrace).mockImplementation(async () => ({ status: "running" }) as unknown as RunTraceResponse);
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <RunDialog row={row} stepId="think" spots={[]} nameOf={() => ""} onOpenRun={vi.fn()} onChanged={vi.fn()} onClose={vi.fn()} />
    </SWRConfig>,
  );
  await wait(5_000);
  expect(vi.mocked(getRunTrace).mock.calls.length).toBeGreaterThan(1);
  vi.mocked(getWorkflowRun).mockResolvedValue(at({ status: "failed" }, "finished"));
  await wait(4_000);
  expect(vi.mocked(getWorkflowRun).mock.calls.length).toBeGreaterThan(1);
  expect(screen.getAllByText("failed").length).toBeGreaterThan(0);
});
