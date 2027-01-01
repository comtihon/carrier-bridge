import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), getWorkflowRun: vi.fn() }));

import { ApiError, getWorkflowRun } from "@/lib/api";
import { makeRun } from "@/test/factoryFixtures";
import type { WorkflowStatus } from "@/lib/types";
import { useWorkflowRun } from "./useWorkflowRun";

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } }, children);
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("reads the open run again while it is unfinished", async () => {
  vi.mocked(getWorkflowRun).mockResolvedValue(makeRun("a"));
  const { result } = renderHook(() => useWorkflowRun("a"), { wrapper });
  await wait(0);
  expect(result.current.run?.id).toBe("a");
  await wait(6_500);
  expect(getWorkflowRun).toHaveBeenCalledTimes(3);
});

it.each<WorkflowStatus>(["completed", "failed", "cancelled", "rejected"])("stops once it is %s", async (status) => {
  vi.mocked(getWorkflowRun).mockResolvedValue(makeRun("a", {}, { status }));
  renderHook(() => useWorkflowRun("a"), { wrapper });
  // The wait that began before the answer may still end once.
  await wait(4_000);
  const calls = vi.mocked(getWorkflowRun).mock.calls.length;
  expect(calls).toBeLessThanOrEqual(2);
  await wait(20_000);
  expect(getWorkflowRun).toHaveBeenCalledTimes(calls);
});

it.each([[404, 1], [502, 2]])("after a %i asks again only if that can help", async (status, least) => {
  vi.mocked(getWorkflowRun).mockRejectedValue(new ApiError(status, "no"));
  renderHook(() => useWorkflowRun("a"), { wrapper });
  await wait(60_000);
  const calls = vi.mocked(getWorkflowRun).mock.calls.length;
  expect(status === 404 ? calls === least : calls >= least, `${calls} calls`).toBe(true);
});

it("asks for nothing without a run", async () => {
  renderHook(() => useWorkflowRun(null), { wrapper });
  await wait(10_000);
  expect(getWorkflowRun).not.toHaveBeenCalled();
});
