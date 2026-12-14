// The graph's node types (Phase 1 §5, as amended in #5), defined once, with the groups the edge
// types are built from (edge-types.ts).

/**
 * Every node type. `track` and `podcast` are allowed now so Phase 2 needs no new check, but no
 * edge type accepts them until Phase 2 adds them to TITLE_TYPES.
 */
export const NODE_TYPES = [
  "film",
  "tv",
  "game",
  "book",
  "album",
  "track",
  "podcast",
  "person",
  "group",
  "studio",
  "label",
  "theme",
  "trope",
  "tone",
  "universe",
  "genre",
  "subgenre",
  "moment",
] as const;

export type NodeType = (typeof NODE_TYPES)[number];

/** What you watch, play, read, or listen to. Phase 2 adds `track` and `podcast` (§5.1). */
export const TITLE_TYPES = [
  "film",
  "tv",
  "game",
  "book",
  "album",
] as const satisfies readonly NodeType[];

/** Who's credited on a title, or influenced one. */
export const ENTITY_TYPES = [
  "person",
  "group",
  "studio",
  "label",
] as const satisfies readonly NodeType[];

const TITLE_TYPE_SET: ReadonlySet<NodeType> = new Set(TITLE_TYPES);

/** Whether a type is a title, which has a Year, rather than an entity or a universe. */
export function hasYear(type: NodeType): boolean {
  return TITLE_TYPE_SET.has(type);
}

/** What a title is tagged with. */
export const TAG_TYPES = ["theme", "trope", "tone"] as const satisfies readonly NodeType[];

/**
 * The types the Add form offers, in the order it groups them: titles, then entities, then
 * universe. The other types get their own ways in: tags in 1.6, moments in 1.9, and genres in 1.20.
 */
export const BY_HAND_TYPES = [
  ...TITLE_TYPES,
  ...ENTITY_TYPES,
  "universe",
] as const satisfies readonly NodeType[];

/** What each type is called wherever one is shown. */
export const NODE_TYPE_LABELS: Record<NodeType, string> = {
  film: "Film",
  tv: "TV series",
  game: "Game",
  book: "Book",
  album: "Album",
  track: "Track",
  podcast: "Podcast",
  person: "Person",
  group: "Group",
  studio: "Studio",
  label: "Label",
  theme: "Theme",
  trope: "Trope",
  tone: "Tone",
  universe: "Universe",
  genre: "Genre",
  subgenre: "Sub-genre",
  moment: "Moment",
};

/** A title's genres. Each sub-genre has one parent genre. */
export const GENRE_TYPES = ["genre", "subgenre"] as const satisfies readonly NodeType[];

/**
 * The types whose names are unique within the type, ignoring case (`nodes_unique_name`), and that
 * merge applies to (1.6).
 */
export const UNIQUE_NAME_TYPES = [
  "theme",
  "trope",
  "tone",
  "universe",
  "genre",
  "subgenre",
] as const satisfies readonly NodeType[];
