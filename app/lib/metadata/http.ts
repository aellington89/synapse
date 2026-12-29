import { reason } from "@/lib/db/errors";
import { metadataContact } from "@/lib/metadata/config";
import { waitForSlot } from "@/lib/metadata/throttle";
import type { ProviderName } from "@/lib/metadata/types";

// How every provider request is sent (#7, Requests): after its throttle slot, with Synapse's
// User-Agent, under one deadline, and with each failure mapped to an error the search route and
// the add action answer by. A message names the provider, the status, and the URL's path only:
// the query string holds what you searched for, and it goes in a log line.

/** A provider answered with a status Synapse doesn't expect, or with a body that isn't JSON. */
export class ProviderError extends Error {
  readonly provider: ProviderName;
  /** The provider's HTTP status, or null when it didn't answer. */
  readonly status: number | null;

  constructor(provider: ProviderName, status: number | null, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = new.target.name;
    this.provider = provider;
    this.status = status;
  }
}

/** A 429, a 5xx, a timeout, or a network failure: worth trying again later. */
export class ProviderUnavailable extends ProviderError {}

/** A GET's 404: the provider has no such record. */
export class ProviderNotFound extends ProviderError {}

/**
 * A record Synapse can't store: its title isn't text, is blank or too long once trimmed, or holds
 * a NUL (`providerTitle`), or its body isn't an object. The add action answers it with "TMDB's
 * record for this title can't be added".
 */
export class ProviderRecordUnusable extends ProviderError {}

/**
 * Why a search or an add failed, for its log line. A provider's error says so in its own message,
 * where `reason` would give its cause's, such as a timeout's "This operation was aborted". Any
 * other error is `reason`'s.
 */
export function failureReason(error: unknown): string {
  return error instanceof ProviderError ? error.message : reason(error);
}

export type ProviderFetchOptions = {
  provider: ProviderName;
  /** The caller's cancel. Its abort rejects with its own reason, unmapped. */
  signal?: AbortSignal;
  /** The deadline for the whole request: the throttle wait, the response, and its body. */
  timeoutMs: number;
  /** Added on top of the User-Agent and Accept headers, such as a provider's Authorization. */
  headers?: Record<string, string>;
  /**
   * Sends a POST with this body instead of a GET. Its Content-Type goes in `headers`, since
   * `fetch` calls a string text/plain. It may hold a secret, so a redirect is refused.
   */
  body?: string;
};

/**
 * The largest body read, in bytes. A provider's response is untrusted, so one that says it's
 * longer, or streams past this, is refused rather than buffered. TMDB's largest, the details of
 * a long-running series with every season's cast, is far below it.
 */
export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

function userAgent(): string {
  const contact = metadataContact();
  return contact ? `Synapse (+${contact})` : "Synapse";
}

/**
 * Built before the request, so a header that can't be sent, such as a METADATA_CONTACT with a
 * character past U+00FF, is its own TypeError, not one mistaken for a network failure. The
 * original can quote the value, such as a token with a line break in it, so it isn't the cause:
 * this error is logged.
 */
function requestHeaders(provider: ProviderName, added?: Record<string, string>): Headers {
  try {
    return new Headers({ "User-Agent": userAgent(), Accept: "application/json", ...added });
  } catch {
    throw new TypeError(
      `${provider}'s request has a header that can't be sent: check METADATA_CONTACT and the token`,
    );
  }
}

function statusError(
  provider: ProviderName,
  status: number,
  path: string,
  hasBody: boolean,
): ProviderError {
  const message = `${provider} answered ${status} for ${path}`;
  if (status === 429 || status >= 500) return new ProviderUnavailable(provider, status, message);
  // A POST's path names an endpoint, not a record, so its 404 is a wrong URL in the configuration.
  if (status === 404 && !hasBody) return new ProviderNotFound(provider, status, message);
  return new ProviderError(provider, status, message);
}

/** Reads a body as text, refusing it once it passes `MAX_RESPONSE_BYTES`. */
async function readCapped(
  response: Response,
  provider: ProviderName,
  path: string,
): Promise<string> {
  const tooLong = () =>
    new ProviderError(
      provider,
      response.status,
      `${provider} answered ${path} with a body over ${MAX_RESPONSE_BYTES} bytes`,
    );
  if (Number(response.headers.get("Content-Length")) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw tooLong();
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    length += value.byteLength;
    if (length > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => {});
      throw tooLong();
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * Sends a request to a provider, a GET or, with a `body`, a POST, and returns its JSON body, for
 * the caller to map field by field.
 * Rejects with `ProviderUnavailable`, `ProviderNotFound`, or `ProviderError`, or with the
 * caller's abort reason (an `AbortError` for a cancel) when `signal` aborts.
 */
export async function providerFetch(url: string, options: ProviderFetchOptions): Promise<unknown> {
  const { provider, signal, timeoutMs, body } = options;
  const path = new URL(url).pathname;
  const headers = requestHeaders(provider, options.headers);
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), timeoutMs);
  const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;

  try {
    await waitForSlot(provider, combined);
    // fetch sends a POST's body again on a 307, so following one could hand a secret to another
    // host. Refused, it's a network failure.
    const post = body === undefined ? {} : { method: "POST", body, redirect: "error" as const };
    const response = await fetch(url, { signal: combined, headers, ...post });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw statusError(provider, response.status, path, body !== undefined);
    }
    const text = await readCapped(response, provider, path);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      // JSON.parse's message quotes the body, which can hold a token, so it isn't the cause.
      throw new ProviderError(
        provider,
        response.status,
        `${provider} answered ${path} with a body that isn't JSON`,
      );
    }
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error instanceof ProviderError) throw error;
    if (deadline.signal.aborted) {
      throw new ProviderUnavailable(
        provider,
        null,
        `${provider} didn't answer ${path} within ${timeoutMs} ms`,
        error,
      );
    }
    if (error instanceof TypeError) {
      // A network failure has a cause. Without one, fetch refused the URL, such as a
      // TMDB_API_URL with a password in it, and its message quotes all of it, query included.
      if (!(error.cause instanceof Error)) {
        throw new ProviderError(provider, null, `fetch refused ${provider}'s URL for ${path}`);
      }
      // The message says why, and the error isn't the cause: when a response breaks HTTP itself,
      // it holds the raw bytes from the fault on, which can include a token.
      throw new ProviderUnavailable(
        provider,
        null,
        `${provider} is unreachable for ${path}: ${reason(error)}`,
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
