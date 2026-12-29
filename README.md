# Synapse

Synapse is a self-hosted, single-user web app for the films, series, games, books, and albums
you've lived with, connected as a graph. It runs on your own host with Docker Compose, beside
finance-stack if you run that too.

Phase 1 is underway ([the plan](docs/design/phase-1-core-graph.md)). Today you can add films and
TV series by searching TMDB as you type, and add those, games, books, and albums by hand, with
the people, groups, studios, labels, and universes around them. Each has its own page, and the
Library lists them all. Searching your own library, the graph, and sign-in arrive with the next
issues, and [the changelog](CHANGELOG.md) records what has landed.

## Prerequisites

- Docker, with Compose.
- For local development only: Node 26, and psql 15 or later on the host. The integration tests
  and `npm run db:migrate:test` run `app/scripts/migrate.sh` there, and it needs psql's
  `\getenv`.

## Setup

1. Copy `.env.example` to `.env`, which git ignores, and replace each placeholder. Generate each
   password with `openssl rand -hex 24`. The passwords go into connection URLs unescaped, so the
   migrate job stops on any character outside `A-Z a-z 0-9 . _ ~ -`.

   The metadata providers' variables are optional. `TMDB_READ_TOKEN` is TMDB's API Read Access
   Token, for film and TV search, from https://www.themoviedb.org/settings/api. Without it, that
   search says it isn't set up, and adding by hand still works. `METADATA_CONTACT`, an email
   address or URL, goes in every provider request's User-Agent, so a provider can reach you
   rather than block the install. Leave `TMDB_API_URL` and `TMDB_IMAGE_URL` unset: they default
   to TMDB's own servers, and only the end-to-end tests change them.

   `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET` are for game search on IGDB, which signs in
   through Twitch. Game search isn't on the Add page yet (#110), so you can leave them until it
   is. To get them, turn on two-factor sign-in for your Twitch account, then
   [register an application](https://dev.twitch.tv/console/apps/create) with `localhost` as its
   OAuth Redirect URL, which IGDB doesn't use, and Confidential as its Client Type. Open it under
   [your applications](https://dev.twitch.tv/console/apps), and press New Secret for the secret.
   Leave `IGDB_API_URL`, `IGDB_IMAGE_URL`, and `TWITCH_TOKEN_URL` unset too.

2. From the repository root, start the stack:

   ```bash
   docker compose up --build
   ```

   Postgres starts and becomes healthy. Then the migrate job creates the `synapse` and
   `synapse_test` databases and the app's role, `synapse_app`, applies the migrations and the
   grants, and exits. Then the app starts, connected as `synapse_app`, which can't change the
   schema or write the `users` table.

3. Check that the app is up and reaches its database:

   ```bash
   curl http://127.0.0.1:3002/api/health
   ```

   It answers `{"status":"ok","db":"connected"}`, or a 503 with `"db":"disconnected"` while the
   database is unreachable. The app is at http://127.0.0.1:3002.

The migrate job runs on every `up` and changes nothing when there's nothing to do. To change the
app's password, change `SYNAPSE_APP_DB_PASSWORD` in `.env` (and `app/.env.local`, if you have
one), then run `docker compose up -d`: the migrate job sets the new password before the app
restarts with it. `POSTGRES_PASSWORD` applies only when the data volume is first created, as
`.env.example` explains.

## Services and ports

Everything is published on loopback only, so nothing is reachable from another machine.

| Service    | Container          | Host port                 |
| ---------- | ------------------ | ------------------------- |
| `postgres` | `synapse-postgres` | `127.0.0.1:5434`          |
| `migrate`  | `synapse-migrate`  | None: it runs, then exits |
| `app`      | `synapse-app`      | `127.0.0.1:3002`          |

The end-to-end tests serve their own build on port 3102 (`E2E_PORT`), and a stand-in for TMDB on
the next one. Sign-in (#44) will publish the app for the trusted network.

## Running beside finance-stack

The Compose project is named `synapse`, and every container's name starts with `synapse-`, so
nothing clashes with finance-stack's containers. The ports don't overlap either: finance-stack's
Postgres is on `127.0.0.1:5433`, its app on 3001, Metabase on `127.0.0.1:3000`, GlitchTip on
`127.0.0.1:8000`, and its end-to-end tests on 3100.

The one clash was finance-stack's dev-verify server, which ran `next dev -p 3002` to check a
change. aellington89/finance-stack#501 moved it to 3003 (`npm run dev:verify`). A finance-stack
checkout from before that change can't run its dev server while `synapse-app` holds 3002, and
can take the port first.

## Local development

Local development and the tests use the `synapse_test` database, never `synapse`.

1. Copy `app/.env.local.example` to `app/.env.local`, and fill in the passwords from `.env`.
2. Start Postgres and migrate it, without the app container, which holds 3002 too:

   ```bash
   docker compose up -d --build postgres migrate
   ```

   If the app container is running, stop it first with `docker compose stop app`.

3. Install the app's packages and start the dev server, on http://localhost:3002:

   ```bash
   npm --prefix app ci
   npm --prefix app run dev
   ```

After a change to `app/drizzle/schema.ts`, `npm --prefix app run db:generate` writes the
migration, and `npm --prefix app run db:migrate:test` applies it to `synapse_test`. The stack's
`synapse` database gets it on the next `docker compose up --build`. There's no plain
`db:migrate`: `app/scripts/migrate.sh` is the only way to migrate, because it also applies the
grants.

The integration and end-to-end tests, and `db:migrate:test`, refuse to run unless
`DATABASE_URL` and `PGDATABASE` in `app/.env.local` both name `synapse_test`.

## Tests and checks

Run these from the repository root:

- `npm --prefix app run verify`: Prettier, ESLint, `tsc`, and every Vitest project. The
  integration project needs Postgres up and migrated, and `app/.env.local`.
- `npm --prefix app run test:unit`: the unit and component tests only.
- `npm --prefix app run test:e2e`: Playwright, against a production build, with Postgres up.
  The first run needs `npx playwright install chromium` in `app/`.
- `npm --prefix app run check:audit`: the runtime dependency audit.
- `npm --prefix app run format`: Prettier.

[Testing](docs/PROCESS.md#testing) describes each level and what CI runs.

## Where things are

- `app/`: the Next.js app, its Dockerfile, the migrate script and its SQL, the Drizzle schema
  and migrations, and the tests.
- `docker-compose.yml`: the stack.
- `docs/design/`: the phase plans. `docs/decisions/`: the decision records.
- [`docs/PROCESS.md`](docs/PROCESS.md): how changes are made here, and the tests.
- [`CHANGELOG.md`](CHANGELOG.md): what has changed.
