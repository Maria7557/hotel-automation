ALTER TABLE "inquiries" ADD COLUMN "booking_cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "booking_cancelled_by" uuid;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "booking_cancellation_note" text;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_booking_cancelled_by_users_id_fk" FOREIGN KEY ("booking_cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_booking_cancellation_valid" CHECK (
      ("inquiries"."booking_cancelled_at" is null and "inquiries"."booking_cancellation_note" is null and "inquiries"."booking_cancelled_by" is null)
      or ("inquiries"."booking_cancelled_at" is not null and "inquiries"."booking_finalised_at" is not null
        and "inquiries"."booking_cancellation_note" is not null and length(trim("inquiries"."booking_cancellation_note")) between 1 and 1000));