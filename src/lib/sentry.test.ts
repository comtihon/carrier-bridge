import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ErrorEvent } from "@sentry/react";
import { sentryConfig } from "@/lib/config";
import {
  _resetSentryForTests,
  initSentry,
  reportBoundaryError,
  scrubBreadcrumb,
  scrubEvent,
  scrubHeaders,
  scrubText,
  sentryOptions,
} from "@/lib/sentry";

type SentryModule = typeof import("@sentry/react");

function fakeSentry() {
  return {
    init: vi.fn(),
    captureReactException: vi.fn(),
    browserTracingIntegration: vi.fn(() => ({ name: "BrowserTracing" })),
  };
}

beforeEach(() => {
  _resetSentryForTests();
});

describe("sentryConfig", () => {
  it("is off without a DSN", () => {
    expect(sentryConfig(undefined)).toBeNull();
    expect(sentryConfig({})).toBeNull();
    expect(sentryConfig({ NEXT_PUBLIC_SENTRY_DSN: "  " })).toBeNull();
  });

  it("reads DSN, environment and a clamped sample rate", () => {
    expect(
      sentryConfig({
        NEXT_PUBLIC_SENTRY_DSN: "https://k@o1.ingest.de.sentry.io/2",
        NEXT_PUBLIC_SENTRY_ENVIRONMENT: "home",
        NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: "0.25",
      }),
    ).toEqual({ dsn: "https://k@o1.ingest.de.sentry.io/2", environment: "home", tracesSampleRate: 0.25 });
    expect(sentryConfig({ NEXT_PUBLIC_SENTRY_DSN: "x", NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: 7 })?.tracesSampleRate).toBe(1);
    expect(sentryConfig({ NEXT_PUBLIC_SENTRY_DSN: "x", NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: "nope" })?.tracesSampleRate).toBe(0);
    expect(sentryConfig({ NEXT_PUBLIC_SENTRY_DSN: "x" })).toEqual({ dsn: "x", environment: undefined, tracesSampleRate: 0 });
  });
});

