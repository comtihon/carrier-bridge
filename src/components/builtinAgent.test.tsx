import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, listAgentSummaries: vi.fn() };
});

import * as api from "@/lib/api";
import type { AgentSummary } from "@/lib/api";
import { AgentsPanel } from "./panels/AgentsPanel";
import { builtinLast, isBuiltinAgent } from "@/lib/agentUsage";

const mine: AgentSummary = {
  id: "coder", name: "Coder", description: "writes code", default_runtime: "local",
  visibility: "public", can_edit: true, has_prompt: true,
};
const builtin: AgentSummary = {
  id: "carrier-default", name: "Default agent", description: "general purpose", default_runtime: "local",
  visibility: "public", can_edit: false, can_share: false, builtin: true, has_prompt: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listAgentSummaries).mockResolvedValue([builtin, mine]);
});

describe("the built-in default agent", () => {
  it("is listed last, tagged built-in, drawn apart and not deletable", async () => {
    render(<AgentsPanel onClose={() => {}} onOpen={() => {}} onNew={() => {}} />);
    const card = await screen.findByTestId("agent-carrier-default");
    const ids = screen.getAllByTestId(/^agent-/).map((el) => el.getAttribute("data-testid"));
    expect(ids).toEqual(["agent-coder", "agent-carrier-default"]);
    expect(within(card).getByText("built-in")).toBeInTheDocument();
    expect(card.className).toMatch(/amber/);
    expect(within(card).queryByTitle("Delete")).toBeNull();
    expect(within(screen.getByTestId("agent-coder")).getByTitle("Delete")).toBeInTheDocument();
  });

  it("is called read-only, unlike a built-in agent with settings of its own", async () => {
    const validator: AgentSummary = {
      ...builtin, id: "carrier-validator", name: "Validator", can_edit: true, managed_by: "integration:git",
    };
    vi.mocked(api.listAgentSummaries).mockResolvedValue([builtin, validator]);
    render(<AgentsPanel onClose={() => {}} onOpen={() => {}} onNew={() => {}} />);
    expect((await screen.findByTestId("agent-carrier-default")).title).toMatch(/Read-only/);
    const title = screen.getByTestId("agent-carrier-validator").title;
    expect(title).toMatch(/additional instructions are yours to set/);
    expect(title).not.toMatch(/Read-only/);
  });

  it("is recognised by its flag or, from older summaries, by its id", () => {
    expect(isBuiltinAgent({ id: "x", builtin: true })).toBe(true);
    expect(isBuiltinAgent({ id: "carrier-default" })).toBe(true);
    expect(isBuiltinAgent({ id: "coder" })).toBe(false);
    expect(builtinLast([{ id: "carrier-default" }, { id: "a" }, { id: "b" }]).map((a) => a.id)).toEqual(["a", "b", "carrier-default"]);
  });
});
