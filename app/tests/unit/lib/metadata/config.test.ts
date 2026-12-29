// The metadata providers' configuration, read from the environment on each call. Compose passes
// an unset variable as "", so a blank value means unset.

import { afterEach, describe, expect, it, vi } from "vitest";

import { igdbConfig, metadataContact, tmdbConfig } from "@/lib/metadata/config";

const VARIABLES = ["TMDB_READ_TOKEN", "METADATA_CONTACT", "TMDB_API_URL", "TMDB_IMAGE_URL"];
const IGDB_VARIABLES = [
  "TWITCH_CLIENT_ID",
  "TWITCH_CLIENT_SECRET",
  "IGDB_API_URL",
  "IGDB_IMAGE_URL",
  "TWITCH_TOKEN_URL",
];

function unsetAll() {
  for (const name of VARIABLES) vi.stubEnv(name, undefined);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("tmdbConfig and metadataContact", () => {
  it("default TMDB's URLs, and have no token or contact, when nothing is set", () => {
    unsetAll();
    expect(tmdbConfig()).toEqual({
      readToken: null,
      apiUrl: "https://api.themoviedb.org",
      imageUrl: "https://image.tmdb.org/t/p",
    });
    expect(metadataContact()).toBeNull();
  });

  it.each(["", "   ", "\t\n"])("treat %j as unset", (blank) => {
    for (const name of VARIABLES) vi.stubEnv(name, blank);
    expect(tmdbConfig()).toEqual({
      readToken: null,
      apiUrl: "https://api.themoviedb.org",
      imageUrl: "https://image.tmdb.org/t/p",
    });
    expect(metadataContact()).toBeNull();
  });

  it("use the values given, trimmed, without the URLs' trailing slashes", () => {
    vi.stubEnv("TMDB_READ_TOKEN", "  eyJ.token  ");
    vi.stubEnv("METADATA_CONTACT", " me@example.com ");
    vi.stubEnv("TMDB_API_URL", "http://127.0.0.1:4010/");
    vi.stubEnv("TMDB_IMAGE_URL", "http://127.0.0.1:4010/images//");
    expect(tmdbConfig()).toEqual({
      readToken: "eyJ.token",
      apiUrl: "http://127.0.0.1:4010",
      imageUrl: "http://127.0.0.1:4010/images",
    });
    expect(metadataContact()).toBe("me@example.com");
  });

  it("read the environment on each call, not once at import", () => {
    unsetAll();
    expect(tmdbConfig().readToken).toBeNull();
    vi.stubEnv("TMDB_READ_TOKEN", "later");
    expect(tmdbConfig().readToken).toBe("later");
  });
});

describe("igdbConfig", () => {
  it.each([undefined, "", " \t\n"])("defaults the URLs, with no credentials, for %j", (blank) => {
    for (const name of IGDB_VARIABLES) vi.stubEnv(name, blank);
    expect(igdbConfig()).toEqual({
      clientId: null,
      clientSecret: null,
      apiUrl: "https://api.igdb.com",
      imageUrl: "https://images.igdb.com/igdb/image/upload",
      tokenUrl: "https://id.twitch.tv/oauth2/token",
    });
  });

  it("uses the values given, trimmed, without the URLs' trailing slashes", () => {
    vi.stubEnv("TWITCH_CLIENT_ID", " id ");
    vi.stubEnv("TWITCH_CLIENT_SECRET", " hush\n");
    vi.stubEnv("IGDB_API_URL", "http://127.0.0.1:4010/");
    vi.stubEnv("IGDB_IMAGE_URL", "http://127.0.0.1:4010/images//");
    vi.stubEnv("TWITCH_TOKEN_URL", "http://127.0.0.1:4010/token/");
    expect(igdbConfig()).toEqual({
      clientId: "id",
      clientSecret: "hush",
      apiUrl: "http://127.0.0.1:4010",
      imageUrl: "http://127.0.0.1:4010/images",
      tokenUrl: "http://127.0.0.1:4010/token",
    });
  });
});
