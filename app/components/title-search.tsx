"use client";

import { useActionState, useEffect, useId, useMemo, useRef, useState } from "react";

import { type Medium, MediumPicker, type SearchedMedium } from "@/components/medium-picker";
import { NodeForm } from "@/components/node-form";
import { SearchResultRow } from "@/components/search-result";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { answeringFailures } from "@/lib/actions/answering-failures";
import type { ActionState, FormAction } from "@/lib/actions/state";
import type { SearchResult } from "@/lib/metadata/types";
import { cn } from "@/lib/utils";
import type { SearchInput } from "@/lib/validations/metadata";
import { MAX_QUERY_LENGTH, MIN_QUERY_LENGTH } from "@/lib/validations/query-length";

/** How long typing pauses before it's searched (Phase 1 §4, Search-as-you-type). */
const DEBOUNCE_MS = 300;

/** The source each medium is searched on. */
const SOURCES: Record<SearchedMedium, SearchInput["source"]> = {
  film: "tmdb_movie",
  tv: "tmdb_tv",
};

/** What each of the route's errors says, and whether searching again could help. */
const FAILURES = {
  unavailable: { message: "TMDB isn't responding", retry: true },
  not_configured: {
    message: "Film and TV search isn't set up. Add TMDB_READ_TOKEN to .env.",
    retry: false,
  },
  failed: { message: "Search failed", retry: true },
};

/** Where the latest search has got to. It's idle until there's a query long enough to send. */
type Outcome =
  | { status: "idle" | "searching" }
  | { status: "found"; results: SearchResult[] }
  | { status: "failed"; error: keyof typeof FAILURES };

const INITIAL_STATE: ActionState = { success: false, errors: {}, message: "" };

/**
 * What the Add page shows. It finds a film or a TV series on TMDB as you type. Only the latest
 * query's results are ever shown: each keystroke, change of medium, and unmount cancels the search
 * before it. Something else has the by-hand form, which Add by hand opens filled in.
 *
 * It takes its actions as props, so a test can pass fakes. `action` adds a result
 * (`addFromSearchAction`) and `byHandAction` saves the form (`createNodeAction`), and each
 * redirects to the title's page. One result is added at a time, whichever row it's from, so that
 * state is here rather than in the rows, which a new search replaces. While either action is
 * pending, the medium can't change, or the same title could be saved from TMDB and by hand.
 */
