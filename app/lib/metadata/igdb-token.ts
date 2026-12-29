import { igdbConfig } from "@/lib/metadata/config";
import { ProviderError, providerFetch } from "@/lib/metadata/http";

// The token IGDB takes, which Twitch gives for the id and secret of your Twitch app (#110, The
// token). One lasts about 60 days, and an app may hold only 25 at once before the oldest stop
// working, so it's kept in memory and reused, never fetched for each request. It lives on
// globalThis, as the details cache does, so `next dev`'s reloads find one token.

/** The deadline for Twitch's answer, the throttle wait included. */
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

const STATE_KEY = "__synapseIgdbToken";

// Read on each call rather than once at import, so every copy of this module finds one token.
function state(): { kept: KeptToken | null } {
  const global = globalThis as unknown as Record<typeof STATE_KEY, { kept: KeptToken | null }>;
  return (global[STATE_KEY] ??= { kept: null });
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
 * The token to send IGDB: the one kept, until five minutes before it expires, or a new one.
 * When it has to ask Twitch, it rejects as `providerFetch` does, and with `ProviderError` when the
 * answer can't be used or either Twitch variable isn't set. A failure isn't kept, so the next call
 * asks again.
 */
export async function igdbToken(): Promise<string> {
  const { kept } = state();
  if (kept && performance.now() < kept.renewAt) return kept.token;
  const fetched = await fetchToken();
  state().kept = fetched;
  return fetched.token;
}

/**
 * Forgets a token IGDB refused, so the next call gets a new one. One that's already been replaced
 * changes nothing, so two requests refused at once don't throw away the new token.
 */
export function dropIgdbToken(token: string): void {
  const current = state();
  if (current.kept?.token === token) current.kept = null;
}
