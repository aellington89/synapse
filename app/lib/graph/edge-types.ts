// The graph's edge types (Phase 1 §5.1, as amended in #5), defined once: the node types each
// joins, in which direction, who may create it, and what its metadata holds.

// Relative, not `@/`: drizzle-kit loads drizzle/schema.ts, which builds its checks from these
// files, outside Next's alias.
import { ENTITY_TYPES, GENRE_TYPES, TAG_TYPES, TITLE_TYPES, type NodeType } from "./node-types";

/** The roles a `credit` edge can carry, in `metadata.roles`. */
export const CREDIT_ROLES = [
  "director",
  "writer",
  "author",
  "creator",
  "developer",
  "publisher",
  "composer",
  "performer",
  "producer",
  "actor",
  "designer",
  "cinematographer",
  "illustrator",
  "narrator",
  "translator",
] as const;

export type CreditRole = (typeof CREDIT_ROLES)[number];

/** The writers an edge type can be reserved for. Phase 2 adds `"import"`, for `track_of`. */
export type EdgeWriter = "moment" | "genre";

type EdgeTypeDefinition = {
  /** The node types allowed at each end. */
  source: readonly NodeType[];
  target: readonly NodeType[];
  /** Undirected, so stored once, with the lower id as the source. */
  symmetric: boolean;
  /** The one writer that may create it. */
  reservedFor?: EdgeWriter;
  /** What `metadata` holds: nothing, a credit's roles, or whether a genre is primary. */
  metadata: "none" | "credit" | "genre";
};

/** A directed edge type from `source` to `target`, with no metadata, open to any writer. */
function between(source: readonly NodeType[], target: readonly NodeType[]): EdgeTypeDefinition {
  return { source, target, symmetric: false, metadata: "none" };
}

const TITLE_OR_ENTITY = [...TITLE_TYPES, ...ENTITY_TYPES];

export const EDGE_TYPES = {
  tagged: between(TITLE_TYPES, TAG_TYPES),
  credit: { ...between(ENTITY_TYPES, TITLE_TYPES), metadata: "credit" },
  adaptation_of: between(TITLE_TYPES, TITLE_TYPES),
  sequel_of: between(TITLE_TYPES, TITLE_TYPES),
  remake_of: between(TITLE_TYPES, TITLE_TYPES),
  spiritual_successor_of: between(TITLE_TYPES, TITLE_TYPES),
  influenced_by: between(TITLE_OR_ENTITY, TITLE_OR_ENTITY),
  in_universe: between(TITLE_TYPES, ["universe"]),
  member_of: between(["person"], ["group"]),
  moment_of: { ...between(["moment"], TITLE_TYPES), reservedFor: "moment" },
  related: { ...between(TITLE_OR_ENTITY, TITLE_OR_ENTITY), symmetric: true },
  in_genre: { ...between(TITLE_TYPES, GENRE_TYPES), reservedFor: "genre", metadata: "genre" },
  subgenre_of: { ...between(["subgenre"], ["genre"]), reservedFor: "genre" },
} as const satisfies Record<string, EdgeTypeDefinition>;

export type EdgeType = keyof typeof EDGE_TYPES;

