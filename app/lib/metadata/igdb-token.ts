import { igdbConfig } from "@/lib/metadata/config";
import { ProviderError, ProviderUnavailable, providerFetch } from "@/lib/metadata/http";

// The token IGDB takes, which Twitch gives for the id and secret of your Twitch app (#110, The
// token). One lasts about 60 days, and an app may hold only 25 at once before the oldest stop
// working, so it's kept in memory and reused, never fetched for each request, and callers that need
// one at the same moment share one request. It lives on globalThis, as the details cache does, so
// `next dev`'s reloads find one token.

/** The deadline for Twitch's answer, the throttle wait included, whoever is waiting for it. */
const TOKEN_TIMEOUT_MS = 5_000;

/** How long before a token expires it's renewed. */
const RENEW_BEFORE_MS = 5 * 60 * 1000;

/**
 * Printable ASCII with no spaces. A token with a line break inside can't be sent as a header, so
 * no request would go out, and no 401 would ever drop it.
 */
const USABLE_TOKEN = /^[\x21-\x7E]+$/;

type KeptToken = {
  token: string;
  /**
   * In `performance.now()` milliseconds, a monotonic clock. It can stop while the host sleeps, so a
   * token can outlive its expiry here. IGDB's 401 then tells the caller to drop it.
   */
  renewAt: number;
};

type State = {
  kept: KeptToken | null;
  /** The request every caller waits on, while there is one. */
  pending: Promise<string> | null;
};

const STATE_KEY = "__synapseIgdbToken";

// Read on each call rather than once at import, so every copy of this module finds one token.
function state(): State {
  const global = globalThis as unknown as Record<typeof STATE_KEY, State>;
  return (global[STATE_KEY] ??= { kept: null, pending: null });
}

/** An answer without a usable field. It names the field, never its value: this error is logged. */
function unusable(field: string): ProviderError {
  return new ProviderError("IGDB", 200, `Twitch's token answer has no usable ${field}`);
}

/** Asks Twitch for a token. It's IGDB's request, so it takes one of IGDB's throttle slots. */
async function fetchToken(): Promise<KeptToken> {
  const { clientId, clientSecret, tokenUrl } = igdbConfig();
  if (!clientId || !clientSecret) {
    throw new ProviderError(
      "IGDB",
      null,
      "TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET aren't both set",
    );
  }
  // IGDB's docs put these in the query string. In the body, the secret is in no URL.
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "client_credentials",
  });
  const body = await providerFetch(tokenUrl, {
    provider: "IGDB",
    timeoutMs: TOKEN_TIMEOUT_MS,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

  const answer = (body ?? {}) as { access_token?: unknown; expires_in?: unknown };
  const { access_token: token, expires_in: expiresIn } = answer;
  if (typeof token !== "string" || !USABLE_TOKEN.test(token)) throw unusable("access_token");
  if (typeof expiresIn !== "number" || !Number.isInteger(expiresIn) || expiresIn < 1) {
    throw unusable("expires_in");
  }
  return { token, renewAt: performance.now() + expiresIn * 1000 - RENEW_BEFORE_MS };
}

/**
 * Fetches the token for every caller waiting, and keeps it. It's no longer pending by the time any
 * of them has its answer, so one that asks again, after a failure or a 401, starts a new request.
 */
async function renew(): Promise<string> {
  try {
    const fetched = await fetchToken();
    state().kept = fetched;
    return fetched.token;
  } finally {
    state().pending = null;
  }
}

export type IgdbTokenOptions = {
  /** The caller's cancel. Its abort rejects with its own reason, and leaves the request running. */
  signal?: AbortSignal;
  /**
   * The longest the caller waits. Past it, `igdbToken` rejects with `ProviderUnavailable`. It can
   * reject sooner: a caller that joins a request late gets that request's failure.
   */
  timeoutMs: number;
};

/** Waits for the shared request, until the caller cancels or runs out of time. It runs on. */
async function waitFor(
  pending: Promise<string>,
  { signal, timeoutMs }: IgdbTokenOptions,
): Promise<string> {
  const { promise: left, reject: leave } = Promise.withResolvers<never>();
  const onAbort = () => leave(signal!.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    const message = `Twitch gave IGDB no token within ${timeoutMs} ms`;
    leave(new ProviderUnavailable("IGDB", null, message));
  }, timeoutMs);
  try {
    // The race goes on handling `pending`, so a request that fails once every caller has left
    // isn't an unhandled rejection.
    return await Promise.race([pending, left]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * The token to send IGDB: the one kept, until five minutes before it expires, or a new one, from
 * one request shared by every caller waiting. That request has its own deadline and takes no
 * caller's signal, so typing again doesn't cancel the token the next search needs.
 * When it fails, every caller waiting rejects as `providerFetch` does, or with `ProviderError` when
 * the answer can't be used or either Twitch variable isn't set. A failure isn't kept, so the next
 * call asks again.
 */
export async function igdbToken({ signal, timeoutMs }: IgdbTokenOptions): Promise<string> {
  signal?.throwIfAborted();
  const current = state();
  if (current.kept && performance.now() < current.kept.renewAt) return current.kept.token;
  return waitFor((current.pending ??= renew()), { signal, timeoutMs });
}

/**
 * Forgets a token IGDB refused, so the next call gets a new one. One that's already been replaced
 * changes nothing, so two requests refused at once don't throw away the new token.
 */
export function dropIgdbToken(token: string): void {
  const current = state();
  if (current.kept?.token === token) current.kept = null;
}
