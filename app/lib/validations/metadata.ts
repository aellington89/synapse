// What the metadata search route and the add action accept (#7, Interfaces). Every rule has an
// authored message, though the route answers any refusal with `400 { error: "invalid" }`: the
// search field sends nothing it would refuse. The server checks all of it, so no malformed query
// or id reaches a provider.

import { z } from "zod";

import { MAX_QUERY_LENGTH, MIN_QUERY_LENGTH } from "@/lib/validations/query-length";

/**
 * The sources the search route searches and the action adds from. #86 adds Open Library's, and
 * 1.5 (#8) the rest.
 */
export const SEARCH_SOURCES = ["tmdb_movie", "tmdb_tv"] as const;

const sourceSchema = z.enum(SEARCH_SOURCES, { error: "Choose Film or TV series" });

/**
 * `{ source, q }` as the route's search parameters give them. The query is trimmed with JS
 * `trim()` before it's counted, so a no-break space (U+00A0) isn't sent, and a missing or
 * non-text query counts as blank. On success, `q` is the trimmed query.
 */
export const searchInputSchema = z.object({
  source: sourceSchema,
  q: z
    .unknown()
    .optional()
    .transform((value) => (typeof value === "string" ? value.trim() : ""))
    .refine((q) => [...q].length >= MIN_QUERY_LENGTH, {
      error: `Type at least ${MIN_QUERY_LENGTH} characters to search`,
      abort: true,
    })
    .refine((q) => [...q].length <= MAX_QUERY_LENGTH, {
      error: `Search for ${MAX_QUERY_LENGTH} characters or fewer`,
    }),
});

export type SearchInput = z.output<typeof searchInputSchema>;

/** A TMDB id as Synapse stores one: digits, with no leading zero. */
export const TMDB_ID = /^[1-9][0-9]{0,9}$/;

/**
 * `{ source, externalId }` as a result's hidden inputs post them. The title, the year, and the
 * rest come from the provider, so nothing else posted is kept.
 */
export const addInputSchema = z.object({
  source: sourceSchema,
  externalId: z
    .string({ error: "Choose a title from the results" })
    .regex(TMDB_ID, { error: "Choose a title from the results" }),
});
