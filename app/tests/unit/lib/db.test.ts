// The Drizzle client's pool. Nothing here connects: the pool opens a connection on its first
// query, and these cases send none.

import { describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";

describe("lib/db", () => {
  it("logs an idle client's error instead of raising it", () => {
    // pg emits an idle client's error (Postgres restarting, say) on the pool, and an 'error'
    // event with no listener throws: an uncaught exception outside Next's own handler.
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() =>
        db.$client.emit("error", new Error("terminating connection due to administrator command")),
      ).not.toThrow();
      expect(log).toHaveBeenCalledWith(
        "Postgres pool: terminating connection due to administrator command",
      );
    } finally {
      log.mockRestore();
    }
  });
});
