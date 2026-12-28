import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getCurrentUser: vi.fn(async () => ({ sub: "u-ann", name: "Ann", roles: [], team: { id: "t-eng", name: "Eng", role: "member" } })),
    listRuntimePools: vi.fn(async () => []),
    listAgents: vi.fn(async () => []),
    createRuntimePool: vi.fn(async () => ({})),
    deleteRuntimePool: vi.fn(async () => undefined),
    joinRuntimePool: vi.fn(async () => ({})),
    leaveRuntimePool: vi.fn(async () => ({})),
  };
});

import { PoolsPanel } from "./PoolsPanel";
import {
  createRuntimePool, joinRuntimePool, leaveRuntimePool, listAgents, listRuntimePools,
  type AgentDefinition, type RuntimePool, type RuntimePoolMember,
} from "@/lib/api";
import { resetCurrentUserCache } from "../Visibility";

const member = (over: Partial<RuntimePoolMember>): RuntimePoolMember => ({
  agent_id: "ann-claude", name: "claude on ann-mbp", owner_name: "Ann", visibility: "private",
  runner_name: "ann-mbp", acp_agent: "claude", online: true, usable: true, limited_until: null,
  added_by_name: "Ann", added_at: null, runs: [], ...over,
});

const pool: RuntimePool = {
  id: "eng", name: "Engineering", description: null,
  visibility: "team", owner_id: "u-lead", owner_name: "Lead", team_id: "t-eng", team_name: "Eng", can_edit: false,
  members: [
    member({ runs: [{ run_id: "run-1", assigned_at: "2026-11-24T10:00:00Z", run_status: "running" }] }),
    member({ agent_id: "bob-codex", name: "codex on bob-box", owner_name: "Bob", runner_name: "bob-box",
      acp_agent: "codex", online: false }),
  ],
  member_count: 2, online_count: 1, available_count: 1,
};

const agent = (over: Partial<AgentDefinition>): AgentDefinition => ({
  id: "ann-codex", name: "codex on ann-mbp", description: null, default_runtime: "runner", agent_input: {},
  image: null, helm_chart: null, helm_values: {}, owner_id: "u-ann", ...over,
} as AgentDefinition);

beforeEach(() => {
  vi.clearAllMocks();
  resetCurrentUserCache();
  vi.mocked(listRuntimePools).mockResolvedValue([pool]);
  vi.mocked(listAgents).mockResolvedValue([
    agent({ id: "ann-claude" }),          // already a member
    agent({}),                            // joinable
    agent({ id: "bob-x", owner_id: "u-bob" }),  // someone else's (shared with Ann): not joinable by her
    agent({ id: "pod", default_runtime: "k8s" }),
  ]);
});

describe("PoolsPanel", () => {
  it("shows how many members are online and which runs hold them", async () => {
    render(<PoolsPanel onClose={vi.fn()} />);
    const card = await screen.findByTestId("pool-eng");
    expect(within(card).getByTestId("pool-online")).toHaveTextContent("1/2 online");
    const ann = within(card).getByTestId("member-ann-claude");
    expect(ann).toHaveTextContent("Claude on ann-mbp");
    expect(ann).toHaveTextContent("1 run");
    expect(within(card).getByTestId("member-bob-codex").querySelector('[aria-label="offline"]')).not.toBeNull();
  });

  it("counts who can start now and says why the others cannot", async () => {
    const cannot = (state: string, slots: number | null = null) => ({ state, slots, slots_used: slots, waiting: slots && 2 });
    vi.mocked(listRuntimePools).mockResolvedValue([{ ...pool, member_count: 4, online_count: 4, available_count: 3, members: [
      member({ availability: { state: "available", slots: 2, slots_used: 1, waiting: 0 }, quota: [
        { id: "plan/five_hour", label: "5-hour limit", used_percent: 62.4, window: "PT5H", resets_at: null, status: "ok",
          seen_at: new Date(Date.now() - 12 * 60_000).toISOString() },
      ] }),
      member({ agent_id: "b", runner_name: "bob-box", acp_agent: "codex", availability: cannot("signed_out"), signed_in: "no" }),
      member({ agent_id: "c", runner_name: "cat-box", availability: cannot("busy", 1) }),
      member({ agent_id: "d", runner_name: "dan-box", availability: cannot("unchecked") }),
    ] }]);
    render(<PoolsPanel onClose={vi.fn()} />);
    const badge = await screen.findByTestId("pool-online");
    expect(badge).toHaveTextContent("1/4 available");
    expect(badge.title).toBe("Codex on bob-box: signed out\nClaude on cat-box: busy 1/1, 2 waiting\nClaude on dan-box: online, login not checked");
    expect(screen.getByTestId("member-ann-claude")).toHaveTextContent("5-hour limit: 62% used, seen 12m ago");
    expect(screen.getByTestId("member-b")).toHaveTextContent('Run "codex login" on the machine as the user that runs acp-web-proxy.');
  });

  it("offers only the caller's own runner agents that are not members yet", async () => {
    render(<PoolsPanel onClose={vi.fn()} />);
    const select = await screen.findByLabelText("Add my agent to eng");
    const values = within(select).getAllByRole("option").map((o) => (o as HTMLOptionElement).value);
    expect(values).toEqual(["", "ann-codex"]);
    fireEvent.change(select, { target: { value: "ann-codex" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(joinRuntimePool).toHaveBeenCalledWith("eng", "ann-codex"));
  });

  it("lets a member take their own agent out, not someone else's", async () => {
    render(<PoolsPanel onClose={vi.fn()} />);
    await screen.findByTestId("pool-eng");
    expect(screen.queryByLabelText("Remove bob-codex from eng")).toBeNull();
    fireEvent.click(screen.getByLabelText("Remove ann-claude from eng"));
    await waitFor(() => expect(leaveRuntimePool).toHaveBeenCalledWith("eng", "ann-claude"));
  });

  it("creates a team pool", async () => {
    vi.mocked(listRuntimePools).mockResolvedValue([]);
    render(<PoolsPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Create a pool" }));
    fireEvent.change(screen.getByLabelText("Pool id"), { target: { value: "Eng" } });
    fireEvent.change(screen.getByLabelText("Pool name"), { target: { value: "Engineering" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(createRuntimePool).toHaveBeenCalledWith(
      expect.objectContaining({ id: "eng", name: "Engineering", visibility: "team" })));
  });
});

describe("PoolsPanel with a pool from a definition repository", () => {
  it("shows the repository and offers no changes", async () => {
    vi.mocked(listRuntimePools).mockResolvedValue([{
      ...pool, can_edit: true,
      source: { repo_id: "market", repo_name: "Market", path: "pools/eng.yaml", commit: "abcdef0123", mode: "read_write" },
    }]);
    render(<PoolsPanel onClose={() => {}} />);
    const card = await screen.findByTestId("pool-eng");
    expect(within(card).getByTestId("source-badge")).toHaveTextContent("Market");
    expect(within(card).getByTestId("source-notice")).toHaveTextContent("Managed by repository Market (read-only).");
    expect(within(card).queryByTitle("Delete pool")).toBeNull();
    expect(within(card).queryByRole("button", { name: /Remove .* from eng/ })).toBeNull();
    expect(within(card).queryByLabelText("Add my agent to eng")).toBeNull();
  });
});
