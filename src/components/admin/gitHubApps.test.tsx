/** "Additional GitHub Apps": listing, adding both ways, editing, testing and deleting. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listGitHubApps: vi.fn(),
    saveGitHubApp: vi.fn(),
    deleteGitHubApp: vi.fn(),
    testGitHubApp: vi.fn(),
    startGitHubAppManifest: vi.fn(),
  };
});

import * as api from "@/lib/api";
import type { GitHubApp, GitHubAppsView, GitHubSettings } from "@/lib/types";
import { GitHubApps } from "./GitHubApps";
import { manifestForm } from "./GitHubCreateApp";

const SETTINGS = { configured: true, kms_available: true, app_slug: "acme-carrier" } as GitHubSettings;
const APP: GitHubApp = {
  name: "workflows", source: "ui", app_id: "123", app_slug: "acme-workflows", kms_key_version: "",
  private_key: "encrypted", private_key_ref: null, status: "ok", detail: null,
  permissions: { contents: "write", workflows: "write" },
  installations: [{ account: "acme", repository_selection: "selected", suspended: false }],
  install_url: "https://github.com/apps/acme-workflows/installations/new", updated_by: null, updated_at: null,
};
const PEM = "-----BEGIN KEY-----\nunit\n-----END KEY-----";

function show(view: Partial<GitHubAppsView> | null = {}, settings = SETTINGS) {
  vi.mocked(api.listGitHubApps).mockResolvedValue(view && { editable: true, can_create_app: true, apps: [APP], ...view });
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><GitHubApps settings={settings} /></SWRConfig>,
  );
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => vi.clearAllMocks());

describe("the list", () => {
  it("shows what an App may do, where, and how to install it", async () => {
    show();
    const row = await screen.findByTestId("github-app-workflows");
    expect(row).toHaveTextContent("configured here");
    expect(row).toHaveTextContent("contents: write, workflows: write");
    expect(row).toHaveTextContent("acme (selected repositories)");
    expect(within(row).getByTestId("github-app-workflows-status")).toHaveTextContent("Connected");
    const install = within(row).getByRole("link", { name: "Install workflows on repositories" });
    expect(install).toHaveAttribute("href", APP.install_url);
    expect(install).toHaveAttribute("target", "_blank");
  });

  it("is hidden on an older backend", async () => {
    const { container } = show(null);
    await waitFor(() => expect(api.listGitHubApps).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("is hidden while there is no main App to add to", async () => {
    const { container } = show({ apps: [] }, { ...SETTINGS, configured: false });
    await waitFor(() => expect(api.listGitHubApps).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("only tests when the settings cannot be edited", async () => {
    show({ editable: false });
    await screen.findByTestId("github-app-workflows");
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Test workflows"]);
  });

  it("tests an App and shows what GitHub says now", async () => {
    vi.mocked(api.testGitHubApp).mockResolvedValue({ ...APP, status: "unavailable", detail: "GitHub refused the key" });
    show();
    await screen.findByTestId("github-app-workflows");
    click("Test workflows");
    await waitFor(() => expect(screen.getByTestId("github-app-workflows-status")).toHaveTextContent("GitHub refused the key"));
  });

  it("deletes after confirmation; an App of the deployment cannot be deleted", async () => {
    vi.mocked(api.deleteGitHubApp).mockResolvedValue(undefined);
    show({ apps: [APP, { ...APP, name: "deployed", source: "env" }] });
    await screen.findByTestId("github-app-workflows");
    expect(screen.queryByRole("button", { name: "Delete deployed" })).toBeNull();
    click("Delete workflows");
    expect(api.deleteGitHubApp).not.toHaveBeenCalled();
    vi.mocked(api.listGitHubApps).mockResolvedValue({ editable: true, can_create_app: true, apps: [] });
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByTestId("github-app-workflows")).toBeNull());
    expect(api.deleteGitHubApp).toHaveBeenCalledWith("workflows");
  });
});

describe("use an existing App", () => {
  it("adds one and forgets the key", async () => {
    vi.mocked(api.saveGitHubApp).mockResolvedValue(APP);
    const { container } = show({ apps: [] });
    fireEvent.click(await screen.findByRole("button", { name: "Use an existing App" }));
    type("Name", "workflows");
    type("App ID of the additional App", "123");
    expect(screen.getByRole("button", { name: "Add App" })).toBeDisabled();
    type("Private key of the additional App", PEM);
    click("Add App");
    await screen.findByTestId("github-app-workflows");
    expect(api.saveGitHubApp).toHaveBeenCalledWith("workflows", { app_id: "123", kms_key_version: "", private_key: { value: PEM } });
    expect(screen.queryByRole("group", { name: "Use an existing App" })).toBeNull();
    expect(container.innerHTML).not.toContain("BEGIN KEY");
  });

  it("takes a KMS key version instead of a key", async () => {
    vi.mocked(api.saveGitHubApp).mockResolvedValue(APP);
    show({ apps: [] });
    fireEvent.click(await screen.findByRole("button", { name: "Use an existing App" }));
    type("Name", "workflows");
    type("App ID of the additional App", "123");
    type("KMS key version of the additional App", "projects/p/v/1");
    click("Add App");
    await waitFor(() => expect(api.saveGitHubApp).toHaveBeenCalledWith("workflows", { app_id: "123", kms_key_version: "projects/p/v/1" }));
  });

  it("refuses a name that is taken and keeps the form when the backend refuses", async () => {
    vi.mocked(api.saveGitHubApp).mockRejectedValue(new Error("not a valid PEM"));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Use an existing App" }));
    type("Name", "workflows");
    type("App ID of the additional App", "9");
    type("Private key of the additional App", "x");
    expect(screen.getByRole("button", { name: "Add App" })).toBeDisabled();
    type("Name", "other");
    click("Add App");
    expect(await screen.findByRole("alert")).toHaveTextContent("not a valid PEM");
    expect(screen.getByLabelText("App ID of the additional App")).toHaveValue("9");
  });
});

describe("editing", () => {
  it("keeps the stored key unless another is entered", async () => {
    vi.mocked(api.saveGitHubApp).mockResolvedValue({ ...APP, app_id: "456" });
    show();
    await screen.findByTestId("github-app-workflows");
    click("Edit workflows");
    expect(screen.getByLabelText("Private key of workflows")).toHaveValue("");
    type("App ID of workflows", "456");
    click("Save App");
    await waitFor(() => expect(screen.getByTestId("github-app-workflows")).toHaveTextContent("ID 456"));
    expect(api.saveGitHubApp).toHaveBeenCalledWith("workflows", { app_id: "456", kms_key_version: "" });
  });

  it("asks for the key when it overrides an App of the deployment", async () => {
    show({ apps: [{ ...APP, source: "env", private_key: "deployment" }] });
    await screen.findByTestId("github-app-workflows");
    click("Edit workflows");
    type("App ID of workflows", "456");
    expect(screen.getByTestId("github-app-key-workflows-reenter")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save App" })).toBeDisabled();
    type("Private key of workflows", PEM);
    expect(screen.getByRole("button", { name: "Save App" })).toBeEnabled();
  });
});

describe("create on GitHub", () => {
  const STARTED = { post_url: "https://github.com/settings/apps/new?state=s", manifest: { name: "x" } };

  it("asks for the workflow file permissions and hands the manifest to GitHub", async () => {
    vi.mocked(api.startGitHubAppManifest).mockResolvedValue(STARTED);
    const submit = vi.spyOn(manifestForm, "submit").mockImplementation(() => {});
    show({ apps: [] });
    fireEvent.click(await screen.findByRole("button", { name: "Create on GitHub" }));
    type("Name", "workflows");
    type("Organization of the additional App", " acme ");
    click("Continue on GitHub");
    await waitFor(() => expect(submit).toHaveBeenCalledWith(STARTED.post_url, STARTED.manifest));
    expect(api.startGitHubAppManifest).toHaveBeenCalledWith("workflows", {
      app_name: "acme-carrier-workflows", organization: "acme", permissions: { contents: "write", workflows: "write" },
    });
  });

  it("lets other permissions be chosen", async () => {
    vi.mocked(api.startGitHubAppManifest).mockResolvedValue(STARTED);
    vi.spyOn(manifestForm, "submit").mockImplementation(() => {});
    show({ apps: [] });
    fireEvent.click(await screen.findByRole("button", { name: "Create on GitHub" }));
    type("Name", "talk");
    type("Name on GitHub", "acme talk");
    type("Permissions", "custom");
    type("Contents permission", "");
    type("Workflows permission", "");
    expect(screen.getByRole("button", { name: "Continue on GitHub" })).toBeDisabled();
    type("Issues permission", "write");
    click("Continue on GitHub");
    await waitFor(() => expect(api.startGitHubAppManifest).toHaveBeenCalledWith(
      "talk", { app_name: "acme talk", permissions: { issues: "write" } },
    ));
  });

  it("is not possible without a KMS key on the backend", async () => {
    show({ apps: [], can_create_app: false });
    fireEvent.click(await screen.findByRole("button", { name: "Create on GitHub" }));
    type("Name", "workflows");
    expect(screen.getByRole("button", { name: "Continue on GitHub" })).toBeDisabled();
  });
});
