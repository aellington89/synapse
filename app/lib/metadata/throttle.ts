import type { ProviderName } from "@/lib/metadata/types";

// One FIFO queue per provider, so the app never sends a provider more than its rate (#7, AC10).
// Every provider request waits for its slot here before it's sent. A slot is spaced from the last
// one granted, so an idle queue builds up no burst. The queues are cached on globalThis, as the
// pool is (lib/db/index.ts), because `next dev`'s reloads would otherwise start a second one
// beside the first. 2.1 (#26) moves the throttle into Postgres, for the worker.

/**
 * The least time between two requests to a provider: TMDB's 50 ms is 20 a second, and IGDB's
 * 250 ms is the 4 a second it allows (https://api-docs.igdb.com/#rate-limits).
 */
export const THROTTLE_INTERVAL_MS: Record<ProviderName, number> = { TMDB: 50, IGDB: 250 };

type Waiter = { grant: () => void };

type Queue = {
  waiters: Waiter[];
  /**
   * When the next slot opens, in `performance.now()` milliseconds: a monotonic clock, since a
   * wall clock stepped back would hold the queue for as long as it moved.
   */
  nextAt: number;
  timer: ReturnType<typeof setTimeout> | null;
};

const STATE_KEY = "__synapseMetadataThrottles";

// Read on each call rather than once at import, so every copy of this module finds one map.
function queueFor(provider: ProviderName): Queue {
  const global = globalThis as unknown as Record<typeof STATE_KEY, Map<ProviderName, Queue>>;
  const queues = (global[STATE_KEY] ??= new Map());
  let queue = queues.get(provider);
  if (!queue) {
    queue = { waiters: [], nextAt: 0, timer: null };
    queues.set(provider, queue);
  }
  return queue;
}

/** Grants each waiter whose slot has opened, then waits for the next slot, if anyone's left. */
function drain(provider: ProviderName, queue: Queue): void {
  queue.timer = null;
  const now = performance.now();
  if (queue.waiters.length > 0 && now >= queue.nextAt) {
    queue.nextAt = now + THROTTLE_INTERVAL_MS[provider];
    queue.waiters.shift()!.grant();
  }
  if (queue.waiters.length > 0) {
    queue.timer = setTimeout(() => drain(provider, queue), queue.nextAt - now);
  }
}

/** Why a request was canceled: the signal's reason, as `fetch` rejects with it. */
function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The request was aborted.", "AbortError");
}

/**
 * Resolves when `provider` may be sent a request. A request whose signal aborts while it waits
 * leaves the queue without taking a slot, and rejects with the signal's reason: an `AbortError`
 * for a cancel, or a `TimeoutError` for a timeout signal.
 */
export function waitForSlot(provider: ProviderName, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortReason(signal));
  const queue = queueFor(provider);
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      const index = queue.waiters.indexOf(waiter);
      if (index !== -1) queue.waiters.splice(index, 1);
      reject(abortReason(signal!));
    };
    const waiter: Waiter = {
      grant: () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      },
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    queue.waiters.push(waiter);
    if (queue.timer === null) drain(provider, queue);
  });
}
