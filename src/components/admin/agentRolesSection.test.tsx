import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api")>("@/lib/api")), listAgentRoles: vi.fn(),
}));
vi.mock("@/lib/agentRolesApi", () => ({ getAgentRolesSection: vi.fn(), saveAgentRoles: vi.fn() }));

import { ApiError, listAgentRoles } from "@/lib/api";
import { getAgentRolesSection, saveAgentRoles } from "@/lib/agentRolesApi";
import { AgentRolesSection } from "./AgentRolesSection";

const show = () => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><AgentRolesSection /></SWRConfig>);
const section = (roles: string[], version = 3) => ({ value: { roles }, version });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAgentRolesSection).mockResolvedValue(section(["coder", "reviewer"]));
  vi.mocked(saveAgentRoles).mockImplementation(async (roles) => section(roles, 4));
  vi.mocked(listAgentRoles).mockResolvedValue([
    { name: "coder", listed: true, agents: 2 }, { name: "reviewer", listed: true, agents: 1 }, { name: "legacy", listed: false, agents: 1 },
  ]);
});

describe("agent roles", () => {
  it("shows how many agents have each role, also one that left the list", async () => {
    show();
    expect((await screen.findByRole("list", { name: "Roles" })).textContent).toBe("coder 2 agentsreviewer 1 agent");
    expect(screen.getByRole("list", { name: "Roles still in use" })).toHaveTextContent("legacy 1 agent");
  });

  it("adds in lower case, removes, and sends the version it read", async () => {
    show();
    fireEvent.change(await screen.findByLabelText("New role"), { target: { value: " Tester " } });
    fireEvent.click(screen.getByRole("button", { name: "Add role" }));
    await waitFor(() => expect(saveAgentRoles).toHaveBeenCalledWith(["coder", "reviewer", "tester"], 3));
    await waitFor(() => expect(screen.getByRole("button", { name: "Remove role coder" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Remove role coder" }));
    await waitFor(() => expect(saveAgentRoles).toHaveBeenLastCalledWith(["reviewer"], 3));
  });

  it("shows the current list when somebody else changed it", async () => {
    vi.mocked(saveAgentRoles).mockRejectedValue(new ApiError(409, "outdated"));
    show();
    await screen.findByText("coder");
    vi.mocked(getAgentRolesSection).mockResolvedValue(section(["planner"], 5));
    fireEvent.click(screen.getByRole("button", { name: "Remove role coder" }));
    expect(await screen.findByText("planner")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Somebody changed the list");
  });

  it("is not there on a carrier without the list", async () => {
    vi.mocked(getAgentRolesSection).mockRejectedValue(new ApiError(404, "not found"));
    show();
    await waitFor(() => expect(getAgentRolesSection).toHaveBeenCalled());
    expect(screen.queryByText("Agent roles")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
