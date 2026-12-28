/**
 * gbrain settings screen: the deployment's configuration is shown (never the
 * key), an override needs its key, http only for allowlisted internal hosts,
 * revert, and the brain icon refreshed after a change.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    checkBrainHealth: vi.fn(async () => ({ status: "not_configured", detail: null })),
    listBrains: vi.fn(async () => ({ brains: [], can_configure: true, legacy: false, unknown: false })),
    listTeams: vi.fn(async () => []),
    getGbrainSettings: vi.fn(),
    saveGbrainSettings: vi.fn(),
    deleteGbrainSettings: vi.fn(),
    getTeamGbrainSettings: vi.fn(),
    saveTeamGbrainSettings: vi.fn(),
    deleteTeamGbrainSettings: vi.fn(),
  };
});

import * as api from "@/lib/api";
import type { GbrainSettings } from "@/lib/api";
import { GbrainAdmin, gbrainUrlProblem } from "./admin/GbrainAdmin";
import { BrainHealthIndicator } from "./BrainAccess";

const INTERNAL = "gbrain.gbrain.svc.cluster.local";

function settings(over: Partial<GbrainSettings> = {}): GbrainSettings {
  return {
    configured: false, source: null, env_configured: false, editable: true,
    url: "", tool_prefix: "", write_namespace: "carrier", timeout_seconds: 15,
    api_key: null, api_key_ref: null, kms_available: true,
    allowed_internal_hosts: [INTERNAL], write_prefixes_allowed: ["kb/initiatives/"], grant_signing_key_set: true,
    updated_by: null, updated_at: null, status: "not_configured", detail: null,
    ...over,
  };
}

const envSettings = () => settings({
  configured: true, source: "env", env_configured: true,
  url: `http://${INTERNAL}:3131/mcp`, tool_prefix: "", write_namespace: "carrier",
  api_key: "deployment", status: "ok",
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("gbrain URL rule", () => {
  it("allows http only for allowlisted internal hosts", () => {
    expect(gbrainUrlProblem(`http://${INTERNAL}:3131/mcp`, [INTERNAL])).toBeNull();
    expect(gbrainUrlProblem("https://brain.example.com/mcp", [INTERNAL])).toBeNull();
    expect(gbrainUrlProblem("http://brain.example.com/mcp", [INTERNAL])).toMatch(/EGRESS_ALLOWED_INTERNAL_HOSTS/);
    expect(gbrainUrlProblem("http://10.0.0.5/mcp", [])).toMatch(/none set/);
    expect(gbrainUrlProblem("https://u:p@brain.example.com/mcp", [INTERNAL])).toMatch(/credentials/);
    expect(gbrainUrlProblem("https://brain.example.com/mcp?key=1", [INTERNAL])).toMatch(/query/);
  });
});

describe("gbrain settings screen", () => {
  it("shows the deployment's configuration without the key and its deployment-only settings", async () => {
    vi.mocked(api.getGbrainSettings).mockResolvedValue(envSettings());
    render(<GbrainAdmin />);
    expect(await screen.findByTestId("gbrain-source")).toHaveTextContent(/configured by the deployment/);
    expect(screen.getByLabelText("gbrain URL")).toHaveValue(`http://${INTERNAL}:3131/mcp`);
    expect(screen.getByTestId("gbrain-api_key-kind").textContent).toMatch(/set by the deployment/);
    expect(screen.getByLabelText("API key")).toHaveValue("");
    expect(screen.getByTestId("gbrain-deployment-only")).toHaveTextContent("kb/initiatives/");
    expect(screen.getByTestId("gbrain-status")).toHaveTextContent(/Connected/);
  });

  it("overrides the deployment only with the key re-entered (or explicitly none)", async () => {
    vi.mocked(api.getGbrainSettings).mockResolvedValue(envSettings());
    vi.mocked(api.saveGbrainSettings).mockResolvedValue({ ...envSettings(), source: "ui", write_namespace: "team", api_key: null });
    render(<><BrainHealthIndicator compact /><GbrainAdmin /></>);
    fireEvent.change(await screen.findByLabelText("Write namespace"), { target: { value: "team" } });
    await waitFor(() => expect(api.listBrains).toHaveBeenCalledTimes(2)); // the icon and the page's status list
    const save = screen.getByRole("button", { name: /Save override/ });
    expect(save).toBeDisabled();
    expect(screen.getByTestId("gbrain-api_key-reenter")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("API key source"), { target: { value: "clear" } });
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    await waitFor(() => expect(api.saveGbrainSettings).toHaveBeenCalled());
    expect(vi.mocked(api.saveGbrainSettings).mock.calls[0][0]).toEqual({
      url: `http://${INTERNAL}:3131/mcp`, tool_prefix: "", write_namespace: "team", timeout_seconds: 15,
      api_key: { value: "" },
    });
    // The brain icon is re-checked right away, not at its next interval.
    await waitFor(() => expect(api.listBrains).toHaveBeenCalledTimes(4));
  });

  it("refuses an http URL outside the allowlist before saving", async () => {
    vi.mocked(api.getGbrainSettings).mockResolvedValue(settings());
    render(<GbrainAdmin />);
    fireEvent.change(await screen.findByLabelText("gbrain URL"), { target: { value: "http://brain.example.com/mcp" } });
    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "k" } });
    expect(screen.getByTestId("gbrain-url-problem")).toHaveTextContent(/EGRESS_ALLOWED_INTERNAL_HOSTS/);
    expect(screen.getByRole("button", { name: /Save/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("gbrain URL"), { target: { value: "https://brain.example.com/mcp" } });
    expect(screen.getByRole("button", { name: /Save/ })).not.toBeDisabled();
  });

  it("sends a typed key once and never shows it again", async () => {
    vi.mocked(api.getGbrainSettings).mockResolvedValue(settings());
    vi.mocked(api.saveGbrainSettings).mockResolvedValue(settings({
      configured: true, source: "ui", url: "https://brain.example.com/mcp", api_key: "encrypted", status: "ok",
    }));
    render(<GbrainAdmin />);
    fireEvent.change(await screen.findByLabelText("gbrain URL"), { target: { value: "https://brain.example.com/mcp" } });
    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "gbrain-secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(api.saveGbrainSettings).toHaveBeenCalled());
    expect(vi.mocked(api.saveGbrainSettings).mock.calls[0][0].api_key).toEqual({ value: "gbrain-secret" });
    await waitFor(() => expect(screen.getByLabelText("API key")).toHaveValue(""));
    expect(screen.getByTestId("gbrain-api_key-kind").textContent).toMatch(/stored encrypted/);
    expect(document.body.textContent).not.toContain("gbrain-secret");
  });

  it("reverts an override to the deployment's configuration", async () => {
    vi.mocked(api.getGbrainSettings)
      .mockResolvedValueOnce(settings({
        configured: true, source: "ui", env_configured: true, url: "https://brain.example.com/mcp", api_key: "encrypted",
      }))
      .mockResolvedValueOnce(envSettings());
    vi.mocked(api.deleteGbrainSettings).mockResolvedValue(undefined);
    render(<GbrainAdmin />);
    fireEvent.click(await screen.findByRole("button", { name: /Revert to deployment config/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Revert$/ }));
    await waitFor(() => expect(api.deleteGbrainSettings).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText("gbrain URL")).toHaveValue(`http://${INTERNAL}:3131/mcp`));
  });

  it("warns when no grant signing key is set", async () => {
    vi.mocked(api.getGbrainSettings).mockResolvedValue(settings({ grant_signing_key_set: false }));
    render(<GbrainAdmin />);
    expect(await screen.findByText(/agents get no shared memory access/)).toBeInTheDocument();
  });
});

// ─── Status list and team brains ─────────────────────────────────────────────

const teamSettings = (over: Partial<api.TeamGbrainSettings> = {}): api.TeamGbrainSettings => ({
  ...settings(), team_id: "t2", team_name: "SupplyCommander", inherits_global: true, ...over,
});

describe("brain status and team brains", () => {
  const overview = (brains: api.BrainEntry[], can_configure: boolean) =>
    vi.mocked(api.listBrains).mockResolvedValue({ brains, can_configure, legacy: false, unknown: false });
  const entry = (id: string, name: string, status: "ok" | "unavailable", detail: string | null = null): api.BrainEntry => ({
    id, scope: id === "global" ? "global" : "team", team_id: id === "global" ? null : id,
    team_name: id === "global" ? null : name, name, source: "env", status, detail, write_namespace: "carrier",
  });

  it("shows every brain's status to someone who cannot configure them, and no settings", async () => {
    overview([entry("t1", "Personal", "ok"), entry("t2", "SupplyCommander", "unavailable", "timeout")], false);
    render(<GbrainAdmin canConfigure={false} />);
    expect(await screen.findByTestId("brain-row-t1")).toHaveTextContent(/Personal.*Connected/);
    expect(screen.getByTestId("brain-row-t2")).toHaveTextContent(/SupplyCommander.*Unavailable — timeout/);
    expect(screen.getByTestId("brain-status-list")).toHaveAttribute("data-status", "mixed");
    expect(screen.queryByLabelText("gbrain URL")).not.toBeInTheDocument();
    expect(api.getGbrainSettings).not.toHaveBeenCalled();
  });

  it("says a team inherits the default brain, and saves a team's own through the team route", async () => {
    overview([entry("global", "Default", "ok")], true);
    vi.mocked(api.getGbrainSettings).mockResolvedValue(envSettings());
    vi.mocked(api.listTeams).mockResolvedValue([{ id: "t2", name: "SupplyCommander", members: [] }]);
    vi.mocked(api.getTeamGbrainSettings).mockResolvedValue(teamSettings());
    vi.mocked(api.saveTeamGbrainSettings).mockResolvedValue(teamSettings({
      inherits_global: false, configured: true, source: "ui", url: `http://${INTERNAL}:3131/mcp`, status: "ok",
    }));
    render(<GbrainAdmin />);
    expect(await screen.findByTestId("team-gbrain-inherits")).toHaveTextContent(/inherits the default brain/);
    const editor = screen.getByTestId("team-gbrain-editor");
    const url = editor.querySelector('input[aria-label="gbrain URL"]') as HTMLInputElement;
    fireEvent.change(url, { target: { value: `http://${INTERNAL}:3131/mcp` } });
    const key = editor.querySelector('input[aria-label="API key"]') as HTMLInputElement;
    fireEvent.change(key, { target: { value: "team-secret" } });
    const save = Array.from(editor.querySelectorAll("button")).find((b) => b.textContent === "Save")!;
    fireEvent.click(save);
    await waitFor(() => expect(api.saveTeamGbrainSettings).toHaveBeenCalled());
    expect(vi.mocked(api.saveTeamGbrainSettings).mock.calls[0][0]).toBe("t2");
    expect(vi.mocked(api.saveTeamGbrainSettings).mock.calls[0][1]).toMatchObject({
      url: `http://${INTERNAL}:3131/mcp`, api_key: { value: "team-secret" },
    });
    expect(api.saveGbrainSettings).not.toHaveBeenCalled();
    expect(await screen.findByTestId("team-gbrain-status")).toHaveTextContent(/Connected/);
  });

  it("says when a team's brain is configured by the deployment", async () => {
    overview([entry("t2", "SupplyCommander", "ok")], true);
    vi.mocked(api.getGbrainSettings).mockResolvedValue(settings());
    vi.mocked(api.listTeams).mockResolvedValue([{ id: "t2", name: "SupplyCommander", members: [] }]);
    vi.mocked(api.getTeamGbrainSettings).mockResolvedValue(teamSettings({
      inherits_global: false, configured: true, source: "env", env_configured: true, api_key: "deployment", status: "ok",
    }));
    render(<GbrainAdmin />);
    expect(await screen.findByTestId("team-gbrain-source")).toHaveTextContent(/configured by the deployment \(GBRAIN_TEAMS\)/);
  });
});

describe("brain icon", () => {
  it("opens the brain page when clicked", async () => {
    const open = vi.fn();
    render(<BrainHealthIndicator compact onClick={open} />);
    const icon = await screen.findByTestId("brain-health");
    fireEvent.click(icon);
    expect(open).toHaveBeenCalled();
  });
});

describe("gbrain executor authentication", () => {
  const uiSettings = (over: Partial<GbrainSettings> = {}) => settings({
    configured: true, source: "ui", url: "https://brain.example.com/mcp", api_key: "encrypted", status: "ok", ...over,
  });

  it("switches to client credentials, sending the secret but never prefilling it", async () => {
    vi.mocked(api.getGbrainSettings).mockResolvedValue(uiSettings());
    vi.mocked(api.saveGbrainSettings).mockResolvedValue(uiSettings({
      auth: {
        type: "client_credentials", token_url: "https://brain.example.com/oauth/token", client_id: "carrier",
        scope: "read executor", auth_method: "client_secret_basic", client_secret: "encrypted",
      },
    }));
    render(<GbrainAdmin />);
    const ed = within(await screen.findByTestId("gbrain-editor"));
    fireEvent.change(ed.getByLabelText("Authentication method"), { target: { value: "client_credentials" } });
    const save = ed.getByRole("button", { name: /^Save$/ });
    expect(save).toBeDisabled();
    expect(ed.getByTestId("gbrain-auth-problem")).toHaveTextContent(/token endpoint/);
    fireEvent.change(ed.getByLabelText("Token endpoint"), { target: { value: "https://brain.example.com/oauth/token" } });
    fireEvent.change(ed.getByLabelText("Client id"), { target: { value: "carrier" } });
    fireEvent.change(ed.getByLabelText("Scope"), { target: { value: "read executor" } });
    expect(ed.getByTestId("gbrain-auth-problem")).toHaveTextContent(/client secret/);
    fireEvent.change(ed.getByLabelText("Client secret"), { target: { value: "s3cret" } });
    fireEvent.change(ed.getByLabelText("Wake secret"), { target: { value: "wake-s3cret" } });
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    await waitFor(() => expect(api.saveGbrainSettings).toHaveBeenCalled());
    const sent = vi.mocked(api.saveGbrainSettings).mock.calls[0][0];
    expect(sent.auth).toEqual({
      type: "client_credentials", token_url: "https://brain.example.com/oauth/token", client_id: "carrier",
      scope: "read executor", auth_method: "client_secret_basic", client_secret: { value: "s3cret" },
    });
    expect(sent.wake_secret).toEqual({ value: "wake-s3cret" });
    // After the save the secrets are shown only as how they are held.
    await waitFor(() => expect(ed.getByLabelText("Client secret")).toHaveValue(""));
    expect(ed.getByTestId("gbrain-client_secret-kind")).toHaveTextContent(/stored encrypted/);
  });

  it("keeps a stored client secret when only the scope changes", async () => {
    const cc = uiSettings({
      auth: {
        type: "client_credentials", token_url: "https://brain.example.com/oauth/token", client_id: "carrier",
        scope: "read", auth_method: "client_secret_post", client_secret: "encrypted",
      },
      wake_secret: "secret_ref", wake_secret_ref: "gbrain-wake",
    });
    vi.mocked(api.getGbrainSettings).mockResolvedValue(cc);
    vi.mocked(api.saveGbrainSettings).mockResolvedValue(cc);
    render(<GbrainAdmin />);
    const ed = within(await screen.findByTestId("gbrain-editor"));
    expect(ed.getByLabelText("Token endpoint")).toHaveValue("https://brain.example.com/oauth/token");
    expect(ed.getByLabelText("Client secret")).toHaveValue("");
    expect(ed.getByTestId("gbrain-wake_secret-kind")).toHaveTextContent("gbrain-wake");
    fireEvent.change(ed.getByLabelText("Scope"), { target: { value: "read executor" } });
    fireEvent.click(ed.getByRole("button", { name: /^Save$/ }));
    await waitFor(() => expect(api.saveGbrainSettings).toHaveBeenCalled());
    const sent = vi.mocked(api.saveGbrainSettings).mock.calls[0][0];
    expect(sent.auth).toEqual({
      type: "client_credentials", token_url: "https://brain.example.com/oauth/token", client_id: "carrier",
      scope: "read executor", auth_method: "client_secret_post",
    });
    expect(sent.wake_secret).toBeUndefined();
  });
});
