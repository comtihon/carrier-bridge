import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getCurrentUser: vi.fn(async () => null),
    listRunners: vi.fn(async () => []),
    updateRunner: vi.fn(async () => ({})),
    deleteRunner: vi.fn(async () => undefined),
    addRunnerAgent: vi.fn(async () => ({})),
    retryRunnerUpdate: vi.fn(async () => ({ runner_id: "r1", outcome: "accepted" })),
  };
});

import { RunnersPanel } from "./RunnersPanel";
import { addRunnerAgent, deleteRunner, listRunners, retryRunnerUpdate, updateRunner, type Runner } from "@/lib/api";
import { resetCurrentUserCache } from "../Visibility";

const base: Runner = {
  id: "r1",
  name: "valerii-mbp",
  hostname: "valerii-mbp.local",
  os: "darwin",
  arch: "arm64",
  tz: "Europe/Berlin",
  version: "0.4.0",
  agents: ["claude", "codex"],
  default_agent: "claude",
  labels: {},
  online: true,
  last_seen: null,
  connected_at: null,
  created_at: null,
  approved_by_name: "Valerii",
  visibility: "private",
  owner_id: "u-1",
  owner_name: "Valerii",
  team_id: null,
  team_name: null,
  can_edit: true,
  limits: {},
  agent_definitions: [{ id: "claude-mbp", name: "Claude on mbp", acp_agent: "claude" }],
};

function renderPanel(props: Partial<React.ComponentProps<typeof RunnersPanel>> = {}) {
  const onConnect = vi.fn();
  const onOpenAgent = vi.fn();
  render(<RunnersPanel onClose={vi.fn()} onConnect={onConnect} onOpenAgent={onOpenAgent} {...props} />);
  return { onConnect, onOpenAgent };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetCurrentUserCache();
  vi.mocked(listRunners).mockResolvedValue([base]);
});

