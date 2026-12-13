import { type SQL, sql } from "drizzle-orm";
import {
  check,
  customType,
  date,
  index,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { EDGE_TYPES, type EdgeType } from "../lib/graph/edge-types";
import { NODE_TYPES, UNIQUE_NAME_TYPES } from "../lib/graph/node-types";

/**
 * A fixed list as quoted SQL literals, `'a', 'b'`, for a list check or an index predicate.
 * drizzle-kit writes both without inlining parameters (`sqlToQuery` in drizzle-kit's bin.cjs), so
 * a `${value}` there would reach the migration as `$1` and fail to apply. `sql.raw` is safe only
 * because the lists are this file's constants, never input, and each value must be a plain
 * lowercase identifier.
 */
function sqlList(values: readonly string[]): SQL {
  for (const value of values) {
    if (!/^[a-z][a-z0-9_]*$/.test(value)) {
      throw new Error(`sqlList: ${JSON.stringify(value)} isn't a lowercase identifier.`);
    }
  }
  return sql.raw(values.map((value) => `'${value}'`).join(", "));
}

/** Who may see a node. `private` is the default; `shared` and `public` are for Phase 6. */
export const VISIBILITIES = ["private", "shared", "public"] as const;

/** Where an external id comes from: the provider, and the kind of record it names there. */
export const EXTERNAL_ID_SOURCES = [
  "tmdb_movie",
  "tmdb_tv",
  "tmdb_person",
  "igdb_game",
  "openlibrary_work",
  "openlibrary_author",
  "musicbrainz_release_group",
  "musicbrainz_artist",
] as const;

/** How an edge was made: by hand, from a provider's metadata, or by an import (Phase 2). */
export const EDGE_ORIGINS = ["manual", "metadata", "import"] as const;

/** An edge's state: `accepted` (in the graph), `suggested` (awaiting a decision), or `rejected`. */
export const EDGE_STATUSES = ["accepted", "suggested", "rejected"] as const;

/** Where a consumption stands. A title can have several, for rewatches and replays. */
export const CONSUMPTION_STATES = [
  "planned",
  "in_progress",
  "paused",
  "finished",
  "abandoned",
] as const;

/** How a consumption was logged: by hand. Phase 2 adds `import`. */
export const CONSUMPTION_SOURCES = ["manual"] as const;

/** Postgres's full-text document type, which Drizzle has no column for. */
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

// The one owner's account, read by sign-in (#44). synapse_app can read it but not write it: the
// owner CLI creates and resets it as the superuser (app/scripts/sql/03-grants.sql). No role
// column: there's one owner, and Phase 6 adds accounts.
export const users = pgTable(
  "users",
  {
    // uuidv7() is built into Postgres 18: time-ordered ids, so inserts stay at the index's end.
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    username: text("username").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("users_username_not_empty", sql`${table.username} <> ''`)],
);

// The graph's nodes: titles, entities, tags, genres, universes, and moments (Phase 1 §5). A
// node's type is fixed once it's created, because its edges were checked against it: migration
// 0003's trigger, nodes_type_immutable, refuses any change.
export const nodes = pgTable(
  "nodes",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    type: text("type", { enum: NODE_TYPES }).notNull(),
    title: text("title").notNull(),
    year: smallint("year"),
    body: text("body"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    visibility: text("visibility", { enum: VISIBILITIES }).notNull().default("private"),
    // A title match ranks above a body match. `english` stems, so "dreams" finds "dreaming"; the
    // trigram index covers fuzzy and non-English titles. The private fields aren't on nodes, so
    // they can never reach it (Phase 1 §4, Search).
    search: tsvector("search").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', ${nodes.title}), 'A') || setweight(to_tsvector('english', coalesce(${nodes.body}, '')), 'B')`,
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Set by Drizzle on its updates, not by a trigger: a missed one only leaves it stale.
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("nodes_type_check", sql`${table.type} IN (${sqlList(NODE_TYPES)})`),
    check("nodes_title_not_blank", sql`${table.title} ~ '\\S'`),
    // So " Cyberpunk" can't sit beside "Cyberpunk" and slip past nodes_unique_name.
    check("nodes_title_trimmed", sql`${table.title} !~ '^\\s|\\s$'`),
    check("nodes_visibility_check", sql`${table.visibility} IN (${sqlList(VISIBILITIES)})`),
    check("nodes_metadata_is_object", sql`jsonb_typeof(${table.metadata}) = 'object'`),
    uniqueIndex("nodes_unique_name")
      .on(table.type, sql`lower(${table.title})`)
      .where(sql`${table.type} IN (${sqlList(UNIQUE_NAME_TYPES)})`),
    index("nodes_search_idx").using("gin", table.search),
    index("nodes_title_trgm_idx").using("gin", table.title.op("gin_trgm_ops")),
  ],
);

// A node's ids at the providers (Phase 1 §4, Deduplicating titles). The key includes the source,
// because TMDB's movie 603 and TV series 603 are different titles. A node may hold several ids
// from one source, since Open Library has duplicate works.
export const externalIds = pgTable(
  "external_ids",
  {
    nodeId: uuid("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    source: text("source", { enum: EXTERNAL_ID_SOURCES }).notNull(),
    externalId: text("external_id").notNull(),
  },
  (table) => [
    primaryKey({ name: "external_ids_pkey", columns: [table.source, table.externalId] }),
    check("external_ids_source_check", sql`${table.source} IN (${sqlList(EXTERNAL_ID_SOURCES)})`),
    check("external_ids_external_id_not_blank", sql`${table.externalId} ~ '\\S'`),
    index("external_ids_node_id_idx").on(table.nodeId),
  ],
);

// The graph's typed edges (Phase 1 §5.1). The database checks neither end's node type, so every
// write except merge's (1.6) goes through validateEdge, with both ends read from their rows. A
// `related` edge is undirected, so it's stored once, with the lower id as its source.
export const edges = pgTable(
  "edges",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    targetId: uuid("target_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    type: text("type").$type<EdgeType>().notNull(),
    weight: real("weight").notNull().default(0.5),
    origin: text("origin", { enum: EDGE_ORIGINS }).notNull().default("manual"),
    status: text("status", { enum: EDGE_STATUSES }).notNull().default("accepted"),
    rationale: text("rationale"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("edges_type_check", sql`${table.type} IN (${sqlList(Object.keys(EDGE_TYPES))})`),
    // Refuses NaN too, which Postgres sorts above every number.
    check("edges_weight_range", sql`${table.weight} >= 0 AND ${table.weight} <= 1`),
    check("edges_origin_check", sql`${table.origin} IN (${sqlList(EDGE_ORIGINS)})`),
    check("edges_status_check", sql`${table.status} IN (${sqlList(EDGE_STATUSES)})`),
    check("edges_metadata_is_object", sql`jsonb_typeof(${table.metadata}) = 'object'`),
    check("edges_no_self_loop", sql`${table.sourceId} <> ${table.targetId}`),
    check(
      "edges_related_ordered",
      sql`${table.type} <> 'related' OR ${table.sourceId} < ${table.targetId}`,
    ),
    // Also serves lookups by source.
    unique("edges_source_target_type_unique").on(table.sourceId, table.targetId, table.type),
    // A moment belongs to one title, a title has at most one primary genre, and a sub-genre has
    // at most one parent: the genre actions (#53) keep it at exactly one.
    uniqueIndex("edges_one_title_per_moment")
      .on(table.sourceId)
      .where(sql`${table.type} = 'moment_of'`),
    uniqueIndex("edges_one_primary_genre")
      .on(table.sourceId)
      .where(sql`${table.type} = 'in_genre' AND ${table.metadata} @> '{"primary": true}'`),
    uniqueIndex("edges_one_parent_genre")
      .on(table.sourceId)
      .where(sql`${table.type} = 'subgenre_of'`),
    index("edges_target_id_idx").on(table.targetId),
  ],
);

// Each time you watched, played, read, or listened to a title (Phase 1 §4, Consumption states).
export const consumptions = pgTable(
  "consumptions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => nodes.id, { onDelete: "cascade" }),
    startedOn: date("started_on"),
    finishedOn: date("finished_on"),
    state: text("state", { enum: CONSUMPTION_STATES }).notNull(),
    platform: text("platform"),
    source: text("source", { enum: CONSUMPTION_SOURCES }).notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("consumptions_state_check", sql`${table.state} IN (${sqlList(CONSUMPTION_STATES)})`),
    check("consumptions_source_check", sql`${table.source} IN (${sqlList(CONSUMPTION_SOURCES)})`),
    // Passes when either date is null.
    check("consumptions_dates_ordered", sql`${table.finishedOn} >= ${table.startedOn}`),
    index("consumptions_node_id_idx").on(table.nodeId),
  ],
);

// How a consumption landed, each dimension 0 to 10 (Phase 1 §4, Resonance scale). The note is
// private, and like consumption_context it's never on nodes, so search and /api/graph can't
// reach it (Phase 1 §4, Private fields).
export const resonance = pgTable(
  "resonance",
  {
    consumptionId: uuid("consumption_id")
      .primaryKey()
      .references(() => consumptions.id, { onDelete: "cascade" }),
    rating: smallint("rating"),
    emotional: smallint("emotional"),
    intellectual: smallint("intellectual"),
    aesthetic: smallint("aesthetic"),
    revisit: smallint("revisit"),
    changedThinking: smallint("changed_thinking"),
    note: text("note"),
  },
  (table) =>
    [
      table.rating,
      table.emotional,
      table.intellectual,
      table.aesthetic,
      table.revisit,
      table.changedThinking,
    ].map((column) =>
      check(`resonance_${column.name}_range`, sql`${column} >= 0 AND ${column} <= 10`),
    ),
);

// The private mood and context of a consumption, in a table of their own (Phase 1 §4, Private
// fields).
export const consumptionContext = pgTable("consumption_context", {
  consumptionId: uuid("consumption_id")
    .primaryKey()
    .references(() => consumptions.id, { onDelete: "cascade" }),
  mood: text("mood"),
  context: text("context"),
});
