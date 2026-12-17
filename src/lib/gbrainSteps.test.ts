import { describe, it, expect } from "vitest";
import {
  defaultGbrainConfig, gbrainConfigFromApi, gbrainConfigToApi, gbrainStepProblem, isGbrainStep, parseGbrainArguments,
} from "./gbrainSteps";

describe("gbrain step serialisation", () => {
  it("writes a maintenance step with its limits and until_done", () => {
    expect(gbrainConfigToApi("gbrain_maintenance", {
      brain: "team-a", phase: " embed ", source_id: "wiki", max_items: 200, max_usd_per_batch: 0.5, max_batches: 10,
      until_done: true,
    })).toEqual({
      brain: "team-a", phase: "embed", source_id: "wiki", max_items: 200, max_usd_per_batch: 0.5, max_batches: 10,
      until_done: true,
    });
  });

  it("defaults until_done to true and leaves out unset fields", () => {
    expect(gbrainConfigToApi("gbrain_maintenance", { phase: "sync" })).toEqual({ phase: "sync", until_done: true });
    expect(gbrainConfigFromApi({ type: "gbrain_maintenance", phase: "sync" })?.until_done).toBe(true);
    expect(gbrainConfigFromApi({ type: "gbrain_maintenance", phase: "sync", until_done: false })?.until_done).toBe(false);
  });

  it("writes a call's arguments as an object", () => {
    expect(gbrainConfigToApi("gbrain_call", { operation: "plan_maintenance", arguments_text: '{"phase":"drift","max_items":5}' }))
      .toEqual({ operation: "plan_maintenance", arguments: { phase: "drift", max_items: 5 } });
  });

  it("refuses arguments that are not a JSON object", () => {
    expect(() => gbrainConfigToApi("gbrain_call", { operation: "x", arguments_text: "{nope" })).toThrow(/not valid JSON/);
    expect(parseGbrainArguments("[1]")).toEqual({ error: "arguments must be a JSON object" });
    expect(parseGbrainArguments("")).toEqual({ value: {} });
  });

  it("writes an events trigger with types and poll interval", () => {
    expect(gbrainConfigToApi("gbrain_events", { types: ["source_changed", " "], poll_interval_s: 30 }))
      .toEqual({ types: ["source_changed"], poll_interval_s: 30 });
    expect(gbrainConfigToApi("gbrain_events", {})).toEqual({ types: [], poll_interval_s: 60 });
  });

  it("round-trips every node type", () => {
    const steps = [
      { type: "gbrain_maintenance", brain: "b", phase: "lint", max_items: 3, until_done: false },
      { type: "gbrain_call", operation: "list_events", arguments: { limit: 10 } },
      { type: "gbrain_events", types: ["facts_pending"], poll_interval_s: 120 },
    ] as const;
    for (const step of steps) {
      const { type, ...fields } = step;
      expect(gbrainConfigToApi(type, gbrainConfigFromApi({ ...step }))).toEqual(fields);
    }
  });

  it("ignores other step types", () => {
    expect(gbrainConfigFromApi({ type: "llm" })).toBeUndefined();
    expect(isGbrainStep("sentry")).toBe(false);
    expect(gbrainStepProblem("llm", undefined)).toBeNull();
  });

  it("reports what blocks a save", () => {
    expect(gbrainStepProblem("gbrain_maintenance", defaultGbrainConfig("gbrain_maintenance"))).toMatch(/phase/);
    expect(gbrainStepProblem("gbrain_maintenance", { phase: "sync", max_items: 0 })).toMatch(/max_items/);
    expect(gbrainStepProblem("gbrain_call", defaultGbrainConfig("gbrain_call"))).toMatch(/operation/);
    expect(gbrainStepProblem("gbrain_events", { poll_interval_s: 0 })).toMatch(/poll_interval_s/);
    expect(gbrainStepProblem("gbrain_events", defaultGbrainConfig("gbrain_events"))).toBeNull();
  });
});
