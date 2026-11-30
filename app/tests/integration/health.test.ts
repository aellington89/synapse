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

  it("answers 503 with db disconnected when the query fails, and logs why", async () => {
    // Drizzle wraps the driver's error, as its DrizzleQueryError does, with pg's in `cause`.
    const execute = vi.spyOn(db, "execute").mockRejectedValueOnce(
      new Error("Failed query: SELECT 1\nparams: ", {
        cause: new Error("connect ECONNREFUSED 127.0.0.1:5434"),
      }),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await GET();

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: "error", db: "disconnected" });
      // The body stays bare, since the route is public; the container's log says why.
      expect(log).toHaveBeenCalledWith(
        "Health check: the database didn't answer: connect ECONNREFUSED 127.0.0.1:5434",
      );
    } finally {
      execute.mockRestore();
      log.mockRestore();
    }
  });
});
