/**
 * GitHub integration screen: settings (secrets go one way), Install on
 * GitHub, the installations list, the setup deep link and the rules editor.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getGitHubSettings: vi.fn(),
    saveGitHubSettings: vi.fn(),
    deleteGitHubSettings: vi.fn(),
    testGitHubConnection: vi.fn(),
    getGitHubInstallUrl: vi.fn(),
    startGitHubManifest: vi.fn(),
    listGitHubInstallations: vi.fn(),
    refreshGitHubInstallation: vi.fn(),
    removeGitHubInstallation: vi.fn(),
    getGitHubPolicy: vi.fn(),
    saveGitHubPolicy: vi.fn(),
    listGitHubApps: vi.fn(async () => null),
    getIntegrationSetups: vi.fn(async () => null),
    checkIntegrationSetups: vi.fn(),
    applyIntegrationSetups: vi.fn(),
  };
});

import * as api from "@/lib/api";
import type { GitHubInstallation, GitHubPolicyView, GitHubSettings, IntegrationSetupsView } from "@/lib/types";
import { GitHubAdmin, useGitHubSetupDeepLink } from "./GitHubAdmin";
import { navigation } from "./GitHubInstallations";
import { manifestForm } from "./GitHubCreateApp";

const SETTINGS: GitHubSettings = {
  configured: true, source: "ui", env_configured: false, editable: true,
  app_id: "1234", app_slug: "acme-carrier", client_id: "", api_url: "https://api.github.com", web_url: "https://github.com",
  kms_key_version: "projects/p/locations/l/keyRings/r/cryptoKeys/k/cryptoKeyVersions/1",
  private_key: null, webhook_secret: "encrypted", client_secret: null,
  private_key_ref: null, webhook_secret_ref: null, client_secret_ref: null,
  kms_available: true,
  webhook_url: "https://carrier.example.com/api/v1/integrations/github/events",
  setup_url: "https://carrier.example.com/api/v1/integrations/github/setup",
  can_install: true, can_create_app: true, updated_by: "admin@example.com", updated_at: null, status: "ok", detail: "App 'acme-carrier'; 1 installation(s) on GitHub",
};

const INSTALLATION: GitHubInstallation = {
  installation_id: 42, account: "acme", account_type: "Organization", repository_selection: "selected",
  repositories: ["acme/api", "acme/web"], suspended: false, html_url: "https://github.com/organizations/acme/settings/installations/42",
  created_by: "admin@example.com", created_at: null, updated_at: null,
};

const POLICY: GitHubPolicyView = {
  rules: [{
    name: "merge green deps", enabled: true, events: ["check_run"], actions: [], repos: [], branches: ["staging"],
    conclusions: ["success"], authors: ["dependabot[bot]"], update_types: ["patch", "minor"], pull_request: null,
    action: "auto_merge", workflow_id: "", dedup_window_seconds: null,
  }],
  auto_merge: { base_branches: ["staging"], authors: ["dependabot[bot]"], update_types: ["patch", "minor"], merge_method: "squash" },
  dependabot_groups: { "minor-and-patch": "minor" },
  editable: true, updated_by: null, updated_at: null,
};

function renderAdmin(setupStatus: Parameters<typeof GitHubAdmin>[0]["setupStatus"] = null) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <GitHubAdmin setupStatus={setupStatus} />
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getGitHubSettings).mockResolvedValue(SETTINGS);
  vi.mocked(api.listGitHubInstallations).mockResolvedValue([INSTALLATION]);
  vi.mocked(api.getGitHubPolicy).mockResolvedValue(POLICY);
  vi.mocked(api.getIntegrationSetups).mockResolvedValue(null);
});

describe("GitHub settings", () => {
  it("shows the settings in effect and the URLs to paste, never a secret", async () => {
    renderAdmin();
    expect(await screen.findByLabelText("App ID")).toHaveValue("1234");
    expect(screen.getByTestId("github-status")).toHaveTextContent("Connected");
    expect(screen.getByLabelText("Webhook URL")).toHaveValue(SETTINGS.webhook_url);
    expect(screen.getByLabelText("Setup URL")).toHaveValue(SETTINGS.setup_url);
    expect(screen.getByTestId("github-webhook_secret-kind")).toHaveTextContent("stored encrypted");
    expect(screen.getByLabelText("Webhook secret")).toHaveValue("");
  });

  it("sends a typed secret once and keeps blank ones", async () => {
    vi.mocked(api.saveGitHubSettings).mockResolvedValue(SETTINGS);
    renderAdmin();
    fireEvent.change(await screen.findByLabelText("Webhook secret"), { target: { value: "new-webhook-secret" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(api.saveGitHubSettings).toHaveBeenCalled());
    const update = vi.mocked(api.saveGitHubSettings).mock.calls[0][0];
    expect(update.webhook_secret).toEqual({ value: "new-webhook-secret" });
    expect(update.client_secret).toBeUndefined();
    expect(update.app_id).toBe("1234");
  });

  it("keeps the line breaks of a pasted private key", async () => {
    const pem = "-----BEGIN KEY-----\nunit\n-----END KEY-----";
    vi.mocked(api.saveGitHubSettings).mockResolvedValue(SETTINGS);
    renderAdmin();
    fireEvent.change(await screen.findByLabelText("Private key (PEM)"), { target: { value: `${pem}\n` } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(api.saveGitHubSettings).toHaveBeenCalled());
    expect(vi.mocked(api.saveGitHubSettings).mock.calls[0][0].private_key).toEqual({ value: pem });
  });

  it("runs the connection test", async () => {
    vi.mocked(api.testGitHubConnection).mockResolvedValue({ status: "unavailable", detail: "GitHub rejected the App JWT" });
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: /test connection/i }));
    await waitFor(() => expect(screen.getByTestId("github-status")).toHaveTextContent("GitHub rejected the App JWT"));
  });
});

const UNCONFIGURED: GitHubSettings = {
  ...SETTINGS, configured: false, source: null, app_id: "", app_slug: "", kms_key_version: "", webhook_secret: null,
  can_install: false, updated_by: null, status: "not_configured", detail: null,
};
const STARTED = {
  post_url: "https://github.com/organizations/acme/settings/apps/new?state=sealed",
  manifest: { name: "carrier (carrier.example.com)", public: true },
};

describe("Create GitHub App", () => {
  it("posts the manifest to GitHub with the org, name and public toggle", async () => {
    vi.mocked(api.getGitHubSettings).mockResolvedValue(UNCONFIGURED);
    vi.mocked(api.startGitHubManifest).mockResolvedValue(STARTED);
    const submit = vi.spyOn(manifestForm, "submit").mockImplementation(() => {});
    renderAdmin();
    const button = await screen.findByRole("button", { name: "Create GitHub App" });
    expect(screen.getByLabelText("App name")).toHaveAttribute("placeholder", "carrier (carrier.example.com)");
    fireEvent.change(screen.getByLabelText("Organization"), { target: { value: " acme " } });
    fireEvent.change(screen.getByLabelText("App name"), { target: { value: "acme carrier" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /installable on any account/i }));
    fireEvent.click(button);
    await waitFor(() => expect(submit).toHaveBeenCalledWith(STARTED.post_url, STARTED.manifest));
    expect(api.startGitHubManifest).toHaveBeenCalledWith({ org: "acme", name: "acme carrier", public: true, replace: false });
    // The manual path stays: the settings form is still there.
    expect(screen.getByLabelText("App ID")).toBeInTheDocument();
  });

  it("defaults to the personal account, the default name and owner-only installs", async () => {
    vi.mocked(api.getGitHubSettings).mockResolvedValue(UNCONFIGURED);
    vi.mocked(api.startGitHubManifest).mockResolvedValue(STARTED);
    vi.spyOn(manifestForm, "submit").mockImplementation(() => {});
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Create GitHub App" }));
    await waitFor(() => expect(api.startGitHubManifest).toHaveBeenCalledWith(
      { org: undefined, name: undefined, public: false, replace: false },
    ));
  });

  it("shows the backend's refusal and does not leave carrier", async () => {
    vi.mocked(api.getGitHubSettings).mockResolvedValue(UNCONFIGURED);
    vi.mocked(api.startGitHubManifest).mockRejectedValue(new Error("not a GitHub organization name: 'a b'"));
    const submit = vi.spyOn(manifestForm, "submit").mockImplementation(() => {});
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Create GitHub App" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not a GitHub organization name");
    expect(submit).not.toHaveBeenCalled();
  });

  it("is disabled without a KMS key on the backend", async () => {
    vi.mocked(api.getGitHubSettings).mockResolvedValue({ ...UNCONFIGURED, can_create_app: false });
    renderAdmin();
    expect(await screen.findByRole("button", { name: "Create GitHub App" })).toBeDisabled();
    expect(screen.getByTestId("github-create-app-unavailable")).toHaveTextContent("KMS key");
  });

  it("is hidden on an older backend that cannot create Apps", async () => {
    const { can_create_app: _unused, ...older } = UNCONFIGURED;
    vi.mocked(api.getGitHubSettings).mockResolvedValue(older);
    renderAdmin();
    expect(await screen.findByLabelText("App ID")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create GitHub App" })).toBeNull();
  });

  it("replaces a configured App only after explicit confirmation", async () => {
    vi.mocked(api.startGitHubManifest).mockResolvedValue(STARTED);
    vi.spyOn(manifestForm, "submit").mockImplementation(() => {});
    renderAdmin();
    await screen.findByLabelText("App ID");
    expect(screen.queryByRole("button", { name: "Create GitHub App" })).toBeNull();
    const create = screen.getByRole("button", { name: "Create a new GitHub App" });
    expect(create).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /replace the configured app/i }));
    fireEvent.click(create);
    await waitFor(() => expect(api.startGitHubManifest).toHaveBeenCalledWith(
      { org: undefined, name: undefined, public: false, replace: true },
    ));
  });

  it("says what is next after GitHub created the App", async () => {
    renderAdmin("app_created");
    expect(await screen.findByTestId("github-setup-result")).toHaveTextContent("Install on GitHub");
  });

  it("builds a form that POSTs the manifest as JSON", () => {
    vi.restoreAllMocks(); // the real manifestForm.submit, not an earlier test's spy
    const submit = vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(() => {});
    manifestForm.submit(STARTED.post_url, STARTED.manifest);
    const form = submit.mock.contexts[0] as HTMLFormElement;
    expect(form.method).toBe("post");
    expect(form.action).toBe(STARTED.post_url);
    const field = form.querySelector<HTMLInputElement>("input[name=manifest]");
    expect(JSON.parse(field?.value ?? "{}")).toEqual(STARTED.manifest);
    form.remove();
  });
});

describe("installations", () => {
  it("opens GitHub's install page from Install on GitHub", async () => {
    const assign = vi.spyOn(navigation, "assign").mockImplementation(() => {});
    vi.mocked(api.getGitHubInstallUrl).mockResolvedValue("https://github.com/apps/acme-carrier/installations/new?state=s");
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: /install on github/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://github.com/apps/acme-carrier/installations/new?state=s"));
  });

  it("disables Install on GitHub until slug and webhook secret are saved", async () => {
    vi.mocked(api.getGitHubSettings).mockResolvedValue({ ...SETTINGS, can_install: false });
    renderAdmin();
    expect(await screen.findByRole("button", { name: /install on github/i })).toBeDisabled();
  });

  it("lists installations and removes one after confirmation", async () => {
    vi.mocked(api.removeGitHubInstallation).mockResolvedValue(undefined);
    renderAdmin();
    const row = await screen.findByTestId("github-installation-42");
    expect(row).toHaveTextContent("acme/api, acme/web");
    fireEvent.click(within(row).getByRole("button", { name: "Remove acme" }));
    expect(api.removeGitHubInstallation).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(api.removeGitHubInstallation).toHaveBeenCalledWith(42));
  });

  it("shows where the setup redirect left off", async () => {
    renderAdmin("error");
    expect(await screen.findByTestId("github-setup-result")).toHaveTextContent("could not connect");
  });
});

describe("setup deep link", () => {
  function Probe({ onOpen }: { onOpen: (s: string) => void }) {
    useGitHubSetupDeepLink(onOpen);
    return null;
  }

  it("opens on #github-setup-<status> and clears the hash", () => {
    window.history.replaceState(null, "", "/#github-setup-installed");
    const onOpen = vi.fn();
    render(<Probe onOpen={onOpen} />);
    expect(onOpen).toHaveBeenCalledWith("installed");
    expect(window.location.hash).toBe("");
  });

  it("opens on #github-app-<status> after Create GitHub App", () => {
    window.history.replaceState(null, "", "/#github-app-created");
    const onOpen = vi.fn();
    render(<Probe onOpen={onOpen} />);
    expect(onOpen).toHaveBeenCalledWith("app_created");
    expect(window.location.hash).toBe("");
  });

  it("opens on #github-app-error, too", () => {
    window.history.replaceState(null, "", "/#github-app-error");
    const onOpen = vi.fn();
    render(<Probe onOpen={onOpen} />);
    expect(onOpen).toHaveBeenCalledWith("app_error");
  });

  it.each([
    ["app_created", /additional App has its own Install link/],
    ["app_error", /could not store the new App/],
  ] as const)("says what %s means for the main App and additional ones", async (status, text) => {
    renderAdmin(status);
    expect(await screen.findByTestId("github-setup-result")).toHaveTextContent(text);
  });
});

describe("rules editor", () => {
  it("edits and saves the policy as lists", async () => {
    vi.mocked(api.saveGitHubPolicy).mockImplementation(async (p) => ({ ...POLICY, ...p }));
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: /add rule/i }));
    const rule = screen.getByTestId("github-rule-1");
    fireEvent.change(within(rule).getByLabelText("rule 2 Conclusions"), { target: { value: "failure, timed_out" } });
    fireEvent.change(within(rule).getByLabelText("rule 2 workflow"), { target: { value: "fix-pr" } });
    fireEvent.click(screen.getByRole("button", { name: /save rules/i }));
    await waitFor(() => expect(api.saveGitHubPolicy).toHaveBeenCalled());
    const saved = vi.mocked(api.saveGitHubPolicy).mock.calls[0][0];
    expect(saved.rules[1]).toMatchObject({ conclusions: ["failure", "timed_out"], action: "workflow", workflow_id: "fix-pr" });
    expect(saved.dependabot_groups).toEqual({ "minor-and-patch": "minor" });
  });

  it("refuses auto-merge into main before saving", async () => {
    renderAdmin();
    fireEvent.change(await screen.findByLabelText("Allowed base branches"), { target: { value: "staging, main" } });
    expect(screen.getByRole("status")).toHaveTextContent(/never allowed/);
    expect(screen.getByRole("button", { name: /save rules/i })).toBeDisabled();
  });

  /** What a newer backend adds, most of which the form does not show. */
  const NEWER: GitHubPolicyView = {
    ...POLICY, revision: "r1", known_events: ["check_run"], research_in_public_repos: ["acme/website"],
    rules: [{
      ...POLICY.rules[0], name: "carrier: review", action: "workflow", workflow_id: "review", origin: "setup:github:review",
      dedupe: "pr_head", yields_to: ["setup:github:autobump"], catch_up: true, exclude_labels: ["done"],
      restart_on_conflict: true, restart_ignores_labels: ["done"],
    }],
  };
  const CHANGED: GitHubPolicyView = {
    ...NEWER, revision: "r2", updated_by: "bob@example.com",
    rules: [...NEWER.rules, { ...POLICY.rules[0], name: "from bob" }],
  };
  const branches = () => screen.findByLabelText("Allowed base branches");
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  const saved = () => vi.mocked(api.saveGitHubPolicy).mock.calls.at(-1)?.[0];

  it("sends back the revision and every field it does not show", async () => {
    vi.mocked(api.getGitHubPolicy).mockResolvedValue(NEWER);
    vi.mocked(api.saveGitHubPolicy).mockResolvedValue({ ...NEWER, revision: "r2" });
    renderAdmin();
    fireEvent.change(await branches(), { target: { value: "staging, next" } });
    fireEvent.click(button(/save rules/i));
    expect(await screen.findByText("Rules saved.")).toBeInTheDocument();
    const { editable: _e, known_events: _k, updated_by: _b, updated_at: _a, ...stored } = NEWER;
    expect(saved()).toEqual({ ...stored, auto_merge: { ...stored.auto_merge, base_branches: ["staging", "next"] } });
    // The next one is made from what was just stored.
    fireEvent.change(await branches(), { target: { value: "next" } });
    fireEvent.click(button(/save rules/i));
    await waitFor(() => expect(saved()?.revision).toBe("r2"));
  });

  it("sends no revision to a backend that has none", async () => {
    vi.mocked(api.saveGitHubPolicy).mockResolvedValue(POLICY);
    renderAdmin();
    fireEvent.change(await branches(), { target: { value: "next" } });
    fireEvent.click(button(/save rules/i));
    await waitFor(() => expect(api.saveGitHubPolicy).toHaveBeenCalled());
    expect(saved()).not.toHaveProperty("revision");
    expect(screen.queryByLabelText(/internal documents/)).toBeNull();
  });

  it("edits restarts on a conflict and the public repositories", async () => {
    vi.mocked(api.getGitHubPolicy).mockResolvedValue(NEWER);
    vi.mocked(api.saveGitHubPolicy).mockResolvedValue(NEWER);
    renderAdmin();
    const repos = await screen.findByLabelText("Public repositories where reviews may use internal documents");
    expect(repos).toHaveValue("acme/website");
    fireEvent.change(repos, { target: { value: "website" } });
    expect(screen.getByRole("status")).toHaveTextContent("not owner/name");
    fireEvent.change(repos, { target: { value: "" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "carrier: review restart on conflict" }));
    fireEvent.click(button(/save rules/i));
    await waitFor(() => expect(api.saveGitHubPolicy).toHaveBeenCalled());
    expect(saved()).not.toHaveProperty("research_in_public_repos");
    expect(saved()?.rules[0]).toMatchObject({ restart_on_conflict: false, origin: "setup:github:review" });
    expect(saved()?.rules[0]).not.toHaveProperty("restart_ignores_labels");
  });

  it("edits where agents may look up how things run", async () => {
    vi.mocked(api.getGitHubPolicy).mockResolvedValue(NEWER);
    vi.mocked(api.saveGitHubPolicy).mockResolvedValue(NEWER);
    renderAdmin();
    const repos = await screen.findByLabelText("Repositories where agents may look up how things run");
    expect(repos).toHaveValue("");
    fireEvent.change(repos, { target: { value: "acme/*" } });
    expect(screen.getByRole("status")).toHaveTextContent("patterns are not allowed");
    fireEvent.change(repos, { target: { value: "acme/infra" } });
    fireEvent.click(button(/save rules/i));
    await waitFor(() => expect(api.saveGitHubPolicy).toHaveBeenCalled());
    expect(saved()).toMatchObject({ research_repositories: ["acme/infra"], research_in_public_repos: ["acme/website"] });
  });

  it("switches on a dry run of the merge queue", async () => {
    vi.mocked(api.getGitHubPolicy).mockResolvedValue(NEWER);
    vi.mocked(api.saveGitHubPolicy).mockResolvedValue(NEWER);
    renderAdmin();
    const mode = await screen.findByLabelText("Merge queue mode");
    expect(mode).toHaveValue("off");
    fireEvent.change(mode, { target: { value: "dry_run" } });
    expect(screen.getByRole("status")).toHaveTextContent("name the repositories");
    const yaml = "repositories:\n  - repository: acme/api\n    required_checks: [api-ci]";
    fireEvent.change(screen.getByLabelText("Merge queue repositories"), { target: { value: yaml } });
    fireEvent.click(button(/save rules/i));
    await waitFor(() => expect(api.saveGitHubPolicy).toHaveBeenCalled());
    const repositories = [{ repository: "acme/api", required_checks: ["api-ci"] }];
    // NEWER, the answer, has no queue.
    expect(await screen.findByText(/not the merge queue/)).toBeInTheDocument();
    expect(screen.queryByText("Rules saved.")).toBeNull();
    expect(saved()?.merge_queue).toEqual({ mode: "dry_run", repositories });
  });

  async function refused() {
    vi.mocked(api.getGitHubPolicy).mockResolvedValueOnce(NEWER).mockResolvedValue(CHANGED);
    vi.mocked(api.saveGitHubPolicy).mockRejectedValueOnce(new api.ApiError(409, "somebody changed the GitHub policy"));
    renderAdmin();
    fireEvent.change(await branches(), { target: { value: "staging, next" } });
    fireEvent.click(button(/save rules/i));
    expect(await screen.findByRole("alert")).toHaveTextContent("The rules changed meanwhile (last by bob@example.com)");
    expect(await branches()).toHaveValue("staging, next");
    expect(button(/save rules/i)).toBeDisabled();
  }

  it("keeps the edits when somebody else was faster", async () => {
    await refused();
    vi.mocked(api.saveGitHubPolicy).mockResolvedValue({ ...CHANGED, revision: "r3" });
    fireEvent.click(button("Load them and keep my changes"));
    expect(await branches()).toHaveValue("staging, next");
    fireEvent.click(button(/save rules/i));
    await screen.findByText("Rules saved.");
    expect(saved()).toMatchObject({
      revision: "r2", auto_merge: { base_branches: ["staging", "next"] },
      rules: [{ name: "carrier: review" }, { name: "from bob" }],
    });
  });

  it("discards the edits only when told to", async () => {
    await refused();
    fireEvent.click(button("Load them and discard my changes"));
    expect(await branches()).toHaveValue("staging");
    expect(screen.getByTestId("github-rule-1")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  /** The wizard on the same page adds "from bob" to the policy. */
  async function setUp(edit?: string) {
    const view: IntegrationSetupsView = {
      integration: "github", label: "GitHub", configured: true, skipped: false, suggested: true, targets: ["acme/api"],
      setups: [{ key: "review", name: "Review", description: "", includes: [], installed: false, workflows: [], agents: [], needs: [] }],
    };
    vi.mocked(api.getIntegrationSetups).mockResolvedValue(view);
    vi.mocked(api.checkIntegrationSetups).mockResolvedValue(view);
    vi.mocked(api.getGitHubPolicy).mockResolvedValueOnce(NEWER).mockResolvedValue(CHANGED);
    renderAdmin();
    const allowed = await branches();
    if (edit) fireEvent.change(allowed, { target: { value: edit } });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Review" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "acme/api" }));
    fireEvent.click(button("Check prerequisites"));
    fireEvent.click(await screen.findByRole("button", { name: "Set up" }));
  }
  const APPLIED = { setups: ["review"], agents: [], workflows: [], rules: ["from bob"], proposals: [], open_needs: [] };

  it("shows the rules a setup installed, and saves them along", async () => {
    vi.mocked(api.applyIntegrationSetups).mockResolvedValue(APPLIED);
    await setUp();
    expect(await screen.findByTestId("github-rule-1")).toBeInTheDocument();
    vi.mocked(api.saveGitHubPolicy).mockResolvedValue(CHANGED);
    fireEvent.change(await branches(), { target: { value: "next" } });
    fireEvent.click(button(/save rules/i));
    await waitFor(() => expect(saved()).toMatchObject({ revision: "r2", rules: [{ name: "carrier: review" }, { name: "from bob" }] }));
  });

  it("does not discard unsaved edits for a setup, nor save them over it", async () => {
    vi.mocked(api.applyIntegrationSetups).mockResolvedValue(APPLIED);
    await setUp("staging, next");
    expect(await screen.findByRole("alert")).toHaveTextContent("The rules changed meanwhile");
    expect(await branches()).toHaveValue("staging, next");
    expect(button(/save rules/i)).toBeDisabled();
  });

  it("looks for new rules after a setup that failed half-way, too", async () => {
    vi.mocked(api.applyIntegrationSetups).mockRejectedValue(new Error("no workflow store"));
    await setUp();
    expect(await screen.findByTestId("github-rule-1")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("no workflow store");
  });

  it("shows a refusal that has another reason", async () => {
    vi.mocked(api.saveGitHubPolicy).mockRejectedValue(new api.ApiError(409, "not now"));
    renderAdmin();
    fireEvent.change(await branches(), { target: { value: "next" } });
    fireEvent.click(button(/save rules/i));
    expect(await screen.findByRole("alert")).toHaveTextContent("not now");
    expect(await branches()).toHaveValue("next");
  });
});
