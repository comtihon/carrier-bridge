import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getCurrentUser: vi.fn(async () => ({ sub: "u-1", name: "Ann", roles: [], team: { id: "t", name: "Eng", role: "member" } })),
    getRunner: vi.fn(),
    listAgentSummaries: vi.fn(),
    fetchWorkflows: vi.fn(async () => []),
    listRuntimePools: vi.fn(async () => []),
    listTeams: vi.fn(async () => []),
    updateRunner: vi.fn(async () => ({})),
    addRunnerAgent: vi.fn(async () => ({})),
    deleteAgent: vi.fn(async () => undefined),
    deleteRunner: vi.fn(async () => undefined),
    retryRunnerUpdate: vi.fn(async () => ({ runner_id: "r1", outcome: "accepted" })),
  };
});

import * as api from "@/lib/api";
import type { AgentSummary, Runner, RuntimePool } from "@/lib/api";
import type { WorkflowDefinition } from "@/lib/types";
import { RuntimeConfig } from "./RuntimeConfig";
import { UnsavedChangesProvider, useUnsavedGuard } from "./shell/unsavedChanges";
import { resetCurrentUserCache } from "./Visibility";

const runner: Runner = {
  id: "r1", name: "ann-mbp", hostname: "ann.local", os: "darwin", arch: "arm64", tz: "UTC", version: "0.5.0",
  agents: ["claude", "codex"], default_agent: "claude", labels: {}, online: true, last_seen: null, connected_at: null,
  created_at: null, approved_by_name: null, limits: {}, visibility: "private", owner_id: "u-1", owner_name: "Ann",
  team_id: null, team_name: null, can_edit: true,
  agent_definitions: [
    { id: "ann-claude", name: "claude on ann-mbp", acp_agent: "claude" },
    { id: "reviewer", name: "Reviewer", acp_agent: null },
  ],
  agent_concurrency: { claude: 3 },
};

const summary = (over: Partial<AgentSummary>): AgentSummary => ({
  id: "ann-claude", name: "claude on ann-mbp", description: null, default_runtime: "runner", runner_id: "r1", has_prompt: false, ...over,
});

const workflow = (over: Record<string, unknown>) => ({ id: "w", name: "Nightly", description: "", steps: [], ...over }) as unknown as WorkflowDefinition;

/** As the Dashboard does it: whatever closes the page goes through the guard. */
function Guarded(props: React.ComponentProps<typeof RuntimeConfig>) {
  const guard = useUnsavedGuard();
  return <RuntimeConfig {...props} onClose={() => guard(props.onClose)} />;
}

function renderConfig() {
  const props = { onClose: vi.fn(), onChanged: vi.fn(), onOpenAgent: vi.fn() };
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><UnsavedChangesProvider><Guarded runnerId="r1" {...props} /></UnsavedChangesProvider></SWRConfig>);
  return props;
}

const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

beforeEach(() => {
  vi.clearAllMocks();
  resetCurrentUserCache();
  vi.mocked(api.getRunner).mockResolvedValue(runner);
  vi.mocked(api.listAgentSummaries).mockResolvedValue([summary({}), summary({ id: "reviewer", name: "Reviewer", has_prompt: true })]);
  vi.mocked(api.fetchWorkflows).mockResolvedValue([]);
  vi.mocked(api.listRuntimePools).mockResolvedValue([]);
});

