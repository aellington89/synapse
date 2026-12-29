// How a provider request is sent (#7, Requests): after its throttle slot, with the User-Agent and
// a deadline, and with each failure mapped to the error the route and the action answer by (AC6).
// `fetch` is stubbed and the timers are fake, so no request leaves the test, but for the redirect
// and malformed-response cases, which send real ones to servers on loopback.

import { createServer, type RequestListener, type Server } from "node:http";
import {
  createServer as createTcpServer,
  type AddressInfo,
  type Server as TcpServer,
} from "node:net";
import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAX_RESPONSE_BYTES,
  ProviderError,
  ProviderNotFound,
  ProviderUnavailable,
  providerFetch,
} from "@/lib/metadata/http";

const STATE_KEY = "__synapseMetadataThrottles";
const SEARCH_URL = "https://api.themoviedb.org/3/search/movie?query=secret+search";

const fetchMock = vi.fn<typeof fetch>();

/** A fetch that answers only when its signal aborts, rejecting with the signal's reason. */
function hangingFetch(): typeof fetch {
  return (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
    });
}

/** Sends a request and settles it, giving back its error, or its body when it succeeds. */
function send(options: { signal?: AbortSignal; timeoutMs?: number; token?: string } = {}) {
  return providerFetch(SEARCH_URL, {
    provider: "TMDB",
    timeoutMs: options.timeoutMs ?? 5000,
    signal: options.signal,
    headers: { Authorization: `Bearer ${options.token ?? "token"}` },
  }).catch((error: unknown) => error);
}

/** Sends a POST with a body, as IGDB's queries and Twitch's form are, and settles it. */
function sendBody(body = "client_secret=hush", url = "https://id.twitch.tv/oauth2/token") {
  return providerFetch(url, {
    provider: "IGDB",
    timeoutMs: 5000,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  }).catch((error: unknown) => error);
}

