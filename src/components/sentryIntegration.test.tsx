/**
 * Sentry integration: dock icon, the admin settings screen (secrets go one
 * way), the Sentry nodes offered only while Sentry is connected, and the step
 * serialisation of both nodes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
vi.stubGlobal("DOMMatrixReadOnly", class { m22 = 1; constructor(_t?: string) {} });

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/hooks/useLlmProviders", () => ({
  useLlmProviders: () => ({ providers: [], defaultProvider: null, getDefaultModel: () => "", isLoading: false, error: null }),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    checkBrainHealth: vi.fn(async () => ({ status: "not_configured", detail: null })),
    checkSentryHealth: vi.fn(async () => ({ status: "ok", detail: null })),
    getSentrySettings: vi.fn(),
    saveSentrySettings: vi.fn(),
    deleteSentrySettings: vi.fn(),
    listDefaultWorkflows: vi.fn(async () => []),
    listAgents: vi.fn(async () => []),
    listDatasources: vi.fn(async () => []),
    listEvents: vi.fn(async () => []),
    listMcpIntegrations: vi.fn(async () => []),
    listAgentTools: vi.fn(async () => []),
    listConfigKeys: vi.fn(async () => []),
    listServiceIdentities: vi.fn(async () => ({ enabled: false, identities: [], default_identity: null, error: null })),
  };
});

import * as api from "@/lib/api";
import type { SentrySettings } from "@/lib/api";
import type { EditableNodeConfig, EditableWorkflowDefinition } from "@/lib/types";
import { SentryHealthIndicator, resetSentryHealthForTests } from "./SentryIntegration";
import { SentryAdmin } from "./admin/SentryAdmin";
import { WorkflowEditor, apiStepToConfig, configToApiStep } from "./WorkflowEditor";

const health = vi.mocked(api.checkSentryHealth);

beforeEach(() => {
  vi.clearAllMocks();
  resetSentryHealthForTests();
  health.mockResolvedValue({ status: "ok", detail: null });
});

afterEach(() => {
  resetSentryHealthForTests();
});

// ─── dock icon ────────────────────────────────────────────────────────────────

describe("Sentry health indicator", () => {
  it("is green when carrier can reach Sentry", async () => {
    render(<SentryHealthIndicator />);
    const icon = await screen.findByTestId("sentry-health");
    expect(icon).toHaveAttribute("data-status", "ok");
    expect(icon.getAttribute("title")).toMatch(/connected/);
  });

  it("is red with the reason when Sentry is configured but unreachable", async () => {
    health.mockResolvedValue({ status: "unavailable", detail: "Sentry rejected the auth token" });
    render(<SentryHealthIndicator />);
    const icon = await screen.findByTestId("sentry-health");
    expect(icon).toHaveAttribute("data-status", "unavailable");
    expect(icon.getAttribute("title")).toMatch(/rejected the auth token/);
  });

  it("is absent while Sentry is not configured", async () => {
    health.mockResolvedValue({ status: "not_configured", detail: null });
    render(<SentryHealthIndicator />);
    await waitFor(() => expect(health).toHaveBeenCalled());
    expect(screen.queryByTestId("sentry-health")).toBeNull();
  });
});

// ─── admin settings ───────────────────────────────────────────────────────────

function settings(over: Partial<SentrySettings> = {}): SentrySettings {
  return {
    configured: false, source: null, env_configured: false, editable: true, url: "https://sentry.io", org: "",
    auth_token: null, client_secret: null, auth_token_ref: null, client_secret_ref: null,
    kms_available: true, webhook_url: "https://carrier/api/v1/sentry/webhook",
    updated_by: null, updated_at: null, status: "not_configured", detail: null,
    ...over,
  };
}

describe("Sentry settings screen", () => {
  it("sends typed secrets once and shows only how they are held", async () => {
    vi.mocked(api.getSentrySettings).mockResolvedValue(settings());
    vi.mocked(api.saveSentrySettings).mockResolvedValue(settings({
      configured: true, source: "ui", org: "acme", auth_token: "encrypted", client_secret: "encrypted", status: "ok",
    }));
    render(<SentryAdmin />);
    fireEvent.change(await screen.findByLabelText("Organization slug"), { target: { value: "acme" } });
    fireEvent.change(screen.getByLabelText("Auth token"), { target: { value: "sntrys_secret" } });
    fireEvent.change(screen.getByLabelText("Client secret"), { target: { value: "whsec" } });
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));

    await waitFor(() => expect(api.saveSentrySettings).toHaveBeenCalled());
    expect(vi.mocked(api.saveSentrySettings).mock.calls[0][0]).toEqual({
      url: "https://sentry.io", org: "acme",
      auth_token: { value: "sntrys_secret" }, client_secret: { value: "whsec" },
    });
    // After saving, the fields are empty again and only the storage kind is shown.
    await waitFor(() => expect(screen.getByLabelText("Auth token")).toHaveValue(""));
    expect(screen.getByTestId("sentry-auth_token-kind").textContent).toMatch(/KMS-encrypted/);
    expect(document.body.textContent).not.toContain("sntrys_secret");
    // The dock icon and palette are told right away.
    expect(health).toHaveBeenCalled();
  });

  it("keeps stored secrets when their fields are left blank", async () => {
    vi.mocked(api.getSentrySettings).mockResolvedValue(settings({
      configured: true, source: "ui", org: "acme", auth_token: "encrypted", client_secret: "encrypted", status: "ok",
    }));
    vi.mocked(api.saveSentrySettings).mockImplementation(async () => settings({ configured: true, source: "ui", org: "acme2" }));
    render(<SentryAdmin />);
    fireEvent.change(await screen.findByLabelText("Organization slug"), { target: { value: "acme2" } });
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(api.saveSentrySettings).toHaveBeenCalled());
    expect(vi.mocked(api.saveSentrySettings).mock.calls[0][0]).toEqual({ url: "https://sentry.io", org: "acme2" });
  });

  it("offers only Secret Manager references without a KMS key", async () => {
    vi.mocked(api.getSentrySettings).mockResolvedValue(settings({ kms_available: false }));
    vi.mocked(api.saveSentrySettings).mockResolvedValue(settings());
    render(<SentryAdmin />);
    const source = await screen.findByLabelText("Auth token source");
    expect(source).toHaveValue("secret_ref");
    expect(screen.getAllByText(/No KMS key on this backend/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Organization slug"), { target: { value: "acme" } });
    fireEvent.change(screen.getByLabelText("Auth token"), { target: { value: "sentry-auth-token" } });
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(api.saveSentrySettings).toHaveBeenCalled());
    expect(vi.mocked(api.saveSentrySettings).mock.calls[0][0].auth_token).toEqual({ secret_ref: "sentry-auth-token" });
  });

  it("shows the deployment's configuration and overrides it only with its secrets re-entered", async () => {
    const env = settings({
      configured: true, source: "env", env_configured: true, url: "https://de.sentry.io", org: "acme",
      auth_token: "deployment", client_secret: "deployment", status: "ok",
    });
    vi.mocked(api.getSentrySettings).mockResolvedValue(env);
    vi.mocked(api.saveSentrySettings).mockResolvedValue({ ...env, source: "ui", org: "other", auth_token: "encrypted", client_secret: "encrypted" });
    render(<SentryAdmin />);
    expect(await screen.findByTestId("sentry-source")).toHaveTextContent(/configured by the deployment/);
    // Non-secret values are prefilled and editable; secrets only say where they come from.
    expect(screen.getByLabelText("Organization slug")).toHaveValue("acme");
    expect(screen.getByLabelText("Organization slug")).not.toBeDisabled();
    expect(screen.getByTestId("sentry-auth_token-kind").textContent).toMatch(/set by the deployment/);
    expect(screen.getByLabelText("Auth token")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Organization slug"), { target: { value: "other" } });
    const save = screen.getByRole("button", { name: /Save override/ });
    expect(save).toBeDisabled();
    expect(screen.getByTestId("sentry-auth_token-reenter")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Auth token"), { target: { value: "new-token" } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Client secret"), { target: { value: "new-secret" } });
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    await waitFor(() => expect(api.saveSentrySettings).toHaveBeenCalled());
    expect(vi.mocked(api.saveSentrySettings).mock.calls[0][0]).toEqual({
      url: "https://de.sentry.io", org: "other",
      auth_token: { value: "new-token" }, client_secret: { value: "new-secret" },
    });
  });

  it("reverts an override to the deployment's configuration", async () => {
    const override = settings({
      configured: true, source: "ui", env_configured: true, org: "other",
      auth_token: "encrypted", client_secret: "encrypted", status: "ok",
    });
    vi.mocked(api.getSentrySettings)
      .mockResolvedValueOnce(override)
      .mockResolvedValueOnce(settings({ configured: true, source: "env", env_configured: true, org: "acme", auth_token: "deployment" }));
    vi.mocked(api.deleteSentrySettings).mockResolvedValue(undefined);
    render(<SentryAdmin />);
    expect(await screen.findByTestId("sentry-source")).toHaveTextContent(/override the deployment/);
    fireEvent.click(screen.getByRole("button", { name: /Revert to deployment config/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Revert$/ }));
    await waitFor(() => expect(api.deleteSentrySettings).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText("Organization slug")).toHaveValue("acme"));
    expect(screen.getByText(/Reverted to the deployment/)).toBeInTheDocument();
  });
});

// ─── editor palette ───────────────────────────────────────────────────────────

describe("Sentry default workflows", () => {
  it("are listed once Sentry is configured", async () => {
    vi.mocked(api.getSentrySettings).mockResolvedValue(settings({
      configured: true, source: "ui", org: "acme", auth_token: "encrypted", client_secret: "encrypted", status: "ok",
    }));
    vi.mocked(api.listDefaultWorkflows).mockResolvedValue([{
      default_key: "fix-pr", workflow_id: "sentry-fix-pr", state: "default", enabled: false,
      name: "Sentry → fix PR", description: "", pack_version: "1", installed_version: "1", scope: "global",
    }]);
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><SentryAdmin /></SWRConfig>);
    expect(await screen.findByTestId("sentry-default-workflows")).toBeInTheDocument();
    expect(await screen.findByText(/Sentry → fix PR/)).toBeInTheDocument();
    expect(api.listDefaultWorkflows).toHaveBeenCalledWith("sentry", undefined);
  });

  it("are not offered while Sentry is not configured", async () => {
    vi.mocked(api.getSentrySettings).mockResolvedValue(settings());
    render(<SentryAdmin />);
    await screen.findByLabelText("Organization slug");
    expect(screen.queryByTestId("sentry-default-workflows")).toBeNull();
    expect(api.listDefaultWorkflows).not.toHaveBeenCalled();
  });
});

describe("Sentry nodes in the workflow editor", () => {
  const wf: EditableWorkflowDefinition = { id: "wf-1", name: "WF", description: "", nodes: [], edges: [] };

  it("are offered while Sentry is connected", async () => {
    render(<WorkflowEditor workflow={wf} onSave={vi.fn()} />);
    expect(await screen.findByRole("button", { name: /Sentry Issue/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sentry Action/ })).toBeInTheDocument();
  });

  it("are not offered without a Sentry integration", async () => {
    health.mockResolvedValue({ status: "not_configured", detail: null });
    render(<WorkflowEditor workflow={wf} onSave={vi.fn()} />);
    await waitFor(() => expect(health).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /HTTP Trigger/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sentry Issue/ })).toBeNull();
  });
});

// ─── serialisation ────────────────────────────────────────────────────────────

function cfg(over: Partial<EditableNodeConfig>): EditableNodeConfig {
  return { id: "s", name: "S", ...over } as EditableNodeConfig;
}

describe("Sentry step serialisation", () => {
  it("writes the trigger's filters and dedup window", () => {
    expect(configToApiStep(cfg({
      type: "sentry_trigger", sentry_actions: ["created", "unresolved"], sentry_projects: ["backend"],
      sentry_levels: ["error", "fatal"], dedup_window_seconds: 0, output_key: "sentry_issue",
    }))).toEqual({
      id: "s", type: "sentry_trigger", name: "S", actions: ["created", "unresolved"], projects: ["backend"],
      levels: ["error", "fatal"], dedup_window_seconds: 0, output_key: "sentry_issue",
    });
  });

  it("reads a hand-written trigger back, comma lists included", () => {
    const back = apiStepToConfig({ id: "t", type: "sentry_trigger", actions: "created, triggered", projects: ["web"], dedup_window_seconds: 3600 });
    expect(back.sentry_actions).toEqual(["created", "triggered"]);
    expect(back.sentry_projects).toEqual(["web"]);
    expect(back.dedup_window_seconds).toBe(3600);
  });

  it("writes only the fields of the chosen operation", () => {
    const base = { type: "sentry" as const, issue_id: "{sentry_issue.issue_id}", pr_url: "{fix.pr_url}",
      text: "Fixed", assignee: "team:1", sentry_status: "resolvedInNextRelease" };
    expect(configToApiStep(cfg({ ...base, operation: "link_pr" }))).toEqual({
      id: "s", type: "sentry", name: "S", operation: "link_pr", issue_id: "{sentry_issue.issue_id}",
      status: "resolvedInNextRelease", text: "Fixed", pr_url: "{fix.pr_url}",
    });
    expect(configToApiStep(cfg({ ...base, operation: "assign" }))).toEqual({
      id: "s", type: "sentry", name: "S", operation: "assign", issue_id: "{sentry_issue.issue_id}", assignee: "team:1",
    });
    expect(configToApiStep(cfg({ type: "sentry", operation: "get_latest_event", output_key: "ev" }))).toEqual({
      id: "s", type: "sentry", name: "S", operation: "get_latest_event", output_key: "ev",
    });
  });

  it("round-trips an action's status without touching other steps' status", () => {
    const back = apiStepToConfig({ id: "a", type: "sentry", operation: "update_status", status: "resolved" });
    expect(back.sentry_status).toBe("resolved");
    expect(configToApiStep(back)).toMatchObject({ operation: "update_status", status: "resolved" });
    expect(apiStepToConfig({ id: "x", type: "llm", status: "completed" }).sentry_status).toBeUndefined();
  });
});
