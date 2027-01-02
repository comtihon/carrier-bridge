# AGENTS.md: how to work in carrier-bridge

Rules for coding agents (Claude Code, Codex) and humans. Short and binding.
Background: `README.md` (setup, runtime config, deployment).

## Stack

Next.js 16 (App Router, **static export**: `output: "export"`; no server
code, no API routes, no SSR data fetching), React 19, TypeScript `strict`,
Tailwind, SWR, `@xyflow/react` for the workflow canvas, `oidc-client-ts`
(Zitadel), Vitest + Testing Library on jsdom. Use the Node 22 version in
`.nvmrc` for local development and CI. It talks to the
carrier backend (`ai-agents-carrier`) over `/api/v1`.

## Commands

```bash
npm ci                    # install exactly the lockfile
npm run dev               # http://localhost:3000, backend from public/config.js
npm run lint              # ESLint (next/core-web-vitals + next/typescript)
npm run typecheck         # tsc --noEmit
npm test -- --run         # vitest once (without --run it watches)
npm run test:coverage     # vitest with coverage (CI full tier)
npm run build             # static export into out/
```

## Workflow

- Branch from `staging` (`feat/…`, `fix/…`, `ci/…`, `docs/…`), open a PR against it.
  Never push to `staging` or `main`. Every merge to `staging` publishes the
  pre-release `vX.Y.Z-staging.N`; a pull request from `staging` to `main` releases.
- Commit messages are Conventional Commits, matching history:
  `feat(runners): …`, `fix: …`, `chore: …`. Imperative, ≤72-char subject,
  body says *why*. One logical change per commit.
- A release is numbered `VERSION` plus the number of commits on `main`. Change
  `VERSION` (`X.Y`) only for a new minor or major version; leave the `version`
  in `package.json` alone, the release job sets it while it builds.
- Keep PRs focused. A bug you notice on the way gets its own commit or PR,
  and is mentioned in the PR description.

## The chat package

`packages/chat` (`carrier-chat`) is an npm workspace: the chat of carrier as a
React component and as the web component `<carrier-chat>`. It must not import
from `src/` (a lint rule), has type-aware ESLint rules without warnings, and its
types in `src/client/types.ts` mirror the Rust crate `carrier-chat`.

```bash
npm run dev -w carrier-chat          # the chat with a fake server; /?entries=10000, /?shared for two people in one
npm run lint -w carrier-chat         # also typecheck, build
npm test -w carrier-chat -- --run
```

## Definition of done

1. `npm run lint`, `npm run typecheck` and `npm test -- --run` pass locally,
   with no new ESLint warnings in the files you touched.
2. New behaviour has a test; a bug fix has a test that fails without the fix.
3. UI changes: run `npm run dev` and click through the flow; `npm run build`
   if you touched config, routing, `next.config.js` or `public/`.
4. CI is green. Tiers (`.github/workflows/ci.yml`):
   - **`pr-gate`** (every PR): actionlint, ESLint, tsc, vitest, the chat package, gitleaks, osv-scanner,
     static export build + served smoke test.
   - **`full-suite`** (push to main or staging, PR label **`full-ci`**, manual dispatch):
     vitest coverage and the release dry run (tarball built, nothing published).
   - Add `full-ci` to PRs touching dependencies, the build/config, `public/`,
     routing or the workflows. Main runs it before it releases.
5. README updated when runtime config keys (`window.runtimeConfig`) or
   deployment steps change.

## TypeScript rules

- `strict` is on and stays on. No `any`: use `unknown` and narrow, or a
  type from `src/lib/types.ts`. If `any` is truly needed (third-party gap),
  add `// eslint-disable-next-line @typescript-eslint/no-explicit-any -- <reason>`.
  Existing bare `any`s (~7) are warnings; don't add more.
- No `@ts-ignore`; `@ts-expect-error -- <reason>` only for a library bug.
- No non-null `!` on data from the backend; handle the missing case.
- Backend shapes live in `src/lib/types.ts` and mirror the backend models;
  change both sides in step (backend PR first) and keep fields optional when
  older backends may not send them.
- Unused variables are warnings for now; prefix intentionally unused ones
  with `_`. Don't leave new ones.

## React rules

- Components that use hooks or the browser start with `"use client"`.
  Everything renders in the browser; guard `window`/`localStorage` access
  with `typeof window !== "undefined"` in code that can run during the
  static build.
