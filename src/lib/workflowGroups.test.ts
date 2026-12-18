import { describe, it, expect } from "vitest";
import { groupWorkflowsByIntegration } from "./workflowGroups";

const wf = (id: string, fields: { integration?: string | null; managed_by?: string | null } = {}) => ({ id, ...fields });

describe("groupWorkflowsByIntegration", () => {
  it("keeps ordinary workflows apart and in order", () => {
    const { own, groups } = groupWorkflowsByIntegration([wf("a"), wf("b")]);
    expect(own.map((w) => w.id)).toEqual(["a", "b"]);
    expect(groups).toEqual([]);
  });

  it("puts an integration's defaults and copies into one group", () => {
    const { own, groups } = groupWorkflowsByIntegration([
      wf("g1", { integration: "gbrain", managed_by: "integration:gbrain" }),
      wf("mine"),
      wf("g-copy", { integration: "gbrain" }),
      wf("g2", { managed_by: "integration:gbrain" }),
    ]);
    expect(own.map((w) => w.id)).toEqual(["mine"]);
    expect(groups).toHaveLength(1);
    expect(groups[0].integration).toBe("gbrain");
    expect(groups[0].workflows.map((w) => w.id)).toEqual(["g1", "g-copy", "g2"]);
  });

  it("sorts groups by display name", () => {
    const { groups } = groupWorkflowsByIntegration([
      wf("s", { integration: "sentry" }),
      wf("g", { integration: "gbrain" }),
      wf("h", { integration: "github" }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(["gbrain", "GitHub", "Sentry"]);
  });
});