describe("RunnersPanel", () => {
  it("shows online and offline machines with what they run", async () => {
    vi.mocked(listRunners).mockResolvedValue([
      base,
      { ...base, id: "r2", name: "build-box", online: false, os: "linux", arch: "x64",
        last_seen: new Date(Date.now() - 5 * 60_000).toISOString(), agent_definitions: [] },
    ]);
    renderPanel();

    const online = await screen.findByTestId("runner-r1");
    expect(within(online).getByTestId("runner-status")).toHaveAttribute("aria-label", "online, login not checked");
    expect(online).toHaveTextContent("darwin/arm64");
    expect(online).toHaveTextContent("v0.4.0");
    expect(online).toHaveTextContent("Owned by Valerii");

    const offline = screen.getByTestId("runner-r2");
    expect(within(offline).getByTestId("runner-status")).toHaveAttribute("aria-label", "offline, last seen 5m ago");
    expect(offline).toHaveTextContent("last seen 5m ago");
  });

  it("links an agent that is already a carrier agent and offers to add the rest", async () => {
    const { onOpenAgent } = renderPanel();
    const card = await screen.findByTestId("runner-r1");

    fireEvent.click(within(card).getByText("Claude on mbp"));
    expect(onOpenAgent).toHaveBeenCalledWith("claude-mbp");

    // Codex has no definition yet: one button, for it only.
    fireEvent.click(within(card).getByRole("button", { name: "Add as agent" }));
    await waitFor(() => expect(addRunnerAgent).toHaveBeenCalledWith("r1", { acp_agent: "codex" }));
    await waitFor(() => expect(listRunners).toHaveBeenCalledTimes(2));
  });

  it("shows per agent whether it can start now, and sums it up", async () => {
    const free = { state: "available", slots: null, slots_used: null, waiting: null };
    vi.mocked(listRunners).mockResolvedValue([
      { ...base, availability: { claude: free, codex: free } },
      { ...base, id: "r2", availability: { claude: { ...free, state: "signed_out" }, codex: free } },
      { ...base, id: "r3", online: false, last_seen: new Date(Date.now() - 2 * 3_600_000).toISOString() },
    ]);
    renderPanel();
    const status = async (id: string) => within(await screen.findByTestId(`runner-${id}`)).getByTestId("runner-status").getAttribute("aria-label");
    expect(await status("r1")).toBe("available");
    expect(await status("r2")).toBe("1 of 2 agents available");
    expect(await status("r3")).toBe("offline, last seen 2h ago");
    expect(screen.getByTestId("runner-r2")).toHaveTextContent('signed outRun "claude auth login" on the machine');
  });

  it("does not call an agent available when carrier does not say so", async () => {
    vi.mocked(listRunners).mockResolvedValue([
      { ...base, agents: ["claude"] },
      { ...base, id: "r2", agents: ["claude"], agent_auth: { claude: { signed_in: "no", checked_at: null } } },
      { ...base, id: "r3", agents: ["claude"], availability: { claude: { state: "of_the_future", slots: null, slots_used: null, waiting: null } } },
    ]);
    renderPanel();
    await screen.findByTestId("runner-r1");
    const labels = screen.getAllByTestId("runner-status").map((dot) => dot.getAttribute("aria-label"));
    expect(labels).toEqual(["online, login not checked", "signed out", "online, login not checked"]);
  });

  it("says until when an agent is limited", async () => {
    const until = new Date();
    until.setHours(15, 42, 0, 0);
    vi.mocked(listRunners).mockResolvedValue([
      { ...base, limits: { claude: { until: until.toISOString(), kind: "usage_limit", message: "resets 3:42pm" } } },
    ]);
    renderPanel();

    expect(await screen.findByText("out of quota until 15:42")).toBeInTheDocument();
  });

  it("asks before revoking a machine", async () => {
    renderPanel();
    await screen.findByTestId("runner-r1");

    fireEvent.click(screen.getByTitle("Disconnect / revoke"));
    expect(deleteRunner).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    await waitFor(() => expect(deleteRunner).toHaveBeenCalledWith("r1"));
  });

  it("renames a machine", async () => {
    renderPanel();
    await screen.findByTestId("runner-r1");

    fireEvent.click(screen.getByTitle("Rename / visibility"));
    fireEvent.change(screen.getByLabelText("Runner name"), { target: { value: "laptop" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateRunner).toHaveBeenCalledWith("r1", { name: "laptop", visibility: "private" }));
  });

  it("offers no edits on someone else's machine", async () => {
    vi.mocked(listRunners).mockResolvedValue([{ ...base, can_edit: false, agent_definitions: [] }]);
    renderPanel();
    await screen.findByTestId("runner-r1");

    expect(screen.queryByTitle("Disconnect / revoke")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add as agent" })).toBeNull();
  });

  it("shows each agent's concurrency cap and sets one", async () => {
    vi.mocked(listRunners).mockResolvedValue([{ ...base, agent_concurrency: { claude: 1 } }]);
    renderPanel();
    const card = await screen.findByTestId("runner-r1");

    expect(within(card).getByRole("button", { name: "Concurrency cap for claude" })).toHaveTextContent("max 1");
    fireEvent.click(within(card).getByRole("button", { name: "Concurrency cap for codex" }));
    fireEvent.change(screen.getByLabelText("Max concurrent runs of codex"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateRunner).toHaveBeenCalledWith("r1", { agent_concurrency: { codex: 2 } }));
  });

  it("clears a cap with an explicit null", async () => {
    vi.mocked(listRunners).mockResolvedValue([{ ...base, agent_concurrency: { claude: 1 } }]);
    renderPanel();
    await screen.findByTestId("runner-r1");

    fireEvent.click(screen.getByRole("button", { name: "Concurrency cap for claude" }));
    expect(screen.getByLabelText("Max concurrent runs of claude")).toHaveValue(1);
    fireEvent.click(screen.getByRole("button", { name: "No cap" }));

    await waitFor(() => expect(updateRunner).toHaveBeenCalledWith("r1", { agent_concurrency: { claude: null } }));
  });

  it("refuses a cap below one", async () => {
    renderPanel();
    await screen.findByTestId("runner-r1");

    fireEvent.click(screen.getByRole("button", { name: "Concurrency cap for claude" }));
    fireEvent.change(screen.getByLabelText("Max concurrent runs of claude"), { target: { value: "0" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("shows a cap on someone else's machine without letting them change it", async () => {
    vi.mocked(listRunners).mockResolvedValue([{ ...base, can_edit: false, agent_concurrency: { claude: 3 } }]);
    renderPanel();
    const card = await screen.findByTestId("runner-r1");

    expect(card).toHaveTextContent("max 3");
    expect(screen.queryByRole("button", { name: /Concurrency cap for/ })).toBeNull();
  });

  it("lists a cap for an agent the machine no longer reports", async () => {
    vi.mocked(listRunners).mockResolvedValue([{ ...base, agent_concurrency: { pi: 2 } }]);
    renderPanel();
    const card = await screen.findByTestId("runner-r1");

    expect(card).toHaveTextContent("Pi (not on this machine)");
    expect(within(card).getByRole("button", { name: "Concurrency cap for pi" })).toHaveTextContent("max 2");
  });

  it("opens the connect dialog from the header", async () => {
    const { onConnect } = renderPanel();
    await screen.findByTestId("runner-r1");

    fireEvent.click(screen.getByTitle("Connect a machine"));
    expect(onConnect).toHaveBeenCalled();
  });

  it("shows the proxy update state, retries a failed one and toggles auto-update", async () => {
    vi.mocked(listRunners).mockResolvedValue([{
      ...base,
      proxy_auto_update: true,
      proxy: {
        version: "0.5.0", commit: "a".repeat(40), auto_update: true,
        target: { ref: "v0.6.0", sha: "b".repeat(40), source: "default" }, up_to_date: false, updates: null,
        update_status: { state: "failed", ref: "v0.6.0", sha: "b".repeat(40), error: "rolled back", updated_at: null },
      },
    }]);
    render(<RunnersPanel onClose={vi.fn()} onConnect={vi.fn()} />);
    const line = await screen.findByTestId("runner-proxy");
    expect(within(line).getByText("update to v0.6.0 failed: rolled back")).toBeInTheDocument();
    fireEvent.click(within(line).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(retryRunnerUpdate).toHaveBeenCalledWith("r1"));

    const toggle = within(line).getByLabelText("Auto-update acp-web-proxy");
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(updateRunner).toHaveBeenCalledWith("r1", { proxy_auto_update: false }));
  });
});
