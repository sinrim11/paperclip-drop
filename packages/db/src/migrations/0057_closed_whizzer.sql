CREATE TABLE "issue_change_feed" (
	"change_seq" bigserial PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"issue_id" uuid,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"change_kind" text NOT NULL,
	"actor_agent_id" uuid,
	"actor_user_id" text,
	"summary" text,
	"detail_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue_change_feed" ADD CONSTRAINT "issue_change_feed_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_change_feed" ADD CONSTRAINT "issue_change_feed_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_change_feed_company_seq_idx" ON "issue_change_feed" USING btree ("company_id","change_seq");--> statement-breakpoint
CREATE INDEX "issue_change_feed_company_issue_seq_idx" ON "issue_change_feed" USING btree ("company_id","issue_id","change_seq");--> statement-breakpoint
CREATE INDEX "issue_change_feed_company_entity_seq_idx" ON "issue_change_feed" USING btree ("company_id","entity_type","change_seq");