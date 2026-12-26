# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

Synapse is a self-hosted, single-user web app for the films, series, games, books, and albums
you've lived with, connected as a graph (`docs/design/phase-1-core-graph.md`). It follows the
finance-stack pattern (ADR 0001): Next.js 16 (App Router, TypeScript, Tailwind 4) with React 19,
and shadcn components on Base UI (ADR 0003), on PostgreSQL 19 through Drizzle. Docker Compose
(`docker-compose.yml`) runs Postgres, the `migrate` job, and the app (`synapse-app`, the
standalone build, on `127.0.0.1:3002`). Sign-in arrives with #44.

Layout of `app/`, the only Node package (run npm commands there, or with `npm --prefix app`):

- `app/`: routes (App Router). `app/app/api/health/route.ts` is the public liveness check. Pages
  go in the `(app)` route group, which #44 gives its signed-in layout. There, `page.tsx`
  redirects `/` to `/library` until Atlas (#14) takes its place, `(app)/error.tsx` is the pages'
  error boundary, and each page reads through `loggedRead`, so the log names a failed read's
  cause. `app/app/api/metadata/search/route.ts` searches a provider for the Add page. It tells a
  canceled request by `request.signal.aborted`: Next's abort isn't an `AbortError`.
- `components/`: the app's components. `components/ui/` holds shadcn's copied components:
  add one with `npx shadcn add <name>`, then format it. If it imports `cn` from the `cn`
  package, import it from `@/lib/utils` instead. That's finance-stack's helper on `clsx` and
  `tailwind-merge`, the packages #4's spec lists, so components carry over (ADR 0003).
- `lib/`: shared code. `lib/utils.ts` has `cn`, and `lib/db/` is the Drizzle client, as
  `synapse_app` on `DATABASE_URL`. Use its `db` rather than a new `Pool`: its pool has the
  `error` listener and the 5-second timeouts the health check relies on, and its `transaction`
  closes a failed transaction's connection, which Drizzle's own can lose. `lib/db/errors.ts`
  reads a failed query: `reason` for the log, `isUniqueViolation`, and `loggedRead` for a page.
  `lib/nodes/` holds the data functions, each taking a `DbHandle` (`db`, a transaction, or a
  test's client) first and never opening a transaction, so its integration test can roll it
  back. `lib/graph/` is the graph's vocabulary, defined once: the node types and their groups
  (`node-types.ts`), and the edge types with the node types each joins (`edge-types.ts`), where
  `validateEdge` checks every edge write except merge's (1.6). `lib/year.ts` is the one place a
  year is read or written as text: `parseYear` and `formatYear`, with N BCE stored as -N.
  `lib/validations/` holds the zod schemas that check what a form or a route sends, with an
  authored message on every rule. A limit the browser needs goes in a file of its own there, such
  as `query-length.ts`, since importing it from beside a schema brings zod into the browser.
  `lib/actions/` holds the server actions: each checks its input
  with `lib/validations/` before any query, answers a failure with an `ActionState`
  (`state.ts`), and logs why it failed: `reason`, or `failureReason` (`lib/metadata/http.ts`) where
  a provider is called. After its `try` (`redirect` throws), it calls `revalidatePath` for each page
  that lists what it wrote, since Next's client cache serves a visited page again on Back, and then
  redirects. `answering-failures.ts` there runs in the browser instead: it's what a form wraps its
  action in (the form convention, below).
  `lib/metadata/` is the metadata providers, server only: `types.ts` has `MetadataProvider` and what
  it returns, `config.ts` reads the providers' environment on each call (a blank value is unset, as
  Compose passes one), and `throttle.ts`'s `waitForSlot` is the per-provider FIFO, on `globalThis`,
  that every provider request waits on before it's sent. `http.ts`'s `providerFetch` is how every
  provider request is sent: after its slot, with Synapse's User-Agent, under one deadline, returning
  the JSON body, read up to `MAX_RESPONSE_BYTES`. A 429, a 5xx, the deadline, or a network failure
  is `ProviderUnavailable`, a 404 `ProviderNotFound`, and any other failure `ProviderError`, while
  the caller's abort passes through. Its messages give a URL's path, never its query string, which
  holds the search. Log a failed search or add with `failureReason` there: `reason` gives a
  `ProviderError`'s cause ("fetch failed"), not its own message. A provider's body is `unknown`,
  mapped field by field: `values.ts` holds the rules a provider's title and year follow (those a
  title added by hand does), and a details record whose title breaks them is
  `ProviderRecordUnusable`. `tmdb.ts` maps TMDB's details and search, whose results take their
  subtitles from the details within the search's 5-second deadline, and `details-cache.ts` keeps a
  title's details for an hour, on `globalThis`. `registry.ts`'s `getProvider` is the one place a
  route or action finds a provider, so their tests can `vi.mock` it. `tmdb.ts`'s tests use fixtures
  recorded from TMDB and trimmed (`tests/unit/lib/metadata/fixtures/`). `add-title.ts`'s
  `addTitleFromProvider` is the one way a provider's title is added. It opens a transaction, unlike
  `lib/nodes/`, so its tests run on `db`, never a rolled-back client, and delete their rows by
  `RUN`.
