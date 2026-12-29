// The per-provider throttle (#7's AC10, #110's AC5): TMDB gets at most 20 requests a second and
// IGDB 4, in the order they were asked, and a request canceled while it waits leaves without
// taking a slot. The timers are fake, so a second passes at once.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { THROTTLE_INTERVAL_MS, waitForSlot } from "@/lib/metadata/throttle";
import type { ProviderName } from "@/lib/metadata/types";

const STATE_KEY = "__synapseMetadataThrottles";

/** Queues `count` requests, and records when each is granted, by its index. */
function queue(
  count: number,
  signals: (AbortSignal | undefined)[] = [],
  provider: ProviderName = "TMDB",
) {
  const granted: { index: number; at: number }[] = [];
  const start = performance.now();
  const promises = Array.from({ length: count }, (_, index) =>
    waitForSlot(provider, signals[index]).then(() => {
      granted.push({ index, at: performance.now() - start });
    }),
  );
  return { granted, promises };
}

beforeEach(() => {
  vi.useFakeTimers();
  delete (globalThis as Record<string, unknown>)[STATE_KEY];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("waitForSlot", () => {
  it("spaces TMDB's requests 50 ms apart, 20 a second", () => {
    expect(THROTTLE_INTERVAL_MS.TMDB).toBe(50);
  });

  it("grants the first request at once", async () => {
    const { granted } = queue(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(granted).toEqual([{ index: 0, at: 0 }]);
  });

  it("sends at most 20 in a second: of 25 queued at once, the 21st goes at 1000 ms", async () => {
    const { granted } = queue(25);
    await vi.advanceTimersByTimeAsync(950);
    expect(granted).toHaveLength(20);
    await vi.advanceTimersByTimeAsync(49);
    expect(granted).toHaveLength(20);
    await vi.advanceTimersByTimeAsync(1);
    expect(granted).toHaveLength(21);
    expect(granted.at(-1)).toEqual({ index: 20, at: 1000 });
  });

  it("sends IGDB at most 4 in a second: of 5 queued at once, the 5th goes at 1000 ms", async () => {
    const { granted } = queue(5, [], "IGDB");
    await vi.advanceTimersByTimeAsync(999);
    expect(granted.map(({ at }) => at)).toEqual([0, 250, 500, 750]);
    await vi.advanceTimersByTimeAsync(1);
    expect(granted.at(-1)).toEqual({ index: 4, at: 1000 });
  });

  it("queues each provider on its own: IGDB's wait doesn't hold up TMDB", async () => {
    queue(2, [], "IGDB");
    const { granted } = queue(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(granted).toEqual([{ index: 0, at: 0 }]);
  });

  it("grants requests in the order they were asked", async () => {
    const { granted } = queue(5);
    await vi.advanceTimersByTimeAsync(200);
    expect(granted).toEqual([0, 1, 2, 3, 4].map((index) => ({ index, at: index * 50 })));
  });

  it("builds no burst after an idle spell: the next two go at once and 50 ms later", async () => {
    await waitForSlot("TMDB");
    await vi.advanceTimersByTimeAsync(500);
    const { granted } = queue(2);
    await vi.advanceTimersByTimeAsync(50);
    expect(granted).toEqual([
      { index: 0, at: 0 },
      { index: 1, at: 50 },
    ]);
  });

  it("rejects a request aborted while it waits at once, with an AbortError", async () => {
    await waitForSlot("TMDB");
    const controller = new AbortController();
    const waiting = waitForSlot("TMDB", controller.signal);
    const outcome = waiting.catch((error: unknown) => error);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(await outcome).toMatchObject({ name: "AbortError" });
  });

  it("gives an aborted request's slot to the one behind it", async () => {
    const controller = new AbortController();
    const { granted, promises } = queue(3, [undefined, controller.signal]);
    promises[1].catch(() => {});
    controller.abort();
    await vi.advanceTimersByTimeAsync(100);
    expect(granted).toEqual([
      { index: 0, at: 0 },
      { index: 2, at: 50 },
    ]);
  });

  it("rejects an already-aborted signal at once, without joining the queue", async () => {
    await expect(waitForSlot("TMDB", AbortSignal.abort())).rejects.toMatchObject({
      name: "AbortError",
    });
    const { granted } = queue(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(granted).toEqual([{ index: 0, at: 0 }]);
  });

  it("keeps a timeout's reason, so a caller can tell it from a cancel", async () => {
    await waitForSlot("TMDB");
    const controller = new AbortController();
    const outcome = waitForSlot("TMDB", controller.signal).catch((error: unknown) => error);
    controller.abort(new DOMException("The request timed out.", "TimeoutError"));
    expect(await outcome).toMatchObject({ name: "TimeoutError" });
  });

  it("changes nothing when a granted request's signal aborts afterward", async () => {
    const controller = new AbortController();
    const { granted, promises } = queue(2, [controller.signal]);
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await expect(promises[0]).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(50);
    expect(granted).toEqual([
      { index: 0, at: 0 },
      { index: 1, at: 50 },
    ]);
  });

  it("shares one queue across two imports of the module, as next dev's reloads make", async () => {
    vi.resetModules();
    const first = await import("@/lib/metadata/throttle");
    vi.resetModules();
    const second = await import("@/lib/metadata/throttle");
    expect(second).not.toBe(first);

    const granted: string[] = [];
    void first.waitForSlot("TMDB").then(() => granted.push("first"));
    void second.waitForSlot("TMDB").then(() => granted.push("second"));
    await vi.advanceTimersByTimeAsync(49);
    expect(granted).toEqual(["first"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(granted).toEqual(["first", "second"]);
  });
});
