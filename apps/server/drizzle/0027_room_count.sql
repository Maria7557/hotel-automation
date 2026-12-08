ALTER TABLE "rooms" ADD COLUMN "room_count" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_room_count_positive" CHECK ("rooms"."room_count" > 0);