- `public/`: static files, served from Synapse itself. `attribution/` holds the logos the
  providers' terms ask the About page to show.
- `drizzle/`: `schema.ts`, and the migrations `npm run db:generate` writes from it into
  `drizzle/migrations/`. Migrations are forward-only. What drizzle-kit can't model, such as an
  extension or a trigger, goes in a custom migration (`npm run db:generate -- --custom
  --name=<name>`). A check or index predicate that lists values builds the list with
  `schema.ts`'s `sqlList`, because drizzle-kit writes a parameter there as `$1`.
- `scripts/`: the app's scripts, run with `tsx`. `check-audit.ts` is the audit gate, and
  `audit-allowlist.ts` is what it decides, against `.audit-allowlist`. `migrate.sh` (with its SQL
  in `app/scripts/sql/`) is the only way to migrate: it creates the databases and the `synapse_app`
  role, applies the migrations, then the grants. The `migrate` service runs it on every `up`.
- `tests/unit/`: Vitest, `*.test.ts` in node and `*.test.tsx` in jsdom. `tests/integration/`:
  against `synapse_test` (Postgres). `tests/support/`: the guards that keep the tests off the real
  `synapse` database, and `pg.ts`'s clients, where `inRolledBackTransaction` runs a case (as
  `synapse_app`, with `appRole`) and rolls it back. `e2e/`: Playwright, against the production
  build on `E2E_PORT` (default 3102). It needs Postgres up and migrated, since its readiness check
  is `/api/health`, and `playwright.config.ts` refuses any database but `synapse_test` as it loads.
  `synapse_test` holds dev rows too, so a spec file takes a `newRun()` from `e2e/support/nodes.ts`,
  ends every title it creates with ` <RUN>`, asserts only on those, and calls `deleteRun` in
  `afterAll`. A server the suite starts never calls TMDB: the config starts
  `e2e/support/provider-stub.ts` in its place, which answers a search for `<word> <RUN>` with its
  titles that hold the word. A spec holds, fails, or releases a search, and lists what the app
  asked, through `e2e/support/stub.ts`. Give a case titles no other case searches when it adds one
  or counts requests, since the app caches details. To show that the app canceled a held search,
  wait under 5 seconds for it to close: the app gives up on any search then, which closes it too.

Outside `app/`, `scripts/check-docs.mjs` is the docs check (links, repo paths, sentence-case
headings, American spelling), on `scripts/docs-lint.mjs`: a copy of dev_process's
`lib/docs-lint.mjs`, refreshed by hand when that changes.

Conventions:

- Next.js 16 differs from older versions: read the guide in `app/node_modules/next/dist/docs/`
  before using an API you're unsure of, and heed deprecation notices. Its API reference is
  `app/node_modules/next/dist/docs/app/api-reference/`, not the numbered folders specs cited.
- Node 26, in CI and the images. TypeScript is held on `~6.0` and ESLint on `^9`,
  for the reasons in `app/package.json`'s `//typescript` and `//eslint` notes.
- Ports: 3002 for `npm run dev`, `npm start`, and the app container, so stop `synapse-app`
  (`docker compose stop app`) before `npm run dev`; 3102 for the end-to-end suite, and
  3103 for its stand-in for TMDB; 5434 for Postgres, on loopback.
- Local development and the tests use `synapse_test`, through `app/.env.local` (from
  `app/.env.local.example`), never `synapse`.
- A constraint test asserts the SQLSTATE and `DatabaseError.constraint`, sets up its row so only
  that constraint can fire, and suffixes unique names and ids with the file's per-run `RUN`, so
  dev rows in `synapse_test` can't collide (`app/tests/integration/nodes.test.ts`).
- A form mirrors `app/components/node-form.tsx`: controlled fields, since React resets
  uncontrolled ones after an action; a hidden input carrying a `Select`'s value; its action
  wrapped in `answeringFailures` (`app/lib/actions/answering-failures.ts`), given the form's log
  label and verb, so a rejected action (an unreachable server, or a rebuilt one that no longer
  knows it) answers with a message instead of `(app)/error.tsx` dropping the input; and, when an
  answer arrives, focus on the first invalid field, or the submit button, since disabling the
  focused button leaves Chromium's focus on `<body>`. jsdom keeps focus there, so an end-to-end
  case asserts it.

