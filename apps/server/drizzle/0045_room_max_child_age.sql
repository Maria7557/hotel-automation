ALTER TABLE "rooms" ADD COLUMN "max_child_age" integer;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_max_child_age_range" CHECK ("rooms"."max_child_age" between 0 and 17);