import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getCurrentUser: vi.fn(async () => null),
    listRunners: vi.fn(async () => []),
  };
});

import { RunnersPanel } from "./RunnersPanel";
import { listRunners, type Runner } from "@/lib/api";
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
  const onOpen = vi.fn();
  render(<RunnersPanel onClose={vi.fn()} onConnect={onConnect} onOpen={onOpen} {...props} />);
  return { onConnect, onOpen };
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

  it("opens the connect dialog from the header", async () => {
    const { onConnect } = renderPanel();
    await screen.findByTestId("runner-r1");

    fireEvent.click(screen.getByTitle("Connect a machine"));
    expect(onConnect).toHaveBeenCalled();
  });

  it("opens a machine's configuration on a click, without an edit icon or settings of its own", async () => {
    const { onOpen } = renderPanel();
    const card = await screen.findByTestId("runner-r1");
    expect(within(card).queryByTitle("Rename / visibility")).toBeNull();
    expect(within(card).queryByRole("checkbox")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Configure valerii-mbp" }));
    fireEvent.click(within(card).getByRole("button", { name: /^Usage of Claude on valerii-mbp/ }));
    expect(onOpen.mock.calls).toEqual([["r1"], ["r1"]]);
  });

  it("shows what is left of the five hours and the week as two bars, grey when unknown", async () => {
    const resets = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const meter = { label: "5-hour limit", resets_at: resets, status: "ok" as const, seen_at: new Date().toISOString() };
    vi.mocked(listRunners).mockResolvedValue([{ ...base, quota: {
      claude: [{ ...meter, id: "plan/five_hour", window: "PT5H", used_percent: 88 }], codex: [],
    } }]);
    renderPanel();
    const claude = await screen.findByTestId("agent-claude");
    const five = within(claude).getByTestId("usage-5h");
    expect(five).toHaveTextContent("12% left");
    expect(five).toHaveAttribute("data-tone", "orange");
    expect(five.title).toMatch(/12% left, resets /);
    expect(within(claude).getByTestId("usage-Weekly")).toHaveTextContent("unknown");
    expect(within(screen.getByTestId("agent-codex")).getByTestId("usage-5h")).toHaveAttribute("data-tone", "unknown");
  });

  it("shows an agent's limit and a failed proxy update", async () => {
    vi.mocked(listRunners).mockResolvedValue([{
      ...base, agent_concurrency: { claude: 3 },
      proxy: {
        version: "0.5.0", commit: "a".repeat(40), target: { ref: "v0.6.0", sha: "b".repeat(40), source: "default" },
        up_to_date: false, updates: null,
        update_status: { state: "failed", ref: "v0.6.0", sha: "b".repeat(40), error: "rolled back", updated_at: null },
      },
    }]);
    renderPanel();
    const card = await screen.findByTestId("runner-r1");
    expect(card).toHaveTextContent("max 3");
    expect(card).toHaveTextContent("update to v0.6.0 failed: rolled back");
  });
});
