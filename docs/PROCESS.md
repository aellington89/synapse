# Synapse process

Synapse follows the shared development process in `~/.claude/dev_process/PROCESS.md`. This page
adds only what's specific to Synapse, and records where it does things its own way. The facts
the process needs, such as commands and the default branch, are in the Dev process table in
`CLAUDE.md`.

## Differences from the shared process

None. Synapse is a new repository and starts on the shared process as it is.

## Definition of Ready additions

- [ ] Each delivery plan row estimates its changed lines with its tests and docs, not just the
      code (lockfiles and generated files aside), and a part estimated past about 400 is split
      before `stage: ready`. #4 was planned in two parts and shipped in four, each split found
      mid-implementation.
- [ ] Tests are estimated from their cases, not their files, at the rates #7's files came to,
      setup included: about 15 to 20 lines for a unit case, 20 for an integration case, 20 to 27
      for a component case, and 25 for an end-to-end case. A table counts each input the test plan
      lists, at about 9 lines a row. #6's part 1 planned about 45 cases and wrote about 170, one
      per listed input, and #7's first plan used 9 lines for every case.
- [ ] A part that maps a provider's responses is estimated from #94 (TMDB's details) and #95 (its
      search), about 790 and 620 lines without their fixtures, each about twice its plan. The
      extra was cases no criterion names: every field missing, malformed, or impossible to store,
      and every way a request can be canceled or run out of time.
- [ ] A part that adds a form estimates its accessibility and failure paths with their tests:
      `aria-invalid` and `aria-describedby` on each field, focus when an answer arrives, a
      rejected action, and a stale message after a field changes (`CLAUDE.md`, the form
      convention). #6's Add page (#82) was planned at about 400 lines and shipped at 742, most
      of the difference those paths, found in review.
