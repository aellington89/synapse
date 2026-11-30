# Changelog

Notable changes to Synapse, newest first. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Each PR adds its entry under
**Unreleased**, in the section that describes it, and the next version is derived from those
sections when a release is cut.

## [Unreleased]

### Added

- **1.1 App Scaffold** (2026-11-29) — Run Synapse on your own host with one
  `docker compose up --build`: Postgres, a migrate job that sets up the databases and a
  least-privilege role for the app, and the app on `127.0.0.1:3002`, beside a running
  finance-stack. The home page follows your system's light or dark theme, with a toggle, and
  `GET /api/health` reports whether the app can reach its database.
