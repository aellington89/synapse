// A stand-in for TMDB, which playwright.config.ts starts beside the app and points TMDB_API_URL
// at, so the end-to-end suite never calls TMDB (#7's test plan).
//
// It builds each result from the query, so a spec's titles keep the suite's run convention
// (nodes.ts): a search for `<word> <RUN>` finds the titles below that hold the word, each given
// " <RUN>" and an id counted from the run. So `deleteRun` removes what a spec adds, and spec files
// running at once never share an id.
//
// A spec can hold a search, fail it, and read what the app has asked, through stub.ts. Those
// requests come in under /stub/, and a search is named by its kind and its whole query, so one
// spec's controls never touch another's.

import { createServer, type ServerResponse } from "node:http";

import type { Kind, Mode, StubRequest } from "./stub";

/** A film with its directors, or a series with its creators. */
type Title = { kind: Kind; name: string; date: string; people: string[] };

// A title's place here is its id's offset, so add new ones at the end.
const TITLES: Title[] = [
  {
    kind: "movie",
    name: "The Matrix",
    date: "1999-03-31",
    people: ["Lana Wachowski", "Lilly Wachowski"],
  },
  { kind: "movie", name: "The Matrix Revisited", date: "2001-11-19", people: ["Josh Oreck"] },
  { kind: "movie", name: "Making The Matrix", date: "1999-05-26", people: [] },
  { kind: "tv", name: "Twin Peaks", date: "1990-04-08", people: ["Mark Frost", "David Lynch"] },
  { kind: "movie", name: "Solaris", date: "1972-03-20", people: ["Andrei Tarkovsky"] },
  { kind: "movie", name: "Stalker", date: "1979-05-25", people: ["Andrei Tarkovsky"] },
  { kind: "movie", name: "Metropolis", date: "1927-01-10", people: ["Fritz Lang"] },
  { kind: "movie", name: "Nosferatu", date: "1922-03-04", people: ["F. W. Murnau"] },
  { kind: "movie", name: "Fargo", date: "1996-03-08", people: ["Joel Coen"] },
  { kind: "tv", name: "Fargo", date: "2014-04-15", people: ["Noah Hawley"] },
  { kind: "movie", name: "Playtime", date: "1967-12-16", people: ["Jacques Tati"] },
  { kind: "movie", name: "Ikiru", date: "1952-10-09", people: ["Akira Kurosawa"] },
  { kind: "movie", name: "Heat", date: "1995-12-15", people: ["Michael Mann"] },
  { kind: "movie", name: "Alien", date: "1979-05-25", people: ["Ridley Scott"] },
];

/** `<word> <RUN>`, where a run id is 8 hex characters (`newRun`). */
const QUERY = /^(.+) ([0-9a-f]{8})$/;

/**
 * Every title's poster, a path the app accepts, so a page that showed a result's cover would have an
 * image for the specs to find. The stub has no such file.
 */
const POSTER = "/stub.jpg";

/** Every title a search has returned, by kind and id, for the details requests that follow. */
const found = new Map<string, Title>();

/** What TMDB's search gives for a title, and the start of its details. */
function record(id: number, { kind, name, date }: Title) {
  return kind === "movie"
    ? { id, title: name, release_date: date, poster_path: POSTER }
    : { id, name, first_air_date: date, poster_path: POSTER };
}

function search(kind: Kind, query: string) {
  const [, word, run] = QUERY.exec(query) ?? [];
  if (!run) return { results: [] };
  const results = TITLES.flatMap((title, index) => {
    if (title.kind !== kind || !title.name.toLowerCase().includes(word.toLowerCase())) return [];
    const id = parseInt(run, 16) + index + 1;
    const named = { ...title, name: `${title.name} ${run}` };
    found.set(`${kind}/${id}`, named);
    return [record(id, named)];
  });
  return { results };
}

