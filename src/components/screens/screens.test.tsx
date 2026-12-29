import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

const me = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/components/Visibility", async () => ({
  ...await vi.importActual<typeof import("@/components/Visibility")>("@/components/Visibility"),
  useCurrentUser: () => me.value,
}));
vi.mock("@/lib/api", async () => ({
  ...await vi.importActual<typeof import("@/lib/api")>("@/lib/api"),
  fetchWorkflows: vi.fn(async () => []),
  listRunGroups: vi.fn(async () => ({ groups: [], total: 0 })),
  listTeams: vi.fn(async () => []),
  listAgentSummaries: vi.fn(async () => []),
  listScriptSummaries: vi.fn(async () => []),
  listEventSummaries: vi.fn(async () => []),
}));
vi.mock("@/lib/statisticsApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/statisticsApi")>("@/lib/statisticsApi"),
  getStatistics: vi.fn(),
}));

import * as api from "@/lib/api";
import { getStatistics } from "@/lib/statisticsApi";
import { PANEL_SCREENS, PanelScreen } from "../shell/panelScreens";
import { ShellNavContext, type ShellNav } from "../shell/nav";
import type { PanelId } from "../panels/dock";
import { RuntimeUsage } from "./RuntimesScreen";

const tokens = (total: number) => ({ input: total, cached_input: 0, output: 0, total });
const head = { period: "7d", from: "2026-01-01T00:00:00Z", to: "2026-01-08T00:00:00Z", include_system: true, recorded_since: "2025-01-01T00:00:00Z" };
const openItem = vi.fn();
const newItem = vi.fn();
let screenState: Map<string, unknown>;

function answer(body: object) {
  vi.mocked(getStatistics).mockResolvedValue({ ...head, ...body } as never);
}

const wrap = (node: React.ReactNode) => {
  const nav: ShellNav = { openItem, newItem, openPanel: () => {}, back: () => {}, backLabel: null, screenState };
  return (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ShellNavContext.Provider value={nav}>{node}</ShellNavContext.Provider>
    </SWRConfig>
  );
};

function show(panel: PanelId) {
  const Screen = PANEL_SCREENS[panel];
  if (!Screen) throw new Error(`no screen for ${panel}`);
  return render(wrap(<Screen panel={panel} />));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  screenState = new Map();
  me.value = null;
});

