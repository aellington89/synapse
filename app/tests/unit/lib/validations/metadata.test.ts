// What the metadata search route accepts (#7): the sources it searches, and the query, trimmed
// and counted in code points.

import { describe, expect, it } from "vitest";

import {
  MAX_QUERY_LENGTH,
  MIN_QUERY_LENGTH,
  searchInputSchema,
} from "@/lib/validations/metadata";

// Each issue's message by field.
function errorsOf(input: unknown): Record<string, string[]> {
  const result = searchInputSchema.safeParse(input);
  if (result.success) throw new Error("expected the input to be refused");
  const errors: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    (errors[String(issue.path[0])] ??= []).push(issue.message);
  }
  return errors;
}

function parse(input: unknown) {
  const result = searchInputSchema.safeParse(input);
  if (!result.success) throw new Error(JSON.stringify(result.error.issues));
  return result.data;
}

const clapper = "\u{1F3AC}";

describe("searchInputSchema", () => {
  describe("source", () => {
    it.each(["tmdb_movie", "tmdb_tv"])("accepts %s", (source) => {
      expect(parse({ source, q: "Alien" }).source).toBe(source);
    });

    it.each([["tmdb_person"], ["openlibrary_work"], ["film"], [""], [undefined], [7]])(
      "refuses %j",
      (source) => {
        expect(errorsOf({ source, q: "Alien" })).toEqual({
          source: ["Choose Film or TV series"],
        });
      },
    );
  });

  describe("q", () => {
    it("is trimmed, and keeps what's inside", () => {
      expect(parse({ source: "tmdb_movie", q: "  Blade  Runner \t" }).q).toBe("Blade  Runner");
    });

    // Postgres's \s doesn't match U+00A0; trim() strips it, as createNode does.
    it("is trimmed of a no-break space", () => {
      expect(parse({ source: "tmdb_movie", q: "\u00A0Alien\u00A0" }).q).toBe("Alien");
    });

    it.each([[""], ["   "], ["\u00A0"], ["x"], [" x "], [undefined], [null], [7]])(
      "refuses %j, under 2 characters",
      (q) => {
        expect(errorsOf({ source: "tmdb_movie", q })).toEqual({
          q: ["Type at least 2 characters to search"],
        });
      },
    );

    it("refuses a query posted with no q", () => {
      expect(errorsOf({ source: "tmdb_movie" })).toEqual({
        q: ["Type at least 2 characters to search"],
      });
    });

    // .length would count each emoji twice, sending a one-emoji query.
    it("counts characters, not UTF-16 code units", () => {
      expect(errorsOf({ source: "tmdb_movie", q: clapper }).q).toEqual([
        "Type at least 2 characters to search",
      ]);
      expect(parse({ source: "tmdb_movie", q: clapper.repeat(MIN_QUERY_LENGTH) }).q).toBe(
        clapper.repeat(MIN_QUERY_LENGTH),
      );
      expect(parse({ source: "tmdb_movie", q: clapper.repeat(MAX_QUERY_LENGTH) }).q).toBe(
        clapper.repeat(MAX_QUERY_LENGTH),
      );
    });

    it("takes 200 characters and refuses 201, counted after the trim", () => {
      expect(parse({ source: "tmdb_movie", q: "x".repeat(MAX_QUERY_LENGTH) }).q).toHaveLength(
        MAX_QUERY_LENGTH,
      );
      expect(
        parse({ source: "tmdb_movie", q: ` ${"x".repeat(MAX_QUERY_LENGTH)} ` }).q,
      ).toHaveLength(MAX_QUERY_LENGTH);
      expect(errorsOf({ source: "tmdb_movie", q: "x".repeat(MAX_QUERY_LENGTH + 1) })).toEqual({
        q: ["Search for 200 characters or fewer"],
      });
      expect(
        errorsOf({ source: "tmdb_movie", q: clapper.repeat(MAX_QUERY_LENGTH + 1) }).q,
      ).toEqual(["Search for 200 characters or fewer"]);
    });
  });

  it("reports the source and the query together", () => {
    expect(errorsOf({ source: "film", q: " " })).toEqual({
      source: ["Choose Film or TV series"],
      q: ["Type at least 2 characters to search"],
    });
  });

  it("returns exactly the source and the trimmed query", () => {
    expect(parse({ source: "tmdb_tv", q: " Severance ", extra: "x" })).toEqual({
      source: "tmdb_tv",
      q: "Severance",
    });
  });
});
