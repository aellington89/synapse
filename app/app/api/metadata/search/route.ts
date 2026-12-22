import { db } from "@/lib/db";
import { reason } from "@/lib/db/errors";
import { ProviderError, ProviderUnavailable } from "@/lib/metadata/http";
import { getProvider } from "@/lib/metadata/registry";
import type { ProviderResult, SearchResult } from "@/lib/metadata/types";
import {
  type ByHandMatch,
  findByHandMatches,
  findNodesByExternalIds,
} from "@/lib/nodes/external-ids";
import { searchInputSchema } from "@/lib/validations/metadata";

// Searches a provider for a title to add (#7; Phase 1 §3.3), and says which results are already
// in Synapse, by external id, and which match a title added by hand, by name. The error bodies
// stay bare, and the log says why. Neither holds the query.

/** How many of a result's by-hand matches are listed. */
const MATCHES_LISTED = 3;

/**
 * Whether two years could be one title's: within one of each other, or either one missing. With
 * no year 0, 1 BCE (-1) and 1 CE are one apart.
 */
function yearsMatch(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return true;
  const position = (year: number) => (year < 0 ? year + 1 : year);
  return Math.abs(position(a) - position(b)) <= 1;
}

/**
 * Adds what Synapse holds to each result. Each key is named, so nothing else a provider returns
 * reaches the response.
 */
async function withNodes(
  source: ProviderResult["source"],
  results: ProviderResult[],
): Promise<SearchResult[]> {
  if (results.length === 0) return [];
  const existing = await findNodesByExternalIds(
    db,
    source,
    results.map((result) => result.externalId),
  );
  const unlinked = results.filter((result) => !existing.has(result.externalId));
  // A source names one kind of record, so its results all have one type.
  const byHand = await findByHandMatches(
    db,
    results[0].type,
    unlinked.map((result) => result.title),
  );

  return results.map(({ externalId, type, title, year, subtitle }) => {
    const existingNodeId = existing.get(externalId) ?? null;
    const matches: ByHandMatch[] = existingNodeId ? [] : (byHand.get(title) ?? []);
    return {
      source,
      externalId,
      type,
      title,
      year,
      subtitle,
      existingNodeId,
      // The year rule comes before the limit, so matches out of range don't crowd out one in it.
      byHandMatches: matches
        .filter((match) => yearsMatch(year, match.year))
        .slice(0, MATCHES_LISTED),
    };
  });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const input = searchInputSchema.safeParse({ source: params.get("source"), q: params.get("q") });
  if (!input.success) return Response.json({ error: "invalid" }, { status: 400 });
  const { source, q } = input.data;

  try {
    const provider = getProvider(source);
    if (!provider) throw new Error(`No provider searches ${source}`);
    if (!provider.configured()) {
      return Response.json({ error: "not_configured" }, { status: 503 });
    }
    const results = await provider.search(source, q, request.signal);
    return Response.json({ results: await withNodes(source, results) });
  } catch (error) {
    // The browser canceled the search, as it does on each keystroke, so nobody reads this
    // answer and there's nothing to log. 499 is nginx's "client closed request". The signal is
    // checked, not the error's name, since Next aborts with an error of its own.
    if (request.signal.aborted) return new Response(null, { status: 499 });

    // A provider's error names what failed in its own message. `reason` would give its cause's,
    // such as "fetch failed".
    const why = error instanceof ProviderError ? error.message : reason(error);
    console.error(`GET /api/metadata/search: ${why}`);
    if (error instanceof ProviderUnavailable) {
      return Response.json({ error: "unavailable" }, { status: 502 });
    }
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
