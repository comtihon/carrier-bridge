import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api")>("@/lib/api")),
  listAgentConcurrency: vi.fn(async () => []),
  listRunners: vi.fn(async () => []),
  fetchWorkflows: vi.fn(async () => []),
  listAgentSummaries: vi.fn(async () => []),
}));
vi.mock("@/lib/concurrencyApi", () => ({
  listConcurrencyLimits: vi.fn(), createConcurrencyLimit: vi.fn(async () => ({})),
  updateConcurrencyLimit: vi.fn(async () => ({})), deleteConcurrencyLimit: vi.fn(async () => {}),
}));

import * as api from "@/lib/api";
import * as limitsApi from "@/lib/concurrencyApi";
import type { ConcurrencyLimit, ConcurrencyLimits } from "@/lib/concurrencyApi";
import { ShellNavContext, type ShellNav } from "../shell/nav";
import { WorkflowSettingsFields } from "../WorkflowSettings";
import { ConcurrencyScreen } from "./ConcurrencyScreen";
import { LimitsPanel } from "./LimitsPanel";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000 - 5_000).toISOString();
const entry = (id: string, run: string | null) => ({
  id, run_id: run, step_id: run && "write", agent_id: null, workflow_id: run && "wf", workflow_name: run && "Nightly", hidden: !run,
});

const workflow: ConcurrencyLimit = {
  key: "workflow:wf", kind: "workflow", name: "Nightly", workflow_id: "wf", agent_id: null,
  runner_id: null, runner_name: null, acp_agent: null, limit: 2, used: 0, holders: [], queue: [], can_edit: false,
  source: { type: "workflow", id: "wf", name: "Nightly", field: "max_concurrency", repo: "shared-config", copied_from: null },
};
const codex: ConcurrencyLimit = {
  key: "runner:r1:codex", kind: "runtime", name: "box", workflow_id: null, agent_id: null,
  runner_id: "r1", runner_name: "box", acp_agent: "codex", limit: 1, used: 1, can_edit: true,
  holders: [{ ...entry("h", "run_1"), acquired_at: ago(3) }],
  queue: [
    { ...entry("q2", null), position: 2, enqueued_at: ago(1) },
    { ...entry("q1", "run_2"), position: 1, enqueued_at: ago(2) },
  ],
  source: {
    type: "runner", id: "r1", name: "box", field: "agent_concurrency.codex", repo: null,
    copied_from: { agents: [{ id: "coder", name: "Coder" }], hidden: 1, at: "2026-12-29T10:00:00Z" },
  },
};
const LIMITS: ConcurrencyLimits = { workflows: [workflow], agents: [], runtimes: [codex] };

const nav: ShellNav = {
  openItem: vi.fn(), newItem: vi.fn(), openPanel: vi.fn(), back: vi.fn(), backLabel: null, screenState: new Map(),
};
const show = (ui: React.ReactNode) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <ShellNavContext.Provider value={nav}>{ui}</ShellNavContext.Provider>
  </SWRConfig>,
);

beforeEach(() => {
  vi.clearAllMocks();
  nav.screenState.clear();
  vi.mocked(limitsApi.listConcurrencyLimits).mockResolvedValue(LIMITS);
});

