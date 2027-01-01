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
  await wait(20_000);
  expect(getWorkflowRun).toHaveBeenCalledTimes(1);
});

it.each(["reading it again", "the answer to a retry"])("goes on when a finished run works again, seen by %s", async (how) => {
  vi.mocked(getWorkflowRun).mockResolvedValue(makeRun("a", {}, { status: "failed" }));
  const { result } = renderHook(() => useWorkflowRun("a"), { wrapper });
  await wait(10_000);
  const running = makeRun("a");
  vi.mocked(getWorkflowRun).mockResolvedValue(running);
  await act(async () => { await result.current.refresh(how === "reading it again" ? undefined : running); });
  vi.mocked(getWorkflowRun).mockClear();
  await wait(6_500);
  expect(getWorkflowRun).toHaveBeenCalledTimes(2);
  vi.mocked(getWorkflowRun).mockResolvedValue(makeRun("a", {}, { status: "completed" }));
  await wait(3_000);
  expect(result.current.run?.status).toBe("completed");
  vi.mocked(getWorkflowRun).mockClear();
  await wait(20_000);
  expect(getWorkflowRun).not.toHaveBeenCalled();
});

it("reads another run that is opened after a finished one", async () => {
  vi.mocked(getWorkflowRun).mockImplementation(async (id) => makeRun(id, {}, id === "a" ? { status: "completed" } : {}));
  const { rerender } = renderHook(({ id }) => useWorkflowRun(id), { wrapper, initialProps: { id: "a" } });
  await wait(10_000);
  rerender({ id: "b" });
  await wait(6_500);
  expect(vi.mocked(getWorkflowRun).mock.calls.filter(([id]) => id === "b")).toHaveLength(3);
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
