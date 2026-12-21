import { cacheDetails, getCachedDetails } from "@/lib/metadata/details-cache";
import { tmdbConfig } from "@/lib/metadata/config";
import { ProviderError, ProviderRecordUnusable, providerFetch } from "@/lib/metadata/http";
import type {
  ExternalIdSource,
  ProviderCredit,
  ProviderTitleType,
  TitleDetails,
} from "@/lib/metadata/types";
import { providerTitle, yearFromDate } from "@/lib/metadata/values";
import { CREDIT_ROLES, type CreditRole } from "@/lib/graph/edge-types";

// TMDB (#7, TMDB): a title's details, with its credits in the same request through
// `append_to_response`, mapped field by field from the untrusted body. Part 4 adds the search,
// and the provider object the registry hands out.

/** The deadline for a details request: the throttle wait, the response, and its body. */
export const TMDB_DETAILS_TIMEOUT_MS = 10_000;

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

const KINDS: Record<TitleSource, { path: string; append: string; type: ProviderTitleType }> = {
  tmdb_movie: { path: "movie", append: "credits", type: "film" },
  tmdb_tv: { path: "tv", append: "aggregate_credits", type: "tv" },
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
  const config = tmdbConfig();
  if (!config.readToken) throw new ProviderError("TMDB", null, "TMDB_READ_TOKEN isn't set");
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
    headers: { Authorization: `Bearer ${config.readToken}` },
  });
  const details = mapTmdbDetails(source, externalId, body, {
    imageUrl: config.imageUrl,
    fetchedAt: new Date().toISOString(),
  });
  cacheDetails(details);
  return details;
}
