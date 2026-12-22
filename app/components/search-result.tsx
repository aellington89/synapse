import type { SearchResult } from "@/lib/metadata/types";
import { formatYear } from "@/lib/year";

/**
 * A search result: its title, its year, and its director or creator, each when it has one.
 * There's no thumbnail (Phase 1 §4, Covers).
 */
export function SearchResultRow({ result }: { result: SearchResult }) {
  return (
    <li className="py-2">
      <div className="flex items-baseline gap-4">
        {/* wrap-anywhere: a 500-character title with no spaces wraps rather than widening the page. */}
        <span className="min-w-0 flex-1 font-medium wrap-anywhere">{result.title}</span>
        {result.year !== null && (
          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
            {formatYear(result.year)}
          </span>
        )}
      </div>
      {result.subtitle && (
        <p className="text-sm wrap-anywhere text-muted-foreground">{result.subtitle}</p>
      )}
    </li>
  );
}
