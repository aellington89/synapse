import { tmdbProvider } from "@/lib/metadata/tmdb";
import type { ExternalIdSource, MetadataProvider } from "@/lib/metadata/types";

// The metadata providers (#7, Registry). A route or action finds its provider here and nowhere
// else, so its tests can `vi.mock` this module. #86 adds Open Library, and 1.5 (#8) IGDB and
// MusicBrainz.

const PROVIDERS: readonly MetadataProvider[] = [tmdbProvider];

/** The provider that searches and details `source`, or null when none does, such as for a person. */
export function getProvider(source: ExternalIdSource): MetadataProvider | null {
  return PROVIDERS.find((provider) => provider.sources.includes(source)) ?? null;
}
