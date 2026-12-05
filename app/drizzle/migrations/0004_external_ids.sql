CREATE TABLE "external_ids" (
	"node_id" uuid NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	CONSTRAINT "external_ids_pkey" PRIMARY KEY("source","external_id"),
	CONSTRAINT "external_ids_source_check" CHECK ("external_ids"."source" IN ('tmdb_movie', 'tmdb_tv', 'tmdb_person', 'igdb_game', 'openlibrary_work', 'openlibrary_author', 'musicbrainz_release_group', 'musicbrainz_artist')),
	CONSTRAINT "external_ids_external_id_not_blank" CHECK ("external_ids"."external_id" ~ '\S')
);
--> statement-breakpoint
ALTER TABLE "external_ids" ADD CONSTRAINT "external_ids_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "external_ids_node_id_idx" ON "external_ids" USING btree ("node_id");