// What a metadata provider is, and what it gives back (#7, Interfaces). Server only: a provider
// holds credentials, and nothing it returns reaches the page but the mapped fields, as text.

import type { EXTERNAL_ID_SOURCES } from "@/drizzle/schema";
import type { CreditRole } from "@/lib/graph/edge-types";
import type { TITLE_TYPES } from "@/lib/graph/node-types";
import type { ByHandMatch } from "@/lib/nodes/external-ids";

/** Where an external id comes from: the provider, and the kind of record it names there. */
export type ExternalIdSource = (typeof EXTERNAL_ID_SOURCES)[number];

/** A provider's name, as the throttle and the messages know it. #86 adds Open Library. */
export type ProviderName = "TMDB" | "IGDB";

/** A title type a provider can return: `tmdb_movie` is a `film`, and `tmdb_tv` a `tv`. */
export type ProviderTitleType = (typeof TITLE_TYPES)[number];

/** One search result, mapped field by field from the provider's response. */
export type ProviderResult = {
  source: ExternalIdSource;
  externalId: string;
  type: ProviderTitleType;
  /** Trimmed with `trim()`, never blank, at most `MAX_TITLE_LENGTH` code points. */
  title: string;
  /** The stored number, N BCE as -N, or null when missing or out of range. */
  year: number | null;
  /** The director or the creator, at most two names joined by ", ", or null. */
  subtitle: string | null;
};

/** A result as `GET /api/metadata/search` answers with it (Phase 1 §3.3). */
export type SearchResult = ProviderResult & {
  /** The node that already holds the result's external id, or null. */
  existingNodeId: string | null;
  /** The titles added by hand that it matches, three at most. Empty when it's in Synapse. */
  byHandMatches: ByHandMatch[];
};

/** A person credited on a title, kept in `nodes.metadata` until Phase 3 draws edges from it. */
export type ProviderCredit = {
  source: "tmdb_person";
  externalId: string;
  name: string;
  /** One credit per person, with every role they had. */
  roles: CreditRole[];
};

/** `nodes.metadata` for a title from a provider. */
export type TitleMetadata = {
  /** The external-id source the rest came from. */
  source: ExternalIdSource;
  /** ISO 8601. */
  fetchedAt: string;
  credits: ProviderCredit[];
  /** The provider's genre names, which 1.20 (#53) reads. */
  genres: string[];
};

/** A title's details, as the add path stores them. */
export type TitleDetails = {
  source: ExternalIdSource;
  externalId: string;
  type: ProviderTitleType;
  title: string;
  year: number | null;
  /** For #85's cover step. */
  coverUrl: string | null;
  metadata: TitleMetadata;
};

/** A metadata provider. A route or action finds one through the registry, never directly. */
export type MetadataProvider = {
  name: ProviderName;
  sources: ExternalIdSource[];
  /** Whether its credentials are set. Search answers "not set up" when they aren't. */
  configured(): boolean;
  search(source: ExternalIdSource, query: string, signal: AbortSignal): Promise<ProviderResult[]>;
  details(
    source: ExternalIdSource,
    externalId: string,
    options: { signal?: AbortSignal; fresh?: boolean },
  ): Promise<TitleDetails>;
};
