/** The script library: search, who uses a script, the AI search, and what is known of an open script. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual, request: vi.fn(), listScriptSummaries: vi.fn(), deleteScript: vi.fn(async () => undefined), fetchLlmProviders: vi.fn(),
  };
});

import { ApiError, fetchLlmProviders, listScriptSummaries, request } from "@/lib/api";
import { LibrarySearchSettings } from "../admin/LibrarySearchSettings";
import { LibraryPanel } from "../panels/LibraryPanel";
import { ShellNavContext, useShellNav, type ShellNav } from "../shell/nav";
import { ScriptFacts } from "./ScriptFacts";

type Routes = Record<string, (init?: RequestInit) => unknown>;
let routes: Routes;
const SCRIPTS = [
  { id: "csv", name: "CSV to JSON", description: "Reads a table", code_length: 1 },
  { id: "mail", name: "Mail", description: "Sends a mail", code_length: 1 },
];

beforeEach(() => {
  vi.clearAllMocks();
  routes = {};
  vi.mocked(listScriptSummaries).mockResolvedValue(SCRIPTS as never);
  vi.mocked(request).mockImplementation(async (path, init) => {
    const answer = routes[`${init?.method ?? "GET"} ${path}`];
    if (!answer) throw new ApiError(404, "Not Found");
    return answer(init) as never;
  });
});

const fresh = (ui: React.ReactNode) => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>;

const openItem = vi.fn();
function WithNav({ children }: { children: React.ReactNode }) {
  const nav: ShellNav = { ...useShellNav(), openItem };
  return <ShellNavContext.Provider value={nav}>{children}</ShellNavContext.Provider>;
}

function showPanel() {
  const onOpen = vi.fn();
  render(fresh(<WithNav><LibraryPanel onClose={vi.fn()} onOpen={onOpen} onNew={vi.fn()} /></WithNav>));
  return onOpen;
}

describe("search", () => {
  const search = (text: string) => fireEvent.change(screen.getByLabelText("Search scripts"), { target: { value: text } });

  it("is done by the server, and shows the matching line", async () => {
    routes["GET /scripts?view=summary&search=csv.reader"] = () => [
      { ...SCRIPTS[0], match: { fields: ["code"], line: 12, excerpt: "rows = csv.reader(f)" } },
    ];
    const onOpen = showPanel();
    await screen.findByRole("button", { name: "Mail" });
    search("csv.reader");
    const line = await screen.findByText("rows = csv.reader(f)");
    expect(line).toHaveTextContent("line 12:");
    expect(screen.queryByRole("button", { name: "Mail" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "CSV to JSON" }));
    expect(onOpen).toHaveBeenCalledWith("csv");
  });

  it("covers name and description when an older backend ignores it", async () => {
    routes["GET /scripts?view=summary&search=sends"] = () => SCRIPTS;
    showPanel();
    await screen.findByRole("button", { name: "Mail" });
    search("sends");
    await waitFor(() => expect(screen.queryByRole("button", { name: "CSV to JSON" })).toBeNull());
    expect(screen.getByRole("button", { name: "Mail" })).toBeInTheDocument();
  });

  it("says so when nothing contains the words", async () => {
    routes["GET /scripts?view=summary&search=zzz"] = () => [];
    showPanel();
    search("zzz");
    expect(await screen.findByText("No script contains “zzz”.")).toBeInTheDocument();
  });
});

describe("workflows using a script", () => {
  it("are counted on the card and listed on focus, private ones as a number", async () => {
    routes["GET /statistics/scripts"] = () => ({ scripts: [
      { id: "csv", workflow_count: 3, workflows: [{ id: "w1", name: "Import" }], hidden_workflows: 2 },
      { id: "mail", workflow_count: 0, workflows: [], hidden_workflows: 0 },
    ] });
    showPanel();
    const count = await screen.findByRole("button", { name: "3 workflows" });
    expect(screen.getByText("Not used")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Workflows using this script" })).toBeNull();
    fireEvent.focus(count);
    const list = screen.getByRole("list", { name: "Workflows using this script" });
    expect(within(list).getByText("+2 private")).toBeInTheDocument();
    fireEvent.click(within(list).getByRole("button", { name: "Import" }));
    expect(openItem).toHaveBeenCalledWith({ kind: "workflow", id: "w1" });
    fireEvent.keyDown(count, { key: "Escape" });
    expect(screen.queryByRole("list", { name: "Workflows using this script" })).toBeNull();
  });

  it("are not mentioned by an older backend", async () => {
    showPanel();
    await screen.findByRole("button", { name: "Mail" });
    expect(screen.queryByText("Not used")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the AI search", () => {
  it("is only offered when a model is configured", async () => {
    routes["GET /scripts/ai-search"] = () => ({ available: false, reason: "no model" });
    showPanel();
    await screen.findByRole("button", { name: "Mail" });
    expect(screen.queryByRole("button", { name: "AI search" })).toBeNull();
  });

  it("answers with scripts and their reason, and sends the earlier messages with a follow-up", async () => {
    routes["GET /scripts/ai-search"] = () => ({ available: true, reason: null });
    const asked: unknown[] = [];
    routes["POST /scripts/ai-search"] = (init) => {
      asked.push(JSON.parse(String(init?.body)).messages);
      return { answer: "This one.", scripts: [{ ...SCRIPTS[0], why: "It reads tables" }] };
    };
    const onOpen = showPanel();
    fireEvent.click(await screen.findByRole("button", { name: "AI search" }));
    const ask = async (text: string) => {
      fireEvent.change(screen.getByLabelText("Describe the script"), { target: { value: text } });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Ask" })); });
    };
    await ask("read a table");
    fireEvent.click(await screen.findByRole("button", { name: /It reads tables/ }));
    expect(onOpen).toHaveBeenCalledWith("csv");
    await ask("and mails?");
    expect(asked[1]).toEqual([
      { role: "user", content: "read a table" }, { role: "assistant", content: "This one." }, { role: "user", content: "and mails?" },
    ]);
  });

  it("shows why it failed and gives the question back", async () => {
    routes["GET /scripts/ai-search"] = () => ({ available: true, reason: null });
    routes["POST /scripts/ai-search"] = () => { throw new ApiError(502, "The model is overloaded"); };
    showPanel();
    fireEvent.click(await screen.findByRole("button", { name: "AI search" }));
    fireEvent.change(screen.getByLabelText("Describe the script"), { target: { value: "read a table" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The model is overloaded");
    expect(screen.getByLabelText("Describe the script")).toHaveValue("read a table");
  });
});

describe("the facts of an open script", () => {
  it("name the creator, the last use and the backup", async () => {
    routes["GET /statistics/scripts/csv"] = () => ({
      recorded_since: "2026-01-01T00:00:00Z", id: "csv", workflow_count: 1, workflows: [{ id: "w1", name: "Import" }], hidden_workflows: 0,
      creator: { id: "u", name: "Ann" }, created_at: null, last_used_at: null,
    });
    routes["GET /backup-state?kind=script"] = () => ({ enabled: true, items: { script: {
      csv: { state: "carrier_only", reason: "private", repo_name: null, path: null, synced_at: null },
    } } });
    render(fresh(<ScriptFacts id="csv" version={1} />));
    expect(await screen.findByText(/Created by Ann/)).toBeInTheDocument();
    expect(screen.getByText(/Not used since/)).toBeInTheDocument();
    expect(await screen.findByText("Carrier only: private scripts are not backed up")).toBeInTheDocument();
  });

  it("are left out entirely by an older backend", async () => {
    render(fresh(<ScriptFacts id="csv" version={1} />));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.queryByTestId("script-facts")).toBeNull();
  });
});

describe("the search model setting", () => {
  const section = (search_llm: unknown, version = 4) => ({ value: { search_llm }, version, updated_at: null, updated_by: null });
  beforeEach(() => {
    vi.mocked(fetchLlmProviders).mockResolvedValue({
      providers: [{ name: "anthropic", default_model: "small" }], default_provider: "anthropic", names: ["anthropic", "backup"],
    } as never);
  });

  it("stores provider and model against the version that was read", async () => {
    let body: unknown;
    routes["GET /settings/library"] = () => section(null);
    routes["PUT /settings/library"] = (init) => {
      body = JSON.parse(String(init?.body));
      return section({ provider: "anthropic", model: "tiny" }, 5);
    };
    render(fresh(<LibrarySearchSettings />));
    await screen.findByRole("option", { name: "backup" });
    fireEvent.change(screen.getByLabelText("Provider"), { target: { value: "anthropic" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "tiny" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(body).toEqual({ value: { search_llm: { provider: "anthropic", model: "tiny" } }, version: 4 }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
  });

  it("offers the current setting when somebody else saved meanwhile", async () => {
    routes["GET /settings/library"] = () => section({ provider: "anthropic", model: null });
    routes["PUT /settings/library"] = () => { throw new ApiError(409, "Changed by somebody else"); };
    render(fresh(<LibrarySearchSettings />));
    fireEvent.change(await screen.findByLabelText("Provider"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Changed by somebody else");
    expect(screen.getByRole("button", { name: "Load the current setting" })).toBeInTheDocument();
  });

  it("is not there on an older backend", async () => {
    const { container } = render(fresh(<LibrarySearchSettings />));
    await waitFor(() => expect(request).toHaveBeenCalled());
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });
});