describe("initSentry", () => {
  it("does not load or initialise the SDK without a DSN", async () => {
    const load = vi.fn();
    await expect(initSentry(null, load)).resolves.toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("boundary errors are a no-op when off", async () => {
    await initSentry(null);
    expect(() => reportBoundaryError(new Error("x"), { componentStack: "" })).not.toThrow();
  });

  it("initialises once with privacy options when a DSN is set", async () => {
    const sentry = fakeSentry();
    const load = vi.fn(async () => sentry as unknown as SentryModule);
    const cfg = { dsn: "https://k@o1.ingest.de.sentry.io/2", environment: "home", tracesSampleRate: 0 };
    await initSentry(cfg, load);
    await initSentry(cfg, load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(sentry.init).toHaveBeenCalledTimes(1);
    const opts = sentry.init.mock.calls[0][0];
    expect(opts).toMatchObject({
      dsn: cfg.dsn,
      environment: "home",
      tracesSampleRate: 0,
      integrations: [],
      tracePropagationTargets: [],
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [] },
    });
    expect(opts.release).toMatch(/^carrier-bridge@/);
    expect(sentry.browserTracingIntegration).not.toHaveBeenCalled();

    reportBoundaryError(new Error("boom"), { componentStack: "at X" });
    await vi.waitFor(() => expect(sentry.captureReactException).toHaveBeenCalledTimes(1));
  });

  it("adds browser tracing only when traces are sampled", () => {
    const sentry = fakeSentry();
    const opts = sentryOptions({ dsn: "x", tracesSampleRate: 0.1 }, sentry as unknown as SentryModule);
    expect(sentry.browserTracingIntegration).toHaveBeenCalled();
    expect(opts.integrations).toHaveLength(1);
  });

  it("swallows a failing SDK load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(initSentry({ dsn: "x", tracesSampleRate: 0 }, () => Promise.reject(new Error("blocked")))).resolves.toBeNull();
    warn.mockRestore();
  });
});

describe("scrubbing", () => {
  it("removes OIDC codes and tokens from query and fragment", () => {
    expect(scrubText("https://b.example/callback?code=abc123&state=xyz&iss=https%3A%2F%2Fauth")).toBe(
      "https://b.example/callback?code=[Filtered]&state=[Filtered]&iss=https%3A%2F%2Fauth",
    );
    expect(scrubText("https://b.example/#access_token=eyJ.a.b&id_token=eyJ.c.d&token_type=Bearer")).toBe(
      "https://b.example/#access_token=[Filtered]&id_token=[Filtered]&token_type=Bearer",
    );
    expect(scrubText("/#/runs/42?tab=trace")).toBe("/#/runs/42?tab=trace");
    expect(scrubText("401 for Bearer eyJhbGciOi.payload.sig")).toBe("401 for Bearer [Filtered]");
    expect(scrubText("https://id.example/end?id_token_hint=eyJ.a.b&client_id=c")).toBe(
      "https://id.example/end?id_token_hint=[Filtered]&client_id=c",
    );
    expect(scrubText('Bad answer: {"refresh_token": "r1","expires_in":1}')).toBe(
      'Bad answer: {"refresh_token": "[Filtered]","expires_in":1}',
    );
  });

  it("drops credential headers case-insensitively", () => {
    expect(
      scrubHeaders({ Authorization: "Bearer t", COOKIE: "a=b", "User-Agent": "UA", Referer: "https://b/callback?code=c" }),
    ).toEqual({ "User-Agent": "UA", Referer: "https://b/callback?code=[Filtered]" });
    expect(scrubHeaders(undefined)).toBeUndefined();
  });

  it("strips request data, cookies, IP and secrets from events", () => {
    const event = {
      type: undefined,
      message: "failed /callback?code=c1",
      request: {
        url: "https://b/callback?code=c1&state=s1",
        headers: { authorization: "Bearer t", "User-Agent": "UA" },
        cookies: { sid: "1" },
        data: { password: "p" },
        query_string: "code=c1&x=1",
      },
      user: { id: "u1", ip_address: "1.2.3.4" },
      exception: { values: [{ type: "Error", value: "GET /x#id_token=tok failed" }] },
      breadcrumbs: [{ category: "fetch", data: { url: "/api?access_token=t", method: "GET", status_code: 200, request_body: "b" } }],
    } as unknown as ErrorEvent;
    const out = scrubEvent(event);
    expect(out.message).toBe("failed /callback?code=[Filtered]");
    expect(out.request).toEqual({
      url: "https://b/callback?code=[Filtered]&state=[Filtered]",
      headers: { "User-Agent": "UA" },
      query_string: "code=[Filtered]&x=1",
    });
    expect(out.user).toEqual({ id: "u1", ip_address: null });
    expect(out.exception?.values?.[0].value).toBe("GET /x#id_token=[Filtered] failed");
    expect(out.breadcrumbs?.[0].data).toEqual({ url: "/api?access_token=[Filtered]", method: "GET", status_code: 200 });
  });

  it("keeps only method/url/status on fetch and xhr breadcrumbs", () => {
    expect(
      scrubBreadcrumb({
        category: "xhr",
        data: { method: "POST", url: "/token?code=c", status_code: 400, body: "secret", response: "r", request_headers: {} },
      }).data,
    ).toEqual({ method: "POST", url: "/token?code=[Filtered]", status_code: 400 });
  });

  it("scrubs navigation and console breadcrumbs without dropping their data", () => {
    expect(scrubBreadcrumb({ category: "navigation", data: { from: "/callback?code=c&state=s", to: "/#/runs" } }).data).toEqual({
      from: "/callback?code=[Filtered]&state=[Filtered]",
      to: "/#/runs",
    });
    expect(scrubBreadcrumb({ category: "console", message: "redirect #access_token=t" }).message).toBe(
      "redirect #access_token=[Filtered]",
    );
  });
});
