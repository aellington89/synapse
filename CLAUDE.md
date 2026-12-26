# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

Synapse is a self-hosted, single-user web app for the films, series, games, books, and albums
you've lived with, connected as a graph (`docs/design/phase-1-core-graph.md`). It follows the
finance-stack pattern (ADR 0001): Next.js 16 (App Router, TypeScript, Tailwind 4) with React 19,
and shadcn components on Base UI (ADR 0003), on PostgreSQL 19 through Drizzle. Docker Compose
(`docker-compose.yml`) runs Postgres, the `migrate` job, and the app (`synapse-app`, the
standalone build, on `127.0.0.1:3002`). Sign-in arrives with #44.

Layout of `app/`, the only Node package (run npm commands there, or with `npm --prefix app`). A
module's header comment has its details and reasons, so read it before changing the module:

- `app/`: routes (App Router). `app/app/api/health/route.ts` is the public liveness check, and
  `app/app/api/metadata/search/route.ts` searches a provider for the Add page. A route tells a
  canceled request by `request.signal.aborted`: Next's abort isn't an `AbortError`. Pages go in the
  `(app)` route group, which #44 gives its signed-in layout. There, `page.tsx` redirects `/` to
  `/library` until Atlas (#14) takes its place, `(app)/error.tsx` is the pages' error boundary, and
  each page reads through `loggedRead`, so the log names a failed read's cause.
- `components/`: the app's components, with shadcn's copies in `ui/`: add one with `npx shadcn add
  <name>`, import its `cn` from `@/lib/utils`, not from the `cn` package, then format it.
- `lib/db/`: the Drizzle client, as `synapse_app` on `DATABASE_URL`. Use its `db`, never a new
  `Pool`, for its `error` listener and timeouts, and its `transaction`, since Drizzle's own can lose
  a failed transaction's connection. `errors.ts` reads a failed query: `reason` for the log,
  `isUniqueViolation`, and `loggedRead` for a page.
- `lib/nodes/`: the data functions. Each takes a `DbHandle` (`db`, a transaction, or a test's
  client) first and never opens a transaction, so its integration test can roll it back.
- `lib/graph/`: the graph's vocabulary, defined once: the node types and their groups
  (`node-types.ts`), and the edge types with the node types each joins (`edge-types.ts`), where
  `validateEdge` checks every edge write except merge's (1.6).
- `lib/year.ts`: the one place a year is read or written as text, with N BCE stored as -N.
- `lib/validations/`: the zod schemas for what a form or a route sends, with an authored message on
  every rule. A limit the browser needs goes in a file of its own, such as `query-length.ts`, since
  importing it from beside a schema brings zod into the browser.
- `lib/actions/`: the server actions. Each checks its input with `lib/validations/` before any
  query, answers a failure with an `ActionState` (`state.ts`), and logs why it failed: `reason`, or
  `failureReason` (`lib/metadata/http.ts`) where a provider is called. After its `try` (`redirect`
  throws), it calls `revalidatePath` for each page that lists what it wrote, since Next's client
  cache serves a visited page again on Back, and then redirects.
- `lib/metadata/`: the metadata providers, server only. Mirror `tmdb.ts` for a new one: it sends
  every request with `http.ts`'s `providerFetch`, which has the throttle, the deadline, and the
  error each failure becomes, and maps the body from `unknown` field by field, by `values.ts`'s
  rules. Its tests use fixtures recorded from TMDB and trimmed. A route or action finds a provider
  with `registry.ts`'s `getProvider`, so its tests can `vi.mock` it. `add-title.ts`'s
  `addTitleFromProvider` is the one way a provider's title is added. It opens a transaction, so its
  tests run on `db`, never a rolled-back client, and delete their rows by `RUN`.
- `public/`: static files, such as the providers' logos that About shows (`attribution/`).
- `drizzle/`: `schema.ts`, and the migrations `npm run db:generate` writes from it into
  `drizzle/migrations/`, forward-only. What drizzle-kit can't model, such as a trigger, goes in a
  custom migration (`npm run db:generate -- --custom --name=<name>`). A check or index predicate
  that lists values uses `schema.ts`'s `sqlList`: drizzle-kit writes a parameter there as `$1`.
- `scripts/`: run with `tsx`. `check-audit.ts` is the audit gate, against `.audit-allowlist`, and
  `migrate.sh` (with its SQL in `app/scripts/sql/`) is the only way to migrate: it creates the
  databases and the `synapse_app` role, applies the migrations, then the grants.
- `tests/unit/`: Vitest, `*.test.ts` in node and `*.test.tsx` in jsdom. `tests/integration/`:
  against `synapse_test` (Postgres). `tests/support/`: the guards that keep the tests off the real
  `synapse` database, and `pg.ts`'s clients, where `inRolledBackTransaction` rolls a case back.
- `e2e/`: Playwright, against the production build on `E2E_PORT`. `synapse_test` holds dev rows
  too, so a spec file takes a `newRun()` from `e2e/support/nodes.ts`, ends every title it creates
  with ` <RUN>`, asserts only on those, and calls `deleteRun` in `afterAll`. The suite never calls
  TMDB: `e2e/support/provider-stub.ts` stands in, and a spec holds, fails, or releases a search, or
  lists what the app asked, through `e2e/support/stub.ts`. When a case adds a title or counts
  requests, give it titles no other case searches, since the app caches details.

Outside `app/`, `scripts/check-docs.mjs` is the docs check, on `scripts/docs-lint.mjs`, a copy of
dev_process's `lib/docs-lint.mjs` that's refreshed by hand when that changes.

Conventions:

- Next.js 16 differs from older versions: before using an API you're unsure of, read its page in
  `app/node_modules/next/dist/docs/app/api-reference/`, and heed deprecation notices.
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
  uncontrolled ones after an action; a hidden input carrying a `Select`'s value; its action wrapped
  in `answeringFailures` (`app/lib/actions/answering-failures.ts`), so one that can't answer shows a
  message and keeps the input; and, when an answer arrives, focus on the first invalid field, or the
  submit button, since disabling the focused button leaves Chromium's focus on `<body>`. jsdom
  keeps focus there, so an end-to-end case asserts it.
- When a page can save the same thing two ways, a pending save disables the other way too, and a
  control that removes itself moves focus to what replaces it (`app/components/title-search.tsx`).

Gotchas:

- Playwright starts `webServer` before `globalSetup`, so a check that must come before the build
  goes at the top of `playwright.config.ts`. Playwright compiles that file to CommonJS, so
  neither it nor what it imports can use `import.meta` (`__dirname` works).
- Drizzle and `fetch` hide the real error in `cause`, and a refused host with several addresses,
  such as `localhost` or TMDB's, gives an `AggregateError` with an empty message. `reason`
  (`app/lib/db/errors.ts`) reads both.
- The container names are fixed, so two Synapse stacks can't run at once. To check a fresh
  install, `docker compose down` here (it keeps the volume), then run `docker compose -p
  synapse-fresh up --build` in the clone, which gets its own empty volume. Remove it with
  `down -v` under the same `-p`, never without.
- Postgres's `\s` doesn't match a no-break space (U+00A0), which JS `trim()` strips, so every writer
  of a title trims it with `trim()`, as `createNode` does. A decimal written to a `smallint` is
  rounded before its check runs (10.4 is stored as 10), so an action refuses non-integers itself.
- React queues a second submit behind a pending `useActionState` action, and drops one queued
  behind a redirect, so a double-submit end-to-end case passes even without `disabled`: hold the
  POST open with `page.route` and assert the button disabled first (`app/e2e/add.spec.ts`).
- `user-event` hangs under Vitest's fake timers. Use `fireEvent`
  (`app/tests/unit/components/title-search.test.tsx`), or set `advanceTimers:
  vi.advanceTimersByTime` and call `vi.stubGlobal("jest", { advanceTimersByTime:
  vi.advanceTimersByTime })`, since Testing Library looks for a `jest` global.

## Commands

The Dev process table below has verify, the tests, running the app, and formatting. Verify and the
end-to-end tests need Postgres up and migrated, and `app/.env.local`. Verify also needs psql 15 or
later on the host, and the first end-to-end run needs `npx playwright install chromium` in `app/`.

- **Postgres only, for development:** `docker compose up -d --build postgres migrate`.
- **Dev server:** `npm --prefix app run dev`, on `http://localhost:3002`, with Postgres up.
- **Migrate `synapse_test`:** `npm --prefix app run db:migrate:test`, after a change to
  `app/drizzle/`. It refuses unless `app/.env.local` names `synapse_test` and its
  `SYNAPSE_APP_DB_PASSWORD` matches the running stack's.
- **Dependency audit:** `npm --prefix app run check:audit`. It needs the npm registry, so CI's
  Verify runs it and the Verify fact doesn't. Fix an advisory as `docs/PROCESS.md`'s Upgrades says.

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
