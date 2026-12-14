import { drizzle, type NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { Pool } from "pg";

import * as schema from "@/drizzle/schema";

// The app's database, as synapse_app: DATABASE_URL is the stack's `synapse` in the container and
// `synapse_test` in app/.env.local. The pool connects on the first query, so `next build`, which
// has no database, never opens one. It's cached on globalThis because `next dev`'s reloads would
// otherwise open a new pool each time (after finance-stack/app/lib/db/index.ts).
const globalForDb = globalThis as unknown as { pool?: Pool };

function createPool(): Pool {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    // Give up on a Postgres that takes the connection but never answers (paused, say), so a
    // query fails and /api/health answers 503 instead of waiting for good, with one more request
    // piling up per healthcheck. Five seconds is the healthcheck's own timeout. A query that
    // needs longer, should one come, raises query_timeout.
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
  });
  // pg emits an idle client's error (Postgres restarting, say) on the pool, and an 'error' event
  // with no listener is an uncaught exception. The pool drops that client, and the next query
  // connects again. Added here, not on every import, so `next dev`'s reloads don't stack it.
  pool.on("error", (error) => console.error(`Postgres pool: ${error.message}`));
  return pool;
}

const pool = globalForDb.pool ?? createPool();
globalForDb.pool = pool;

export const db = drizzle(pool, { schema });

/**
 * What a data function queries through: `db`, a transaction's `tx`, or the integration tests'
 * `drizzle(client, { schema })`. A data function takes one and never opens a transaction itself,
 * since on a `pg` Client Drizzle's `transaction()` would commit the test's own
 * (`drizzle-orm/node-postgres/session.js`). The action that needs one owns it.
 */
export type DbHandle = PgDatabase<NodePgQueryResultHKT, typeof schema>;
