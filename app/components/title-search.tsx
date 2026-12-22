"use client";

import { useEffect, useId, useRef, useState } from "react";

import { type Medium, MediumPicker, type SearchedMedium } from "@/components/medium-picker";
import { SearchResultRow } from "@/components/search-result";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SearchResult } from "@/lib/metadata/types";
import type { SearchInput } from "@/lib/validations/metadata";
import { MAX_QUERY_LENGTH, MIN_QUERY_LENGTH } from "@/lib/validations/query-length";

/** How long typing pauses before it's searched (Phase 1 §4, Search-as-you-type). */
const DEBOUNCE_MS = 300;

/** The source each medium is searched on. */
const SOURCES: Record<SearchedMedium, SearchInput["source"]> = {
  film: "tmdb_movie",
  tv: "tmdb_tv",
};

/**
 * Finds a film or a TV series on TMDB as you type. Only the latest query's results are ever
 * shown: each keystroke, change of medium, and unmount cancels the search before it.
 *
 * #7's part 10 adds what it says while it searches, finds nothing, or fails, and part 12 puts it
 * on the Add page, with the by-hand form under Something else.
 */
export function TitleSearch() {
  const [medium, setMedium] = useState<Medium>("film");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  // The latest search, whether it's waiting out the debounce or in flight.
  const latest = useRef<AbortController>(null);
  const fieldId = useId();

  useEffect(() => () => latest.current?.abort(), []);

  function search(nextMedium: Medium, nextQuery: string, delay: number) {
    latest.current?.abort();
    setResults([]);
    const q = nextQuery.trim();
    // Counted in code points, as the server counts them.
    if (nextMedium === "other" || [...q].length < MIN_QUERY_LENGTH) return;

    const controller = new AbortController();
    latest.current = controller;
    const { signal } = controller;
    const timer = setTimeout(async () => {
      const found = await fetchResults({ source: SOURCES[nextMedium], q }, signal);
      // An abort can come too late to stop the response, so an old one is dropped here.
      if (!signal.aborted) setResults(found);
    }, delay);
    signal.addEventListener("abort", () => clearTimeout(timer));
  }

  return (
    <div className="flex flex-col gap-5">
      <MediumPicker
        value={medium}
        onValueChange={(next) => {
          setMedium(next);
          search(next, query, 0);
        }}
      />
      {medium !== "other" && (
        <>
          <div className="flex flex-col gap-2">
            <Label htmlFor={fieldId}>Search TMDB</Label>
            {/* maxLength counts UTF-16 code units, so it stops at or before the server's limit. */}
            <Input
              id={fieldId}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                search(medium, event.target.value, DEBOUNCE_MS);
              }}
              maxLength={MAX_QUERY_LENGTH}
              autoComplete="off"
            />
          </div>
          {results.length > 0 && (
            <ul aria-label="Results" className="divide-y">
              {results.map((result) => (
                <SearchResultRow key={result.externalId} result={result} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** The route's results, or none when the search fails or is canceled. Part 10 tells them apart. */
async function fetchResults(input: SearchInput, signal: AbortSignal): Promise<SearchResult[]> {
  try {
    const response = await fetch(`/api/metadata/search?${new URLSearchParams(input)}`, { signal });
    if (!response.ok) return [];
    const body = (await response.json()) as { results: SearchResult[] };
    return body.results;
  } catch {
    return [];
  }
}
