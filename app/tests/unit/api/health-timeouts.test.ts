// /api/health against a Postgres that takes the connection and then never answers (paused, say):
// it answers 503 after five seconds instead of waiting for good. The "server" is a socket on
// loopback that speaks just enough of the protocol for each case, so no database is needed. The
// timers are fake, so five seconds pass at once, and only after the server has heard from pg.

import { createServer, type AddressInfo, type Socket } from "node:net";

import type { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

// The backend's replies to a startup message: AuthenticationOk, then ReadyForQuery (idle).
const AUTHENTICATION_OK = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0]);
const READY_FOR_QUERY = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]);

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  // In order: the server's sockets first, so a client still waiting on one ends and the pool
  // can close.
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** A server that resolves `heard(n)` once it has read n messages, and answers only startup. */
async function silentPostgres({ answerStartup }: { answerStartup: boolean }) {
  const sockets: Socket[] = [];
  const waiters: { count: number; resolve: () => void }[] = [];
  let messages = 0;
  const server = createServer((socket) => {
    sockets.push(socket);
    socket.on("data", () => {
      messages += 1;
      if (messages === 1 && answerStartup)
        socket.write(Buffer.concat([AUTHENTICATION_OK, READY_FOR_QUERY]));
      for (const waiter of waiters) if (messages >= waiter.count) waiter.resolve();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `postgresql://synapse_app:unused@127.0.0.1:${port}/synapse_test`,
    heard: (count: number) =>
      new Promise<void>((resolve) => {
        if (messages >= count) resolve();
        else waiters.push({ count, resolve });
      }),
  };
}

/** The route, with lib/db's pool built afresh on `url`. */
async function healthAgainst(url: string) {
  const cache = globalThis as { pool?: Pool };
  delete cache.pool;
  vi.stubEnv("DATABASE_URL", url);
  vi.resetModules();
  const { GET } = await import("@/app/api/health/route");
  const { db } = await import("@/lib/db");
  cleanups.push(async () => {
    delete cache.pool;
    await db.$client.end();
  });
  return GET;
}

/** Calls GET, waits until the server has read `messages`, then lets 4.999 and 5 seconds pass. */
async function answerAfterFiveSeconds(GET: () => Promise<Response>, heard: Promise<void>) {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  let settled = false;
  const pending = GET().finally(() => (settled = true));
  await heard;

  await vi.advanceTimersByTimeAsync(4_999);
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  vi.useRealTimers();

  const response = await pending;
  return { response, logged: log.mock.calls.map((args) => args.join(" ")) };
}

describe("GET /api/health against a Postgres that stops answering", () => {
  it("answers 503 when the connection gets no reply", { timeout: 2_000 }, async () => {
    const postgres = await silentPostgres({ answerStartup: false });
    const GET = await healthAgainst(postgres.url);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const { response, logged } = await answerAfterFiveSeconds(GET, postgres.heard(1));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "error", db: "disconnected" });
    expect(logged).toEqual([expect.stringMatching(/timeout/i)]);
  });

  it("answers 503 when a connected server stops answering", { timeout: 2_000 }, async () => {
    // It answers the startup message, then never the query.
    const postgres = await silentPostgres({ answerStartup: true });
    const GET = await healthAgainst(postgres.url);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const { response, logged } = await answerAfterFiveSeconds(GET, postgres.heard(2));

    expect(response.status).toBe(503);
    expect(logged).toEqual([expect.stringMatching(/timeout/i)]);
  });
});
