# Carrier Bridge

The web UI of [AI Agents Carrier](https://github.com/comtihon/ai-agents-carrier),
a software factory, an AI orchestration platform and a workflow automation
engine in one. Build, run and supervise workflows and agents: a workflow editor and canvas,
agents, scripts, datasources (REST, GraphQL, Google Sheets, Pub/Sub), events,
run history, approvals, a chat panel, and agent sessions: long work with one
agent on a connected machine (`packages/chat`), shown when the backend offers it.

Built with Next.js (static export), React and Tailwind.

## Development

Use the Node.js version in `.nvmrc`. jsdom requires Node.js 22.22.2 or newer
on the Node.js 22 release line.

```bash
nvm install && nvm use             # if using nvm
npm install
cp .env.local.example .env.local   # point BACKEND_URL at your backend
npm run dev                        # http://localhost:3000
npm test
```

## Configuration

Settings come from `window.runtimeConfig` (`public/config.js`, which a
deployment overwrites) and fall back to `NEXT_PUBLIC_*` build-time variables —
see `src/lib/config.ts`:

| Key | Purpose |
| --- | --- |
| `BACKEND_URL` / `NEXT_PUBLIC_BACKEND_URL` | Backend base URL (default `http://localhost:8000`) |
| `NEXT_PUBLIC_AUTH_ENABLED` | `false` disables OIDC login |
| `NEXT_PUBLIC_ZITADEL_ISSUER`, `NEXT_PUBLIC_ZITADEL_CLIENT_ID` | OIDC issuer and client (any OIDC provider with PKCE) |
| `NEXT_PUBLIC_OIDC_SCOPE` | Scopes requested at sign-in (default `openid profile email`); add e.g. `groups` when the provider puts group memberships behind a scope |
| `NEXT_PUBLIC_GOOGLE_PICKER_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY` | Optional Google Drive picker |
| `NEXT_PUBLIC_SHEETS_COMPUTE_WRITES_ENABLED` | Offer generated-code sheet write bindings |
| `NEXT_PUBLIC_SHOW_RAW_JSON` | Show the raw JSON inspector in run details |
| `NEXT_PUBLIC_SENTRY_DSN` | Sentry DSN for browser error reporting. Empty/unset = off, and the Sentry SDK is not even downloaded |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | Sentry `environment` tag (e.g. `prod`, `home`); unset = Sentry's default |
| `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` | Performance tracing sample rate `0`–`1` (default `0`: errors only) |

### Error reporting (Sentry)

Opt-in per deployment via the three `NEXT_PUBLIC_SENTRY_*` keys above (runtime
only, so the same release tarball can report to a different project per
environment). The release is reported as `carrier-bridge@X.Y.Z`.
Privacy: no session replay, no user info or IP, no cookies, headers or
request/response bodies; OIDC `code`/`state`/tokens are removed from URLs,
messages and breadcrumbs before anything is sent (`src/lib/sentry.ts`). Also
switch on *Prevent Storing of IP Addresses* in the Sentry project settings.
Render errors caught by the run-detail error boundary are reported too.

If your static host sends a `Content-Security-Policy`, its `connect-src` must
allow the Sentry ingest host from the DSN (e.g. `https://o123.ingest.de.sentry.io`),
otherwise the browser blocks the reports.

## Releases and deployment

Every push to `main` runs CI (typecheck, tests, build), tags `vX.Y.Z` and
publishes a GitHub Release with `carrier-bridge-vX.Y.Z.tar.gz` (the static
export). `X.Y` is `VERSION`, `Z` the number of commits on `main`.

Development happens on `staging`. A push there publishes the same tarball as
pre-release `vX.Y.Z-staging.N`; `releases/latest` never names one.

The build is environment-agnostic. To deploy, unpack the tarball onto any
static host (bucket + CDN, nginx, ...) and overwrite `config.js` with your
settings:

```js
window.runtimeConfig = {
  BACKEND_URL: "https://carrier.example.com",
  NEXT_PUBLIC_AUTH_ENABLED: true,
  NEXT_PUBLIC_ZITADEL_ISSUER: "https://auth.example.com",
  NEXT_PUBLIC_ZITADEL_CLIENT_ID: "<client id>",
  // optional: browser error reporting
  NEXT_PUBLIC_SENTRY_DSN: "https://<key>@o<org>.ingest.de.sentry.io/<project>",
  NEXT_PUBLIC_SENTRY_ENVIRONMENT: "prod",
};
```

## License

Apache License 2.0 — see [LICENSE](LICENSE).
