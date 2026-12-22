import { describe, expect, it } from "vitest";
import { apiWorkflowToEditable, workflowToYaml, yamlToWorkflow } from "./WorkflowEditor";

const fallback = { id: "workflow", name: "Workflow" };

describe("workflow YAML", () => {
  it("expands merge keys while preserving Core scalars and legacy tags", () => {
    const workflow = yamlToWorkflow(`
defaults: &defaults
  name: On
  use_storage: true
<<: *defaults
description: 2026-12-09
steps:
  - id: read
    type: data_source
    source: example
    operation: read
    params:
      filters: !!set { active, pending }
      bytes: !!binary SGk=
      ? [left, right]
      : combined
`, fallback);

    expect(workflow).toMatchObject({
      name: "On",
      use_storage: true,
      description: String(new Date("2026-12-09")),
    });
    expect(workflow.nodes[0]).toMatchObject({
      params: {
        filters: { active: null, pending: null },
        bytes: new Uint8Array([72, 105]),
        "left,right": "combined",
      },
    });
  });

  it.each(["", "  \n# comment only\n"])("reports a missing mapping for an empty stream", (text) => {
    expect(() => yamlToWorkflow(text, fallback)).toThrow("Invalid YAML: expected a mapping");
  });

  it("rejects multiple workflow documents", () => {
    expect(() => yamlToWorkflow("steps: []\n---\nsteps: []", fallback))
      .toThrow("expected a single document");
  });

  it("round-trips string values that resemble implicit scalars", () => {
    const workflow = { ...fallback, name: "On", description: "2026-12-09", nodes: [], edges: [] };
    expect(yamlToWorkflow(workflowToYaml(workflow), fallback)).toMatchObject(workflow);
  });

  it("converts API workflows with optional fields omitted", () => {
    expect(apiWorkflowToEditable({ ...fallback, steps: [] })).toMatchObject({
      ...fallback,
      nodes: [],
      edges: [],
    });
  });
});
