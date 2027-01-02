import { afterEach, describe, expect, it, vi } from "vitest";
import { getAutocleanSettings, saveAutocleanSettings, type AutocleanSettings } from "./autocleanApi";
import { getStatistics } from "./statisticsApi";

vi.mock("./oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));

/** Requests as they leave the browser: screens are tested with these functions mocked. */
function requests(answer: unknown = {}) {
  const fetched = vi.fn(async (_url: string, _init?: RequestInit) =>
    new Response(JSON.stringify(answer), { status: 200, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetched);
  return () => fetched.mock.calls.map(([url, init]) => {
    const { pathname, searchParams } = new URL(String(url));
    return { path: pathname, query: Object.fromEntries(searchParams), method: init?.method ?? "GET", body: init?.body };
  });
}
afterEach(() => vi.unstubAllGlobals());

describe("requests to the backend", () => {
  it("adds the period to statistics that have a query of their own", async () => {
    const sent = requests();
    await getStatistics("events?top=10", "7d", false);
    await getStatistics("runs", "24h", true);
    expect(sent()).toMatchObject([
      { path: "/api/v1/statistics/events", query: { top: "10", period: "7d", include_system: "false" } },
      { path: "/api/v1/statistics/runs", query: { period: "24h" } },
    ]);
  });

  it("keeps the rules of the cleanup in the general settings", async () => {
    const sent = requests({ value: {}, version: 1 });
    await getAutocleanSettings();
    await saveAutocleanSettings({} as AutocleanSettings, 1);
    expect(sent()).toMatchObject([
      { path: "/api/v1/settings/autoclean", method: "GET" },
      { path: "/api/v1/settings/autoclean", method: "PUT", body: JSON.stringify({ value: {}, version: 1 }) },
    ]);
  });
});
