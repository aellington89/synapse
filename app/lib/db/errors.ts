import { unstable_rethrow } from "next/navigation";
import { DatabaseError } from "pg";

// What a failed query says. Drizzle rejects with its own "Failed query: …" error, which holds
// pg's in `cause`, so both helpers look there first.

/** pg's error, from inside Drizzle's wrapper, or the error itself when it isn't wrapped. */
function cause(error: unknown): unknown {
  return error instanceof Error && error.cause instanceof Error ? error.cause : error;
}

/**
 * pg's own message, for a log line. A host with more than one address, like `localhost` (::1 and
 * 127.0.0.1), fails with an AggregateError whose own message is empty, so that gives each
 * address's error. pg's messages carry no secrets. `providerFetch` reads a failed `fetch` with it
 * too, whose error holds the network's in `cause` the same way.
 */
export function reason(error: unknown): string {
  const inner = cause(error);
  if (inner instanceof AggregateError) return inner.errors.map(reason).join("; ");
  return inner instanceof Error ? inner.message : String(inner);
}

/** Whether a query failed on `constraint`, a unique index or key (SQLSTATE 23505). */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  const inner = cause(error);
  return (
    inner instanceof DatabaseError && inner.code === "23505" && inner.constraint === constraint
  );
}

/**
 * Runs a page's read, and on a failure logs `"<page>: <reason>"` and rethrows, so the error
 * boundary shows. The boundary is a client component and gets only a digest in production, so
 * this line is where the owner finds pg's own error. Next's own throws, such as `notFound()` or
 * `redirect()` inside the read, pass through unlogged (`unstable_rethrow`).
 */
export async function loggedRead<T>(page: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    unstable_rethrow(error);
    console.error(`${page}: ${reason(error)}`);
    throw error;
  }
}
