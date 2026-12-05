import { type SQL, sql } from "drizzle-orm";
import {
  check,
  customType,
  index,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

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
