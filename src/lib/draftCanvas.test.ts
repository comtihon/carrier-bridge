import { describe, expect, it } from "vitest";
import { canvasNotes, changedSteps, draftPositions } from "./draftCanvas";
import type { DraftChange } from "carrier-chat/client";

const step = (step_id: string, change: DraftChange["change"]): DraftChange => ({ in: "steps", step_id, change });
const edit = (revision: number, ...changes: DraftChange[]) => ({ revision, message: `edit ${revision}`, changes });

describe("draftPositions", () => {
  it("keeps stored places and puts a new step after the one before it, not on top of another", () => {
    const at = draftPositions(["a", "new", "b"], [{ source: "a", target: "new" }, { source: "new", target: "b" }],
      { a: { x: 0, y: 0 }, b: { x: 230, y: 0 } });
    expect(at.a).toEqual({ x: 0, y: 0 });
    expect(at.b).toEqual({ x: 230, y: 0 });
    expect(at.new).toEqual({ x: 230, y: 120 });
  });

  it("lays out a workflow without any places, branches below each other", () => {
    const at = draftPositions(["a", "b", "c"], [{ source: "a", target: "b" }, { source: "a", target: "c" }]);
    expect(at.b.y).toBe(at.a.y);
    expect(at.c.x).toBe(at.b.x);
    expect(at.c.y).toBeGreaterThan(at.b.y);
  });
});

describe("what is said on the canvas", () => {
  it("counts a step added and then changed as new", () => {
    const kinds = changedSteps([edit(1, step("a", "added")), edit(2, step("a", "changed"), step("b", "removed"))]);
    expect([...kinds]).toEqual([["a", "added"], ["b", "removed"]]);
  });

  it("puts a message at the step it is about, and in the corner when there is none", () => {
    const notes = canvasNotes(
      [edit(1, step("a", "added")), edit(2, step("gone", "removed")), edit(3, step("b", "changed"))], new Set(["a", "b"]));
    expect(notes.steps.map((n) => [n.stepId, n.text])).toEqual([["b", "edit 3"], ["a", "edit 1"]]);
    expect(notes.corner).toBe("edit 2");
  });
});
