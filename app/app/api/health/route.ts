import { sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { reason } from "@/lib/db/errors";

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
