import { describe, it, expect } from "vitest";
import { apiWorkflowToEditable, editableToApiPayload } from "@/components/WorkflowEditor";
import { pickEndRoutes, routeProblem, setEndByDefault, withEndRoutes } from "./endRoutes";

const roundTrip = (routes: unknown[]) => {
  const steps = [{ id: "gate", type: "switch", routes }, { id: "a", type: "github", next: "END" }, { id: "b", type: "github", next: "END" }];
  const saved = editableToApiPayload(apiWorkflowToEditable({ id: "w", name: "W", steps })).steps as Array<Record<string, unknown>>;
  return saved.find((step) => step.id === "gate");
};

describe("a load and save", () => {
  it.each([
    ["a default end", [{ when: "ok", next: "a" }, { next: "END" }]],
    ["a conditional end, in its place", [{ when: "x", next: "a" }, { when: "stop", next: "END", wait_seconds: 5 }, { next: "b" }]],
    ["a single condition", [{ when: "ok", next: "a" }]],
  ])("keeps %s", (_name, routes) => {
    expect(roundTrip(routes)).toMatchObject({ routes });
    expect(roundTrip(routes)).not.toHaveProperty("next");
  });

  it("still writes one route without a condition as next", () => {
    expect(roundTrip([{ next: "a" }])).toMatchObject({ next: "a" });
  });
});

describe("end routes", () => {
  it("puts the default behind routes drawn later", () => {
    const ends = pickEndRoutes({ routes: [{ when: "x", next: "a" }, { next: "END" }] });
    expect(withEndRoutes([{ when: "x", next: "a" }, { when: "y", next: "b" }], ends).at(-1)).toEqual({ next: "END" });
  });

  it("switches the default without touching conditional ends", () => {
    const stop = { when: "stop", index: 0 };
    expect(setEndByDefault([stop], true)).toEqual([stop, { index: 1 }]);
    expect(setEndByDefault([stop, { index: 1 }], false)).toEqual([stop]);
    expect(setEndByDefault([{ index: 0 }], false)).toBeUndefined();
  });

  it("names routes that fail the run or are never reached", () => {
    expect(routeProblem(["ok"], undefined)).toMatch(/fails when no condition matches/);
    expect(routeProblem(["ok"], [{ index: 1 }])).toBeNull();
    expect(routeProblem([undefined, "ok"], undefined)).toMatch(/after 1 are never reached/);
    expect(routeProblem(["ok", undefined], undefined)).toBeNull();
    expect(routeProblem([], undefined)).toBeNull();
  });
});
