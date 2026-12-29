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
  it("shows a member as agent, machine and owner, nothing else", async () => {
    render(<PoolsPanel onClose={vi.fn()} />);
    const card = await screen.findByTestId("pool-eng");
    expect(within(card).getByTestId("pool-badge")).toHaveTextContent("1/2");
    expect(within(card).getByTestId("member-ann-claude").textContent).toBe("Claudeann-mbpAnnLeave");
    expect(within(card).getByTestId("member-bob-codex").textContent).toBe("Codexbob-boxBob");
  });

  it("carries the status in the badge's colour and says why on hover", async () => {
    const said = (state: string, slots: number | null = null) => ({ state, slots, slots_used: slots, waiting: slots && 2 });
    const show = async (members: RuntimePoolMember[], online = members.length) => {
      vi.mocked(listRuntimePools).mockResolvedValue([{ ...pool, member_count: members.length, online_count: online, available_count: 0, members }]);
      const { unmount } = render(<PoolsPanel onClose={vi.fn()} />);
      const badge = await screen.findByTestId("pool-badge");
      const seen = { text: badge.textContent, tone: badge.dataset.tone, title: badge.title };
      expect(screen.getByTestId("pool-eng")).not.toHaveTextContent("available");
      unmount();
      return seen;
    };
    const free = member({ availability: said("available") });
    const out = member({ agent_id: "b", runner_name: "bob-box", acp_agent: "codex", availability: said("signed_out"), signed_in: "no" });
    const busy = member({ agent_id: "c", runner_name: "cat-box", availability: said("busy", 1) });
    const gone = member({ agent_id: "d", online: false, availability: said("offline") });

    expect(await show([free])).toEqual({ text: "1/1", tone: "all", title: "1 of 1 member(s) can start work now" });
    expect(await show([free, out, busy])).toEqual({
      text: "1/3", tone: "some",
      title: "1 of 3 member(s) can start work now\nCodex on bob-box: signed out\nClaude on cat-box: busy 1/1, 2 waiting",
    });
    expect(await show([out, busy])).toMatchObject({ text: "0/2", tone: "none" });
    expect(await show([gone], 0)).toMatchObject({ text: "0/1", tone: "offline" });
    expect(await show([])).toEqual({ text: "0/0", tone: "offline", title: "No members yet" });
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
    fireEvent.click(screen.getByRole("button", { name: "Leave eng with ann-claude" }));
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
    expect(within(card).queryByRole("button", { name: /(Remove|Leave) / })).toBeNull();
    expect(within(card).queryByLabelText("Add my agent to eng")).toBeNull();
  });
});