describe("RuntimeConfig", () => {
  it("says when the machine itself refuses updates", async () => {
    vi.mocked(api.getRunner).mockResolvedValue({
      ...runner,
      proxy: {
        version: "0.5.0", commit: "", auto_update: true, target: null, up_to_date: null, update_status: null,
        updates: { mode: "off", source: "github:comtihon/acp-web-proxy", supervised: true },
      },
    });
    renderConfig();
    expect(await screen.findByText(/Updates are turned off on this machine/)).toBeInTheDocument();
    expect(screen.queryByText(/moves this machine to each new release/)).toBeNull();
  });

  it("saves only what was changed", async () => {
    const { onChanged } = renderConfig();
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "laptop" } });
    fireEvent.click(await screen.findByRole("radio", { name: "Team" }));
    fireEvent.change(screen.getByLabelText("Runs of Claude at once"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Runs of Codex at once"), { target: { value: "2" } });
    fireEvent.click(screen.getByLabelText("Update acp-web-proxy automatically"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Codex" }));
    save();
    await waitFor(() => expect(api.addRunnerAgent).toHaveBeenCalledWith("r1", { acp_agent: "codex" }));
    expect(api.updateRunner).toHaveBeenCalledWith("r1", {
      name: "laptop", visibility: "team", agent_concurrency: { claude: null, codex: 2 }, proxy_auto_update: false,
    });
    expect(api.deleteAgent).not.toHaveBeenCalled();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("refuses a limit below one", async () => {
    renderConfig();
    fireEvent.change(await screen.findByLabelText("Runs of Claude at once"), { target: { value: "0" } });
    expect(screen.getByText(/A whole number of 1 or more/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("says when an agent's own limit is lower than the machine's", async () => {
    vi.mocked(api.listAgentSummaries).mockResolvedValue([summary({ max_concurrency: 2 }), summary({ id: "reviewer", name: "Reviewer", has_prompt: true, max_concurrency: 5 })]);
    renderConfig();
    const row = await screen.findByTestId("runtime-agent-claude");
    expect(row).toHaveTextContent("claude on ann-mbp has a lower limit of its own: 2.");
    expect(row).not.toHaveTextContent("Reviewer has a lower limit");
    fireEvent.change(screen.getByLabelText("Runs of Claude at once"), { target: { value: "" } });
    expect(row).toHaveTextContent("Reviewer has a lower limit of its own: 5.");
  });

  it("warns before unticking an agent that workflows or pools use, and never removes a role", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([
      workflow({ steps: [{ id: "s", type: "dynamic", agent_pool: [{ agent_id: "ann-claude" }] }] }),
      workflow({ id: "x", name: "Other", steps: [{ id: "s", type: "agent", agent_id: "reviewer" }] }),
    ]);
    vi.mocked(api.listRuntimePools).mockResolvedValue([{ id: "eng", name: "Engineering", members: [{ agent_id: "ann-claude" }] } as unknown as RuntimePool]);
    renderConfig();
    const box = await screen.findByRole("checkbox", { name: "Claude" });
    fireEvent.click(box);
    const dialog = await screen.findByRole("dialog", { name: "Remove Claude from carrier?" });
    expect(dialog).toHaveTextContent("Nightly");
    expect(dialog).toHaveTextContent("Engineering");
    expect(dialog).not.toHaveTextContent("Other");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(box).toBeChecked();

    fireEvent.click(box);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Untick" }));
    expect(api.deleteAgent).not.toHaveBeenCalled();
    save();
    await waitFor(() => expect(vi.mocked(api.deleteAgent).mock.calls).toEqual([["ann-claude"]]));
  });

  it("unticks an unused agent without asking, and asks when it cannot tell", async () => {
    renderConfig();
    const box = await screen.findByRole("checkbox", { name: "Claude" });
    fireEvent.click(box);
    await waitFor(() => expect(box).not.toBeChecked());
    fireEvent.click(box);
    vi.mocked(api.fetchWorkflows).mockRejectedValue(new Error("down"));
    fireEvent.click(box);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Could not check which workflows use it.");
  });

  it("keeps the changes that failed and shows the backend's reason", async () => {
    vi.mocked(api.updateRunner).mockRejectedValueOnce(new Error("You may not rename this runner"));
    renderConfig();
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "laptop" } });
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("You may not rename this runner");
    expect(screen.getByLabelText("Name")).toHaveValue("laptop");
  });

  it("disconnects only after a confirmation that names what uses the machine", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([
      workflow({ steps: [{ id: "s", type: "agent", agent_id: "coder", runtime: { kind: "runner", runner_id: "r1" } }] }),
    ]);
    const { onClose } = renderConfig();
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    const dialog = await screen.findByRole("dialog", { name: "Disconnect ann-mbp?" });
    expect(await within(dialog).findByText("Nightly")).toBeInTheDocument();
    expect(api.deleteRunner).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.deleteRunner).toHaveBeenCalledWith("r1");
  });

  it("asks before closing with unsaved changes", async () => {
    const { onClose } = renderConfig();
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "laptop" } });
    fireEvent.click(screen.getByRole("button", { name: "Close runtime" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("does not ask about unsaved changes of a machine that was just disconnected", async () => {
    const { onClose } = renderConfig();
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "laptop" } });
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Disconnect ann-mbp?" })).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.queryByRole("dialog", { name: "Discard unsaved changes?" })).toBeNull();
  });

  it("is read-only without edit rights", async () => {
    vi.mocked(api.getRunner).mockResolvedValue({ ...runner, owner_id: "u-2", owner_name: "Bob", can_edit: false });
    renderConfig();
    expect(await screen.findByText(/Read-only: this machine belongs to Bob/)).toBeInTheDocument();
    for (const field of [...screen.getAllByRole("checkbox"), ...screen.getAllByRole("spinbutton"), screen.getByLabelText("Name")]) {
      expect(field).toBeDisabled();
    }
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Disconnect" })).toBeNull();
  });

  it("leaves a repository's machine only its updates, and retries a failed one", async () => {
    vi.mocked(api.getRunner).mockResolvedValue({
      ...runner, source: { repo_id: "m", repo_name: "Market", path: "runners/a.yaml", commit: "abc", mode: "read_write" },
      proxy: {
        version: "0.5.0", commit: "a", target: { ref: "v0.6.0", sha: "b", source: "default" }, up_to_date: false, updates: null,
        update_status: { state: "failed", ref: "v0.6.0", sha: "b", error: "rolled back", updated_at: null },
      },
    });
    renderConfig();
    expect(await screen.findByLabelText("Name")).toBeDisabled();
    expect(screen.getByLabelText("Update acp-web-proxy automatically")).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Disconnect" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(api.retryRunnerUpdate).toHaveBeenCalledWith("r1"));
  });
});
