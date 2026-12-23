import Link from "next/link";
import { useId } from "react";

import { Button } from "@/components/ui/button";
import type { SearchResult } from "@/lib/metadata/types";
import { formatYear } from "@/lib/year";

/**
 * A search result: its title, its year, and its director or creator, each when it has one.
 * There's no thumbnail (Phase 1 §4, Covers).
 *
 * One that's already in Synapse links to its page. One that matches titles added by hand lists
 * them, so search doesn't quietly make a duplicate. #7's part 11 makes Add as new add it, and lets
 * a new result be picked.
 */
export function SearchResultRow({ result }: { result: SearchResult }) {
  const byHandId = useId();
  return (
    <li className="py-2">
      <TitleAndYear id={result.existingNodeId} title={result.title} year={result.year} />
      {result.subtitle && (
        <p className="text-sm wrap-anywhere text-muted-foreground">{result.subtitle}</p>
      )}
      {result.existingNodeId && <p className="text-sm font-medium">In Synapse</p>}
      {result.byHandMatches.length > 0 && (
        <div className="mt-2 flex flex-col gap-2 border-l-2 pl-4 text-sm">
          <p id={byHandId}>You added this by hand</p>
          <ul aria-labelledby={byHandId} className="flex flex-col gap-1">
            {result.byHandMatches.map((match) => (
              <li key={match.id}>
                <TitleAndYear {...match} />
              </li>
            ))}
          </ul>
          <Button variant="outline" size="sm" className="self-start">
            Add as new
          </Button>
        </div>
      )}
    </li>
  );
}

/** A title, as the link to its page when it's a node's, with its year when it has one. */
function TitleAndYear({
  id,
  title,
  year,
}: {
  id: string | null;
  title: string;
  year: number | null;
}) {
  // wrap-anywhere: a 500-character title with no spaces wraps rather than widening the page.
  const className = "min-w-0 flex-1 font-medium wrap-anywhere";
  return (
    <div className="flex items-baseline gap-4">
      {id ? (
        <Link href={`/nodes/${id}`} className={`${className} underline underline-offset-4`}>
          {title}
        </Link>
      ) : (
        <span className={className}>{title}</span>
      )}
      {year !== null && (
        <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
          {formatYear(year)}
        </span>
      )}
    </div>
  );
}
