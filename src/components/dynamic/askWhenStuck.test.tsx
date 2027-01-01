/** The settings that let a dynamic step ask a person instead of ending. */
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, listAgents: vi.fn(async () => []) };
});

import type { DynamicStepConfig } from "@/lib/types";
import { DynamicConfigForm } from "./DynamicConfigForm";

function renderForm(config: Partial<DynamicStepConfig>) {
  let latest: DynamicStepConfig = { agent_pool: [], ...config };
  function Host() {
    const [cfg, setCfg] = useState(latest);
    latest = cfg;
    return <DynamicConfigForm value={cfg} onChange={setCfg} />;
  }
  render(<Host />);
  return () => latest;
}

describe("asking when stuck", () => {
  it("is off until somebody switches it on", async () => {
    const last = renderForm({});
    const box = screen.getByLabelText(/Ask in Approvals when the agents are stuck/);
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(last().ask_when_stuck).toBe(true);
    await screen.findByText(/No agents defined yet/);
  });

  it("can be on for tokens alone, next to a budget", async () => {
    const last = renderForm({ limits: { token_budget: 1000 } });
    fireEvent.click(screen.getByLabelText(/Ask a person for more tokens/));
    expect(last().limits).toEqual({ token_budget: 1000, ask_for_tokens: true });
    await screen.findByText(/No agents defined yet/);
  });

  it("includes tokens, and has nothing to ask for without a budget", async () => {
    renderForm({ ask_when_stuck: true, limits: { token_budget: 1000 } });
    expect(screen.getByLabelText(/Ask a person for more tokens/)).toBeChecked();
    expect(screen.getByLabelText(/Ask a person for more tokens/)).toBeDisabled();
    await screen.findByText(/No agents defined yet/);
  });
});