- **Hooks are called unconditionally, before any early `return`.** For a
  component whose variant depends on data, dispatch to separate components
  (see `ApprovalPanel`). `react-hooks/rules-of-hooks` is an error in CI.
- Fix `exhaustive-deps` warnings in code you touch; don't silence them
  without a comment explaining why the dependency is stable.
- Server data comes through SWR hooks in `src/hooks/` (one shared key per
  resource, e.g. `useDatasources`); mutate through `src/lib/api.ts` and then
  `mutate`/`reload`. No `fetch` in components.
- Keep state local; lift it only as far as needed; context for cross-cutting
  scope (`UsageScopeProvider`, `ReadonlyContext`). No new global state library.
- Styling is Tailwind classes, `clsx`/`tailwind-merge` for conditionals,
  shared field styles in `src/components/fieldStyles.ts`. No CSS-in-JS, no
  inline style objects except for computed geometry.
- `WorkflowEditor.tsx` is very large: add new UI as separate components or
  files and import them, rather than growing it.

## API client and auth

- All backend calls go through `request<T>()` in `src/lib/api.ts`, which adds
  the OIDC bearer token (`getAccessToken()`) and turns a backend `detail`
  into the `Error` message. Add a typed function there per endpoint.
- Show backend error messages to the user as they are (they are written for
  people); don't swallow errors. Catch, display, keep the form state.
- Runtime settings come from `window.runtimeConfig` (`public/config.js`,
  replaced at deploy time) via `src/lib/config.ts`. One build serves every
  environment: never bake environment URLs or client ids into code.
- Tokens stay in `oidc-client-ts`'s storage. Never log them, put them in
  URLs, or copy them to `localStorage` yourself. Redirect targets after login
  are fragments only (`returnHash`), never full URLs.

## Accessibility

- Use real elements: `<button>` for actions, `<a href>` for navigation,
  `<label htmlFor>` for inputs. No clickable `<div>`.
- Icon-only buttons (lucide icons) need `aria-label` (or `title` + `aria-label`).
- Dialogs/modals: focusable, closable with Escape, focus returns to the opener.
- Status must not be conveyed by colour alone (badges carry text).
- Tests query by role and label (`getByRole("button", { name: … })`), which
  also checks the accessible name.

## Tests

- Vitest + Testing Library, files next to the code (`Foo.test.tsx`) or in
  `src/lib/*.test.ts` for pure logic. `globals: true`, jsdom, setup in `src/test/setup.ts`.
- Mock at the API boundary: `vi.mock("@/lib/api", …)` spreading
  `vi.importActual` and replacing only the functions the test needs. Don't
  mock the component under test or React internals.
- Assert what the user sees and does (`screen`, `fireEvent`/`waitFor`),
  not implementation details or snapshots of large trees.
- Pure logic (`src/lib/*`) gets plain unit tests; prefer moving logic out of
  components into `src/lib` to test it.

## Security and dependencies

- No secrets, tokens or internal hostnames in code, tests, `public/config.js`
  or commit messages. `config.js` in git holds only local-dev defaults.
- Never inject unsanitised HTML. `dangerouslySetInnerHTML` is used once
  (`ValueView`, Prism output of escaped text); any new use needs review and
  a comment on why the input is safe. Markdown goes through `react-markdown`.
- Add dependencies with `npm install <pkg>` (lockfile updated, `^` ranges as
  the rest of `package.json`) and a reason in the PR. Prefer what is already
  here (SWR, clsx, lucide-react) over new libraries.
- osv-scanner fails on new advisories. Fix by upgrading. Only add an entry to
  `osv-scanner.toml` with a reason and an expiry, and say so in the PR.

## Do not

- Disable, skip (`.skip`/`.only`) or delete tests to get green; don't loosen
  assertions to match new output without explaining why the old one was wrong.
- Add `eslint-disable` without a reason, turn rules off in `.eslintrc.json`,
  or weaken `tsconfig.json`.
- Make drive-by refactors, reformat untouched files or rename across the
  codebase inside a feature PR.
- Add server-only Next features (API routes, `getServerSideProps`, middleware,
  `next/image` optimisation): the app is a static export.
- Push to `main` or `staging`, force-push shared branches, merge your own PR without review,
  or create tags/releases by hand.
