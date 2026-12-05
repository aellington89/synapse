// The graph's edge types (Phase 1 §5.1, as amended in #5), defined once: the node types each
// joins, in which direction, who may create it, and what its metadata holds. Every edge write
// goes through validateEdge, except merge's (1.6).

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
  /** The node types allowed at the source end. */
  readonly source: readonly NodeType[];
  /** The node types allowed at the target end. */
  readonly target: readonly NodeType[];
  /** Undirected, so stored once, with the lower id as the source. */
  readonly symmetric: boolean;
  /** The one writer that may create it. */
  readonly reservedFor?: EdgeWriter;
  /** What `metadata` holds: nothing, a credit's roles, or whether a genre is primary. */
  readonly metadata: "none" | "credit" | "genre";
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

export type EdgeInput = {
  type: string;
  source: { id: string; type: NodeType };
  target: { id: string; type: NodeType };
  metadata?: unknown;
};

export type ValidEdge = {
  type: EdgeType;
  sourceId: string;
  targetId: string;
  metadata: Record<string, unknown>;
};

export type EdgeRejection =
  "unknown_type" | "reserved" | "self_loop" | "source_type" | "target_type" | "metadata";

/**
 * Checks an edge before it's written: its type, its writer, a self-loop, the node type at each
 * end, then its metadata, returning the first failure. A valid edge comes back with its metadata
 * normalized (`{}` when absent) and, for `related`, with the lower id as its source. Every other
 * type keeps the direction it's given, so a reversed edge is a `source_type` or `target_type`
 * rejection.
 *
 * It trusts its input, because the database checks neither end's node type. Each end's `id` and
 * `type` must come from that node's `nodes` row, read in the same transaction as the insert,
 * never from the request. It doesn't check that the ids exist (the foreign keys do), the
 * one-per-source rules (the unique indexes do), or weight, rationale, origin, and status (the
 * forms' schemas do).
 *
 * Merge (1.6) is the one writer that skips it. It re-points and collapses existing edges,
 * reserved types included, onto a node of the same type, so both ends keep their node types
 * (Phase 1 §3.2). The unique indexes still hold it to one primary genre per title and one parent
 * per sub-genre.
 */
export function validateEdge(
  input: EdgeInput,
  options: { writer?: EdgeWriter } = {},
): { ok: true; edge: ValidEdge } | { ok: false; reason: EdgeRejection } {
  // A string and an own key, so `["tagged"]`, `constructor`, or `__proto__` isn't a type.
  if (typeof input.type !== "string" || !Object.hasOwn(EDGE_TYPES, input.type)) {
    return { ok: false, reason: "unknown_type" };
  }
  const type = input.type as EdgeType;
  const definition: EdgeTypeDefinition = EDGE_TYPES[type];
  const { source, target } = input;

  if (definition.reservedFor && options.writer !== definition.reservedFor) {
    return { ok: false, reason: "reserved" };
  }
  // Ids compare lowercased: Postgres reads a uuid in either case.
  const sourceId = source.id.toLowerCase();
  const targetId = target.id.toLowerCase();
  if (sourceId === targetId) return { ok: false, reason: "self_loop" };
  if (!definition.source.includes(source.type)) return { ok: false, reason: "source_type" };
  if (!definition.target.includes(target.type)) return { ok: false, reason: "target_type" };
  const metadata = METADATA[definition.metadata](input.metadata);
  if (!metadata) return { ok: false, reason: "metadata" };

  // Lowercase hex compares as text in the same order Postgres compares uuids' bytes.
  const swap = definition.symmetric && targetId < sourceId;
  return {
    ok: true,
    edge: {
      type,
      sourceId: swap ? target.id : source.id,
      targetId: swap ? source.id : target.id,
      metadata,
    },
  };
}

type Metadata = Record<string, unknown>;

/** Each kind's metadata as it's stored, a new object, or null when it's refused. */
const METADATA: Record<EdgeTypeDefinition["metadata"], (value: unknown) => Metadata | null> = {
  none: (value) => (value === undefined || isEmpty(value) ? {} : null),
  // "Not primary" has one form, `{}`, which edges_one_primary_genre's predicate doesn't match.
  genre: (value) => {
    if (value === undefined || isEmpty(value)) return {};
    return isObject(value) && Object.keys(value).length === 1 && value.primary === true
      ? { primary: true }
      : null;
  },
  credit: (value) => {
    if (!isObject(value) || Object.keys(value).length !== 1 || !Array.isArray(value.roles)) {
      return null;
    }
    const roles = new Set<CreditRole>();
    // By index, not every(), which skips a sparse array's holes.
    for (let i = 0; i < value.roles.length; i++) {
      const role: unknown = value.roles[i];
      if (!isCreditRole(role) || roles.has(role)) return null;
      roles.add(role);
    }
    return roles.size > 0 ? { roles: [...roles] } : null;
  },
};

/** A plain object, as JSON parses one: not an array, a date, or null. */
function isObject(value: unknown): value is Metadata {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isEmpty(value: unknown) {
  return isObject(value) && Object.keys(value).length === 0;
}

function isCreditRole(value: unknown): value is CreditRole {
  return (CREDIT_ROLES as readonly unknown[]).includes(value);
}
