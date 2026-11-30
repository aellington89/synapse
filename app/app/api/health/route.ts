import { sql } from "drizzle-orm";

import { db } from "@/lib/db";

// Public liveness check: one query, cheap enough for the synapse-app healthcheck to poll every 10
// seconds, and Playwright's readiness wait. It says only whether the database answers
// (finance-stack/app/app/api/health/route.ts, without the build stamp, which 1.18 adds). Next
// doesn't prerender GET handlers, so `next build`, which has no database, never runs it.
export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
  } catch (error) {
    // The body stays bare, since the route is public, so the log says why: a wrong password, an
    // unknown host, or a stopped server. pg's messages carry no secrets.
    console.error(`Health check: the database didn't answer: ${reason(error)}`);
    return Response.json({ status: "error", db: "disconnected" }, { status: 503 });
  }

  return Response.json({ status: "ok", db: "connected" });
}

// pg's own error, without Drizzle's "Failed query" wrapper, which holds it in `cause`. A host
// with more than one address, like `localhost` (::1 and 127.0.0.1), fails with an AggregateError
// whose own message is empty, so that gives each address's error.
function reason(error: unknown): string {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  if (cause instanceof AggregateError) return cause.errors.map(reason).join("; ");
  return cause instanceof Error ? cause.message : String(cause);
}
