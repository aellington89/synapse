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
- **1.3 Titles by Hand** (2026-12-19) — Add a film, TV series, game, book, or album by hand,
  with an optional year typed as `1999` or `300 BCE`, or a person, group, studio, label, or
  universe by name, and land on its own page. `/` now opens the Library, which lists your titles
  A to Z and, below them, the people, groups, studios, labels, and universes you've added, and
  the header links to Library and Add. Two films or two people can share a name, but a universe
  can't be added twice: Synapse links to the one it already has.
- **1.4 Add Films and TV by Search** (2026-12-26) — Search TMDB as you type on the Add page, and
  add a film or TV series with its year already filled in. Each result shows its director or
  creator. One that's already in Synapse is marked and opens its page, and one that matches a
  title you added by hand says so, so you don't add it twice by mistake. Adding by hand is still
  there for everything else, and for when TMDB doesn't answer. Search needs a free TMDB token,
  `TMDB_READ_TOKEN` in `.env` (see the README). Without one, search says it isn't set up, and you
  can still add by hand. The new About page, linked from the header, credits TMDB.

### Internal

- **1.2 Data Model** (2026-12-12) — The storage everything you log will live in, with nothing
  to see until 1.3: titles, people, tags, genres, universes, and moments as nodes of a graph,
  with their provider ids, typed edges between them, and each consumption with its resonance
  and its private mood and context. The database refuses what would corrupt the graph, such
  as a duplicate tag, a moment with two titles, or a node whose type changes, and
  `validateEdge` checks which node types each edge may join.