beforeEach(() => {
  vi.useFakeTimers();
  delete (globalThis as Record<string, unknown>)[STATE_KEY];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("providerFetch", () => {
  it.each([
    { status: 429, error: ProviderUnavailable },
    { status: 500, error: ProviderUnavailable },
    { status: 503, error: ProviderUnavailable },
    { status: 404, error: ProviderNotFound },
    { status: 401, error: ProviderError },
  ])("answers a $status with $error.name", async ({ status, error }) => {
    fetchMock.mockResolvedValue(new Response("<html>busy</html>", { status }));
    const outcome = await send();
    expect(outcome).toBeInstanceOf(error);
    expect(outcome).toMatchObject({ name: error.name, provider: "TMDB", status });
    if (error === ProviderError) expect(outcome).not.toBeInstanceOf(ProviderUnavailable);
  });

  it("returns the parsed body, sent with the User-Agent, Accept, and the caller's headers", async () => {
    vi.stubEnv("METADATA_CONTACT", "owner@example.com");
    fetchMock.mockResolvedValue(Response.json({ results: [] }));

    expect(await send()).toEqual({ results: [] });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(SEARCH_URL);
    const headers = new Headers(init?.headers);
    expect(headers.get("User-Agent")).toBe("Synapse (+owner@example.com)");
    expect(headers.get("Accept")).toBe("application/json");
    expect(headers.get("Authorization")).toBe("Bearer token");
    expect(init).not.toHaveProperty("method");
    expect(init).not.toHaveProperty("body");
  });

  it.each(["client_secret=hush", ""])("sends the body %j as a POST", async (body) => {
    vi.stubEnv("METADATA_CONTACT", "");
    fetchMock.mockResolvedValue(Response.json({ access_token: "token" }));

    expect(await sendBody(body)).toEqual({ access_token: "token" });
    const [, init] = fetchMock.mock.calls[0];
    expect(init).toMatchObject({ method: "POST", body });
    const headers = new Headers(init?.headers);
    expect(headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
    expect(headers.get("User-Agent")).toBe("Synapse");
  });

  // A POST's path names an endpoint, not a record, so its 404 means a wrong URL in .env.
  it.each([
    { status: 404, name: "ProviderError" },
    { status: 400, name: "ProviderError" },
    { status: 429, name: "ProviderUnavailable" },
    { status: 503, name: "ProviderUnavailable" },
  ])("answers a $status to a request with a body with $name", async ({ status, name }) => {
    fetchMock.mockResolvedValue(new Response("", { status }));
    expect(await sendBody()).toMatchObject({ name, provider: "IGDB", status });
  });

  it.each([undefined, "  "])(
    "sends the User-Agent Synapse when the contact is %j",
    async (value) => {
      vi.stubEnv("METADATA_CONTACT", value);
      fetchMock.mockResolvedValue(Response.json({}));
      await send();
      expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("User-Agent")).toBe("Synapse");
    },
  );

  it("answers a request that outlasts its deadline with ProviderUnavailable, and aborts it", async () => {
    fetchMock.mockImplementation(hangingFetch());
    const outcome = send({ timeoutMs: 5000 });
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    const error = await outcome;
    expect(error).toBeInstanceOf(ProviderUnavailable);
    expect(error).toMatchObject({ status: null });
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("answers a body that stalls past its deadline with ProviderUnavailable", async () => {
    fetchMock.mockImplementation(
      async (_input, init) =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"results":'));
              init?.signal?.addEventListener("abort", () => controller.error(init.signal!.reason));
            },
          }),
        ),
    );
    const outcome = send({ timeoutMs: 5000 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await outcome).toMatchObject({ name: "ProviderUnavailable", status: null });
  });

  it("answers a request whose deadline passes in the queue with ProviderUnavailable, unsent", async () => {
    fetchMock.mockImplementation(hangingFetch());
    const first = send({ timeoutMs: 1000 });
    const queued = send({ timeoutMs: 20 });
    await vi.advanceTimersByTimeAsync(20);
    expect(await queued).toMatchObject({ name: "ProviderUnavailable", status: null });
    await vi.advanceTimersByTimeAsync(1000);
    await first;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("answers a network failure with ProviderUnavailable", async () => {
    fetchMock.mockRejectedValue(
      new TypeError("fetch failed", { cause: new Error("ECONNREFUSED") }),
    );
    const error = await send();
    expect(error).toBeInstanceOf(ProviderUnavailable);
    expect(error).toMatchObject({ status: null });
  });

  // A host with several addresses, like api.themoviedb.org, fails with an AggregateError whose own
  // message is empty.
  it("names each address's failure when a host with several can't be reached", async () => {
    const refused = ["192.0.2.1:443", "192.0.2.2:443"].map(
      (address) => new Error(`connect ECONNREFUSED ${address}`),
    );
    fetchMock.mockRejectedValue(
      new TypeError("fetch failed", { cause: new AggregateError(refused) }),
    );
    const error = await send();
    expect(error).toBeInstanceOf(ProviderUnavailable);
    expect((error as Error).message).toBe(
      "TMDB is unreachable for /3/search/movie: connect ECONNREFUSED 192.0.2.1:443; connect ECONNREFUSED 192.0.2.2:443",
    );
  });

  // fetch refuses a URL that holds credentials with a TypeError that quotes it, query and all.
  it("answers a URL fetch refuses with ProviderError, quoting neither its query nor password", async () => {
    fetchMock.mockRejectedValue(
      new TypeError("URL that includes credentials: http://me:secret@proxy/3?query=private"),
    );
    const error = await send();
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).not.toBeInstanceOf(ProviderUnavailable);
    expect((error as Error).message).not.toMatch(/secret|private/);
  });

  it("passes the caller's abort through, in flight and in the queue, sending nothing queued", async () => {
    fetchMock.mockImplementation(hangingFetch());
    const inFlight = new AbortController();
    const queued = new AbortController();
    const first = send({ signal: inFlight.signal });
    const second = send({ signal: queued.signal });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    inFlight.abort();
    queued.abort();
    expect(await first).toMatchObject({ name: "AbortError" });
    expect(await second).toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("answers the caller's abort as itself when fetch fails another way, not as unavailable", async () => {
    const caller = new AbortController();
    fetchMock.mockImplementation(async () => {
      caller.abort();
      throw new TypeError("fetch failed", { cause: new Error("socket closed") });
    });
    expect(await send({ signal: caller.signal })).toMatchObject({ name: "AbortError" });
  });

  it("waits for each request's throttle slot: the second is sent 50 ms after the first", async () => {
    fetchMock.mockImplementation(async () => Response.json({}));
    void send();
    void send();
    await vi.advanceTimersByTimeAsync(49);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refuses a contact that can't be a header as a TypeError, sending nothing, not as unavailable", async () => {
    vi.stubEnv("METADATA_CONTACT", "管理者 <me@example.com>");
    fetchMock.mockResolvedValue(Response.json({}));
    const error = await send();
    expect(error).toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(ProviderError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Headers refuses a line break inside a value with a TypeError that quotes the value, and the
  // search route logs that error.
  it("refuses a token that can't be a header without quoting it, sending nothing", async () => {
    const error = await send({ token: "secret-first\nsecret-second" });
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toContain("TMDB");
    expect((error as Error).message).not.toContain("secret");
    expect((error as Error).cause).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers a body whose Content-Length is over the limit with ProviderError, unread", async () => {
    const body = new ReadableStream({ pull: () => {} });
    fetchMock.mockResolvedValue(
      new Response(body, { headers: { "Content-Length": String(MAX_RESPONSE_BYTES + 1) } }),
    );
    const error = await send();
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).not.toBeInstanceOf(ProviderUnavailable);
  });

  it("stops reading a body that streams past the limit, answering ProviderError", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.length;
        controller.enqueue(chunk);
      },
    });
    fetchMock.mockResolvedValue(new Response(body));
    const error = await send();
    expect(error).toBeInstanceOf(ProviderError);
    expect(sent).toBeLessThanOrEqual(MAX_RESPONSE_BYTES + 2 * chunk.length);
  });

  it("answers a body that isn't JSON with ProviderError, naming the path but not the query", async () => {
    fetchMock.mockResolvedValue(new Response("<html>ok</html>", { status: 200 }));
    const error = await send();
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).not.toBeInstanceOf(ProviderUnavailable);
    expect((error as Error).message).toContain("/3/search/movie");
    expect((error as Error).message).not.toContain("secret");
  });

  // JSON.parse's message quotes the text around the fault, which in Twitch's answer can be the
  // token. `inspect` prints an error's whole cause chain.
  it("keeps a body that isn't JSON out of its error, and out of the error's cause", async () => {
    fetchMock.mockResolvedValue(new Response('{"access_token":"hush"oops}'));
    const error = await sendBody();
    expect(error).toMatchObject({ name: "ProviderError", status: 200 });
    expect((error as Error).cause).toBeUndefined();
    expect(inspect(error)).not.toMatch(/hush|oops/);
  });
});

// Real requests, since a stub could show only that `redirect` was passed, not what fetch sends.
describe("providerFetch, answered with a redirect to another host", () => {
  const servers: Server[] = [];
  const received: string[] = [];
  let url = "";

  async function listen(listener: RequestListener): Promise<string> {
    const server = createServer(listener);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/token`;
  }

  beforeEach(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    received.length = 0;
    const elsewhere = await listen(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      received.push(`${request.method} ${body}`);
      response.end("{}");
    });
    url = await listen((_request, response) => {
      response.writeHead(307, { Location: elsewhere }).end();
    });
  });

  afterEach(async () => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("refuses it for a request with a body, sending the secret nowhere else", async () => {
    const error = await sendBody("client_secret=hush", url);
    expect(received).toEqual([]);
    expect(error).toMatchObject({ name: "ProviderUnavailable", status: null });
    expect(inspect(error)).not.toContain("hush");
  });

  it("follows it for a GET", async () => {
    expect(await providerFetch(url, { provider: "TMDB", timeoutMs: 5000 })).toEqual({});
    expect(received).toEqual(["GET "]);
  });
});

// Real responses, since the error that holds their bytes is the HTTP parser's own. A raw server
// sends them, because node:http refuses to write a malformed one.
describe("providerFetch, answered with malformed HTTP", () => {
  const token = '{"access_token":"hush"}';
  let server: TcpServer | undefined;

  beforeEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  afterEach(async () => {
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
    server = undefined;
  });

  // `inspect` prints an error's whole cause chain, where the parser's error has the raw bytes from
  // the fault on: in Twitch's answer, the token.
  it.each([
    { fault: "header", response: `HTTP/1.1 200 OK\r\nBad Header\r\n\r\n${token}` },
    {
      fault: "chunk size",
      response: `HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n${token}`,
    },
  ])("keeps what follows a malformed $fault out of its error", async ({ response }) => {
    const raw = createTcpServer((socket) => {
      socket.on("error", () => {});
      socket.once("data", () => socket.end(response));
    });
    server = raw;
    await new Promise<void>((resolve) => raw.listen(0, "127.0.0.1", resolve));
    const { port } = raw.address() as AddressInfo;

    const error = await sendBody("client_secret=secret", `http://127.0.0.1:${port}/token`);
    expect(error).toMatchObject({ name: "ProviderUnavailable", status: null });
    // The parser's own reason, so a reset connection, whose error holds no bytes, can't pass.
    expect((error as Error).message).toMatch(
      /^IGDB is unreachable for \/token: Response does not match the HTTP\/1\.1 protocol/,
    );
    expect(inspect(error)).not.toMatch(/hush|secret/);
  });
});
