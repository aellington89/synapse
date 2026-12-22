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

// A transaction's queries run on a client of their own, so `db.transaction` passes these too.
const options = { schema };

export const db = drizzle(pool, options);

// Drizzle's own `transaction()` on a pool never releases a client whose BEGIN failed, so ten of
// those would leave the app without connections. And it returns one whose ROLLBACK failed (a
// `query_timeout`, say) with the transaction still open: the next query would run inside it, look
// saved, and be lost. So a failed transaction's connection is closed instead, which rolls it back,
// and the pool opens another. A `tx`'s own `transaction()` is still Drizzle's savepoint.
db.transaction = async (run, config) => {
  const client = await pool.connect();
  // The pool listens for an idle client's errors only, not for one it has handed out.
  const onError = (error: Error) => console.error(`Postgres transaction: ${error.message}`);
  client.on("error", onError);
  let failed = true;
  let first: { error: unknown } | undefined;
  try {
    const result = await drizzle(client, options).transaction(
      (tx) =>
        run(tx).catch((error: unknown) => {
          first = { error };
          throw error;
        }),
      config,
    );
    failed = false;
    return result;
  } catch (error) {
    // When the ROLLBACK fails too, `error` is that failure, not what caused it. `first` is `run`'s
    // error only, so when COMMIT fails and then its ROLLBACK does, the caller gets the ROLLBACK's.
    // `onError` logs that the connection was lost, if it was, but not always why.
    throw first ? first.error : error;
  } finally {
    client.off("error", onError);
    client.release(failed);
  }
};

/**
 * What a data function queries through: `db`, a transaction's `tx`, or the integration tests'
 * `drizzle(client, { schema })`. A data function takes one and never opens a transaction itself,
 * since on a `pg` Client Drizzle's `transaction()` would commit the test's own
 * (`drizzle-orm/node-postgres/session.js`). The action or add path that needs one owns it.
 */
export type DbHandle = PgDatabase<NodePgQueryResultHKT, typeof schema>;
