import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listAgents: vi.fn(),
    fetchWorkflows: vi.fn(),
    listConnectedApps: vi.fn(),
    lookupAppConnection: vi.fn(),
    approveAppConnection: vi.fn(),
    denyAppConnection: vi.fn(async () => undefined),
    createAppKey: vi.fn(),
    disconnectApp: vi.fn(async () => undefined),
    updateConnectedApp: vi.fn(),
  };
});

import * as api from "@/lib/api";
import type { AgentDefinition, AppConnection, ConnectedApp } from "@/lib/api";
import { parseConnectAppHash } from "@/lib/connectedApps";
import { AppsAdmin } from "./admin/AppsAdmin";
import { ApproveAppDialog, CreateAppKeyDialog, useConnectAppDeepLink } from "./AppDialogs";

const agent = (id: string, fields: Partial<AgentDefinition> = {}) =>
  ({ id, name: id, protocol: "acp", default_runtime: "runner", ...fields }) as AgentDefinition;

const connection: AppConnection = {
  id: "c1", kind: "immich", name: "Home photos", url: "https://photos.test", version: "v4",
  request_ip: "203.0.113.7", created_at: new Date().toISOString(), expires_at: null,
};

const app: ConnectedApp = {
  id: "immich-0123456789", kind: "immich", name: "Home photos", url: "https://photos.test", version: "v4",
  workflows: ["immich-0123456789-chat"], agents: ["immich-0123456789-claude"], connected: true,
  key_expires_at: null, owner_name: "Me", created_at: null, last_seen: null,
};

const link = { id: "c1", code: "482913" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listAgents).mockResolvedValue([
    agent("claude"), agent("codex"), agent("pod", { default_runtime: "docker" }),
    agent("poll", { protocol: "http-poll" }), agent("immich-0123456789-claude"),
  ]);
  vi.mocked(api.fetchWorkflows).mockResolvedValue([
    { id: "immich-0123456789-chat", name: "Chat" }, { id: "mine", name: "Mine" },
  ] as Awaited<ReturnType<typeof api.fetchWorkflows>>);
  vi.mocked(api.listConnectedApps).mockResolvedValue([app]);
  vi.mocked(api.lookupAppConnection).mockResolvedValue(connection);
  vi.mocked(api.approveAppConnection).mockResolvedValue(app);
  vi.mocked(api.createAppKey).mockResolvedValue({ app, key: "carrier_abc" });
  vi.mocked(api.updateConnectedApp).mockResolvedValue(app);
});

describe("the connect link", () => {
  it("is only what carrier sends", () => {
    expect(parseConnectAppHash("#connect-app=abc123.482913")).toEqual({ id: "abc123", code: "482913" });
    for (const hash of ["", "#connect-app=abc", "#connect-app=../x.482913", "#approve-runner"]) {
      expect(parseConnectAppHash(hash)).toBeNull();
    }
  });

  it("opens the dialog and clears the hash", () => {
    window.history.replaceState(null, "", "/#connect-app=c1.482913");
    const onOpen = vi.fn();
    renderHook(() => useConnectAppDeepLink(onOpen));
    expect(onOpen).toHaveBeenCalledWith(link);
    expect(window.location.hash).toBe("");
  });
});

describe("ApproveAppDialog", () => {
  it("shows who asks and the number, then approves with the chosen agents", async () => {
    render(<ApproveAppDialog link={link} onClose={vi.fn()} />);

    const details = await screen.findByTestId("connection-details");
    expect(api.lookupAppConnection).toHaveBeenCalledWith("c1", "482913");
    expect(details).toHaveTextContent("Home photos");
    expect(details).toHaveTextContent("https://photos.test");
    expect(details).toHaveTextContent("203.0.113.7");
    expect(screen.getByTestId("connect-code")).toHaveTextContent("482913");

    fireEvent.click(await screen.findByRole("checkbox", { name: /codex/ }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await screen.findByText(/Connected/);
    expect(api.approveAppConnection).toHaveBeenCalledWith("c1", { code: "482913", agents: ["claude"] });
  });

  it("denies", async () => {
    render(<ApproveAppDialog link={link} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Deny" }));
    await screen.findByText(/will not be connected/);
    expect(api.approveAppConnection).not.toHaveBeenCalled();
  });

  it("says when the link is no longer good", async () => {
    vi.mocked(api.lookupAppConnection).mockRejectedValue(new Error("No app is waiting"));
    render(<ApproveAppDialog link={link} onClose={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No app is waiting");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("needs an agent", async () => {
    vi.mocked(api.listAgents).mockResolvedValue([]);
    render(<ApproveAppDialog link={link} onClose={vi.fn()} />);
    await screen.findByText(/Connect a machine/);
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
  });
});

it("shows a new key once", async () => {
  render(<CreateAppKeyDialog onClose={vi.fn()} />);
  await screen.findByRole("checkbox", { name: /claude/ });
  fireEvent.click(screen.getByRole("button", { name: "Create key" }));
  expect(await screen.findByTestId("app-key")).toHaveTextContent("carrier_abc");
  expect(api.createAppKey).toHaveBeenCalledWith({ kind: "immich", agents: ["claude", "codex"] });
});

describe("AppsAdmin", () => {
  const renderApps = async () => {
    render(<SWRConfig value={{ provider: () => new Map() }}><AppsAdmin /></SWRConfig>);
    return screen.findByRole("listitem", { name: "Home photos" });
  };

  it("disconnects an app after a confirmation", async () => {
    const row = await renderApps();
    fireEvent.click(within(row).getByRole("button", { name: "Disconnect Home photos" }));
    expect(api.disconnectApp).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(api.disconnectApp).toHaveBeenCalledWith(app.id));
  });

  it("changes what an app may start", async () => {
    const row = await renderApps();
    fireEvent.click(within(row).getByRole("button", { name: /Choose workflows/ }));
    fireEvent.click(await within(row).findByRole("checkbox", { name: "Mine" }));
    fireEvent.click(within(row).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateConnectedApp).toHaveBeenCalledWith(app.id, {
      workflows: ["immich-0123456789-chat", "mine"], agents: ["immich-0123456789-claude"],
    }));
  });
});
