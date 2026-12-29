import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    updateAgent: vi.fn(async (id: string, p: Record<string, unknown>) => ({ id, ...p })),
    createAgent: vi.fn(async (p: Record<string, unknown>) => p),
    listAgentSummaries: vi.fn(async () => []),
    listAgentRoles: vi.fn(),
    listLlmProviders: vi.fn(async () => []),
    getCurrentUser: vi.fn(async () => ({ sub: "u-me", name: "Me", is_admin: false, auth_enabled: true })),
  };
});
vi.mock("@/hooks/useLlmProviders", () => ({ useLlmProviders: () => ({ providers: [], defaultProvider: null }) }));

import * as api from "@/lib/api";
import { AgentModal } from "./WorkflowEditor";
import { resetCurrentUserCache } from "./Visibility";
import type { AgentDefinition } from "@/lib/api";

const agent: AgentDefinition = {
  id: "pi", name: "Pi", description: "coder", default_runtime: "k8s", agent_input: {},
  image: null, helm_chart: "oci://x", helm_values: {},
};

beforeEach(() => {
  vi.clearAllMocks();
  resetCurrentUserCache();
  // An older carrier has no list of roles.
  vi.mocked(api.listAgentRoles).mockRejectedValue(new api.ApiError(404, "Agent 'roles' not found"));
});

describe("agent max concurrency", () => {
  it("saves a limit", async () => {
    const onSave = vi.fn();
    render(<AgentModal agent={agent} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Max concurrent runs/), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(api.updateAgent).toHaveBeenCalledWith("pi", expect.objectContaining({ max_concurrency: 2 }));
  });

  it("shows the stored limit and clears it with null when emptied", async () => {
    render(<AgentModal agent={{ ...agent, max_concurrency: 3 }} onSave={vi.fn()} onClose={vi.fn()} />);
    const field = screen.getByLabelText(/Max concurrent runs/);
    expect(field).toHaveValue(3);

    fireEvent.change(field, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(api.updateAgent).toHaveBeenCalled());
    expect(api.updateAgent).toHaveBeenCalledWith("pi", expect.objectContaining({ max_concurrency: null }));
  });

  it("refuses a limit below one", async () => {
    render(<AgentModal agent={agent} onSave={vi.fn()} onClose={vi.fn()} />);
    const field = screen.getByLabelText(/Max concurrent runs/);
    fireEvent.change(field, { target: { value: "0" } });
    // Past the browser's own min=1 check, the form still refuses it.
    fireEvent.submit(field.closest("form")!);

    expect(await screen.findByText(/at least 1/)).toBeInTheDocument();
    expect(api.updateAgent).not.toHaveBeenCalled();
  });

  it("creates an agent with a limit", async () => {
    render(<AgentModal agent={null} onSave={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText("my-agent"), { target: { value: "new-one" } });
    fireEvent.change(screen.getByLabelText(/Max concurrent runs/), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Agent" }));

    await waitFor(() => expect(api.createAgent).toHaveBeenCalledWith(
      expect.objectContaining({ id: "new-one", max_concurrency: 1 }),
    ));
  });

  it("picks roles from the list, which has the ones other agents use", async () => {
    vi.mocked(api.listAgentSummaries).mockResolvedValue([{ id: "x", name: "X", roles: ["tester", "coder"] }] as api.AgentSummary[]);
    const onSave = vi.fn();
    // A cache of its own: the tests above already loaded the roles.
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <AgentModal agent={{ ...agent, roles: ["coder", "legacy"] }} onSave={onSave} onClose={vi.fn()} />
      </SWRConfig>,
    );
    fireEvent.click(await screen.findByRole("checkbox", { name: "tester" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "coder" }));
    // One the list does not have is kept until somebody clears it.
    expect(screen.getByRole("checkbox", { name: "legacy" })).toBeChecked();
    expect(screen.getByRole("group", { name: /^Roles/ }).querySelector("input[type=text]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(api.updateAgent).toHaveBeenCalledWith("pi", expect.objectContaining({ roles: ["legacy", "tester"] }));
  });

  it("offers only what the list of roles has, when the carrier has one", async () => {
    vi.mocked(api.listAgentRoles).mockResolvedValue([
      { name: "writer", listed: true, agents: 0 }, { name: "gone", listed: false, agents: 1 },
    ]);
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <AgentModal agent={agent} onSave={vi.fn()} onClose={vi.fn()} />
      </SWRConfig>,
    );
    expect(await screen.findByRole("checkbox", { name: "writer" })).not.toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "gone" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "coder" })).toBeNull();
    expect(api.listAgentSummaries).not.toHaveBeenCalled();
  });
});
