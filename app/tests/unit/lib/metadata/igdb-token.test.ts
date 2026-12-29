// The Twitch token IGDB signs in with (#110's AC4 and AC5): fetched once for every caller waiting,
// reused until five minutes before it expires, and never kept from an answer that can't be used.
// `fetch` is stubbed and the timers are fake, so no request leaves the test, and a token's life
// passes at once.

import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dropIgdbToken, igdbToken } from "@/lib/metadata/igdb-token";
import { waitForSlot } from "@/lib/metadata/throttle";

const STATE_KEYS = ["__synapseMetadataThrottles", "__synapseIgdbToken"];
const TOKEN_URL = "https://twitch.test/oauth2/token";
const HOUR_S = 60 * 60;

/** Longer than the request's own 5 seconds, so a case that waits it out sees that deadline. */
const WAIT = { timeoutMs: 10_000 };

const fetchMock = vi.fn<typeof fetch>();

/** Twitch's answer, as its docs give it. */
function answer(token: unknown, expiresIn: unknown = HOUR_S): Response {
  return Response.json({ access_token: token, expires_in: expiresIn, token_type: "bearer" });
}

/** Asks for the token, waiting out the throttle, and settles it: the token, or its error. */
async function ask(): Promise<unknown> {
  const outcome = igdbToken(WAIT).catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(250);
  return outcome;
}

