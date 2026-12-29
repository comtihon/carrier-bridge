import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listDefinitionRepos: vi.fn(),
    createDefinitionRepo: vi.fn(),
    updateDefinitionRepo: vi.fn(),
    deleteDefinitionRepo: vi.fn(async () => undefined),
    syncDefinitionRepo: vi.fn(),
    rotateDefinitionRepoWebhookSecret: vi.fn(),
    listTeams: vi.fn(),
    listUsers: vi.fn(),
  };
});

import * as api from "@/lib/api";
import type { CurrentUser, DefinitionRepo, DefinitionRepoWrite } from "@/lib/api";
import { DefinitionReposAdmin } from "./DefinitionReposAdmin";
import { DefinitionRepoForm } from "./DefinitionRepoForm";
import { AdminView } from "./AdminView";

const SUPER: CurrentUser = { sub: "u-root", name: "Root", is_admin: true, is_super_admin: true, auth_enabled: true, team: null };

function repo(over: Partial<DefinitionRepo> = {}): DefinitionRepo {
  return {
    id: "shared", name: "Shared agents", url: "https://git.example.com/org/defs.git", ref: "main", path: "carrier",
    mode: "read_only", visibility: "team", team_id: "t-alpha", owner_id: null, trusted: true, prune: true,
    enabled: true, poll_interval_s: 300, auth: { kind: "token", username: "x-access-token", token_set: true },
    webhook_url: "https://carrier.example.com/api/v1/webhooks/definition-repos/shared",
    status: {
      state: "error", commit: "0123456789abcdef", synced_at: new Date(Date.now() - 3 * 60_000).toISOString(),
      error: "fetch failed: host unreachable", counts: { agents: 3, workflows: 2, pools: 0, runners: 1 },
      problems: [{ path: "workflows/bad.yaml", error: "python steps need a trusted repository" }],
    },
    ...over,
  };
}

function renderAdmin() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <DefinitionReposAdmin me={SUPER} />
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listDefinitionRepos).mockResolvedValue([repo()]);
  vi.mocked(api.listTeams).mockResolvedValue([{ id: "t-alpha", name: "Alpha", members: [] }]);
  vi.mocked(api.listUsers).mockResolvedValue([]);
});

