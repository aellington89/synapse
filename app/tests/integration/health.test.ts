// The liveness check the synapse-app container's healthcheck polls: one query, as synapse_app,
// against synapse_test here (AC1).

import { describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/health/route";
import { db } from "@/lib/db";

describe("GET /api/health", () => {
  it("answers 200 with db connected", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", db: "connected" });
  });

  it("runs one query", async () => {
    const execute = vi.spyOn(db, "execute");
    try {
      await GET();
      expect(execute).toHaveBeenCalledTimes(1);
    } finally {
      execute.mockRestore();
    }
  });

  // Drizzle wraps the driver's error, as its DrizzleQueryError does, with pg's in `cause`. Answers
  // GET with the query rejected that way, and returns the response and what it logged.
  async function failWith(cause: Error) {
    const execute = vi
      .spyOn(db, "execute")
      .mockRejectedValueOnce(new Error("Failed query: SELECT 1\nparams: ", { cause }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await GET();
      return { response, logged: log.mock.calls.map((args) => args.join(" ")) };
    } finally {
      execute.mockRestore();
      log.mockRestore();
    }
  }

  it("answers 503 with db disconnected when the query fails, and logs why", async () => {
    const { response, logged } = await failWith(new Error("connect ECONNREFUSED 127.0.0.1:5434"));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "error", db: "disconnected" });
    // The body stays bare, since the route is public; the container's log says why.
    expect(logged).toEqual([
      "Health check: the database didn't answer: connect ECONNREFUSED 127.0.0.1:5434",
    ]);
  });

  it("logs each address's error when every address refuses", async () => {
    // `localhost` (app/.env.local) resolves to ::1 and 127.0.0.1. Node tries both, and when both
    // refuse it rejects with an AggregateError whose own message is empty.
    const { response, logged } = await failWith(
      new AggregateError(
        [
          new Error("connect ECONNREFUSED ::1:5434"),
          new Error("connect ECONNREFUSED 127.0.0.1:5434"),
        ],
        "",
      ),
    );

    expect(response.status).toBe(503);
    expect(logged).toEqual([
      "Health check: the database didn't answer: " +
        "connect ECONNREFUSED ::1:5434; connect ECONNREFUSED 127.0.0.1:5434",
    ]);
  });
});
