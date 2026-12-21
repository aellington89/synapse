import { cacheDetails, getCachedDetails } from "@/lib/metadata/details-cache";
import { tmdbConfig } from "@/lib/metadata/config";
import { ProviderError, ProviderRecordUnusable, providerFetch } from "@/lib/metadata/http";
import type {
  ExternalIdSource,
  MetadataProvider,
  ProviderCredit,
  ProviderResult,
  ProviderTitleType,
  TitleDetails,
} from "@/lib/metadata/types";
import { providerTitle, yearFromDate } from "@/lib/metadata/values";
import { CREDIT_ROLES, type CreditRole } from "@/lib/graph/edge-types";

// TMDB (#7, TMDB): a title's details, with its credits in the same request through
// `append_to_response`, and the search, whose results take their subtitles from those details.
// Each body is mapped field by field, since it's untrusted. `tmdbProvider` is what the registry
// hands out.

/** The deadline for a details request: the throttle wait, the response, and its body. */
export const TMDB_DETAILS_TIMEOUT_MS = 10_000;

/** The deadline for a search, its results' subtitles included. */
export const TMDB_SEARCH_TIMEOUT_MS = 5_000;

/** How many of a search's results are kept. */
const RESULTS_KEPT = 10;

/** How many names a subtitle holds. */
const SUBTITLE_NAMES = 2;

/** How many people in a title's cast are kept, by TMDB's billing order. */
const CAST_KEPT = 10;

/**
 * A TMDB id as Synapse stores one. Checked here too, not only by the action, since the add path
 * and Phase 2's worker call `tmdbDetails` directly, and `encodeURIComponent` leaves `..` as it is.
 */
const TMDB_ID = /^[1-9][0-9]{0,9}$/;

/** A poster path as TMDB gives one, such as `/ljsZTbVsrQSqZgWeep2B1QiDKuh.jpg`. */
const POSTER_PATH = /^\/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/;

type TitleSource = "tmdb_movie" | "tmdb_tv";

const KINDS: Record<
  TitleSource,
  { path: string; append: string; type: ProviderTitleType; subtitleRole: CreditRole }
> = {
  tmdb_movie: { path: "movie", append: "credits", type: "film", subtitleRole: "director" },
  tmdb_tv: { path: "tv", append: "aggregate_credits", type: "tv", subtitleRole: "creator" },
};

/**
 * A film crew job and the role it's kept as. Of the Writing department, only the screen credits
 * are a writer: its source credits, such as `Novel`, `Characters`, and `Original Story`, aren't.
 */
