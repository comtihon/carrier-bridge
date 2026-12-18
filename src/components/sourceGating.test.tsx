import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    updateAgent: vi.fn(async (id: string, p: Record<string, unknown>) => ({ id, ...p })),
    listAgentSummaries: vi.fn(),
    listLlmProviders: vi.fn(async () => []),
    getCurrentUser: vi.fn(async () => ({ sub: "u-me", name: "Me", is_admin: false, auth_enabled: true })),
  };
});
vi.mock("@/hooks/useLlmProviders", () => ({ useLlmProviders: () => ({ providers: [], defaultProvider: null }) }));

import * as api from "@/lib/api";
import { ApiError, type AgentDefinition, type AgentSummary, type ItemSource } from "@/lib/api";
import type { WorkflowDefinition } from "@/lib/types";
import { AgentModal } from "./WorkflowEditor";
import { AgentsPanel } from "./panels/AgentsPanel";
import { WorkflowDefinitionCard } from "./Dashboard";
import { WorkflowIntegrationBar } from "./IntegrationWorkflows";
import { canEdit, resetCurrentUserCache } from "./Visibility";

const RO: ItemSource = { repo_id: "market", repo_name: "Market", path: "agents/coder.yaml", commit: "abcdef0123456", mode: "read_only" };
const RW: ItemSource = { ...RO, mode: "read_write" };

const agent: AgentDefinition = {
  id: "coder", name: "Coder", description: "writes code", default_runtime: "local", agent_input: {},
  image: null, helm_chart: null, helm_values: {}, visibility: "public", can_edit: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  resetCurrentUserCache();
});

describe("items from a read-only repository", () => {
  it("are not editable even when the backend lets the caller edit", () => {
    expect(canEdit({ can_edit: true, source: RO })).toBe(false);
    expect(canEdit({ can_edit: true, source: RW })).toBe(true);
    expect(canEdit({ can_edit: true })).toBe(true);
  });

  it("open as a read-only agent with the duplicate hint", async () => {
    render(<AgentModal agent={{ ...agent, source: RO }} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId("source-notice"))
      .toHaveTextContent("Managed by repository Market (read-only). Duplicate it to customise.");
    expect(screen.getByTestId("source-notice")).toHaveTextContent("agents/coder.yaml@abcdef0");
    expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
    expect(screen.getByLabelText(/Max concurrent runs/)).toBeDisabled();
    // Not the "belongs to someone else" note: the repository is why.
    expect(screen.queryByText(/belongs to/)).toBeNull();
  });

  it("are listed with the repository badge and without delete", async () => {
    const summary: AgentSummary = { id: "coder", name: "Coder", description: null, default_runtime: "local", visibility: "public", can_edit: true, source: RO };
    vi.mocked(api.listAgentSummaries).mockResolvedValue([summary]);
    render(<AgentsPanel onClose={() => {}} onOpen={() => {}} onNew={() => {}} />);
    const card = await screen.findByTestId("agent-coder");
    const badge = within(card).getByTestId("source-badge");
    expect(badge).toHaveTextContent("Market");
    expect(badge).toHaveAttribute("title", "agents/coder.yaml@abcdef0 · read-only");
    expect(within(card).queryByTitle("Delete")).toBeNull();
  });

  it("lock a workflow card but keep Duplicate", () => {
    const wf: WorkflowDefinition = { id: "triage", name: "Triage", description: "", steps: [], can_edit: true, source: { ...RO, path: "workflows/triage.yaml" } };
    const onDuplicate = vi.fn();
    render(
      <WorkflowDefinitionCard workflow={wf} selected={false} loading={false} hidden={false} disabled={false}
        onEdit={() => {}} onDelete={() => {}} onToggleHidden={() => {}} onToggleEnabled={() => {}} onDuplicate={onDuplicate} />,
    );
    expect(screen.getByTestId("source-badge")).toHaveTextContent("Market");
    expect(screen.queryByTitle("Edit")).toBeNull();
    expect(screen.queryByTitle("Delete")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Duplicate Triage" }));
    expect(onDuplicate).toHaveBeenCalled();
  });

  it("say so above the workflow editor", () => {
    render(<WorkflowIntegrationBar workflow={{ id: "triage", name: "Triage" }} source={RO} onDuplicate={() => {}} />);
    expect(screen.getByTestId("source-notice")).toHaveTextContent("Duplicate it to customise.");
    expect(screen.getByRole("button", { name: /Duplicate/ })).toBeInTheDocument();
  });
});

describe("items from a read-write repository", () => {
  it("stay editable and say that saving commits", async () => {
    const onSave = vi.fn();
    render(<AgentModal agent={{ ...agent, source: RW }} onSave={onSave} onClose={vi.fn()} />);
    expect(screen.getByTestId("source-notice")).toHaveTextContent("Saving commits to repository Market.");
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    // The repository decides visibility: none is sent.
    expect(vi.mocked(api.updateAgent).mock.calls[0][1]).not.toHaveProperty("visibility");
  });

  it("explain a 409 from git", async () => {
    vi.mocked(api.updateAgent).mockRejectedValueOnce(new ApiError(409, "file changed"));
    render(<AgentModal agent={{ ...agent, source: RW }} onSave={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("The file changed in git since the last sync — sync the repository and edit again."))
      .toBeInTheDocument();
  });

  it("show the git host's refusal on a 502", async () => {
    vi.mocked(api.updateAgent).mockRejectedValueOnce(new ApiError(502, "remote: protected branch"));
    render(<AgentModal agent={{ ...agent, source: RW }} onSave={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("Repository Market refused the change: remote: protected branch")).toBeInTheDocument();
  });
});
