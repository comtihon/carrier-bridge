import { describe, expect, it } from "vitest";
import { apiWorkflowToEditable, editableToApiPayload, workflowToYaml, yamlToWorkflow } from "./WorkflowEditor";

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

  it("preserves v4 integer and string types from YAML import to the save payload", () => {
    const workflow = yamlToWorkflow(`
steps:
  - id: read
    type: data_source
    source: example
    operation: read
    params:
      binary: 0b1010
      signed_binary: -0b1010
      octal: +0o12
      hex: -0xA
      quoted_binary: "0b1010"
      quoted_octal: '+0o12'
      quoted_hex: "-0xA"
      leading_zero: 012
      invalid_binary: 0b102
      underscored_binary: 0b10_10
`, fallback);
    const expected = {
      binary: 10,
      signed_binary: -10,
      octal: 10,
      hex: -10,
      quoted_binary: "0b1010",
      quoted_octal: "+0o12",
      quoted_hex: "-0xA",
      leading_zero: 12,
      invalid_binary: "0b102",
      underscored_binary: "0b10_10",
    };

    const payload = editableToApiPayload(workflow);
    expect(payload.steps[0].params).toEqual(expected);

    const reimported = yamlToWorkflow(workflowToYaml(workflow), fallback);
    expect(editableToApiPayload(reimported).steps[0].params).toEqual(expected);

    const fromApi = apiWorkflowToEditable(payload);
    expect(editableToApiPayload(fromApi).steps[0].params).toEqual(expected);
  });

  it("preserves v4 leading-dot float types from YAML import to the save payload", () => {
    const workflow = yamlToWorkflow(`
steps:
  - id: read
    type: data_source
    source: example
    operation: read
    params:
      positive: +.5
      negative: -.5
      unsigned: .5
      signed_exponent: -.5e2
      quoted_unsigned: ".5"
`, fallback);
    const expected = {
      positive: "+.5",
      negative: "-.5",
      unsigned: 0.5,
      signed_exponent: "-.5e2",
      quoted_unsigned: ".5",
    };

    const payload = editableToApiPayload(workflow);
    expect(payload.steps[0].params).toEqual(expected);

    const reimported = yamlToWorkflow(workflowToYaml(workflow), fallback);
    expect(editableToApiPayload(reimported).steps[0].params).toEqual(expected);
    expect(editableToApiPayload(apiWorkflowToEditable(payload)).steps[0].params).toEqual(expected);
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
