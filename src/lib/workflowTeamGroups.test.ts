import { describe, expect, it } from "vitest";
import { groupWorkflowsByTeam } from "./workflowTeamGroups";
import { isAutoWorkflow } from "./workflowKind";
import type { Ownership } from "./types";

const wf = (id: string, o: Ownership = {}) => ({ id, ...o });
const LIST = [
  wf("mine", { visibility: "private", team_id: "t-a", team_name: "Alpha" }),
  wf("open", { visibility: "public" }),
  wf("z1", { visibility: "team", team_id: "t-z", team_name: "Zulu" }),
  wf("a1", { visibility: "team", team_id: "t-a", team_name: "Alpha" }),
  wf("old"),
  wf("z2", { visibility: "public", team_id: "t-z", team_name: "Zulu" }),
];
const shape = (groups: ReturnType<typeof groupWorkflowsByTeam>) => groups.map((g) => [g.label, g.workflows.map((w) => w.id)]);

describe("groupWorkflowsByTeam", () => {
  it("orders teams A to Z, then public without a team, then private", () => {
    expect(shape(groupWorkflowsByTeam(LIST))).toEqual([
      ["Alpha", ["a1"]], ["Zulu", ["z1", "z2"]], ["Public", ["open", "old"]], ["Private", ["mine"]],
    ]);
  });

  it("puts starred workflows on top and nowhere else", () => {
    expect(shape(groupWorkflowsByTeam(LIST, new Set(["a1", "mine"])))).toEqual([
      ["Starred", ["mine", "a1"]], ["Zulu", ["z1", "z2"]], ["Public", ["open", "old"]],
    ]);
  });
});

describe("isAutoWorkflow", () => {
  it("is a workflow whose only working step is `dynamic`", () => {
    expect(isAutoWorkflow({ steps: [{ type: "cron" }, { type: "dynamic" }] })).toBe(true);
    expect(isAutoWorkflow({ steps: [{ type: "llm" }, { type: "dynamic" }] })).toBe(false);
    expect(isAutoWorkflow({ steps: [] })).toBe(false);
    expect(isAutoWorkflow({})).toBe(false);
  });
});