const FILM_JOBS: Record<string, CreditRole> = {
  Director: "director",
  Screenplay: "writer",
  Writer: "writer",
  Story: "writer",
  Teleplay: "writer",
  "Original Music Composer": "composer",
  "Director of Photography": "cinematographer",
  Producer: "producer",
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The objects in an array, or none when it isn't one. */
function objects(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

/** The cast by `order`, since TV's aggregate cast doesn't arrive sorted. */
function billed(cast: Json[]): Json[] {
  const order = (member: Json) =>
    typeof member.order === "number" ? member.order : Number.POSITIVE_INFINITY;
  return cast.toSorted((a, b) => order(a) - order(b));
}

/** Gathers credits, one per person, in the order each was first seen. */
class Credits {
  private readonly byId = new Map<string, { name: string; roles: Set<CreditRole> }>();

  /** Whether the person is usable and didn't already have the role. */
  add(person: Json, role: CreditRole): boolean {
    const id = person.id;
    const name = providerTitle(person.name);
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1 || name === null) {
      return false;
    }
    const key = String(id);
    const credit = this.byId.get(key) ?? { name, roles: new Set<CreditRole>() };
    if (credit.roles.has(role)) return false;
    credit.roles.add(role);
    this.byId.set(key, credit);
    return true;
  }

  /**
   * The first `CAST_KEPT` people in the cast, by billing order, as actors. An actor TMDB lists
   * once per part counts once, and an unusable entry doesn't take a place.
   */
  addCast(cast: Json[]): void {
    let kept = 0;
    for (const member of billed(cast)) {
      if (kept === CAST_KEPT) return;
      if (this.add(member, "actor")) kept += 1;
    }
  }

  list(): ProviderCredit[] {
    return [...this.byId].map(([externalId, { name, roles }]) => ({
      source: "tmdb_person",
      externalId,
      name,
      roles: CREDIT_ROLES.filter((role) => roles.has(role)),
    }));
  }
}

function filmCredits(body: Json): ProviderCredit[] {
  const credits = new Credits();
  const block = isObject(body.credits) ? body.credits : {};
  for (const member of objects(block.crew)) {
    if (typeof member.job === "string" && Object.hasOwn(FILM_JOBS, member.job)) {
      credits.add(member, FILM_JOBS[member.job]);
    }
  }
  credits.addCast(objects(block.cast));
  return credits.list();
}

function tvCredits(body: Json): ProviderCredit[] {
  const credits = new Credits();
  for (const creator of objects(body.created_by)) credits.add(creator, "creator");
  const block = isObject(body.aggregate_credits) ? body.aggregate_credits : {};
  for (const member of objects(block.crew)) {
    if (objects(member.jobs).some((job) => job.job === "Original Music Composer")) {
      credits.add(member, "composer");
    }
  }
  credits.addCast(objects(block.cast));
  return credits.list();
}

function genres(body: Json): string[] {
  const names = objects(body.genres).map((genre) => providerTitle(genre.name));
  return [...new Set(names.filter((name) => name !== null))];
}

/**
 * Maps a details body, fetched with its credits, to what the add path stores. Throws
 * `ProviderRecordUnusable` when the title can't be stored. `externalId` is the one asked for,
 * not the body's.
 */
export function mapTmdbDetails(
  source: TitleSource,
  externalId: string,
  body: unknown,
  { imageUrl, fetchedAt }: { imageUrl: string; fetchedAt: string },
): TitleDetails {
  const title = isObject(body)
    ? providerTitle(source === "tmdb_tv" ? body.name : body.title)
    : null;
  if (!isObject(body) || title === null) {
    throw new ProviderRecordUnusable(
      "TMDB",
      200,
      `TMDB's record ${source}/${externalId} has no title Synapse can store`,
    );
  }
  const film = source === "tmdb_movie";
  const poster = body.poster_path;
  return {
    source,
    externalId,
    type: KINDS[source].type,
    title,
    year: yearFromDate(film ? body.release_date : body.first_air_date),
    coverUrl:
      typeof poster === "string" && POSTER_PATH.test(poster) ? `${imageUrl}/w342${poster}` : null,
    metadata: {
      source,
      fetchedAt,
      credits: film ? filmCredits(body) : tvCredits(body),
      genres: genres(body),
    },
  };
}

function isTitleSource(source: ExternalIdSource): source is TitleSource {
  return Object.hasOwn(KINDS, source);
}

/** The bearer token, or a `ProviderError` when it isn't set, so nothing is sent without it. */
function readToken(): string {
  const token = tmdbConfig().readToken;
  if (!token) throw new ProviderError("TMDB", null, "TMDB_READ_TOKEN isn't set");
  return token;
}

/** A search result before its subtitle, which comes from the title's details. */
export type TmdbSearchResult = Omit<ProviderResult, "subtitle">;

/**
 * Maps a search body to its first `RESULTS_KEPT` usable results, in TMDB's order: each with a
 * TMDB id and a title Synapse can store, and each id once. Throws `ProviderError` when the body
 * has no `results` array.
 */
export function mapTmdbSearch(source: TitleSource, body: unknown): TmdbSearchResult[] {
  if (!isObject(body) || !Array.isArray(body.results)) {
    throw new ProviderError("TMDB", 200, `TMDB's ${source} search has no results array`);
  }
  const film = source === "tmdb_movie";
  const results = new Map<string, TmdbSearchResult>();
  for (const result of objects(body.results)) {
    if (results.size === RESULTS_KEPT) break;
    const externalId = typeof result.id === "number" ? String(result.id) : "";
    const title = providerTitle(film ? result.title : result.name);
    if (!TMDB_ID.test(externalId) || title === null || results.has(externalId)) continue;
    results.set(externalId, {
      source,
      externalId,
      type: KINDS[source].type,
      title,
      year: yearFromDate(film ? result.release_date : result.first_air_date),
    });
  }
  return [...results.values()];
}

/** A film's directors or a series's creators, at most two, or null when it has none. */
function subtitleOf(source: TitleSource, details: TitleDetails): string | null {
  const role = KINDS[source].subtitleRole;
  const names = details.metadata.credits
    .filter((credit) => credit.roles.includes(role))
    .slice(0, SUBTITLE_NAMES)
    .map((credit) => credit.name);
  return names.length > 0 ? names.join(", ") : null;
}

/**
 * Searches TMDB's films or series, and gives each result its subtitle from the title's details,
 * through the throttle and the cache. The subtitles share the search's 5-second deadline: one
 * still waiting then is aborted and left null, as is one whose details fail, which is logged.
 * Rejects as
 * `providerFetch` does for the search itself, with the caller's abort reason when `signal`
 * aborts, and with `ProviderError` when `TMDB_READ_TOKEN` isn't set.
 */
export async function tmdbSearch(
  source: ExternalIdSource,
  query: string,
  signal: AbortSignal,
): Promise<ProviderResult[]> {
  if (!isTitleSource(source)) throw new Error(`TMDB has no title search for ${source}`);
  const token = readToken();
  const { apiUrl } = tmdbConfig();
  // Started with the search, so the subtitles get only what the search leaves of its 5 seconds.
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), TMDB_SEARCH_TIMEOUT_MS);

  try {
    // The search keeps the caller's signal and its own deadline, so a slow search is
    // `ProviderUnavailable` rather than an abort.
    const body = await providerFetch(
      `${apiUrl}/3/search/${KINDS[source].path}?${new URLSearchParams({ query })}`,
      {
        provider: "TMDB",
        signal,
        timeoutMs: TMDB_SEARCH_TIMEOUT_MS,
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const results = mapTmdbSearch(source, body);
    signal.throwIfAborted();

    const subtitleSignal = AbortSignal.any([signal, deadline.signal]);
    const subtitles = await Promise.all(
      results.map((result) =>
        tmdbDetails(source, result.externalId, { signal: subtitleSignal }).then(
          (details) => subtitleOf(source, details),
          (error: unknown) => {
            // The deadline and the caller's cancel are expected. Anything else is logged, so a
            // run of missing subtitles names its cause. The message has the path, not the query.
            if (!subtitleSignal.aborted) {
              const message = error instanceof Error ? error.message : String(error);
              console.error(
                `TMDB search: no subtitle for ${source}/${result.externalId}: ${message}`,
              );
            }
            return null;
          },
        ),
      ),
    );
    signal.throwIfAborted();
    return results.map((result, index) => ({ ...result, subtitle: subtitles[index] }));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A film's or series's details, from the cache unless `fresh` is set, which fetches them and
 * replaces the entry. Rejects as `providerFetch` does, with `ProviderRecordUnusable` for a
 * title that can't be stored, and with `ProviderError` when `TMDB_READ_TOKEN` isn't set.
 */
export async function tmdbDetails(
  source: ExternalIdSource,
  externalId: string,
  options: { signal?: AbortSignal; fresh?: boolean },
): Promise<TitleDetails> {
  if (!isTitleSource(source)) throw new Error(`TMDB has no title details for ${source}`);
  if (!TMDB_ID.test(externalId)) throw new Error(`Not a TMDB id: ${JSON.stringify(externalId)}`);
  const token = readToken();
  const config = tmdbConfig();
  if (!options.fresh) {
    const cached = getCachedDetails(source, externalId);
    if (cached) return cached;
  }

  const { path, append } = KINDS[source];
  const url = `${config.apiUrl}/3/${path}/${externalId}?append_to_response=${append}`;
  const body = await providerFetch(url, {
    provider: "TMDB",
    signal: options.signal,
    timeoutMs: TMDB_DETAILS_TIMEOUT_MS,
    headers: { Authorization: `Bearer ${token}` },
  });
  const details = mapTmdbDetails(source, externalId, body, {
    imageUrl: config.imageUrl,
    fetchedAt: new Date().toISOString(),
  });
  cacheDetails(details);
  return details;
}

/** TMDB, as the registry hands it out. */
export const tmdbProvider: MetadataProvider = {
  name: "TMDB",
  sources: ["tmdb_movie", "tmdb_tv"],
  configured: () => tmdbConfig().readToken !== null,
  search: tmdbSearch,
  details: tmdbDetails,
};
