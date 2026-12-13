CREATE TABLE "consumption_context" (
	"consumption_id" uuid PRIMARY KEY NOT NULL,
	"mood" text,
	"context" text
);
--> statement-breakpoint
CREATE TABLE "consumptions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"node_id" uuid NOT NULL,
	"started_on" date,
	"finished_on" date,
	"state" text NOT NULL,
	"platform" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consumptions_state_check" CHECK ("consumptions"."state" IN ('planned', 'in_progress', 'paused', 'finished', 'abandoned')),
	CONSTRAINT "consumptions_source_check" CHECK ("consumptions"."source" IN ('manual')),
	CONSTRAINT "consumptions_dates_ordered" CHECK ("consumptions"."finished_on" >= "consumptions"."started_on")
);
--> statement-breakpoint
CREATE TABLE "resonance" (
	"consumption_id" uuid PRIMARY KEY NOT NULL,
	"rating" smallint,
	"emotional" smallint,
	"intellectual" smallint,
	"aesthetic" smallint,
	"revisit" smallint,
	"changed_thinking" smallint,
	"note" text,
	CONSTRAINT "resonance_rating_range" CHECK ("resonance"."rating" >= 0 AND "resonance"."rating" <= 10),
	CONSTRAINT "resonance_emotional_range" CHECK ("resonance"."emotional" >= 0 AND "resonance"."emotional" <= 10),
	CONSTRAINT "resonance_intellectual_range" CHECK ("resonance"."intellectual" >= 0 AND "resonance"."intellectual" <= 10),
	CONSTRAINT "resonance_aesthetic_range" CHECK ("resonance"."aesthetic" >= 0 AND "resonance"."aesthetic" <= 10),
	CONSTRAINT "resonance_revisit_range" CHECK ("resonance"."revisit" >= 0 AND "resonance"."revisit" <= 10),
	CONSTRAINT "resonance_changed_thinking_range" CHECK ("resonance"."changed_thinking" >= 0 AND "resonance"."changed_thinking" <= 10)
);
--> statement-breakpoint
ALTER TABLE "consumption_context" ADD CONSTRAINT "consumption_context_consumption_id_consumptions_id_fk" FOREIGN KEY ("consumption_id") REFERENCES "public"."consumptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consumptions" ADD CONSTRAINT "consumptions_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resonance" ADD CONSTRAINT "resonance_consumption_id_consumptions_id_fk" FOREIGN KEY ("consumption_id") REFERENCES "public"."consumptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consumptions_node_id_idx" ON "consumptions" USING btree ("node_id");