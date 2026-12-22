// `db.transaction`'s failures against synapse_test: what they leave in the pool, which Drizzle's
// own gets wrong (`app/lib/db/index.ts`). Nothing is written.

import { sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";

import { db, type DbHandle } from "@/lib/db";

const backend = async (h: DbHandle) =>
  (await h.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`)).rows[0].pid;

const checkedOut = () => db.$client.totalCount - db.$client.idleCount;

it("closes a failed transaction's connection, so no later query runs inside it", async () => {
  let failed = 0;
  const failure = new Error("no");
  const run = db.transaction(async (tx) => {
    failed = await backend(tx);
    throw failure;
  });

  await expect(run).rejects.toBe(failure);
  expect(await backend(db)).not.toBe(failed);
});

it("gives its connection back when BEGIN fails", async () => {
  const run = db.transaction(async () => {}, { isolationLevel: "nonsense" as "serializable" });

  await expect(run).rejects.toMatchObject({ cause: { code: "42601" } });
  expect(checkedOut()).toBe(0);
});

it("rejects with the first error, and logs the lost connection, when Postgres ends it", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const run = db.transaction((tx) =>
      tx.execute(sql`SELECT pg_terminate_backend(pg_backend_pid())`),
    );

    await expect(run).rejects.toMatchObject({ cause: { code: "57P01" } });
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^Postgres transaction: /));
    expect(checkedOut()).toBe(0);
  } finally {
    log.mockRestore();
  }
});
