ALTER TABLE "offer_versions" ADD COLUMN "proposal_id" uuid;--> statement-breakpoint
ALTER TABLE "offer_versions" ADD COLUMN "proposal_url_ciphertext" text;--> statement-breakpoint
ALTER TABLE "offer_versions" ADD COLUMN "delivery_version_id" uuid;