describe("Repositories tab", () => {
  it("is offered to super admins only", () => {
    const { unmount } = render(<AdminView me={SUPER} tab="users" onTabChange={() => {}} onClose={() => {}} />);
    expect(screen.getByRole("tab", { name: /Repositories/ })).toBeInTheDocument();
    unmount();
    const { container } = render(
      <AdminView me={{ ...SUPER, is_admin: false, is_super_admin: false }} tab="repositories" onTabChange={() => {}} onClose={() => {}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("DefinitionReposAdmin list", () => {
  it("shows settings, status, counts and problems", async () => {
    renderAdmin();
    const row = await screen.findByTestId("repo-shared");
    expect(within(row).getByText("Shared agents")).toBeInTheDocument();
    expect(within(row).getByText("https://git.example.com/org/defs.git")).toBeInTheDocument();
    expect(within(row).getByText("main · carrier")).toBeInTheDocument();
    expect(within(row).getByText("read-only")).toBeInTheDocument();
    expect(within(row).getByText("trusted")).toBeInTheDocument();
    await waitFor(() => expect(within(row).getByText("team: Alpha")).toBeInTheDocument());
    expect(within(row).getByTestId("repo-state")).toHaveTextContent("error");
    expect(within(row).getByText("0123456")).toBeInTheDocument();
    expect(within(row).getByText("3 min ago")).toBeInTheDocument();
    expect(within(row).getByText("3 agents · 2 workflows · 1 runner")).toBeInTheDocument();

    fireEvent.click(within(row).getByRole("button", { name: "1 problem" }));
    const details = screen.getByTestId("repo-details-shared");
    expect(within(details).getByText("workflows/bad.yaml")).toBeInTheDocument();
    expect(within(details).getByText("python steps need a trusted repository")).toBeInTheDocument();
    expect(within(details).getByText("fetch failed: host unreachable")).toBeInTheDocument();
  });

  it("syncs now and reloads", async () => {
    vi.mocked(api.syncDefinitionRepo).mockResolvedValue({ state: "ok" });
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Sync Shared agents now" }));
    await waitFor(() => expect(api.syncDefinitionRepo).toHaveBeenCalledWith("shared"));
    await waitFor(() => expect(api.listDefinitionRepos).toHaveBeenCalledTimes(2));
  });

  it("deletes with keep_items when asked to detach", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Delete Shared agents" }));
    const dialog = screen.getByRole("alertdialog", { name: "Delete Shared agents" });
    fireEvent.click(within(dialog).getByLabelText(/Keep items \(detach\)/));
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(api.deleteDefinitionRepo).toHaveBeenCalledWith("shared", true));
  });

  it("shows the webhook secret once after rotating it", async () => {
    vi.mocked(api.rotateDefinitionRepoWebhookSecret).mockResolvedValue({ webhook_secret: "whsec-unit-test" });
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Show details of Shared agents" }));
    fireEvent.click(screen.getByRole("button", { name: /Rotate webhook secret/ }));
    const box = await screen.findByTestId("webhook-secret-box");
    expect(within(box).getByTestId("webhook-secret")).toHaveTextContent("whsec-unit-test");
    expect(within(box).getByText("https://carrier.example.com/api/v1/webhooks/definition-repos/shared")).toBeInTheDocument();
    expect(within(box).getByText(/X-Hub-Signature-256/)).toBeInTheDocument();
    expect(within(box).getByText(/X-Gitlab-Token/)).toBeInTheDocument();
    fireEvent.click(within(box).getByRole("button", { name: "I have copied it" }));
    expect(screen.queryByTestId("webhook-secret-box")).not.toBeInTheDocument();
  });

  it("creates a repository and shows its webhook secret", async () => {
    vi.mocked(api.listDefinitionRepos).mockResolvedValue([]);
    vi.mocked(api.createDefinitionRepo).mockImplementation(async (body) => ({
      ...repo({ id: body.id ?? "x", name: body.name, webhook_url: null }), webhook_secret: "whsec-new",
    }));
    renderAdmin();
    await screen.findByText("No definition repositories yet.");
    fireEvent.click(screen.getByRole("button", { name: /Add repository/ }));
    const form = screen.getByRole("form", { name: "Add repository" });
    fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Market" } });
    fireEvent.change(within(form).getByLabelText("ID"), { target: { value: "market" } });
    fireEvent.change(within(form).getByLabelText("URL"), { target: { value: "https://git.example.com/org/market.git" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add repository" }));
    await waitFor(() => expect(api.createDefinitionRepo).toHaveBeenCalled());
    expect(vi.mocked(api.createDefinitionRepo).mock.calls[0][0]).toMatchObject({
      id: "market", name: "Market", ref: "main", mode: "read_only", visibility: "public", auth: { kind: "none" },
    });
    const box = await screen.findByTestId("webhook-secret-box");
    expect(within(box).getByTestId("webhook-secret")).toHaveTextContent("whsec-new");
    expect(within(box).getByText(/\/api\/v1\/webhooks\/definition-repos\/market$/)).toBeInTheDocument();
  });
});

describe("DefinitionRepoForm", () => {
  function renderForm(existing: DefinitionRepo | null, onSave = vi.fn(async (_: DefinitionRepoWrite) => {})) {
    render(
      <DefinitionRepoForm repo={existing} meSub="u-root" teams={[{ id: "t-alpha", name: "Alpha", members: [] }]}
        users={[]} onSave={onSave} onCancel={() => {}} />,
    );
    return onSave;
  }

  it("keeps a stored token when the field stays empty, and replaces it when typed", async () => {
    const onSave = renderForm(repo());
    expect(screen.getByTestId("secret-state-Token")).toHaveTextContent("set");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].auth).toEqual({ kind: "token", username: "x-access-token" });

    const tokenSource = screen.getByRole("radiogroup", { name: "Token source" });
    fireEvent.click(within(tokenSource).getByLabelText("Secret Manager ref"));
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "projects/p/secrets/git/versions/latest" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.calls[1][0].auth).toEqual({
      kind: "token", username: "x-access-token", token: { secret_ref: "projects/p/secrets/git/versions/latest" },
    });
  });

  it("connects a repository with the GitHub App and asks for no secret", async () => {
    const onSave = renderForm(null);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Defs" } });
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "defs" } });
    fireEvent.change(screen.getByLabelText("URL"), { target: { value: "git@github.com:org/defs.git" } });
    fireEvent.click(screen.getByLabelText("GitHub App"));
    expect(screen.queryByLabelText("Token")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add repository" }));
    expect(await screen.findByText(/needs the https:\/\/ URL/)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("URL"), { target: { value: "https://github.com/org/defs.git" } });
    fireEvent.click(screen.getByRole("button", { name: "Add repository" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].auth).toEqual({ kind: "github_app" });
  });

  it("types the secret into a password field", () => {
    renderForm(repo());
    expect(screen.getByLabelText("Token")).toHaveAttribute("type", "password");
  });

  it("refuses to save an SSH repository without key and known_hosts", async () => {
    const onSave = renderForm(null);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Defs" } });
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "defs" } });
    fireEvent.change(screen.getByLabelText("URL"), { target: { value: "git@git.example.com:org/defs.git" } });
    fireEvent.click(screen.getByLabelText("SSH key"));
    fireEvent.click(screen.getByRole("button", { name: "Add repository" }));
    expect(await screen.findByText("Enter the private key.")).toBeInTheDocument();
    expect(screen.getByText(/known_hosts is required/)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Private key"), { target: { value: "-----BEGIN KEY-----\nunit\n" } });
    fireEvent.change(screen.getByLabelText("known_hosts"), { target: { value: "git.example.com ssh-ed25519 AAAAunit" } });
    fireEvent.click(screen.getByRole("button", { name: "Add repository" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].auth).toEqual({
      kind: "ssh", known_hosts: "git.example.com ssh-ed25519 AAAAunit", private_key: { value: "-----BEGIN KEY-----\nunit\n" },
    });
  });

  it("validates the poll interval and the team", async () => {
    const onSave = renderForm(repo({ team_id: null }));
    fireEvent.change(screen.getByLabelText("Poll interval (seconds)"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Seconds between 60 and 86400.")).toBeInTheDocument();
    expect(screen.getByText("Choose the team.")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("warns about trust and explains the mode", () => {
    renderForm(null);
    expect(screen.getByText(/python and execute steps, docker and k8s agents, brain access and runners/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Read-write"));
    expect(screen.getByText(/commits and pushes the file/)).toBeInTheDocument();
  });

  it("keeps the form and shows the backend's refusal", async () => {
    const onSave = vi.fn(async () => { throw new Error("URL resolves to a private address"); });
    renderForm(repo(), onSave);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("URL resolves to a private address");
    expect(screen.getByLabelText("Name")).toHaveValue("Shared agents");
  });
});
