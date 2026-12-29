// The metadata providers' configuration (#7). Each value is read when it's asked for, not at
// import, so the standalone server reads the container's environment, and a blank value counts
// as unset, because Compose passes an unset variable as "". The URLs can point a provider at
// the end-to-end suite's local stub.

const TMDB_API_URL = "https://api.themoviedb.org";
const TMDB_IMAGE_URL = "https://image.tmdb.org/t/p";
const IGDB_API_URL = "https://api.igdb.com";
const IGDB_IMAGE_URL = "https://images.igdb.com/igdb/image/upload";
const TWITCH_TOKEN_URL = "https://id.twitch.tv/oauth2/token";

function read(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/** A base URL without its trailing slashes, so a path can follow it. */
function baseUrl(name: string, fallback: string): string {
  return (read(name) ?? fallback).replace(/\/+$/, "");
}

export type TmdbConfig = {
  /** TMDB's API Read Access Token, sent as a bearer token. Null when it isn't set. */
  readToken: string | null;
  apiUrl: string;
  imageUrl: string;
};

export function tmdbConfig(): TmdbConfig {
  return {
    readToken: read("TMDB_READ_TOKEN"),
    apiUrl: baseUrl("TMDB_API_URL", TMDB_API_URL),
    imageUrl: baseUrl("TMDB_IMAGE_URL", TMDB_IMAGE_URL),
  };
}

export type IgdbConfig = {
  /** The id and secret of the Twitch app IGDB signs in with (#110). Null when not set. */
  clientId: string | null;
  clientSecret: string | null;
  apiUrl: string;
  imageUrl: string;
  /** Where Twitch exchanges the id and secret for a token. */
  tokenUrl: string;
};

export function igdbConfig(): IgdbConfig {
  return {
    clientId: read("TWITCH_CLIENT_ID"),
    clientSecret: read("TWITCH_CLIENT_SECRET"),
    apiUrl: baseUrl("IGDB_API_URL", IGDB_API_URL),
    imageUrl: baseUrl("IGDB_IMAGE_URL", IGDB_IMAGE_URL),
    tokenUrl: baseUrl("TWITCH_TOKEN_URL", TWITCH_TOKEN_URL),
  };
}

/** Who to contact about this install's requests, for every provider request's User-Agent. */
export function metadataContact(): string | null {
  return read("METADATA_CONTACT");
}
