/** Options of a setup in the wizard: a form for each type, and only changes are sent. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, getIntegrationSetups: vi.fn(), checkIntegrationSetups: vi.fn(), applyIntegrationSetups: vi.fn() };
});

import * as api from "@/lib/api";
import { needsOf } from "@/lib/integrationSetups";
import type { IntegrationSetup, IntegrationSetupsView, SetupNeed, SetupOption } from "@/lib/types";
import { IntegrationSetups } from "./IntegrationSetups";

const CI: SetupOption = { key: "ci_workflow", name: "Required workflow", type: "text", choices: [], fields: [], default: null, value: null };
const OPTIONS: SetupOption[] = [
  { key: "schedule", name: "When", type: "schedule", default: "0 0 * * *", value: "0 0 * * *" },
  { key: "time_zone", name: "Time zone", type: "time_zone", default: "UTC", value: "UTC" },
  {
    key: "mode", name: "Which", type: "choice", default: "auto", value: "auto",
    choices: [{ value: "auto", name: "All" }, { value: "only", name: "Only those listed" }],
  },
  { key: "list", name: "Listed", description: "Which ones.", type: "targets", default: [], value: [] },
  {
    key: "settings", name: "Branches", type: "target_settings", default: {}, value: {},
    fields: [
      { key: "target", name: "Branch", choices: [] },
      { key: "follow", name: "Follow", choices: [{ value: "branch", name: "The branch" }, { value: "release", name: "The latest release" }] },
    ],
  },
  CI,
];

function setup(key: string, changes: Partial<IntegrationSetup> = {}): IntegrationSetup {
  return { key, name: `Setup ${key}`, description: "", includes: [], installed: false, workflows: [], agents: [], needs: [], options: [], ...changes };
}

function need(changes: Partial<SetupNeed> = {}): SetupNeed {
  return { key: "app", target: null, title: "App", status: "done", required: true, detail: "Fine.", link: null, files: [], ...changes };
}

/** `changes`: what stands of the options of "nightly". */
function viewWith(changes: Record<string, Partial<SetupOption>> = {}, nightly: Partial<IntegrationSetup> = {}): IntegrationSetupsView {
  const options = OPTIONS.map((option) => ({ ...option, ...changes[option.key] }));
  return {
    integration: "github", label: "GitHub", configured: true, skipped: false, suggested: true,
    targets: ["acme/api", "acme/web"],
    setups: [setup("review"), setup("merge", { options: [CI] }), setup("nightly", { options, needs_targets: false, needs: [need()], ...nightly })],
  };
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const option = (name: string) => within(screen.getByRole("group", { name }));

async function open(view = viewWith(), selected = "Setup nightly") {
  vi.mocked(api.getIntegrationSetups).mockResolvedValue(view);
  vi.mocked(api.checkIntegrationSetups).mockResolvedValue(view);
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><IntegrationSetups integration="github" /></SWRConfig>);
  fireEvent.click(await screen.findByRole("checkbox", { name: selected }));
}

/** The options the backend is asked about. */
async function sent() {
  vi.mocked(api.checkIntegrationSetups).mockClear();
  press("Check prerequisites");
  await waitFor(() => expect(api.checkIntegrationSetups).toHaveBeenCalled());
  return vi.mocked(api.checkIntegrationSetups).mock.calls[0][1];
}

beforeEach(() => { vi.clearAllMocks(); });

describe("schedule", () => {
  it("is a time once a day, in the time zone that is chosen", async () => {
    await open();
    expect(option("When").getByLabelText("When")).toHaveValue("00:00");
    expect(option("When").getByText("In the time zone UTC.")).toBeInTheDocument();
    type(option("When").getByLabelText("When"), "02:30");
    type(option("Time zone").getByRole("combobox"), "Europe/Berlin");
    expect(option("When").getByText("In the time zone Europe/Berlin.")).toBeInTheDocument();
    expect(await sent()).toEqual({ targets: [], options: { schedule: "30 2 * * *", time_zone: "Europe/Berlin" } });
  });

  it("is cron text for everything else", async () => {
    await open(viewWith({ schedule: { value: "0 3 * * 1" } }));
    expect(option("When").getByRole("textbox")).toHaveValue("0 3 * * 1");
    expect(option("When").getByText(/Default: every day at 00:00/)).toBeInTheDocument();
    type(option("When").getByRole("combobox"), "daily");
    expect(option("When").getByLabelText("When")).toHaveValue("00:00");
    type(option("When").getByRole("combobox"), "cron");
    type(option("When").getByRole("textbox"), "0 */6 * * *");
    expect((await sent()).options).toEqual({ schedule: "0 */6 * * *" });
  });
});

