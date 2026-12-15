/**
 * gbrain settings screen: the deployment's configuration is shown (never the
 * key), an override needs its key, http only for allowlisted internal hosts,
 * revert, and the brain icon refreshed after a change.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    checkBrainHealth: vi.fn(async () => ({ status: "not_configured", detail: null })),
    getGbrainSettings: vi.fn(),
    saveGbrainSettings: vi.fn(),
    deleteGbrainSettings: vi.fn(),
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
    await waitFor(() => expect(api.checkBrainHealth).toHaveBeenCalledTimes(1));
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
    await waitFor(() => expect(api.checkBrainHealth).toHaveBeenCalledTimes(2));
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
    expect(screen.getByTestId("gbrain-api_key-kind").textContent).toMatch(/KMS-encrypted/);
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

describe("brain icon", () => {
  it("opens the gbrain settings for super admins", async () => {
    vi.mocked(api.checkBrainHealth).mockResolvedValue({ status: "ok", detail: null });
    const open = vi.fn();
    render(<BrainHealthIndicator compact onClick={open} />);
    const icon = await screen.findByTestId("brain-health");
    fireEvent.click(icon);
    expect(open).toHaveBeenCalled();
  });
});
