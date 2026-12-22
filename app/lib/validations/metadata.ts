// What the metadata search route accepts (#7, Interfaces). Every rule has an authored message,
// though the route answers any refusal with `400 { error: "invalid" }`: the search field sends
// nothing it would refuse. The server checks all of it, so no malformed query reaches a
// provider. Part 8 adds the add action's rules.

import { z } from "zod";

/** The sources the search route searches. #86 adds Open Library's, and 1.5 (#8) the rest. */
export const SEARCH_SOURCES = ["tmdb_movie", "tmdb_tv"] as const;

/**
 * The shortest and longest query sent, counted in code points after the trim, not in UTF-16
 * code units, so an emoji of one code point counts once and isn't sent alone. One built from
 * several, such as a flag, counts each. The search field counts with these too.
 */
export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 200;

/**
 * `{ source, q }` as the route's search parameters give them. The query is trimmed with JS
 * `trim()` before it's counted, so a no-break space (U+00A0) isn't sent, and a missing or
 * non-text query counts as blank. On success, `q` is the trimmed query.
 */
export const searchInputSchema = z.object({
  source: z.enum(SEARCH_SOURCES, { error: "Choose Film or TV series" }),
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
