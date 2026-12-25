import Link from "next/link";
import { type Ref, useId } from "react";

import { Button } from "@/components/ui/button";
import type { SearchResult } from "@/lib/metadata/types";
import { formatYear } from "@/lib/year";

/**
 * A search result: its title, its year, and its director or creator, each when it has one.
 * There's no thumbnail (Phase 1 §4, Covers).
 *
 * One that's already in Synapse links to its page. One that matches titles added by hand lists
 * them, so search doesn't quietly make a duplicate, and offers Add as new. Any other has Add.
 */
export function SearchResultRow({ result, ...add }: { result: SearchResult } & AddProps) {
  const id = useId();
  const byHandId = `${id}-by-hand`;
  const titleId = `${id}-title`;
  const yearId = `${id}-year`;
  const refusalId = `${id}-refusal`;
  // Every row's button says the same, so each is described by its title and its year, which tells
  // apart two films with one title. A refusal joins them.
  const describedBy = [titleId, result.year !== null && yearId, add.refusal && refusalId]
    .filter(Boolean)
    .join(" ");
  const form = { result, describedBy, refusalId, ...add };
  return (
    <li className="py-2">
      <TitleAndYear
        id={result.existingNodeId}
        title={result.title}
        year={result.year}
        titleId={titleId}
        yearId={yearId}
      />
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
          <AddForm label="Add as new" {...form} />
        </div>
      )}
      {!result.existingNodeId && result.byHandMatches.length === 0 && (
        <div className="mt-2">
          <AddForm label="Add" {...form} />
        </div>
      )}
    </li>
  );
}

type AddProps = {
  action: (formData: FormData) => void;
  /** Called as the form is submitted, before its action. */
  onPick: () => void;
  /** While any result is being added. */
  disabled: boolean;
  /** While this one is. */
  adding: boolean;
  /** The add button's, given to the picked result. */
  buttonRef?: Ref<HTMLButtonElement>;
  /** Why adding this one was refused, or blank. */
  refusal: string;
};

/**
 * Adds a result. It posts only the source and the id: the server fetches the rest itself. `onPick`
 * is the form's `onSubmit`, because a state set inside its action, a transition, wouldn't show
 * until the action finished.
 */
function AddForm({
  result,
  label,
  describedBy,
  action,
  onPick,
  disabled,
  adding,
  buttonRef,
  refusal,
  refusalId,
}: {
  result: SearchResult;
  label: string;
  describedBy: string;
  refusalId: string;
} & AddProps) {
  return (
    <form action={action} onSubmit={onPick} className="flex flex-col items-start gap-1">
      <input type="hidden" name="source" value={result.source} />
      <input type="hidden" name="externalId" value={result.externalId} />
      <Button
        ref={buttonRef}
        type="submit"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-describedby={describedBy}
      >
        {adding ? "Adding…" : label}
      </Button>
      {refusal && (
        <p id={refusalId} role="alert" className="text-sm text-destructive">
          {refusal}
        </p>
      )}
    </form>
  );
}

/** A title, as the link to its page when it's a node's, with its year when it has one. */
function TitleAndYear({
  id,
  title,
  year,
  titleId,
  yearId,
}: {
  id: string | null;
  title: string;
  year: number | null;
  titleId?: string;
  yearId?: string;
}) {
  // wrap-anywhere: a 500-character title with no spaces wraps rather than widening the page.
  const className = "min-w-0 flex-1 font-medium wrap-anywhere";
  return (
    <div className="flex items-baseline gap-4">
      {id ? (
        <Link
          href={`/nodes/${id}`}
          id={titleId}
          className={`${className} underline underline-offset-4`}
        >
          {title}
        </Link>
      ) : (
        <span id={titleId} className={className}>
          {title}
        </span>
      )}
      {year !== null && (
        <span id={yearId} className="shrink-0 text-sm text-muted-foreground tabular-nums">
          {formatYear(year)}
        </span>
      )}
    </div>
  );
}