- [ ] A criterion that waits on an outside event, such as the first Dependabot PR, names
      evidence that exists before the closing PR merges, such as the job's log. The event
      itself goes to a follow-up chore (#4's AC9 and #59).

## Definition of Done additions

None yet.

## Code review additions

- Grant tests check one privilege per `has_table_privilege` (or `has_*_privilege`) call: given a
  list, Postgres answers true when any one of them is held (`tests/integration/roles.test.ts`).
- A shell default for a variable that names a database is `${VAR-default}`, and an empty value
  is rejected: `${VAR:-default}` treats `VAR=` as unset and falls back to the real database
  (`app/scripts/migrate.sh`).
- An end-to-end assertion on a short value, such as a year or a type label, matches it exactly
  (`getByText("1999", { exact: true })`), not with `toContainText` on a container: every title
  there ends in a hex `RUN`, which can hold the value (`app/e2e/node-page.spec.ts`).
- A back-and-forward case proves a page is fresh after a write: a test that returns through a
  link or `page.goto` fetches the page again, so it misses a missing `revalidatePath`
  (`app/e2e/library.spec.ts`, "Back from a node added from the Library").
- A case that says something is absent, limited, or listed once fails when the code behind it is
  taken out: try it. Its data has the thing the app must leave out, as the end-to-end stub gives
  every title a poster (`app/e2e/support/provider-stub.ts`), and a deadline is tested by waiting it
  out on fake timers, not by asserting its constant (`app/tests/unit/lib/metadata/tmdb.test.ts`).
- A log line never carries a message from `fetch`, `Headers`, or `JSON.parse` unread. They can
  quote a URL with its password and query, a token, or a response's body, so the code that calls
  them throws an error with a message of its own (`app/lib/metadata/http.ts`).

## Testing

Every level below runs in the CI `Verify` job, on Node 26, each check as its own step with no
`continue-on-error`: `check-process.mjs`, `check-docs.mjs`, then in `app/` `npm ci`, `format:check`,
`lint`, `typecheck`, `check:audit`, `migrate.sh` (both databases, on a `postgres:19.0` service
container), `npm test` (every Vitest project), the Playwright browser install, and `test:e2e`.
Locally, the Verify fact runs the static checks and Vitest, and the End-to-end tests fact runs
Playwright. Vitest's integration project needs the stack's Postgres up and migrated
(`docker compose up -d --build postgres migrate`), `app/.env.local` from `app/.env.local.example`,
and psql 15 or later on the host, since `migrate.test.ts` runs `migrate.sh` there. The integration
project's global setup refuses to run unless `DATABASE_URL` and `PGDATABASE` both name
`synapse_test`, so no test touches the real `synapse` database. The end-to-end tests need the
same Postgres, since Playwright's readiness check is `/api/health`, which answers 503 until the
database does. `playwright.config.ts` runs the same guard as it loads, before the build starts,
because Playwright starts its web server before any global setup. It also starts a stand-in for TMDB
(`app/e2e/support/provider-stub.ts`) on the port after `E2E_PORT` and points the app it starts at
it, so CI never calls TMDB or needs a token. A server you left running on `E2E_PORT` is reused with
its own settings. The audit needs the npm registry, so it isn't in the Verify fact:
`npm --prefix app run check:audit` runs it. `check-docs.mjs` checks mentions of
`~/.claude/dev_process/`, `app/node_modules/`, and files git ignores, such as
`app/.env.local`, only where they exist, so CI (which has no dev_process clone, runs it before
`npm ci`, and has no local env files) skips them and a local run covers them.

| Level              | Tool                                                                                                                   | Where it runs                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Static             | `check-process.mjs`, `check-docs.mjs`, then in `app/`: Prettier (`format:check`), ESLint (`lint`), `tsc` (`typecheck`) | Locally, and the CI `Verify` job |
| Dependency audit   | `npm audit --omit=dev` (`check:audit`), against `app/.audit-allowlist` (Upgrades)                                      | Locally, and the CI `Verify` job |
| Unit and component | Vitest: the `unit` project (`tests/unit/**/*.test.ts`, node) and `jsdom` (`tests/unit/**/*.test.tsx`)                  | Locally, and the CI `Verify` job |
| Integration        | Vitest's `integration` project (`tests/integration/**/*.test.ts`), against `synapse_test`, one file at a time          | Locally, and the CI `Verify` job |
| End to end         | Playwright (`e2e/`), Chromium, against `next build && next start` on `E2E_PORT` (default 3102)                         | Locally, and the CI `Verify` job |
| Release QA         | n/a: nothing is released yet                                                                                           | Before publishing                |

## Release

n/a: nothing is built or released yet. When it is, add a release workflow on `v*` tags that runs
`node scripts/dev-process/release.mjs verify "$GITHUB_REF_NAME"` first, and describe its targets
and release QA here.

## Upgrades

Dependabot (`.github/dependabot.yml`) tracks four ecosystems:

- **GitHub Actions**, monthly, in one group. Their updates merge automatically once CI passes.
- **npm** (`app/`), weekly. Minor and patch updates arrive as two groups, dev and runtime
  dependencies, and each major as a PR of its own. Dependabot counts a 0.x minor as a minor,
  though the caret treats it as breaking, so a `next-themes` or `class-variance-authority`
  release outside its range arrives in the runtime group. Every npm update waits for review: the
  `Merge Dependabot update` job merges GitHub Actions updates only. The `typescript`, `eslint`,
  and `@types/node` majors are ignored. The first two are held for the reasons in the
  `//typescript` and `//eslint` notes in `app/package.json`. `@types/node` moves with the Node
  major in CI and the images, by hand, in the same change.
- **Docker**, weekly: the `node` base image in `app/Dockerfile` (`docker`, `/app`) and the
  `postgres` image in `docker-compose.yml` (`docker-compose`, `/`). They wait for review, like
  npm. Dependabot doesn't read the workflow's service containers, so a `postgres` bump changes
  the Postgres service in `.github/workflows/ci.yml` to the same tag, in the same PR. A Node major
  changes the images, CI's `node-version`, and `@types/node` together, by hand.

**A Postgres major** (18 to 19, say) can't open the old cluster. The image keeps each major's
cluster in its own directory on the one volume, `/var/lib/postgresql/<major>/docker`, and won't
initialize a new one while an older one is there: `postgres` restarts with an error naming the
old directory, and nothing after it starts. Carry the data across by dump and restore, with the
official images (`pg_upgrade` needs both majors' binaries, which they don't hold):

1. On the old tag, with the stack up, dump everything outside the repository:
   `docker compose exec -T postgres sh -c 'pg_dumpall -U "$POSTGRES_USER"' > ~/synapse.sql`. It
   holds the roles' password hashes: delete it once the new major runs.
2. `docker compose down`, then move the old cluster aside:
   `docker run --rm -v synapse_postgres_data:/v alpine mv /v/<old>/docker /v/<old>/docker.old`.
3. On the new tag, `docker compose up -d --wait postgres` initializes the new cluster. Restore
   into it with
   `docker compose exec -T postgres sh -c 'psql -q -U "$POSTGRES_USER" -d postgres' < ~/synapse.sql`.
   The one error is that the superuser's role already exists.
4. Move the old cluster back
   (`docker run --rm -v synapse_postgres_data:/v alpine mv /v/<old>/docker.old /v/<old>/docker`),
   then `docker compose up --build`. The migrate job finds every migration applied and
   re-asserts the role and the grants.

The old cluster stays as it was, so rolling back is the old tag, and anything written since stays
in the new cluster. Remove it once the new major has run for a while:
`docker run --rm -v synapse_postgres_data:/v alpine rm -rf /v/<old>`.

Dependabot runs as Actions jobs, in the **Dependabot Updates** workflow, so
`gh run list --workflow "Dependabot Updates"` and `gh run view <id> --log` show what each job did:
which dependencies needed no update, which majors the `ignore` rules skipped, and why a security
update failed.

The `Dependency audit (runtime)` step in `Verify` (`npm run check:audit`) fails on any HIGH or
CRITICAL advisory in the runtime tree, `npm audit --omit=dev`. That leaves out dev dependencies,
except one that a runtime package also names as an optional peer: npm keeps those, so
`@playwright/test` (an optional peer of `next`) and `@types/react` are audited, with what they
bring in. Fix an advisory in this order:

1. Upgrade the package, or the dependency that brings it in, to a fixed version.
2. When no upgrade reaches one, add an `overrides` entry in `app/package.json` that lifts the
   package to a fixed version, with why and when to drop it in an `//overrides` note.
3. Only when no fixed version can be reached, add a dated entry to `app/.audit-allowlist`, whose
   header says how to write one. The entry stops working on its expiry date, in UTC, and the gate
   warns about entries that no longer match an advisory.

## Automation

| Automation                    | Trigger                                                                    | Lives in                   |
| ----------------------------- | -------------------------------------------------------------------------- | -------------------------- |
| CI: `Verify`                  | Every pull request, and every push to `main` (its steps are under Testing) | `.github/workflows/ci.yml` |
| CI: `Merge Dependabot update` | A Dependabot PR for GitHub Actions, after Verify                           | `.github/workflows/ci.yml` |
| Dependabot                    | Monthly for GitHub Actions, weekly for npm (`app/`) and Docker             | `.github/dependabot.yml`   |
| Shared workflows (synced)     | See `.dev-process.json`                                                    | `.github/workflows/`       |

## Repository setup

The `main` ruleset requires a pull request, allows squash merges only, blocks force pushes and
deletion, and requires the status checks `Verify` and `Title and description`. Repository
admins can bypass it for emergencies. **Allow auto-merge** is on, so the Dependabot merge job's
`gh pr merge --auto --squash` waits for both checks. The repository is public, with secret
scanning and push protection on.

Secrets: `DEV_PROCESS_SSH_KEY` holds the private half of the read-only `synapse-ci` deploy key
on `dev_process`. `CLAUDE_CODE_OAUTH_TOKEN` comes from `/install-github-app`, as the shared setup
describes.

## Terms

None yet.

| Term | Meaning |
| ---- | ------- |

## Known gaps

None.