export function TitleSearch({
  action,
  byHandAction,
}: {
  action: FormAction;
  byHandAction: FormAction;
}) {
  const guarded = useMemo(
    () => answeringFailures(action, { label: "TitleSearch", verb: "add" }),
    [action],
  );
  const [state, formAction, adding] = useActionState(guarded, INITIAL_STATE);
  const [savingByHand, setSavingByHand] = useState(false);
  const [picked, setPicked] = useState<SearchResult>();
  // The answer whose message a change of query or medium has made stale.
  const [stale, setStale] = useState(INITIAL_STATE);
  // Hidden during the next add too: it would describe the newly picked button, and the same message
  // twice in a row wouldn't be read out again.
  const refusal = adding || state === stale ? "" : state.message;
  const [medium, setMedium] = useState<Medium>("film");
  const [query, setQuery] = useState("");
  // What Add by hand fills the form in with. Choosing Something else opens it blank.
  const [prefill, setPrefill] = useState<{ initialType: SearchedMedium; initialTitle: string }>();
  const [outcome, setOutcome] = useState<Outcome>({ status: "idle" });
  // The latest search, whether it's waiting out the debounce or in flight.
  const latest = useRef<AbortController>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const pickedRef = useRef<HTMLButtonElement>(null);
  const fieldId = useId();

  useEffect(() => () => latest.current?.abort(), []);

  // When an answer arrives, focus goes back to the picked button, since disabling it sent focus to
  // <body>. Focus that's anywhere else stays, such as in the field when you've typed on.
  useEffect(() => {
    if (state !== INITIAL_STATE && document.activeElement === document.body) {
      pickedRef.current?.focus();
    }
  }, [state]);

  function search(nextMedium: Medium, nextQuery: string, delay: number) {
    latest.current?.abort();
    setStale(state);
    const q = nextQuery.trim();
    // Counted in code points, as the server counts them.
    if (nextMedium === "other" || [...q].length < MIN_QUERY_LENGTH) {
      setOutcome({ status: "idle" });
      return;
    }

    setOutcome({ status: "searching" });
    const controller = new AbortController();
    latest.current = controller;
    const { signal } = controller;
    const timer = setTimeout(async () => {
      const answer = await fetchResults({ source: SOURCES[nextMedium], q }, signal);
      // An abort can come too late to stop the response, so an old one is dropped here.
      if (!signal.aborted) setOutcome(answer);
    }, delay);
    signal.addEventListener("abort", () => clearTimeout(timer));
  }

  function changeMedium(next: Medium) {
    setPrefill(undefined);
    setMedium(next);
    search(next, query, 0);
  }

  function addByHand(searched: SearchedMedium) {
    changeMedium("other");
    setPrefill({ initialType: searched, initialTitle: query.trim() });
  }

  function retry() {
    search(medium, query, 0);
    // Retry goes while it searches, which would drop focus to <body>.
    fieldRef.current?.focus();
  }

  const results = outcome.status === "found" ? outcome.results : [];
  const isPicked = (result: SearchResult) =>
    picked !== undefined && resultKey(picked) === resultKey(result);

  return (
    <div className="flex flex-col gap-5">
      <MediumPicker value={medium} onValueChange={changeMedium} disabled={adding || savingByHand} />
      {medium === "other" ? (
        <NodeForm action={byHandAction} onPendingChange={setSavingByHand} {...prefill} />
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <Label htmlFor={fieldId}>Search TMDB</Label>
            {/* maxLength counts UTF-16 code units, so it stops at or before the server's limit. */}
            <Input
              ref={fieldRef}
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
          {/* Always here, since a live region announces only what changes inside it. The list
              shows how many results there are, so that's only read out. */}
          <p
            role="status"
            className={cn(
              "text-sm wrap-anywhere empty:sr-only",
              results.length > 0 && "sr-only",
              outcome.status === "failed" ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {statusText(outcome, query.trim())}
          </p>
          {outcome.status === "failed" && FAILURES[outcome.error].retry && (
            <Button variant="outline" className="self-start" onClick={retry}>
              Retry
            </Button>
          )}
          {outcome.status === "searching" && <SkeletonRows />}
          {results.length > 0 && (
            <ul aria-label="Results" className="divide-y">
              {results.map((result) => (
                <SearchResultRow
                  key={result.externalId}
                  result={result}
                  action={formAction}
                  onPick={() => setPicked(result)}
                  disabled={adding}
                  adding={adding && isPicked(result)}
                  buttonRef={isPicked(result) ? pickedRef : undefined}
                  refusal={isPicked(result) ? refusal : ""}
                />
              ))}
            </ul>
          )}
          {/* The picked row shows it, unless a new search has replaced that row. */}
          {refusal && picked && !results.some(isPicked) && (
            <p role="alert" className="text-sm wrap-anywhere text-destructive">
              {picked.title}: {refusal}
            </p>
          )}
          {outcome.status !== "idle" && (
            <p className="text-sm text-muted-foreground">
              Can&apos;t find it?{" "}
              {/* Not while a result is being added, or the same title could be saved twice. */}
              <Button
                variant="link"
                className="h-auto p-0"
                disabled={adding}
                onClick={() => addByHand(medium)}
              >
                Add by hand
              </Button>
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Names a result across searches. A film and a TV series can have the same id. */
function resultKey({ source, externalId }: SearchResult): string {
  return `${source}:${externalId}`;
}

/** What the live region says. It's blank while searching, so the same count is read out again. */
function statusText(outcome: Outcome, query: string): string {
  if (outcome.status === "failed") return FAILURES[outcome.error].message;
  if (outcome.status !== "found") return "";
  const count = outcome.results.length;
  if (count === 0) return `No results for "${query}"`;
  return count === 1 ? "1 result" : `${count} results`;
}

/** Shaped like SearchResultRow (Phase 1 §7.3, Loading). */
function SkeletonRows() {
  return (
    <div aria-hidden="true" className="divide-y">
      {[60, 45, 70].map((width) => (
        <div key={width} data-slot="skeleton-row" className="flex flex-col gap-1 py-2">
          <div className="flex items-center gap-4">
            <Skeleton className="h-5" style={{ width: `${width}%` }} />
            <Skeleton className="ml-auto h-5 w-10" />
          </div>
          <Skeleton className="h-4 w-32" />
        </div>
      ))}
    </div>
  );
}

/**
 * The route's answer. Anything that isn't one, such as Synapse being unreachable, is "failed": only
 * the route can say that it's TMDB that isn't responding.
 */
async function fetchResults(input: SearchInput, signal: AbortSignal): Promise<Outcome> {
  try {
    const response = await fetch(`/api/metadata/search?${new URLSearchParams(input)}`, { signal });
    const body = await response.json();
    if (response.ok && Array.isArray(body.results)) {
      return { status: "found", results: body.results };
    }
    if (Object.hasOwn(FAILURES, body.error)) return { status: "failed", error: body.error };
  } catch {
    // Canceled, which the caller drops, or no answer to read.
  }
  return { status: "failed", error: "failed" };
}