describe("every statistics screen", () => {
  it.each(["runs", "agents", "datasources", "events", "runners"] as const)("%s keeps its short empty state with an older backend", async (panel) => {
    vi.mocked(getStatistics).mockRejectedValue(new api.ApiError(404, "Not Found"));
    show(panel);
    expect(await screen.findByText(/^(Pick|The machines)/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("group", { name: "Period" })).toBeNull();
  });

  it("shows any other error as the backend wrote it", async () => {
    vi.mocked(getStatistics).mockRejectedValue(new api.ApiError(503, "The statistics are being built."));
    show("agents");
    expect(await screen.findByRole("alert")).toHaveTextContent("The statistics are being built.");
  });

  it("asks again for another period and remembers it", async () => {
    answer({ active_now: 0, tokens: tokens(0), agents: [] });
    show("agents");
    fireEvent.click(await screen.findByRole("button", { name: "30d" }));
    await act(async () => {});
    expect(getStatistics).toHaveBeenLastCalledWith("agents", "30d", true);
    expect(screenState.get("agents.period")).toBe("30d");
  });

  it("leaves system items out when the panel hides them", async () => {
    localStorage.setItem("carrier-bridge.system-items.agents", "0");
    answer({ active_now: 0, tokens: tokens(0), agents: [] });
    show("agents");
    await screen.findByText("No agent is working right now.");
    expect(getStatistics).toHaveBeenCalledWith("agents", "7d", false);
    // The toggle in the panel tells the screen.
    localStorage.setItem("carrier-bridge.system-items.agents", "1");
    await act(async () => { window.dispatchEvent(new Event("carrier-bridge:system-items")); });
    expect(getStatistics).toHaveBeenLastCalledWith("agents", "7d", true);
  });
});

describe("agents", () => {
  it("ranks agents by tokens and by workflows, and names the active ones", async () => {
    answer({ active_now: 1, tokens: tokens(5000), agents: [
      { id: "a", name: "Coder", tokens: tokens(4000), steps: 3, failed: 0, workflows: 1, active_now: 0 },
      { id: "b", name: "Reviewer", tokens: tokens(500), steps: 1, failed: 0, workflows: 4, active_now: 1 },
      { id: "c", name: null, deleted: true, tokens: tokens(100), steps: 1, failed: 0, workflows: 0, active_now: 0 },
    ] });
    show("agents");
    const names = (title: string) => within(screen.getByRole("region", { name: title })).queryAllByRole("button").map((b) => b.textContent);
    await screen.findByRole("region", { name: "Tokens per agent" });
    expect(names("Tokens per agent")).toEqual(["Coder", "Reviewer"]);
    expect(screen.getByText("Deleted (c)")).toBeInTheDocument();
    expect(names("Workflows per agent")).toEqual(["Reviewer", "Coder"]);
    expect(names("Active now")).toEqual(["Reviewer"]);
    // Work of agents the caller may not see is in the total only.
    expect(screen.getByText("400 by agents not listed here")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Coder" })[0]);
    expect(openItem).toHaveBeenCalledWith({ kind: "agent", id: "a" });
  });
});

describe("runs", () => {
  it("shows totals, the chart and the top workflows, and since when tokens count", async () => {
    answer({
      recorded_since: "2026-01-05T00:00:00Z", runs_since: "2025-12-01T00:00:00Z", active_now: 2, bucket: "day",
      totals: { runs: 10, succeeded: 7, failed: 2, cancelled: 1, rejected: 0, average_seconds: 90 },
      series: [{ at: "2026-01-01T00:00:00Z", succeeded: 7, failed: 2, other: 1 }],
      tokens: tokens(12_900), tokens_by_workflow: [{ id: "w", name: "Nightly", tokens: tokens(9000), runs: 3 }],
    });
    show("runs");
    expect(await screen.findByText("70%")).toBeInTheDocument();
    expect(screen.getByText("1 cancelled")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /7 succeeded, 2 failed/ })).toBeInTheDocument();
    expect(screen.getByText("since 5 Jan 2026")).toBeInTheDocument();
    // The run counts go back to before the period.
    expect(screen.queryByText(/Statistics since/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Nightly" }));
    expect(openItem).toHaveBeenCalledWith({ kind: "workflow", id: "w" });
  });
});

describe("runtimes", () => {
  const use = { runs: 1, steps: 1, workflows: 1, agents: 1, members: [], via_pools: null };

  it("opens machines, and pools into their members", async () => {
    answer({ runtimes: [
      { ...use, key: "k8s", kind: "k8s", id: null, name: null, tokens: tokens(5) },
      { ...use, key: "runner:r", kind: "runner", id: "r", name: "build-box", tokens: tokens(10), via_pools: { runs: 1, steps: 2, tokens: tokens(700) } },
      { ...use, key: "pool:p", kind: "pool", id: "p", name: "Coders", tokens: tokens(1000), members: [
        { agent_id: "x", agent_name: "Claude", runner_id: "r", runner_name: "build-box", runs: 1, steps: 2, tokens: tokens(700) },
        { agent_id: null, agent_name: null, runner_id: null, runner_name: null, runs: 1, steps: 1, tokens: tokens(300) },
      ] },
    ] });
    show("runners");
    const rows = async () => (await screen.findAllByRole("row")).slice(1).map((r) => within(r).getByRole("rowheader").textContent);
    expect(await rows()).toEqual(["CodersPool", "build-boxMachineplus 700 tokens through pools", "Kubernetes"]);
    fireEvent.click(screen.getByRole("button", { name: "Members of Coders" }));
    expect((await rows()).slice(1, 3)).toEqual(["Claude on build-box", "Members you cannot see"]);
    fireEvent.click(screen.getByRole("button", { name: "build-box" }));
    expect(openItem).toHaveBeenCalledWith({ kind: "runtime", id: "r" });
  });

  it("adds the use of one machine to its page, and nothing with an older backend", async () => {
    answer({ workflows: [{ id: "w", name: "Nightly", runs: 1, tokens: tokens(10) }], agents: [] });
    const { unmount } = render(wrap(<RuntimeUsage runnerId="a/b" />));
    expect(await screen.findByRole("button", { name: "Nightly" })).toBeInTheDocument();
    expect(getStatistics).toHaveBeenCalledWith("runtimes/runner%3Aa%2Fb/usage", "7d", true);
    unmount();
    vi.mocked(getStatistics).mockRejectedValue(new api.ApiError(404, "Not Found"));
    const { container } = render(wrap(<RuntimeUsage runnerId="r" />));
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });
});

describe("datasources", () => {
  const source = (id: string, cluster: string | null, extra = {}) => ({
    id, name: `Source ${id}`, kind: "http", risk: "read", cluster, cluster_override: null, deleted: false,
    bytes_in: 2_500_000, bytes_out: 0, calls: 1, failed: 0, workflows: 1, ...extra,
  });

  it("draws every source under its system, with its access and megabytes", async () => {
    answer({
      totals: { bytes_in: 5_000_000, bytes_out: 0, calls: 3 }, clusters: [{ name: "CRM" }, { name: "BigQuery" }],
      datasources: [source("a", "CRM"), source("b", "CRM", { risk: "delete", bytes_out: 20 }), source("c", "BigQuery", { risk: "unknown", bytes_in: 0 }),
        source("d", null, { name: null, deleted: true, risk: null })],
    });
    show("datasources");
    fireEvent.click(await screen.findByRole("button", { name: "Source a: read only, 2.5 MB in, 0 MB out" }));
    expect(openItem).toHaveBeenCalledWith({ kind: "datasource", id: "a" });
    expect(screen.getByRole("button", { name: "Source b: can delete, 2.5 MB in, <0.1 MB out" })).toHaveClass("border-red-800");
    expect(screen.getByRole("button", { name: "Source c: access unknown, 0 MB in, 0 MB out" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Deleted \(d\)/ })).toBeDisabled();
    const crm = screen.getByRole("heading", { name: "CRM" }).parentElement;
    expect(crm).toHaveTextContent("2 datasources");
    expect(crm).toHaveTextContent("5.0 MB in · <0.1 MB out");
  });
});

describe("events", () => {
  it("shows events, workflows and agents, dims disabled ones and marks what is not connected", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([{ id: "off", name: "Off", enabled: false, steps: [] }] as never);
    const event = { topic: "t", received: 4, started: 4, per_hour: 0.24, last_hour: 1 };
    answer({
      totals: { received: 4, per_hour: 0.24, last_hour: 1 },
      events: [{ ...event, id: "e1", name: "Order paid", workflows: ["on", "off"] }, { ...event, id: "e2", name: "Unused", started: 0, workflows: [] },
        { ...event, id: "e3", name: "Elsewhere", workflows: [] }],
      workflows: [{ id: "on", name: "On", agents: ["a"] }, { id: "off", name: "Off", agents: ["a"] }], agents: [{ id: "a", name: "Coder" }],
    });
    show("events");
    expect(await screen.findByRole("button", { name: /Order paid/ })).toHaveTextContent("0.24 per hour · 1 in the last hour");
    expect(screen.getByRole("button", { name: /Unused/ })).toHaveTextContent("Not connected");
    expect(screen.getByRole("button", { name: /Elsewhere/ })).toHaveTextContent("Starts no workflow you can see");
    expect(await screen.findByRole("button", { name: /^Off/ })).toHaveTextContent("disabled");
    expect(screen.getAllByRole("button", { name: "Coder" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "On" }));
    expect(openItem).toHaveBeenCalledWith({ kind: "workflow", id: "on" });
  });
});

describe("without an open panel", () => {
  const totals = { runs: 12, succeeded: 10, failed: 2, cancelled: 0, rejected: 0, average_seconds: 5 };
  const agent = (id: string, steps: number, extra = {}) => ({ id, name: `Agent ${id}`, tokens: tokens(steps * 10), steps, ...extra });

  it("shows runs, tokens, the most expensive workflows and the most used agents of 24 hours", async () => {
    vi.mocked(getStatistics).mockImplementation(async (path) => (path === "agents"
      ? { ...head, agents: [agent("idle", 0), ...[1, 2, 3, 4, 5, 6].map((n) => agent(`${n}`, n)), agent("gone", 9, { name: null, deleted: true })] }
      : { ...head, totals, tokens: tokens(2_500_000), tokens_by_workflow: [{ id: "w", name: "Nightly", tokens: tokens(900), runs: 1 }] }) as never);
    render(wrap(<PanelScreen panel={null} />));
    const workflows = await screen.findByRole("region", { name: /^Most expensive workflows/ });
    expect(screen.getByText("Workflows run").parentElement).toHaveTextContent("Workflows run1210 succeeded, 2 failed");
    expect(screen.getByText("Tokens used").parentElement).toHaveTextContent("Tokens used2.5M");
    const agents = await screen.findByRole("region", { name: /^Most used agents/ });
    expect(within(agents).getAllByRole("listitem").map((row) => row.textContent))
      .toEqual(["Deleted (gone)90 tokens9", "Agent 660 tokens6", "Agent 550 tokens5", "Agent 440 tokens4", "Agent 330 tokens3"]);
    fireEvent.click(within(workflows).getByRole("button", { name: "Nightly" }));
    expect(openItem).toHaveBeenCalledWith({ kind: "workflow", id: "w" });
    fireEvent.click(within(agents).getByRole("button", { name: "Agent 6" }));
    expect(openItem).toHaveBeenLastCalledWith({ kind: "agent", id: "6" });
    expect(vi.mocked(getStatistics).mock.calls).toEqual(expect.arrayContaining([["runs?top=5", "24h", false], ["agents", "24h", false]]));
  });

  it("only says how to start with an older backend", async () => {
    vi.mocked(getStatistics).mockRejectedValue(new api.ApiError(404, "Not Found"));
    render(wrap(<PanelScreen panel={null} />));
    await waitFor(() => expect(screen.queryByText("Last 24 hours")).toBeNull());
    expect(screen.getByText("Open a panel on the left to start.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("workflows", () => {
  const run = { id: "r", status: "completed", created_at: new Date().toISOString() };
  const wf = (id: string, extra = {}) => ({ id, name: `Workflow ${id}`, description: "", steps: [], ...extra });
  beforeEach(() => {
    vi.mocked(api.listRunGroups).mockResolvedValue({ total: 2, groups: ["b", "gone", "sys"].map((id) => ({ workflow_id: id, latest: run })) } as never);
  });

  it("lists starred workflows and the ones that ran last", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([wf("a", { starred: true }), wf("b"), wf("sys", { integration: "sentry" })] as never);
    localStorage.setItem("carrier-bridge.system-items.workflows", "0");
    show("workflows");
    expect(within(await screen.findByRole("region", { name: "Starred" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Workflow a"]);
    expect(within(screen.getByRole("region", { name: "Ran last" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Workflow b"]);
    fireEvent.click(screen.getByRole("button", { name: "New workflow" }));
    expect(newItem).toHaveBeenCalledWith("workflow");
  });

  it("has no Starred list when the backend knows no stars", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([wf("a"), wf("b")] as never);
    show("workflows");
    expect(await screen.findByRole("region", { name: "Ran last" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Starred" })).toBeNull();
  });

  it("shows the tokens of every workflow in the chosen period", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([wf("a", { starred: true }), wf("b")] as never);
    answer({ tokens_by_workflow: [
      { id: "b", name: "Workflow b", tokens: tokens(1_200_000), runs: 3 },
      { id: "old", name: null, deleted: true, tokens: tokens(50), runs: 1 },
    ] });
    show("workflows");
    const ranking = await screen.findByRole("region", { name: "Tokens per workflow" });
    expect(within(ranking).getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Workflow b3 runs1.2M", "Deleted (old)1 run50"]);
    expect(screen.getByRole("region", { name: "Ran last" })).toHaveTextContent("1.2M tokens");
    expect(screen.getByRole("region", { name: "Starred" })).not.toHaveTextContent("tokens");
    fireEvent.click(within(ranking).getByRole("button", { name: "Workflow b" }));
    expect(openItem).toHaveBeenCalledWith({ kind: "workflow", id: "b" });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "30d" })); });
    expect(vi.mocked(getStatistics).mock.lastCall?.slice(0, 2)).toEqual(["runs?top=50", "30d"]);
  });

  it("keeps its lists when the backend has no statistics", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([wf("b")] as never);
    vi.mocked(getStatistics).mockRejectedValue(new api.ApiError(404, "Not Found"));
    show("workflows");
    expect(await screen.findByRole("region", { name: "Ran last" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("group", { name: "Period" })).toBeNull();
  });
});

describe("team", () => {
  const totals = { runs: 4, succeeded: 4, failed: 0, cancelled: 0, rejected: 0, average_seconds: null };
  const stats = {
    team: { id: "t1", name: "Engineering" }, can_see_people: false, counts: { datasources: 3 }, runs: totals,
    tokens: tokens(100), chat_tokens: tokens(10), agents: [], workflows: [], people: null,
  };
  const member = { sub: "u1", name: "Alex", team: { id: "t1", name: "Engineering", role: "member" }, is_admin: false, auth_enabled: true };
  const teams: api.Team[] = [
    { id: "t0", name: "Design", members: [] },
    { id: "t1", name: "Engineering", members: [{ sub: "u1", name: "Alex", email: null, role: "member" }, { sub: "u2", name: "Sam", email: null, role: "admin" }] },
  ];
  beforeEach(() => {
    vi.mocked(api.listTeams).mockResolvedValue([teams[1]]);
    vi.mocked(api.fetchWorkflows).mockResolvedValue([
      { id: "w", name: "Nightly", visibility: "team", team_id: "t1", steps: [{ type: "pubsub", event: "e" }] },
      { id: "x", name: "Of others", visibility: "team", team_id: "t0", steps: [{ type: "pubsub", event: "f" }] },
    ] as never);
    vi.mocked(api.listEventSummaries).mockResolvedValue([{ id: "e", name: "Order paid" }, { id: "f", name: "Other" }] as never);
    me.value = member;
  });

  it("shows a member teammates, what the team shares and its totals, but nobody's numbers", async () => {
    answer(stats);
    show("teams");
    const list = async (name: string) => within(await screen.findByRole("region", { name })).getAllByRole("listitem").map((li) => li.textContent);
    expect(await list("Teammates")).toEqual(["Alex (you)", "Samadmin"]);
    expect(await list("Workflows")).toEqual(["Nightly"]);
    expect(await list("Events")).toEqual(["Order paid"]);
    expect(await screen.findByText("10 in chats")).toBeInTheDocument();
    expect(screen.queryByText("Per person")).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Team" })).toBeNull();
  });

  it("lets a super admin switch teams and see numbers per person", async () => {
    me.value = { ...member, is_super_admin: true };
    vi.mocked(api.listTeams).mockResolvedValue(teams);
    answer({ ...stats, people: [{ sub: "u2", name: "Sam", role: "admin", runs: 7, tokens: tokens(50), chat_tokens: tokens(5) }] });
    show("teams");
    expect(await screen.findByRole("row", { name: "Sam admin 7 50 5" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Team" }), { target: { value: "t0" } });
    expect(await screen.findByRole("heading", { name: "Design" })).toBeInTheDocument();
    expect(getStatistics).toHaveBeenLastCalledWith("teams/t0", "7d", true);
  });

  it("still lists people and items with an older backend", async () => {
    vi.mocked(getStatistics).mockRejectedValue(new api.ApiError(404, "Not Found"));
    show("teams");
    expect(await screen.findByRole("button", { name: "Nightly" })).toBeInTheDocument();
    await act(async () => {});
    expect(screen.queryByRole("group", { name: "Period" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
