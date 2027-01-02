/**
 * Opt-in Sentry error reporting.
 *
 * Off unless `config.js` sets `NEXT_PUBLIC_SENTRY_DSN`. When it is off,
 * `@sentry/react` is never imported (it lives in its own chunk, loaded by the
 * dynamic `import()` below), so deployments without Sentry pay nothing.
 *
 * Privacy: no session replay, no user info / IP, no cookies, headers or
 * bodies; OIDC codes and tokens are cut out of every URL and message that
 * leaves the browser (see the scrub* functions, which are pure and tested).
 */
import type { Breadcrumb, BrowserOptions, ErrorEvent } from "@sentry/react";
import type { ErrorInfo } from "react";
import { BRIDGE_VERSION, sentryConfig, type SentryRuntimeConfig } from "@/lib/config";

type SentryModule = typeof import("@sentry/react");

const FILTERED = "[Filtered]";

/**
 * Query/fragment parameters that carry OIDC secrets (authorization code,
 * tokens) or values tied to them. Matched in `?…`, `&…` and `#…`, so both the
 * `/callback?code=…&state=…` redirect and implicit-flow fragments are covered.
 */
const SECRET_PARAMS = [
  "code",
  "state",
  "session_state",
  "access_token",
  "id_token",
  "id_token_hint",
  "refresh_token",
  "token",
  "client_secret",
  "code_verifier",
];

const SECRET_PARAM_RE = new RegExp(`([?&#](?:${SECRET_PARAMS.join("|")})=)[^&#\\s"']*`, "gi");
/** The same in JSON, as in a token response quoted by an error message. */
const SECRET_JSON_RE = /("(?:access_token|id_token|refresh_token|code_verifier|client_secret)"\s*:\s*")[^"]*/gi;
const BEARER_RE = /\b(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi;

/** Replace OIDC codes/tokens in URLs or free text (query, fragment, bearer). */
export function scrubText(text: string): string {
  return text.replace(SECRET_PARAM_RE, `$1${FILTERED}`).replace(SECRET_JSON_RE, `$1${FILTERED}`)
    .replace(BEARER_RE, `$1${FILTERED}`);
}

function scrubMaybe<T>(value: T): T {
  return (typeof value === "string" ? scrubText(value) : value) as T;
}

const SECRET_HEADERS = new Set(["authorization", "cookie", "set-cookie", "proxy-authorization", "x-api-key"]);

/** Drop credential headers (case-insensitive) and scrub the rest (e.g. Referer). */
export function scrubHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!headers) return headers;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (SECRET_HEADERS.has(k.toLowerCase())) continue;
    out[k] = scrubText(String(v));
  }
  return out;
}

/** `beforeSend`: strip credentials, bodies and OIDC secrets from an error event. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    const req = { ...event.request };
    req.url = scrubMaybe(req.url);
    req.headers = scrubHeaders(req.headers);
    delete req.cookies;
    delete req.data;
    if (typeof req.query_string === "string") {
      // query_string has no leading "?"; add one so the same regex applies.
      req.query_string = scrubText(`?${req.query_string}`).slice(1);
    } else if (req.query_string) {
      delete req.query_string;
    }
    event.request = req;
  }
  if (event.user) {
    // Never send the IP (nor let Sentry infer it from the connection).
    event.user = { ...event.user, ip_address: null };
  }
  event.message = scrubMaybe(event.message);
  event.transaction = scrubMaybe(event.transaction);
  if (event.exception?.values) {
    event.exception.values = event.exception.values.map((ex) => ({ ...ex, value: scrubMaybe(ex.value) }));
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((b) => scrubBreadcrumb(b));
  }
  return event;
}

/** Keys of fetch/xhr breadcrumb data that are safe to keep (no bodies, no headers). */
const HTTP_CRUMB_KEYS = new Set(["method", "url", "status_code"]);

/** `beforeBreadcrumb`: scrub URLs/messages; keep only method/url/status for HTTP. */
export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb {
  const out: Breadcrumb = { ...crumb, message: scrubMaybe(crumb.message) };
  if (crumb.data) {
    const isHttp = crumb.category === "fetch" || crumb.category === "xhr" || crumb.type === "http";
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(crumb.data)) {
      if (isHttp && !HTTP_CRUMB_KEYS.has(k)) continue;
      data[k] = scrubMaybe(v);
    }
    out.data = data;
  }
  return out;
}

/** The `Sentry.init` options for a runtime config; exported for tests. */
export function sentryOptions(cfg: SentryRuntimeConfig, sentry: Pick<SentryModule, "browserTracingIntegration">): BrowserOptions {
  return {
    dsn: cfg.dsn,
    environment: cfg.environment,
    release: `carrier-bridge@${BRIDGE_VERSION}`,
    // SDK v11 replaced `sendDefaultPii` with `dataCollection`: collect no
    // user info, cookies, headers or bodies; drop secret-looking query params.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: { deny: SECRET_PARAMS },
    },
    // Only the default integrations (no replay, no feedback widget); add
    // browser tracing when traces are sampled at all.
    integrations: cfg.tracesSampleRate > 0 ? [sentry.browserTracingIntegration()] : [],
    tracesSampleRate: cfg.tracesSampleRate,
    // Don't add sentry-trace/baggage headers to backend calls: the backend's
    // CORS allow-list doesn't include them and preflights would fail.
    tracePropagationTargets: [],
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
  };
}

let loading: Promise<SentryModule | null> | null = null;

/**
 * Initialise Sentry once, if a DSN is configured. Resolves to the SDK module,
 * or null when reporting is off. Safe to call repeatedly (React strict mode).
 */
export function initSentry(
  cfg: SentryRuntimeConfig | null = sentryConfig(),
  load: () => Promise<SentryModule> = () => import("@sentry/react"),
): Promise<SentryModule | null> {
  if (loading) return loading;
  if (!cfg) {
    loading = Promise.resolve(null);
    return loading;
  }
  loading = load()
    .then((sentry) => {
      sentry.init(sentryOptions(cfg, sentry));
      return sentry;
    })
    .catch((err: unknown) => {
      // Reporting must never break the app (e.g. chunk blocked by an ad blocker).
      console.warn("[sentry] failed to initialise:", err);
      return null;
    });
  return loading;
}

/** Report an error caught by a React error boundary; no-op when Sentry is off. */
export function reportBoundaryError(error: unknown, info: ErrorInfo): void {
  void initSentry().then((sentry) => {
    sentry?.captureReactException(error, { componentStack: info.componentStack ?? "" });
  });
}

/** Test hook: forget the cached initialisation. */
export function _resetSentryForTests(): void {
  loading = null;
}
