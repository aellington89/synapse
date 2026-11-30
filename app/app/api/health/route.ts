import { sql } from "drizzle-orm";

import { db } from "@/lib/db";

// Public liveness check: one query, cheap enough for the synapse-app healthcheck to poll every 10
// seconds, and Playwright's readiness wait. It says only whether the database answers
// (finance-stack/app/app/api/health/route.ts, without the build stamp, which 1.18 adds). Next
// doesn't prerender GET handlers, so `next build`, which has no database, never runs it.
export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
  } catch {
    return Response.json({ status: "error", db: "disconnected" }, { status: 503 });
  }

  return Response.json({ status: "ok", db: "connected" });
}