describe("other types", () => {
  it("offer choices, repositories and settings for each repository", async () => {
    await open();
    type(option("Which").getByRole("combobox"), "only");
    fireEvent.click(option("Listed").getByRole("checkbox", { name: "acme/web" }));
    type(option("Branches").getByRole("combobox", { name: "Branches: add a repository" }), "acme/api");
    type(option("Branches: acme/api").getByRole("textbox", { name: "Branch (acme/api)" }), "staging");
    type(option("Branches: acme/api").getByRole("combobox", { name: "Follow (acme/api)" }), "release");
    type(option("Required workflow").getByRole("textbox"), "test.yml");
    expect((await sent()).options).toEqual({
      mode: "only", list: ["acme/web"], ci_workflow: "test.yml",
      settings: { "acme/api": { target: "staging", follow: "release" } },
    });
  });

  it("show repositories carrier lost, which can be removed", async () => {
    await open(viewWith({
      list: { value: ["acme/gone", "acme/api"] }, settings: { value: { "acme/gone": { target: "x" } } },
    }));
    expect(option("Listed").getByText(/no access any more/)).toBeInTheDocument();
    fireEvent.click(option("Listed").getByRole("button", { name: "Remove acme/gone" }));
    fireEvent.click(option("Branches").getByRole("button", { name: "Remove acme/gone" }));
    expect(screen.queryByText("acme/gone")).toBeNull();
    expect((await sent()).options).toEqual({ list: ["acme/api"], settings: {} });
  });

  it("are left alone when this version does not know them", async () => {
    await open(viewWith({ mode: { type: "colour", value: "red" }, list: { value: "{{ all }}" } }));
    expect(option("Which").getByText(/This version of the UI cannot edit this option/)).toHaveTextContent('"red"');
    expect(option("Listed").getByText(/Edit it in the workflow/)).toHaveTextContent("{{ all }}");
    expect((await sent()).options).toEqual({});
  });

  it("say when nothing is stored", async () => {
    await open(viewWith({ mode: { value: null } }));
    expect(option("Which").getByRole("combobox")).toHaveDisplayValue("Not set");
    expect(option("Which").getByText(/Default: All/)).toBeInTheDocument();
    expect((await sent()).options).toEqual({});
  });
});

