// The metadata providers' configuration, read from the environment on each call. Compose passes
// an unset variable as "", so a blank value means unset.

import { afterEach, describe, expect, it, vi } from "vitest";

import { metadataContact, tmdbConfig } from "@/lib/metadata/config";

const VARIABLES = ["TMDB_READ_TOKEN", "METADATA_CONTACT", "TMDB_API_URL", "TMDB_IMAGE_URL"];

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
