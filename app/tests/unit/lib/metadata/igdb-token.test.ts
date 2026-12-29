// The Twitch token IGDB signs in with (#110's AC4 and AC5): fetched once, reused until five
// minutes before it expires, and never kept from an answer that can't be used. `fetch` is stubbed
// and the timers are fake, so no request leaves the test, and a token's life passes at once.

import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dropIgdbToken, igdbToken } from "@/lib/metadata/igdb-token";
import { waitForSlot } from "@/lib/metadata/throttle";

const STATE_KEYS = ["__synapseMetadataThrottles", "__synapseIgdbToken"];
const TOKEN_URL = "https://twitch.test/oauth2/token";
const HOUR_S = 60 * 60;

const fetchMock = vi.fn<typeof fetch>();

/** Twitch's answer, as its docs give it. */
function answer(token: unknown, expiresIn: unknown = HOUR_S): Response {
  return Response.json({ access_token: token, expires_in: expiresIn, token_type: "bearer" });
}

/** Asks for the token, waiting out the throttle, and settles it: the token, or its error. */
async function ask(): Promise<unknown> {
  const outcome = igdbToken().catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(250);
  return outcome;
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
    expect(await igdbToken()).toBe("token-1");

    await vi.advanceTimersByTimeAsync((HOUR_S - 300) * 1000 - 1);
    expect(await igdbToken()).toBe("token-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(await igdbToken()).toBe("token-2");
    expect(await igdbToken()).toBe("token-2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("takes one of IGDB's slots: with one just taken, it's sent 250 ms later", async () => {
    fetchMock.mockResolvedValue(answer("token-1"));
    await waitForSlot("IGDB");
    const token = igdbToken();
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
    const outcome = igdbToken().catch((error: unknown) => error);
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
    expect(await first.igdbToken()).toBe("token-1");
    expect(await second.igdbToken()).toBe("token-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
