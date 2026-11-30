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

  it("answers 503 with db disconnected when the query fails", async () => {
    const execute = vi
      .spyOn(db, "execute")
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED 127.0.0.1:5434"));
    try {
      const response = await GET();

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: "error", db: "disconnected" });
    } finally {
      execute.mockRestore();
    }
  });
});
