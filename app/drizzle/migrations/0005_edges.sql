CREATE TABLE "edges" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"source_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"type" text NOT NULL,
	"weight" real DEFAULT 0.5 NOT NULL,
	"origin" text DEFAULT 'manual' NOT NULL,
	"status" text DEFAULT 'accepted' NOT NULL,
	"rationale" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "edges_source_target_type_unique" UNIQUE("source_id","target_id","type"),
	CONSTRAINT "edges_type_check" CHECK ("edges"."type" IN ('tagged', 'credit', 'adaptation_of', 'sequel_of', 'remake_of', 'spiritual_successor_of', 'influenced_by', 'in_universe', 'member_of', 'moment_of', 'related', 'in_genre', 'subgenre_of')),
	CONSTRAINT "edges_weight_range" CHECK ("edges"."weight" >= 0 AND "edges"."weight" <= 1),
	CONSTRAINT "edges_origin_check" CHECK ("edges"."origin" IN ('manual', 'metadata', 'import')),
	CONSTRAINT "edges_status_check" CHECK ("edges"."status" IN ('accepted', 'suggested', 'rejected')),
	CONSTRAINT "edges_metadata_is_object" CHECK (jsonb_typeof("edges"."metadata") = 'object'),
	CONSTRAINT "edges_no_self_loop" CHECK ("edges"."source_id" <> "edges"."target_id"),
	CONSTRAINT "edges_related_ordered" CHECK ("edges"."type" <> 'related' OR "edges"."source_id" < "edges"."target_id")
);
--> statement-breakpoint
ALTER TABLE "edges" ADD CONSTRAINT "edges_source_id_nodes_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edges" ADD CONSTRAINT "edges_target_id_nodes_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "edges_one_title_per_moment" ON "edges" USING btree ("source_id") WHERE "edges"."type" = 'moment_of';--> statement-breakpoint
CREATE UNIQUE INDEX "edges_one_primary_genre" ON "edges" USING btree ("source_id") WHERE "edges"."type" = 'in_genre' AND "edges"."metadata" @> '{"primary": true}';--> statement-breakpoint
CREATE UNIQUE INDEX "edges_one_parent_genre" ON "edges" USING btree ("source_id") WHERE "edges"."type" = 'subgenre_of';--> statement-breakpoint
CREATE INDEX "edges_target_id_idx" ON "edges" USING btree ("target_id");