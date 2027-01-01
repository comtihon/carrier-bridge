import { describe, expect, it } from "vitest";
import { holder, makeLimit, makeNode, waiter } from "@/test/factoryFixtures";
import type { ConcurrencyLimits } from "@/lib/concurrencyApi";
import type { RuntimePoolMember } from "@/lib/api";
import { stepLoad, workflowLoad, type RuntimeDirectory } from "./stepLimits";

const none: ConcurrencyLimits = { workflows: [], agents: [], runtimes: [] };
const directory: RuntimeDirectory = {
  agents: [
    { id: "cloud", default_runtime: "k8s" },
    { id: "desk", default_runtime: "runner", runner_id: "m1", acp_agent: null },
    { id: "pooled", default_runtime: "pool", pool_id: "p" },
    { id: "m2-agent", default_runtime: "runner", runner_id: "m2", acp_agent: "codex" },
  ],
  runners: [{ id: "m1", default_agent: "claude" }, { id: "m2", default_agent: "claude" }],
  pools: [{ id: "p", members: ["desk", "m2-agent"].map((agent_id) => ({ agent_id, usable: true }) as RuntimePoolMember) }],
};
const full = { limit: 1, used: 1 };
const load = (node: Parameters<typeof makeNode>[1], limits: ConcurrencyLimits | null) => stepLoad(makeNode("s", node), "wf", limits, directory);

describe("a step without a limit looks normal", () => {
  it("for an agent that scales, a step without an agent, and a carrier without limits", () => {
    const limits = { ...none, agents: [makeLimit("agent", "other", full)], runtimes: [makeLimit("runtime", "m1", full)] };
    expect(load({ agent_id: "cloud" }, limits)).toBeNull();
    expect(load({ type: "python" }, limits)).toBeNull();
    expect(load({ agent_id: "desk" }, null)).toBeNull();
  });
});

describe("one agent", () => {
  it("is free while slots are left, and full when none is", () => {
    expect(load({ agent_id: "cloud" }, { ...none, agents: [makeLimit("agent", "cloud", { used: 1 })] }))
      .toMatchObject({ level: "free", words: "1 of 2 in use" });
    expect(load({ agent_id: "cloud" }, { ...none, agents: [makeLimit("agent", "cloud", { used: 2 })] }))
      .toMatchObject({ level: "full", words: "2 of 2 in use" });
  });

  it("says who waits, and who of them comes from elsewhere", () => {
    const queue = [waiter("a", 1), waiter("b", 2, { workflow_id: "other" }), waiter(null, 3)];
    expect(load({ agent_id: "cloud" }, { ...none, agents: [makeLimit("agent", "cloud", { used: 2, queue })] }))
      .toMatchObject({ level: "jammed", words: "2 of 2 in use, 3 waiting, 1 of them from other workflows, 1 of them private" });
  });

  it("is subject to the machine it runs on, by the machine's default agent too", () => {
    const limits = { ...none, runtimes: [makeLimit("runtime", "m1", { ...full, acp_agent: "claude", runner_name: "box" })] };
    expect(load({ agent_id: "desk" }, limits)).toMatchObject({ level: "full", name: "Claude on box" });
    expect(load({ agent_id: "desk" }, { ...none, runtimes: [makeLimit("runtime", "m1", { ...full, acp_agent: "codex" })] })).toBeNull();
  });

  it("is subject to the runtime chosen for the step, not to the agent's own", () => {
    const limits = { ...none, runtimes: [makeLimit("runtime", "m1", { ...full, acp_agent: "claude" })] };
    expect(load({ agent_id: "desk", runtime: { kind: "k8s" } }, limits)).toBeNull();
    expect(load({ agent_id: "cloud", runtime: { kind: "runner", runner_id: "m1" } }, limits)).toMatchObject({ level: "full" });
  });

  it("shares a limit with every step that uses it", () => {
    const limits = { ...none, agents: [makeLimit("agent", "cloud", full)] };
    expect(stepLoad(makeNode("one", { agent_id: "cloud" }), "wf", limits, directory)?.level).toBe("full");
    expect(stepLoad(makeNode("two", { agent_id: "cloud" }), "wf", limits, directory)?.level).toBe("full");
  });
});

describe("several ways to do a step", () => {
  const m1 = makeLimit("runtime", "m1", { ...full, acp_agent: "claude" });
  const m2 = (over: object) => makeLimit("runtime", "m2", { limit: 1, acp_agent: "codex", ...over });

  it("a pool is a bottleneck only when every member is taken", () => {
    expect(load({ agent_id: "pooled" }, { ...none, runtimes: [m1, m2({ used: 0 })] })).toMatchObject({ level: "free", words: "0 of 1 in use" });
    expect(load({ agent_id: "pooled" }, { ...none, runtimes: [m1, m2({ used: 1 })] })).toMatchObject({ level: "full" });
    expect(load({ agent_id: "pooled" }, { ...none, runtimes: [m1] })).toBeNull();
  });

  it("so is a dynamic step with its agents", () => {
    const dynamic = { agent_pool: [{ agent_id: "cloud" }, { agent_id: "desk" }] };
    const busy = { ...none, agents: [makeLimit("agent", "cloud", full)] };
    expect(load({ type: "dynamic", dynamic }, { ...busy, runtimes: [m1] })).toMatchObject({ level: "full" });
    expect(load({ type: "dynamic", dynamic }, busy)).toBeNull();
  });

  it("is one all the same when a run waits at this very step", () => {
    const limits = { ...none, runtimes: [{ ...m1, queue: [waiter("r", 1, { step_id: "s" })] }, m2({ used: 0 })] };
    expect(load({ agent_id: "pooled" }, limits)).toMatchObject({ level: "jammed", words: "1 of 1 in use, 1 waiting" });
  });
});

it("learns the limit of an agent the caller cannot see from the runs at the step", () => {
  const limits = { ...none, runtimes: [makeLimit("runtime", "far", { limit: 1, holders: [holder("r", { step_id: "s" })] })] };
  expect(load({ agent_id: "secret" }, limits)).toMatchObject({ level: "full" });
  expect(stepLoad(makeNode("t", { agent_id: "secret" }), "wf", limits, directory)).toBeNull();
});

it("knows the workflow's own limit", () => {
  const limits = { ...none, workflows: [makeLimit("workflow", "wf", { used: 2, queue: [waiter("r", 1)] })] };
  expect(workflowLoad("wf", limits)).toMatchObject({ level: "jammed", words: "2 of 2 in use, 1 waiting" });
  expect(workflowLoad("other", limits)).toBeNull();
  expect(workflowLoad("wf", null)).toBeNull();
});
