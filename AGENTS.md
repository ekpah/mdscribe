# Repository agent notes

## Changelog

- Always update `CHANGELOG.md` under the `[Unpublished]` section when creating a commit.
- Add each change under the appropriate `Added`, `Changed`, or `Fixed` heading.
- Commits that touch `packages/markdoc-md` must also update `packages/markdoc-md/CHANGELOG.md` as described by that package's `AGENTS.md`.

## Verification before delivery

- Always run `bun run lint`, `bun run test`, and `bun run knip` before handing off code changes. Report failures rather than skipping checks or treating existing failures as a pass.
- Also run `bun run format:check` and `bun run typecheck`.
- Automated tests must not call live AI models or incur provider charges. Use mocks or local fixture servers instead.
- CI's `Production Docker Build` job builds the production image for every push, so do not run the Docker build in the orb. For dependency, lockfile, Dockerfile, or build-configuration changes, watch that job for the pushed commit, and do not report the change as done until it passes. A host installation or dev-server build is not a substitute for it. To debug a failure locally, run `docker build --build-arg NEXT_PUBLIC_BASE_URL=https://mdscribe.example --tag mdscribe:check .`.

## markdoc-md docs and tag changes

- `apps/docs` holds the markdoc-md docs (Nimbus/Astro, `src/content/markdoc-md`, served at `/docs/markdoc-md`). On `main` they describe exactly what `packages/markdoc-md` and the app's template tags ship; the full target design is on the branch `docs/markdoc-md-draft`. Its second part, `src/content/mdscribe`, served at `/docs/mdscribe`, holds the docs of MDScribe Core with its plugin API and of the components in `packages/ui`, including parts that are only decided or proposed and marked as such; see `apps/docs/AGENT.md`.
- Whenever a thread proposes a new template tag or changes a tag's syntax, attributes, validation or rendering, prepare a draft as described in "Proposing or changing a tag" in `apps/docs/AGENT.md`:
  - write a short summary of the proposal and its open decisions;
  - update the tag's docs page, which is committed together with the implementation;
  - write five stress cases for review only (never on the docs page), each with a Preview and a Code tab;
  - show the user the docs page (screenshots and portal link) and, embedded in the reply, a clickable visual artifact with Preview and Code tabs for the main example and each stress case;
  - update `apps/docs/TODO.md`.
- This applies even when only `packages/markdoc-md` or app code changes.

## Seeded test account

- The development/test seed in `apps/app/scripts/seed.ts` creates the non-production account `test@test.com` with password `password123` (username: `testuser`).
- Use these credentials only against local, test, or explicitly seeded environments. Do not assume the account exists in production.

## Orb preview workflow

- The default `app` service builds with Bun/Turbopack and serves a production review snapshot with Bun, matching the Docker runtime. Start it with `amp orb services ensure`.
- Keep Node installed for build helpers. Do not pass Bun's `--env-file` to the build: Next loads the app's `.env` itself, and forwarding that flag to a Node helper fails. The server still uses Bun's `--env-file`.
- There is no hot reload. After changing app code, run `amp orb service restart app` to rebuild, verify the updated portal, and only then hand it to the user. If the build fails, report that the preview is unavailable or stale.
- Dev mode is optional for rapid agent iteration. Start an internal server with `amp orb service start app-dev --port 3000 --command 'bun --bun next dev apps/app --webpack -p "$PORT"'`; do not add a second default portal.
- Stop it with `amp orb service stop app-dev` before handoff. Keep the production snapshot under `.next/preview` separate from dev output, and do not present a dev server as the final review preview.

## End-to-end verification

- Prove user-facing changes in a real browser with `.agents/e2e --rebuild [spec or playwright args]`, such as `.agents/e2e --rebuild landing`. It starts Postgres and the seeded account, rebuilds and waits for the `app` preview, and runs the Playwright specs in `apps/app/__tests__/e2e/` against the portal URL. Drop `--rebuild` when the app code has not changed since the last build.
- Every test leaves a screenshot and a video in `apps/app/test-results/`; inspect the ones for the changed flow and attach them as evidence. Add or extend a spec when a change alters a user flow.
- Specs that need a signed-in user use `test.use({ storageState: SIGNED_IN_STATE })` from `__tests__/e2e/signed-in.ts`; the `setup` project signs in once. Do not sign in through the form in each test: Better Auth answers the fourth sign-in within 10 seconds with HTTP 429.
- CI's `End-to-end (Playwright)` job builds the app, starts the production server and runs the same specs. Keep the suite under about a minute; drop or merge slow tests rather than letting the job grow.

## Temporary previews

- Put temporary review code in a `__preview__` directory anywhere under `apps/` or `packages/`; these directories are intentionally gitignored.
- For a routable Next.js preview, use `apps/<app>/app/%5F%5Fpreview__/<preview-name>/page.tsx` and open it at `/__preview__/<preview-name>`. Next.js treats a literal underscore-prefixed App Router folder as private, so `%5F%5Fpreview__` is the required filesystem escape for the `__preview__` URL segment and is also gitignored.
- Do not place temporary previews in tracked source or route folders. Treat previews as review aids rather than automated verification, and remove them when the user is finished reviewing them.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