Gotchas:

- Playwright starts `webServer` before `globalSetup`, so a check that must come before the build
  goes at the top of `playwright.config.ts`. Playwright compiles that file to CommonJS, so
  neither it nor what it imports can use `import.meta` (`__dirname` works).
- Drizzle wraps a driver error as "Failed query: …" with pg's error in `cause`, and a refused
  `localhost` (`::1` and `127.0.0.1`) is an `AggregateError` with an empty message. Log the
  cause, with `reason` in `app/lib/db/errors.ts`.
- The container names are fixed, so two Synapse stacks can't run at once. To check a fresh
  install, `docker compose down` here (it keeps the volume), then run `docker compose -p
  synapse-fresh up --build` in the clone, which gets its own empty volume. Remove it with
  `down -v` under the same `-p`, never without.
- Postgres's `\s` doesn't match a no-break space (U+00A0), which JS `trim()` strips, so
  `nodes_title_trimmed` lets `"Cyberpunk "` through: `createNode` trims with `trim()`, and so
  must any other writer. A decimal written to a `smallint` is rounded before its check runs
  (10.4 is stored as 10), so an action refuses non-integers itself.
- React queues a second submit behind a pending `useActionState` action, and drops one queued
  behind a redirect, so a double-submit end-to-end case passes even without `disabled`: hold the
  POST open with `page.route` and assert the button disabled first (`app/e2e/add.spec.ts`).
- `user-event` hangs under Vitest's fake timers, even with its `advanceTimers` option, because
  Testing Library advances them only when it finds a `jest` global. A component case that needs
  them, such as a debounce, types and clicks with `fireEvent`
  (`app/tests/unit/components/title-search.test.tsx`). One that needs `user-event`'s closer
  imitation of a user sets `advanceTimers: vi.advanceTimersByTime` and also calls
  `vi.stubGlobal("jest", { advanceTimersByTime: vi.advanceTimersByTime })`.

## Commands

The Dev process table below has the rest: run the app, format, and the unit tests.

- **Verify:** `node scripts/dev-process/check-process.mjs && node scripts/check-docs.mjs &&
  npm --prefix app run verify` (the docs check, Prettier, ESLint, `tsc`, and Vitest). Vitest's
  integration project needs Postgres up and migrated, `app/.env.local`, and psql 15 or later on
  the host (it runs `migrate.sh`, as `db:migrate:test` does).
- **Postgres only, for development:** `docker compose up -d --build postgres migrate`.
- **Migrate `synapse_test`:** `npm --prefix app run db:migrate:test`, after a change to
  `app/drizzle/`. It refuses unless `app/.env.local` names `synapse_test` and its
  `SYNAPSE_APP_DB_PASSWORD` matches the running stack's.
- **End-to-end tests:** `npm --prefix app run test:e2e` (builds first, and needs Postgres up
  and migrated; the first run needs `npx playwright install chromium` in `app/`).
- **Dependency audit:** `npm --prefix app run check:audit` (the runtime tree, against
  `app/.audit-allowlist`; it needs the npm registry, so it's in CI's Verify but not the Verify
  fact). Fix an advisory as `docs/PROCESS.md`'s Upgrades says.
- **Dev server:** `npm --prefix app run dev`, on `http://localhost:3002`, with Postgres up but
  not `synapse-app`, which holds 3002 too.

## Dev process

@~/.claude/dev_process/CONVENTIONS.md

This project follows the shared development process in `~/.claude/dev_process` (from
`aellington89/dev_process`; the version of its synced files is in `.dev-process.json`). Its
additions, and where it differs from the shared process, are in `docs/PROCESS.md`. The skills
read these facts:

| Fact              | Value                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Default branch    | `main`                                                                                                                      |
| Verify            | `node scripts/dev-process/check-process.mjs && node scripts/check-docs.mjs && npm --prefix app run verify`                  |
| Unit tests        | `npm --prefix app run test:unit`                                                                                            |
| End-to-end tests  | `npm --prefix app run test:e2e`                                                                                             |
| Run the app       | `docker compose up --build`, from the repository root, with `.env` from `.env.example` (the app on `http://127.0.0.1:3002`) |
| Format            | `npm --prefix app run format`                                                                                               |
| Next version      | `node scripts/dev-process/release.mjs next`                                                                                 |
| Prepare a release | `node scripts/dev-process/release.mjs prepare`, then n/a: no version bump until 1.18 (#21)                                  |
| User guide        | n/a: no user guide yet                                                                                                      |
| Roadmap           | Milestones `Phase <N>: <theme>` on GitHub, each planned in `docs/design/phase-<N>-<slug>.md`                                |
| GitHub project    | https://github.com/users/aellington89/projects/31                                                                           |