describe("the limits panel", () => {
  it("has a section for each kind and says where a limit comes from", async () => {
    const onOpenAgent = vi.fn();
    const onOpenRuntime = vi.fn();
    show(<LimitsPanel onClose={vi.fn()} onOpenAgent={onOpenAgent} onOpenRuntime={onOpenRuntime} />);
    const runtimes = await screen.findByRole("region", { name: "Runtimes" });
    expect(within(screen.getByRole("region", { name: "Agents" })).getByText("No limits.")).toBeInTheDocument();
    expect(runtimes).toHaveTextContent("1 of 1 in use · 2 waiting");
    expect(runtimes).toHaveTextContent(/from the agents on it: Coder and 1 you cannot see/);
    fireEvent.click(within(runtimes).getByRole("button", { name: "Coder" }));
    expect(onOpenAgent).toHaveBeenCalledWith("coder");
    fireEvent.click(within(runtimes).getByRole("button", { name: "box" }));
    expect(onOpenRuntime).toHaveBeenCalledWith("r1");

    const workflows = screen.getByRole("region", { name: "Workflows" });
    expect(workflows).toHaveTextContent("Managed by repository shared-config: change it in git");
    expect(within(workflows).queryByRole("button", { name: /the limit of/ })).toBeNull();
  });

  it("changes a limit in place and keeps the form when refused", async () => {
    vi.mocked(limitsApi.updateConcurrencyLimit).mockRejectedValueOnce(new Error("not yours"));
    show(<LimitsPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Change the limit of Codex on box" }));
    const field = screen.getByLabelText("Limit of Codex on box");
    fireEvent.change(field, { target: { value: "0" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(field, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not yours");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByLabelText("Limit of Codex on box")).toBeNull());
    expect(limitsApi.updateConcurrencyLimit).toHaveBeenLastCalledWith("runner:r1:codex", 3);
  });

  it("deletes a limit only after a question", async () => {
    show(<LimitsPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete the limit of Codex on box" }));
    const dialog = screen.getByRole("dialog", { name: "Delete this limit?" });
    expect(dialog).toHaveTextContent("The 2 waiting now start");
    expect(limitsApi.deleteConcurrencyLimit).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete limit" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(limitsApi.deleteConcurrencyLimit).toHaveBeenCalledWith("runner:r1:codex");
  });

  it("adds a limit for what may be edited and has none", async () => {
    vi.mocked(api.fetchWorkflows).mockResolvedValue([
      { id: "wf", name: "Nightly", can_edit: true }, { id: "w2", name: "Weekly", can_edit: true },
      { id: "w3", name: "Foreign", can_edit: false }, { id: "w4", name: "File", readonly: true },
    ] as never);
    vi.mocked(api.listRunners).mockResolvedValue([
      { id: "r1", name: "box", agents: ["claude", "codex"], can_edit: true },
      { id: "r2", name: "from git", agents: ["claude"], can_edit: true, source: { repo_id: "x", mode: "read_write" } },
    ] as never);
    show(<LimitsPanel onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add limit" }));
    const dialog = screen.getByRole("dialog", { name: "Add a concurrency limit" });
    const options = (label: string) => within(within(dialog).getByRole("combobox", { name: label })).getAllByRole("option").map((o) => o.textContent);
    await waitFor(() => expect(options("Workflow")).toEqual(["— select —", "Weekly"]));

    fireEvent.click(within(dialog).getByRole("radio", { name: "Runtime" }));
    await waitFor(() => expect(options("Machine")).toEqual(["— select —", "box"]));
    fireEvent.change(within(dialog).getByLabelText("Machine"), { target: { value: "r1" } });
    expect(options("Agent on that machine")).toEqual(["— select —", "Claude"]);
    fireEvent.change(within(dialog).getByLabelText("Agent on that machine"), { target: { value: "claude" } });
    fireEvent.change(within(dialog).getByLabelText("At most at once"), { target: { value: "2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add limit" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(limitsApi.createConcurrencyLimit).toHaveBeenCalledWith({ kind: "runtime", runner_id: "r1", acp_agent: "claude", limit: 2 });
  });

  it("stays the panel it was on a carrier without limits", async () => {
    vi.mocked(limitsApi.listConcurrencyLimits).mockResolvedValue(null);
    show(<LimitsPanel onClose={vi.fn()} />);
    expect(await screen.findByText("No agent runtime is limited or busy.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add limit" })).toBeNull();
  });
});

describe("the concurrency screen", () => {
  it("offers every run of a long queue", async () => {
    const queue = Array.from({ length: 9 }, (_, i) => ({ ...entry(`q${i}`, `run_${i}`), position: i + 1, enqueued_at: ago(1) }));
    vi.mocked(limitsApi.listConcurrencyLimits).mockResolvedValue({ ...LIMITS, runtimes: [{ ...codex, queue }] });
    show(<ConcurrencyScreen />);
    const pool = await screen.findByRole("region", { name: "Codex on box" });
    expect(within(pool).queryByTitle(/run_8/)).toBeNull();
    fireEvent.click(within(pool).getByRole("button", { name: "Show all (9 waiting, 1 running)" }));
    expect(within(pool).getByTitle(/run_8/)).toBeInTheDocument();
  });

  it("shows each stage with its pools, queue in order and waiting time", async () => {
    show(<ConcurrencyScreen />);
    const pool = await screen.findByRole("region", { name: "Codex on box" });
    expect(screen.getByRole("heading", { name: /^Workflows/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^Agents/ })).toBeNull();
    expect(pool).toHaveTextContent("Slots used: 1/1");
    const [first, second] = within(within(pool).getAllByRole("list")[0]).getAllByRole("listitem");
    expect(first).toHaveTextContent("1.Nightly · write2m");
    expect(second).toHaveTextContent("2.private run1m");
    expect(within(second).queryByRole("button")).toBeNull();
    fireEvent.click(within(first).getByRole("button"));
    expect(nav.openItem).toHaveBeenCalledWith({ kind: "run", id: "run_2" });
  });

  it("can leave out what is idle, and remembers it", async () => {
    show(<ConcurrencyScreen />);
    await screen.findByRole("region", { name: "Nightly" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Only busy" }));
    expect(screen.queryByRole("region", { name: "Nightly" })).toBeNull();
    expect(screen.getByRole("region", { name: "Codex on box" })).toBeInTheDocument();
    expect(nav.screenState.get("concurrency.onlyBusy")).toBe(true);
  });

  it("explains itself when nothing is limited, nothing is busy, or the carrier is older", async () => {
    vi.mocked(limitsApi.listConcurrencyLimits).mockResolvedValue({ workflows: [], agents: [], runtimes: [] });
    const { unmount } = show(<ConcurrencyScreen />);
    expect(await screen.findByText("Nothing is limited")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add limit" })).toBeInTheDocument();
    unmount();

    nav.screenState.set("concurrency.onlyBusy", true);
    vi.mocked(limitsApi.listConcurrencyLimits).mockResolvedValue({ workflows: [workflow], agents: [], runtimes: [] });
    const idle = show(<ConcurrencyScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Show all limits" }));
    expect(screen.getByRole("region", { name: "Nightly" })).toBeInTheDocument();
    idle.unmount();

    vi.mocked(limitsApi.listConcurrencyLimits).mockResolvedValue(null);
    show(<ConcurrencyScreen />);
    expect(await screen.findByText(/Pick a run or a workflow in the panel/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add limit" })).toBeNull();
  });
});

describe("the limit in the workflow settings", () => {
  const value = { id: "wf", name: "Nightly", description: "", use_meta_llm: false, use_storage: false, brain_access: "none" as const };

  it("can be set and cleared", async () => {
    const onChange = vi.fn();
    show(<WorkflowSettingsFields kind="manual" value={{ ...value, max_concurrency: 2 }} onChange={onChange} />);
    const field = await screen.findByLabelText(/^Runs at once/);
    expect(field).toHaveValue(2);
    fireEvent.change(field, { target: { value: "4" } });
    expect(onChange).toHaveBeenLastCalledWith({ max_concurrency: 4 });
    fireEvent.change(field, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ max_concurrency: null });
  });

  it("is not offered by a carrier that has none", async () => {
    vi.mocked(limitsApi.listConcurrencyLimits).mockResolvedValue(null);
    show(<WorkflowSettingsFields kind="manual" value={value} onChange={vi.fn()} />);
    await waitFor(() => expect(limitsApi.listConcurrencyLimits).toHaveBeenCalled());
    expect(screen.queryByLabelText(/^Runs at once/)).toBeNull();
  });
});
