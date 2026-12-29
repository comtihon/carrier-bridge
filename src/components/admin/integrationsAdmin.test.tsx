import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getGitHubSettings: vi.fn(), getSentrySettings: vi.fn(), getGbrainSettings: vi.fn(),
    deleteSentrySettings: vi.fn(async () => undefined),
    checkSentryHealth: vi.fn(async () => ({ status: "ok", detail: null })),
    getIntegrationDependents: vi.fn(), setIntegrationEnabled: vi.fn(),
    fetchWorkflows: vi.fn(async () => []),
    listBrains: vi.fn(async () => ({ brains: [], can_configure: true, legacy: false, unknown: false })),
  };
});
vi.mock("./SentryAdmin", () => ({ SentryAdmin: () => <p>Sentry page</p> }));
vi.mock("./GitHubAdmin", () => ({ GitHubAdmin: () => <p>GitHub page</p> }));
vi.mock("./GbrainAdmin", () => ({ GbrainAdmin: () => <p>gbrain page</p> }));

import * as api from "@/lib/api";
import type { CurrentUser } from "@/lib/api";
import type { IntegrationDependents, WorkflowDefinition } from "@/lib/types";
import { AdminView, type AdminTab } from "./AdminView";
import { GeneralAdmin, GeneralSection } from "./GeneralAdmin";

const SUPER: CurrentUser = { sub: "u", name: "Root", is_admin: true, is_super_admin: true, auth_enabled: true, team: null };
const off = { configured: false, source: null, env_configured: false, editable: true, status: "not_configured", detail: null };
const ui = { ...off, configured: true, source: "ui", status: "ok" };
const env = { ...ui, source: "env", env_configured: true };
const dependents = (name: string, over: Partial<IntegrationDependents> = {}): IntegrationDependents =>
  ({ name, configured: true, enabled: true, deletable: true, workflows: [], agents: [], ...over });

function setup(states: { github?: object; sentry?: object; gbrain?: object }) {
  vi.mocked(api.getGitHubSettings).mockResolvedValue((states.github ?? off) as never);
  vi.mocked(api.getSentrySettings).mockResolvedValue((states.sentry ?? off) as never);
  vi.mocked(api.getGbrainSettings).mockResolvedValue((states.gbrain ?? off) as never);
}

function Admin({ start }: { start: AdminTab }) {
  const [tab, setTab] = useState<AdminTab>(start);
  return <AdminView me={SUPER} tab={tab} onTabChange={setTab} onClose={() => {}} />;
}
const show = (start: AdminTab) =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Admin start={start} /></SWRConfig>);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getIntegrationDependents).mockResolvedValue(null);
  vi.mocked(api.fetchWorkflows).mockResolvedValue([]);
});

describe("Administration tabs", () => {
  it("has one tab for all integrations, in the agreed order, each tab explained", () => {
    setup({});
    show("general");
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["General", "Users", "Teams", "Login script", "Integrations", "Apps", "Repositories"]);
    const said = tabs.map((tab) => { fireEvent.click(tab); return screen.getByTestId("admin-explanation").textContent; });
    expect(said.every(Boolean)).toBe(true);
    expect(new Set(said).size).toBe(tabs.length);
  });

  it("opens the old GitHub, Sentry and gbrain tabs as pages of Integrations", () => {
    setup({});
    for (const [tab, page] of [["github", "GitHub page"], ["sentry", "Sentry page"], ["gbrain", "gbrain page"]] as const) {
      const { unmount } = show(tab);
      expect(screen.getByText(page)).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Integrations" })).toHaveAttribute("aria-selected", "true");
      unmount();
    }
  });

  it("shows the sections other parts add to General", () => {
    render(<GeneralAdmin sections={[{ id: "x", Section: () => <GeneralSection title="Chat" description="What runs it"><p>body</p></GeneralSection> }]} />);
    expect(within(screen.getByRole("region", { name: "Chat" })).getByText("body")).toBeInTheDocument();
  });
});

describe("Integrations", () => {
  it("shows the active ones and offers the others under New integration", async () => {
    setup({ sentry: ui, gbrain: env });
    show("integrations");
    const sentry = await screen.findByTestId("integration-sentry");
    expect(sentry).toHaveTextContent("Connected");
    expect(screen.queryByTestId("integration-github")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New integration" }));
    const dialog = screen.getByRole("dialog", { name: "New integration" });
    expect(within(dialog).queryByRole("button", { name: /^Sentry/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: /^GitHub/ }));
    expect(screen.getByText("GitHub page")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "All integrations" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Sentry" }));
    expect(screen.getByText("Sentry page")).toBeInTheDocument();
  });

  it("hides what the backend or the deployment does not allow", async () => {
    setup({ sentry: ui, gbrain: env });
    show("integrations");
    const gbrain = await screen.findByTestId("integration-gbrain");
    expect(gbrain).toHaveTextContent("Managed by the deployment");
    expect(within(gbrain).queryByRole("button", { name: "Delete gbrain" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete Sentry" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Turn/ })).toBeNull();
  });

  it("deletes after listing what depends on it and typing the name", async () => {
    setup({ sentry: ui });
    vi.mocked(api.fetchWorkflows).mockResolvedValue([
      { id: "a", name: "Triage", description: "", steps: [{ id: "t", type: "sentry_trigger" }] },
      { id: "b", name: "Unrelated", description: "", steps: [{ id: "t", type: "http" }] },
    ] as unknown as WorkflowDefinition[]);
    show("integrations");
    fireEvent.click(await screen.findByRole("button", { name: "Delete Sentry" }));
    const dialog = screen.getByRole("dialog", { name: "Delete Sentry?" });
    expect(await within(dialog).findByText("Triage")).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent("Unrelated");
    const confirm = within(dialog).getByRole("button", { name: "Delete" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "sentr" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Sentry" } });
    setup({});
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByTestId("integration-sentry")).toBeNull());
    expect(api.deleteSentrySettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("turns one off and on where the backend can", async () => {
    setup({ sentry: ui });
    vi.mocked(api.getIntegrationDependents).mockImplementation(async (name) =>
      (name === "sentry" ? dependents(name, { workflows: [{ id: "a", name: "Triage", reason: "Sentry trigger" }] }) : null));
    show("integrations");
    fireEvent.click(await screen.findByRole("button", { name: "Turn off Sentry" }));
    const dialog = screen.getByRole("dialog", { name: "Turn off Sentry?" });
    expect(await within(dialog).findByText("Triage")).toBeInTheDocument();
    vi.mocked(api.getIntegrationDependents).mockImplementation(async (name) => (name === "sentry" ? dependents(name, { enabled: false }) : null));
    fireEvent.click(within(dialog).getByRole("button", { name: "Turn off" }));
    expect(await screen.findByText("Turned off")).toBeInTheDocument();
    expect(api.setIntegrationEnabled).toHaveBeenCalledWith("sentry", false);
    fireEvent.click(screen.getByRole("button", { name: "Turn on Sentry" }));
    await waitFor(() => expect(api.setIntegrationEnabled).toHaveBeenLastCalledWith("sentry", true));
  });
});
