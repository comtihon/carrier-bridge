/** The browser's first render must match the page built without config.js. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";

async function providers(authEnabled: boolean) {
  vi.resetModules();
  vi.doMock("@/lib/config", async () => ({
    ...(await vi.importActual<typeof import("@/lib/config")>("@/lib/config")), AUTH_ENABLED: authEnabled,
  }));
  return (await import("./Providers")).Providers;
}

afterEach(() => { vi.doUnmock("@/lib/config"); });

describe("Providers", () => {
  it("hydrates without a mismatch when config.js turns sign-in off", async () => {
    const Built = await providers(true);
    const host = document.createElement("div");
    host.innerHTML = renderToString(<Built><p>app</p></Built>);
    const InBrowser = await providers(false);
    const onRecoverableError = vi.fn();
    const root = await act(async () => hydrateRoot(host, <InBrowser><p>app</p></InBrowser>, { onRecoverableError }));
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(host).toHaveTextContent("app");
    act(() => root.unmount());
  });
});