/** A title's details. As on TMDB, its cast and crew come only when `append` names them. */
function details(kind: Kind, id: string, append: string | null) {
  const title = found.get(`${kind}/${id}`);
  if (!title) return undefined;
  const people = title.people.map((name, index) => ({ id: index + 1, name }));
  const body = { ...record(Number(id), title), genres: [] };
  if (kind === "tv") {
    const credits = append === "aggregate_credits" && { aggregate_credits: { cast: [], crew: [] } };
    return { ...body, created_by: people, ...credits };
  }
  const crew = people.map((person) => ({ ...person, job: "Director" }));
  return { ...body, ...(append === "credits" && { credits: { cast: [], crew } }) };
}

/** The status and the body for a request. */
function answer(url: URL, authorization: string | undefined): [number, unknown] {
  // Playwright's readiness check.
  if (url.pathname === "/") return [200, {}];
  // Before the token's 401, which Playwright counts as ready: a second suite, on this port, would
  // take this for its app's health check.
  if (!url.pathname.startsWith("/3/")) return [404, {}];
  if (authorization !== `Bearer ${process.env.STUB_TOKEN}`) return [401, {}];

  const [, first, last] = /^\/3\/(search|movie|tv)\/(\w+)$/.exec(url.pathname) ?? [];
  if (first === "search" && (last === "movie" || last === "tv")) {
    return [200, search(last, url.searchParams.get("query") ?? "")];
  }
  if (first === "movie" || first === "tv") {
    const body = details(first, last, url.searchParams.get("append_to_response"));
    if (body) return [200, body];
  }
  return [404, {}];
}

/** Every request the app has sent, oldest first. */
const requests: StubRequest[] = [];

/** The searches a spec has set to `hold` or `fail`, by `searchKey`. */
const modes = new Map<string, Mode>();

/** What answers each held search, by `searchKey`. */
const held = new Map<string, (() => void)[]>();

function searchKey(kind: string | null, query: string | null): string {
  return `${kind}/${query}`;
}

/** Whether a request was a search ending in the run, or for the details of one of its titles. */
function isFrom({ path, query }: StubRequest, run: string): boolean {
  if (query !== null) return query.endsWith(` ${run}`);
  const offset = Number(path.split("/").at(-1)) - parseInt(run, 16);
  return offset >= 1 && offset <= TITLES.length;
}

/** The status and the body for a spec's request (stub.ts). */
function controlled(method: string | undefined, url: URL): [number, unknown] {
  const params = url.searchParams;
  if (method === "GET" && url.pathname === "/stub/requests") {
    return [200, requests.filter((request) => isFrom(request, params.get("run") ?? ""))];
  }
  if (method === "PUT" && url.pathname === "/stub/search") {
    const key = searchKey(params.get("kind"), params.get("query"));
    const mode = params.get("mode") as Mode;
    modes.set(key, mode);
    if (mode === "answer") {
      for (const release of held.get(key) ?? []) release();
      held.delete(key);
    }
    return [200, {}];
  }
  return [404, {}];
}

function send(response: ServerResponse, [status, body]: [number, unknown]) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

createServer((request, response) => {
  const url = new URL(request.url!, "http://stub");
  if (url.pathname.startsWith("/stub/")) {
    return send(response, controlled(request.method, url));
  }
  const respond = () => send(response, answer(url, request.headers.authorization));
  if (!url.pathname.startsWith("/3/")) return respond();

  const query = url.searchParams.get("query");
  const seen: StubRequest = { path: url.pathname, query, closed: false };
  requests.push(seen);
  response.on("close", () => {
    seen.closed = !response.writableEnded;
  });

  const key = searchKey(url.pathname.replace("/3/search/", ""), query);
  const mode = modes.get(key);
  if (mode === "fail") return send(response, [503, {}]);
  if (mode === "hold") {
    held.set(key, [...(held.get(key) ?? []), respond]);
    return;
  }
  respond();
}).listen(Number(process.env.STUB_PORT), "127.0.0.1");