describe("options", () => {
  it("are not sent after they were undone", async () => {
    await open();
    type(option("Which").getByRole("combobox"), "only");
    press("Undo the change of Which");
    expect(option("Which").getByRole("combobox")).toHaveValue("auto");
    expect((await sent()).options).toEqual({});
  });

  it("of a setup that is not selected any more are not sent", async () => {
    await open();
    type(option("Which").getByRole("combobox"), "only");
    fireEvent.click(screen.getByRole("checkbox", { name: "Setup nightly" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Setup merge" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "acme/api" }));
    expect(await sent()).toEqual({ targets: ["acme/api"], options: {} });
  });

  it("shared by two setups are asked for once", async () => {
    await open();
    fireEvent.click(screen.getByRole("checkbox", { name: "Setup merge" }));
    expect(screen.getAllByRole("textbox", { name: "Required workflow" })).toHaveLength(1);
  });

  it("show at the field why a value was refused, until it changes", async () => {
    await open();
    vi.mocked(api.checkIntegrationSetups).mockRejectedValue(new Error("option 'time_zone': unknown time zone 'Mars'"));
    const zone = option("Time zone").getByRole("combobox");
    type(zone, "Mars");
    press("Check prerequisites");
    expect(await option("Time zone").findByRole("alert")).toHaveTextContent("unknown time zone 'Mars'");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(zone).toBeInvalid();
    expect(zone).toHaveAccessibleDescription(/unknown time zone/);
    type(zone, "UTC");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("of an installed setup can be changed later", async () => {
    const view = { ...viewWith({ schedule: { value: "15 4 * * *" } }, { installed: true }), suggested: false };
    vi.mocked(api.getIntegrationSetups).mockResolvedValue(view);
    vi.mocked(api.checkIntegrationSetups).mockResolvedValue(view);
    vi.mocked(api.applyIntegrationSetups).mockResolvedValue({
      setups: ["nightly"], agents: [], workflows: [{ id: "github-nightly", outcome: "updated" }], rules: [], proposals: [], open_needs: [],
    });
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><IntegrationSetups integration="github" /></SWRConfig>);
    fireEvent.click(await screen.findByRole("button", { name: "Set up or change workflows" }));
    expect(screen.getByText("Select it to change its options.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Setup nightly/ }));
    expect(option("When").getByLabelText("When")).toHaveValue("04:15");
    type(option("When").getByLabelText("When"), "05:00");
    press("Check prerequisites");
    fireEvent.click(await screen.findByRole("button", { name: "Apply changes" }));
    expect(await screen.findByRole("status")).toHaveTextContent("github-nightly was there already and was updated: its options");
    expect(api.applyIntegrationSetups).toHaveBeenCalledWith("github", {
      setups: ["nightly"], targets: [], options: { schedule: "0 5 * * *" }, propose_changes: false,
    });
  });
});

describe("options of newer backends", () => {
  const AFTER: SetupOption = { key: "after_merge_workflow", name: "Workflow to start after a merge", type: "text", default: null, value: null };
  const FIXES: SetupOption = {
    key: "merge_base_fixes", name: "Merge repairs", type: "choice", default: "no", value: "no",
    choices: [{ value: "no", name: "A person merges them" }, { value: "yes", name: "Merge them when approved" }],
  };
  const view = () => ({
    ...viewWith(), setups: [setup("bump", { options: [AFTER, FIXES] }), setup("nightly", { needs_targets: false, options: [AFTER] })],
  });

  it("name a workflow to start after a merge, once for all setups", async () => {
    await open(view());
    fireEvent.click(screen.getByRole("checkbox", { name: "Setup bump" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "acme/api" }));
    type(screen.getByRole("textbox", { name: AFTER.name }), " deploy.yml ");
    expect((await sent()).options).toEqual({ after_merge_workflow: "deploy.yml" });
  });

  it("merge repairs of the base branch only when somebody chooses it", async () => {
    await open(view(), "Setup bump");
    fireEvent.click(screen.getByRole("checkbox", { name: "acme/api" }));
    const fixes = option(FIXES.name).getByRole("combobox");
    expect(fixes).toHaveValue("no");
    expect((await sent()).options).toEqual({});
    type(fixes, "yes");
    expect((await sent()).options).toEqual({ merge_base_fixes: "yes" });
    expect(option(FIXES.name).getByText("Default: A person merges them.")).toBeInTheDocument();
    type(fixes, "no");
    expect((await sent()).options).toEqual({});
  });
});

describe("repositories", () => {
  it("are asked for only when a selected setup needs them", async () => {
    await open();
    expect(screen.queryByRole("group", { name: "Repositories" })).toBeNull();
    expect(screen.getByRole("button", { name: "Check prerequisites" })).toBeEnabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Setup review" }));
    expect(screen.getByRole("group", { name: "Repositories" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check prerequisites" })).toBeDisabled();
  });

  it("each have a row that says what happens there", async () => {
    const fork = (target: string | null, detail: string) => need({ key: "forks", title: "Fork", required: false, target, detail });
    await open(viewWith({}, { needs: [
      fork("acme/api", "carrier moves the branch."), fork("acme/web", "carrier opens a pull request."),
      { ...fork(null, "GitHub lists nothing of a."), status: "user" }, { ...fork(null, "GitHub lists nothing of b."), status: "user" },
    ] }));
    press("Check prerequisites");
    const rows = within(await screen.findByRole("list", { name: "Prerequisites" })).getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent(/acme\/api.*Good to know.*moves the branch/);
    expect(rows[1]).toHaveTextContent(/acme\/web.*Good to know.*opens a pull request/);
    expect(rows[3]).toHaveTextContent("nothing of b");
  });

  it("are not reported complete while one setup lacks something", () => {
    const lacking = need({ status: "user", target: "acme/fork" });
    const setups = [setup("a", { needs: [need()] }), setup("b", { needs: [lacking] })];
    expect(needsOf(setups, ["a", "b"])).toEqual([lacking]);
    expect(needsOf(setups, ["a"])).toEqual([need()]);
  });
});
