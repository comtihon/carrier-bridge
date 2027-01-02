import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => ({
  ...await vi.importActual<typeof import("@/lib/api")>("@/lib/api"),
  fetchLlmProviders: vi.fn(async () => ({ providers: [{ name: "acme", default_model: "acme-1" }], default_provider: "acme", names: ["acme", "other"] })),
  listAgentSummaries: vi.fn(async () => [{ id: "helper", name: "Helper" }]),
  listRunners: vi.fn(async () => [{ id: "box", name: "Box", online: true, agents: ["codex", "claude"], default_agent: "claude" }]),
  listRuntimePools: vi.fn(async () => []),
  listTeams: vi.fn(async () => [{ id: "t1", name: "Sales", members: [] }, { id: "t2", name: "Product", members: [] }]),
  listUsers: vi.fn(async () => Array.from({ length: 30 }, (_, i) => ({ sub: `u${i}`, name: `User ${i}`, email: null, team_id: null, team_name: null }))),
}));
vi.mock("@/lib/chatApi", async () => ({
  ...await vi.importActual<typeof import("@/lib/chatApi")>("@/lib/chatApi"),
  getChatSettings: vi.fn(), saveChatSettings: vi.fn(), listChatTools: vi.fn(), getAllChatUsage: vi.fn(),
}));

import { ApiError } from "@/lib/api";
import * as chat from "@/lib/chatApi";
import type { ChatSettings } from "@/lib/chatApi";
import { GeneralAdmin } from "../GeneralAdmin";
import { ChatSettingsSection } from "./ChatSettingsSection";

const stored: ChatSettings = {
  engine: { kind: "llm", provider: null, model: null },
  teams: [{ team_id: "t1", engine: null, tools: ["mcp:brain"], caps: { period: "month", messages: 100, tokens: null, cost_usd: null } }],
  users: [], prices: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(chat.getChatSettings).mockResolvedValue({ value: stored, version: 3 });
  vi.mocked(chat.saveChatSettings).mockImplementation(async (value, version) => ({ value, version: version + 1 }));
  vi.mocked(chat.listChatTools).mockResolvedValue([
    { id: "workflows", tools: [{ name: "list_workflows" }, { name: "run_workflow" }] }, { id: "mcp:brain", tools: [] },
  ]);
  vi.mocked(chat.getAllChatUsage).mockResolvedValue([{
    scope: "team", id: "t1", name: "Sales", period: "month", resets_at: "2030-01-01T00:00:00Z", part: 0.41, state: "ok",
    caps: stored.teams[0].caps, used: { messages: 41, tokens: 5, cost_usd: 0 },
  }]);
});

const show = (what = <GeneralAdmin />) => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{what}</SWRConfig>);
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save chat settings" }));
/** One section: the others on the page load and fail on their own. */
const part = (name: string) => within(screen.getByRole("region", { name }));

describe("Administration > General > Chat", () => {
  it("is not there on a backend without it", async () => {
    vi.mocked(chat.getChatSettings).mockRejectedValue(new ApiError(404, "Not Found"));
    const { container } = show(<ChatSettingsSection />);
    await waitFor(() => expect(chat.getChatSettings).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("chooses what runs the chat, and wants it complete", async () => {
    show();
    const runsOn = await screen.findByLabelText("Runs on");
    fireEvent.change(runsOn, { target: { value: "runtime" } });
    save();
    expect(await part("Chat").findByRole("alert")).toHaveTextContent("choose a machine or a pool");
    expect(chat.saveChatSettings).not.toHaveBeenCalled();
    await screen.findByRole("option", { name: "Box" });
    fireEvent.change(screen.getByLabelText("Machine or pool"), { target: { value: "runner:box" } });
    fireEvent.change(screen.getByLabelText("Agent on it"), { target: { value: "codex" } });
    save();
    await waitFor(() => expect(chat.saveChatSettings).toHaveBeenCalledWith(
      { ...stored, engine: { kind: "runtime", runner_id: "box", acp_agent: "codex", model: null } }, 3));
  });

  it("lists only teams with a setting, shows their use next to the limit and edits both", async () => {
    show();
    await screen.findByText("Sales");
    expect(screen.queryByText("Product")).toBeNull();
    expect(await screen.findByText(/41 of 100 messages this month/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Sales/ }));
    expect(screen.getByText(/Used this month: 41 of 100 messages \(41%\)/)).toBeInTheDocument();
    expect(await screen.findByLabelText("brain (MCP server)")).toBeChecked();
    fireEvent.click(screen.getByLabelText("list_workflows"));
    fireEvent.change(part("Teams").getByLabelText("Messages"), { target: { value: "200" } });
    save();
    await waitFor(() => expect(chat.saveChatSettings).toHaveBeenCalledWith({
      ...stored, teams: [{ ...stored.teams[0], tools: ["mcp:brain", "list_workflows"], caps: { ...stored.teams[0].caps, messages: 200 } }],
    }, 3));
  });

  it("adds a user through a picker that finds them among many", async () => {
    show();
    await screen.findByText("Sales");
    expect(screen.queryByText("User 27")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add user" }));
    fireEvent.change(screen.getByLabelText("Find a user"), { target: { value: "27" } });
    fireEvent.click(await screen.findByRole("button", { name: "User 27" }));
    fireEvent.click(part("Users").getByLabelText("The same as the team"));
    save();
    await waitFor(() => expect(chat.saveChatSettings).toHaveBeenCalledWith(
      { ...stored, users: [{ user_id: "u27", tools: [], caps: null }] }, 3));
  });

  it("has the rules for work where the backend has them, and saves no empty number as 0", async () => {
    const work = { max_running: 3, approve_plan: false };
    vi.mocked(chat.getChatSettings).mockResolvedValue({ value: { ...stored, work }, version: 3 });
    show();
    const most = await screen.findByLabelText(/^Works at the same time in one chat/);
    expect(most).toHaveValue(3);
    fireEvent.click(part("Work").getByRole("checkbox"));
    for (const value of ["", "21"]) {
      fireEvent.change(most, { target: { value } });
      save();
      expect(most).toBeInvalid();
    }
    expect(chat.saveChatSettings).not.toHaveBeenCalled();
    fireEvent.change(most, { target: { value: "0" } });
    save();
    await waitFor(() => expect(chat.saveChatSettings).toHaveBeenCalledWith(
      { ...stored, work: { max_running: 0, approve_plan: true } }, 3));
  });

  it("says nothing of work on a backend without it", async () => {
    show();
    await screen.findByText("Sales");
    expect(screen.queryByRole("region", { name: "Work" })).toBeNull();
  });

  it("keeps the form when somebody else saved meanwhile", async () => {
    vi.mocked(chat.saveChatSettings).mockRejectedValue(new ApiError(409, "Changed since version 3"));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Add price" }));
    fireEvent.change(screen.getByLabelText("Model", { selector: "[role=group] input" }), { target: { value: "acme-1" } });
    save();
    expect(await part("Chat").findByRole("alert")).toHaveTextContent("Somebody else saved these settings meanwhile");
    expect(screen.getByRole("group", { name: "Price of acme-1" })).toBeInTheDocument();
    vi.mocked(chat.getChatSettings).mockResolvedValue({ value: stored, version: 4 });
    fireEvent.click(screen.getByRole("button", { name: /Load the stored settings/ }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Price of acme-1" })).toBeNull());
  });
});