/** Holds Twitch's next answer until the case gives it, or fails it. */
function holdAnswer(): PromiseWithResolvers<Response> {
  const held = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(held.promise);
  return held;
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const key of STATE_KEYS) delete (globalThis as Record<string, unknown>)[key];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("TWITCH_CLIENT_ID", "test-id");
  vi.stubEnv("TWITCH_CLIENT_SECRET", "hush&secret");
  vi.stubEnv("TWITCH_TOKEN_URL", TOKEN_URL);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("igdbToken", () => {
  it("asks Twitch with a form in the body, so the secret is in no URL", async () => {
    fetchMock.mockResolvedValue(answer("token-1"));
    expect(await ask()).toBe("token-1");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(TOKEN_URL);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Content-Type")).toBe(
      "application/x-www-form-urlencoded",
    );
    expect(Object.fromEntries(new URLSearchParams(init?.body as string))).toEqual({
      client_id: "test-id",
      client_secret: "hush&secret",
      grant_type: "client_credentials",
    });
  });

  it("reuses the token until five minutes before it expires, then renews it", async () => {
    fetchMock.mockResolvedValueOnce(answer("token-1")).mockResolvedValueOnce(answer("token-2"));
    expect(await igdbToken(WAIT)).toBe("token-1");

    await vi.advanceTimersByTimeAsync((HOUR_S - 300) * 1000 - 1);
    expect(await igdbToken(WAIT)).toBe("token-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(await igdbToken(WAIT)).toBe("token-2");
    expect(await igdbToken(WAIT)).toBe("token-2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("takes one of IGDB's slots: with one just taken, it's sent 250 ms later", async () => {
    fetchMock.mockResolvedValue(answer("token-1"));
    await waitForSlot("IGDB");
    const token = igdbToken(WAIT);
    await vi.advanceTimersByTimeAsync(249);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await token).toBe("token-1");
  });

  it("gives up on a Twitch that doesn't answer in 5 seconds, as ProviderUnavailable", async () => {
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        }),
    );
    const settled = vi.fn();
    const outcome = igdbToken(WAIT).catch((error: unknown) => error);
    void outcome.then(settled);
    await vi.advanceTimersByTimeAsync(4999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalled();
    const error = await outcome;
    expect(error).toMatchObject({ name: "ProviderUnavailable", provider: "IGDB", status: null });
    expect(inspect(error)).not.toContain("hush");
  });

  // The provider is IGDB, so the path is what tells the log that Twitch is the one that failed.
  it("names Twitch's path when it can't be reached, as ProviderUnavailable", async () => {
    fetchMock.mockRejectedValue(
      new TypeError("fetch failed", { cause: new Error("other side closed") }),
    );
    const error = await ask();
    expect(error).toMatchObject({
      name: "ProviderUnavailable",
      status: null,
      message: "IGDB is unreachable for /oauth2/token: other side closed",
    });
    expect(inspect(error)).not.toContain("hush");
  });

  it("answers a refused app with ProviderError, and asks again the next time", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ status: 400, message: "invalid client" }, { status: 400 }),
    );
    const error = await ask();
    expect(error).toMatchObject({
      name: "ProviderError",
      status: 400,
      message: "IGDB answered 400 for /oauth2/token",
    });
    expect(inspect(error)).not.toContain("hush");

    fetchMock.mockResolvedValueOnce(answer("token-1"));
    expect(await ask()).toBe("token-1");
  });

  it.each([
    { missing: "both values", id: "", secret: "" },
    { missing: "the id", id: "", secret: "hush" },
    { missing: "the secret", id: "test-id", secret: " " },
  ])("sends nothing without $missing, naming the variables", async ({ id, secret }) => {
    vi.stubEnv("TWITCH_CLIENT_ID", id);
    vi.stubEnv("TWITCH_CLIENT_SECRET", secret);
    const error = await ask();
    expect(error).toMatchObject({ name: "ProviderError", provider: "IGDB", status: null });
    expect((error as Error).message).toMatch(/TWITCH_CLIENT_ID.*TWITCH_CLIENT_SECRET/);
    expect(inspect(error)).not.toContain("hush");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // A token with a line break can't be sent as a header, so no 401 would ever drop it.
  it.each([
    { fault: "no access_token", body: { expires_in: HOUR_S }, field: "access_token" },
    {
      fault: "a blank access_token",
      body: { access_token: " ", expires_in: HOUR_S },
      field: "access_token",
    },
    {
      fault: "a line break in access_token",
      body: { access_token: "leaked\ntoken", expires_in: HOUR_S },
      field: "access_token",
    },
    {
      fault: "an access_token past ASCII",
      body: { access_token: "leakedé", expires_in: HOUR_S },
      field: "access_token",
    },
    { fault: "no expires_in", body: { access_token: "leaked" }, field: "expires_in" },
    {
      fault: "an expires_in of 0",
      body: { access_token: "leaked", expires_in: 0 },
      field: "expires_in",
    },
    {
      fault: "a fractional expires_in",
      body: { access_token: "leaked", expires_in: 3600.5 },
      field: "expires_in",
    },
    { fault: "null", body: null, field: "access_token" },
  ])("refuses an answer with $fault, and doesn't keep it", async ({ body, field }) => {
    fetchMock.mockResolvedValueOnce(Response.json(body));
    const error = await ask();
    expect(error).toMatchObject({ name: "ProviderError", provider: "IGDB", status: 200 });
    expect((error as Error).message).toContain(field);
    expect(inspect(error)).not.toMatch(/leaked|hush/);

    fetchMock.mockResolvedValueOnce(answer("token-1"));
    expect(await ask()).toBe("token-1");
  });

  it("shares one token across two imports of the module, as next dev's reloads make", async () => {
    vi.resetModules();
    const first = await import("@/lib/metadata/igdb-token");
    vi.resetModules();
    const second = await import("@/lib/metadata/igdb-token");
    expect(second).not.toBe(first);

    fetchMock.mockResolvedValueOnce(answer("token-1"));
    expect(await first.igdbToken(WAIT)).toBe("token-1");
    expect(await second.igdbToken(WAIT)).toBe("token-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("igdbToken, shared by its callers", () => {
  it("sends one request for every caller waiting", async () => {
    const twitch = holdAnswer();
    const callers = [igdbToken(WAIT), igdbToken(WAIT)];
    await vi.advanceTimersByTimeAsync(1000);
    callers.push(igdbToken(WAIT));
    twitch.resolve(answer("token-1"));
    expect(await Promise.all(callers)).toEqual(["token-1", "token-1", "token-1"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Each caller's own timer went with it.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets one caller cancel, and gets the token for the rest", async () => {
    const twitch = holdAnswer();
    const typing = new AbortController();
    const canceled = igdbToken({ ...WAIT, signal: typing.signal }).catch((error: unknown) => error);
    const other = igdbToken(WAIT);
    await vi.advanceTimersByTimeAsync(0);

    typing.abort();
    expect(await canceled).toBe(typing.signal.reason);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);

    // The next search joins the request that's still running.
    const next = igdbToken(WAIT);
    await vi.advanceTimersByTimeAsync(250);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    twitch.resolve(answer("token-1"));
    expect(await Promise.all([other, next])).toEqual(["token-1", "token-1"]);
    expect(await ask()).toBe("token-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives every caller waiting the failure, and asks again for the next one", async () => {
    const twitch = holdAnswer();
    const callers = [igdbToken(WAIT), igdbToken(WAIT)];
    const outcomes = Promise.allSettled(callers);
    twitch.resolve(new Response(null, { status: 503 }));
    const failure = { name: "ProviderUnavailable", status: 503 };
    expect(await outcomes).toMatchObject([
      { status: "rejected", reason: failure },
      { status: "rejected", reason: failure },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(answer("token-1"));
    expect(await ask()).toBe("token-1");
  });

  it("handles a failure after every caller has left, and asks again for the next one", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const twitch = holdAnswer();
      const typing = new AbortController();
      const outcome = igdbToken({ ...WAIT, signal: typing.signal }).catch(() => "canceled");
      await vi.advanceTimersByTimeAsync(0);
      typing.abort();
      expect(await outcome).toBe("canceled");

      twitch.resolve(new Response(null, { status: 503 }));
      // Node reports an unhandled rejection once the microtasks are done, so a real turn must pass.
      vi.useRealTimers();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }

    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(answer("token-1"));
    expect(await ask()).toBe("token-1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops waiting when the caller's timeoutMs runs out, and still keeps the token", async () => {
    const twitch = holdAnswer();
    const settled = vi.fn();
    const outcome = igdbToken({ timeoutMs: 1000 }).catch((error: unknown) => error);
    void outcome.then(settled);
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalled();
    const error = await outcome;
    expect(error).toMatchObject({ name: "ProviderUnavailable", provider: "IGDB", status: null });
    expect((error as Error).message).toContain("Twitch");
    expect(inspect(error)).not.toContain("hush");

    twitch.resolve(answer("token-1"));
    expect(await ask()).toBe("token-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for a caller that has already canceled", async () => {
    const signal = AbortSignal.abort();
    await expect(igdbToken({ ...WAIT, signal })).rejects.toBe(signal.reason);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("dropIgdbToken", () => {
  it("drops the kept token, but leaves the one that replaced it", async () => {
    fetchMock.mockResolvedValueOnce(answer("token-1")).mockResolvedValueOnce(answer("token-2"));
    expect(await ask()).toBe("token-1");

    dropIgdbToken("token-1");
    expect(await ask()).toBe("token-2");
    // A second request refused with the old token, after the first has renewed it.
    dropIgdbToken("token-1");
    expect(await ask()).toBe("token-2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does nothing when no token is kept", () => {
    expect(() => dropIgdbToken("token-1")).not.toThrow();
  });
});
