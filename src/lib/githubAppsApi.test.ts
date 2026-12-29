import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./oidc", () => ({ getAccessToken: vi.fn(async () => "tok") }));

import {
  deleteGitHubApp, listGitHubAppNames, listGitHubApps, saveGitHubApp, saveGitHubAppLimits, startGitHubAppManifest, testGitHubApp,
} from "./api";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

function respond(status: number, body?: unknown) {
  fetchMock.mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), { status }));
}

function sent() {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return { path: url.split("/api/v1")[1], method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
}

describe("additional GitHub Apps", () => {
  it("lists the Apps and their names", async () => {
    respond(200, { editable: true, can_create_app: true, apps: [] });
    await expect(listGitHubApps()).resolves.toMatchObject({ apps: [] });
    respond(200, { names: ["workflows"] });
    await expect(listGitHubAppNames()).resolves.toEqual(["workflows"]);
  });

  it("answers null on an older backend, and only then", async () => {
    respond(404, { detail: "Not Found" });
    await expect(listGitHubApps()).resolves.toBeNull();
    respond(404, { detail: "Not Found" });
    await expect(listGitHubAppNames()).resolves.toBeNull();
    respond(403, { detail: "super admins only" });
    await expect(listGitHubApps()).rejects.toThrow("super admins only");
  });

  it("saves, tests and deletes one by name", async () => {
    respond(200, { name: "workflows" });
    await saveGitHubApp("workflows", { app_id: "7", private_key: { value: "pem" } });
    expect(sent()).toEqual({
      path: "/integrations/github/apps/workflows", method: "PUT", body: { app_id: "7", private_key: { value: "pem" } },
    });

    fetchMock.mockReset();
    respond(200, { name: "workflows" });
    await testGitHubApp("workflows");
    expect(sent()).toMatchObject({ path: "/integrations/github/apps/workflows/test", method: "POST" });

    fetchMock.mockReset();
    respond(204);
    await expect(deleteGitHubApp("workflows")).resolves.toBeUndefined();
    expect(sent()).toMatchObject({ path: "/integrations/github/apps/workflows", method: "DELETE" });
  });

  it("saves the limits on their own", async () => {
    respond(200, { name: "approvals" });
    const limits = { allow: [], deny: [{ workflows: [], repos: ["acme/terraform"], branches: ["main"] }] };
    await saveGitHubAppLimits("approvals", limits);
    expect(sent()).toEqual({ path: "/integrations/github/apps/approvals/limits", method: "PUT", body: limits });
  });

  it("starts Create on GitHub under the App's name", async () => {
    respond(200, { post_url: "https://github.com/settings/apps/new", manifest: {} });
    const body = { app_name: "acme-workflows", permissions: { contents: "write", workflows: "write" } } as const;
    await startGitHubAppManifest("workflows", body);
    expect(sent()).toEqual({ path: "/integrations/github/apps/workflows/manifest", method: "POST", body });
  });
});
