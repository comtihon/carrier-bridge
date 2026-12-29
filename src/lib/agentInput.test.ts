import { describe, expect, it } from "vitest";
import type { Runner, RuntimePool } from "./api";
import { effectiveModel, helmValuesText, modelReader, parseHelmValues, withModel, type AgentTarget } from "./agentInput";

const target = (over: Partial<AgentTarget>): AgentTarget => ({ default_runtime: "docker", protocol: "acp", ...over });
const pool = (...agents: string[]) =>
  ({ members: agents.map((acp_agent) => ({ acp_agent, usable: true })) }) as unknown as RuntimePool;

describe("modelReader", () => {
  it("tells Claude Code from other ACP agents, and from agents over HTTP", () => {
    expect(modelReader(target({ protocol: "http-poll" }), null, null)).toBe("http");
    expect(modelReader(target({ acp_agent: "claude" }), null, null)).toBe("claude");
    expect(modelReader(target({ acp_agent: "codex" }), null, null)).toBe("other");
    expect(modelReader(target({}), null, null)).toBe("unknown");
  });

  it("asks the machine for its default agent and the pool for its members", () => {
    const runner = { default_agent: "codex" } as Runner;
    expect(modelReader(target({ default_runtime: "runner", runner_id: "r" }), runner, null)).toBe("other");
    expect(modelReader(target({ default_runtime: "runner", runner_id: "r", acp_agent: "claude" }), runner, null)).toBe("claude");
    expect(modelReader(target({ default_runtime: "pool" }), null, pool("claude", "claude"))).toBe("claude");
    expect(modelReader(target({ default_runtime: "pool" }), null, pool("claude", "codex"))).toBe("unknown");
    expect(modelReader(target({ default_runtime: "pool" }), null, null)).toBe("unknown");
  });
});

describe("effectiveModel", () => {
  const input = { model: "a", acp_config_options: { model: "b" }, claude_code_options: { model: "c" } };
  it("is the session option for ACP agents, and `model` over HTTP", () => {
    expect(effectiveModel(input, "claude")).toBe("b");
    expect(effectiveModel(input, "other")).toBe("b");
    expect(effectiveModel(input, "http")).toBe("a");
  });
  it("is Claude Code's own option for Claude Code only", () => {
    const { acp_config_options: _, ...rest } = input;
    expect(effectiveModel(rest, "claude")).toBe("c");
    expect(effectiveModel(rest, "other")).toBe("a");
    expect(effectiveModel({}, "claude")).toBe("");
  });
});

describe("withModel", () => {
  it("gives a non-Claude ACP agent the model in both places", () => {
    expect(withModel({ acp_config_options: { fast: true } }, "m", "other", true))
      .toEqual({ model: "m", acp_config_options: { fast: true, model: "m" } });
  });
  it("gives Claude Code only `model`, and nothing that would win over it", () => {
    const input = { acp_config_options: { model: "b" }, claude_code_options: { model: "c", maxTurns: 3 } };
    expect(withModel(input, "m", "claude", true)).toEqual({ model: "m", claude_code_options: { maxTurns: 3 } });
  });
  it("adds no session option when it is not known who reads it", () => {
    expect(withModel({}, "m", "unknown", true)).toEqual({ model: "m" });
    expect(withModel({ acp_config_options: { model: "b" } }, "m", "unknown", true))
      .toEqual({ model: "m", acp_config_options: { model: "m" } });
  });
  it("clears the model everywhere", () => {
    expect(withModel({ model: "a", acp_config_options: { model: "b" } }, "", "other", true)).toEqual({});
  });
  it("only merges the duplicate when the model was not touched", () => {
    expect(withModel({ model: "a", acp_config_options: { model: "b" } }, "b", "other", false))
      .toEqual({ model: "b", acp_config_options: { model: "b" } });
    expect(withModel({ model: "a" }, "a", "other", false)).toEqual({ model: "a" });
  });
  it("leaves the session options of an HTTP agent alone", () => {
    expect(withModel({ model: "a", acp_config_options: { model: "b" } }, "m", "http", true))
      .toEqual({ model: "m", acp_config_options: { model: "b" } });
  });
});

describe("helm values", () => {
  const stored = { replicas: 2, tag: "v1", resources: { cpu: 1 }, off: null };
  it("shows flat values as lines and keeps what has no line", () => {
    expect(helmValuesText(stored)).toBe("replicas=2\ntag=v1");
    expect(parseHelmValues(helmValuesText(stored), stored)).toEqual(stored);
  });
  it("stores an edited line as text and drops a removed one", () => {
    expect(parseHelmValues("replicas=3\nurl=a=b", stored)).toEqual({ replicas: "3", url: "a=b", resources: { cpu: 1 }, off: null });
  });
});
