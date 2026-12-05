CREATE TABLE "nodes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"year" smallint,
	"body" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', "nodes"."title"), 'A') || setweight(to_tsvector('english', coalesce("nodes"."body", '')), 'B')) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nodes_type_check" CHECK ("nodes"."type" IN ('film', 'tv', 'game', 'book', 'album', 'track', 'podcast', 'person', 'group', 'studio', 'label', 'theme', 'trope', 'tone', 'universe', 'genre', 'subgenre', 'moment')),
	CONSTRAINT "nodes_title_not_blank" CHECK ("nodes"."title" ~ '\S'),
	CONSTRAINT "nodes_title_trimmed" CHECK ("nodes"."title" !~ '^\s|\s$'),
	CONSTRAINT "nodes_visibility_check" CHECK ("nodes"."visibility" IN ('private', 'shared', 'public')),
	CONSTRAINT "nodes_metadata_is_object" CHECK (jsonb_typeof("nodes"."metadata") = 'object')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "nodes_unique_name" ON "nodes" USING btree ("type",lower("title")) WHERE "nodes"."type" IN ('theme', 'trope', 'tone', 'universe', 'genre', 'subgenre');--> statement-breakpoint
CREATE INDEX "nodes_search_idx" ON "nodes" USING gin ("search");--> statement-breakpoint
CREATE INDEX "nodes_title_trgm_idx" ON "nodes" USING gin ("title" gin_trgm_ops);