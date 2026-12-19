ALTER TABLE "client_request_sync" ADD COLUMN "acceptance_synced" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "hidden_from_enquiries" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "accepted_proposal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "offer_versions_client_acceptance_idx" ON "offer_versions" USING btree ("hotel_id","inquiry_id") WHERE "offer_versions"."accepted_at" is not null;