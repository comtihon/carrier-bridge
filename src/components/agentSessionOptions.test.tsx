import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { AgentSessionFields } from "./AgentSessionFields";
import { apiStepToConfig, configToApiStep } from "./WorkflowEditor";

describe("agent step ACP session options", () => {
  const stored = {
    id: "model", type: "claude-agent", agent_id: "airteam-box-codex",
    model: "gpt-6-sol", reasoning_effort: "medium", acp_config_options: { "fast-mode": "off" },
    ignore_errors: true, input_mapping: { model_task: "task" }, output_key: "model_output",
  };

  it("round-trips model, reasoning effort and session options on a claude-agent step", () => {
    const step = configToApiStep(apiStepToConfig(stored));
    expect(step).toMatchObject({
      type: "claude-agent", agent_id: "airteam-box-codex", model: "gpt-6-sol", reasoning_effort: "medium",
      acp_config_options: { "fast-mode": "off" }, ignore_errors: true, input_mapping: { model_task: "task" },
      output_key: "model_output",
    });
  });

  it("keeps templates so the run can choose the model", () => {
    const step = configToApiStep(apiStepToConfig({ ...stored, model: "{mode[model]}" }));
    expect(step.model).toBe("{mode[model]}");
  });

  it("omits empty options so the agent's default applies", () => {
    const step = configToApiStep(apiStepToConfig({
      id: "a", type: "langgraph-agent", agent_id: "coder", model: "  ", reasoning_effort: "", acp_config_options: {},
    }));
    expect(step).not.toHaveProperty("model");
    expect(step).not.toHaveProperty("reasoning_effort");
    expect(step).not.toHaveProperty("acp_config_options");
  });

  it("shows the step's values and reports edits; clearing falls back to the default", () => {
    const onChange = vi.fn();
    render(<AgentSessionFields stepId="model" model="gpt-6-sol" reasoningEffort="medium" onChange={onChange} />);
    expect(screen.getByLabelText("Agent model")).toHaveValue("gpt-6-sol");
    expect(screen.getByLabelText("Agent reasoning effort")).toHaveValue("medium");
    fireEvent.change(screen.getByLabelText("Agent reasoning effort"), { target: { value: "high" } });
    expect(onChange).toHaveBeenLastCalledWith({ reasoning_effort: "high" });
    fireEvent.change(screen.getByLabelText("Agent model"), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ model: undefined });
  });

  it("is read-only in a read-only editor", () => {
    render(<AgentSessionFields stepId="m" readonly onChange={vi.fn()} />);
    expect(screen.getByLabelText("Agent model")).toBeDisabled();
    expect(screen.getByLabelText("Agent reasoning effort")).toBeDisabled();
  });
});
