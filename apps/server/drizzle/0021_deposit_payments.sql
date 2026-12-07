CREATE TABLE "deposit_payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"inquiry_id" uuid NOT NULL,
	"offer_version_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"amount_cents" integer NOT NULL,
	"currency" varchar(3) NOT NULL,
	"staff_email" varchar(320) NOT NULL,
	"paypal_attempt" integer DEFAULT 1 NOT NULL,
	"paypal_order_id" varchar(64),
	"paypal_approval_url" text,
	"paypal_capture_id" varchar(64),
	"paid_at" timestamp with time zone,
	"bank_requested_at" timestamp with time zone,
	"nexi_requested_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposit_payments_inquiry_id_unique" UNIQUE("inquiry_id"),
	CONSTRAINT "deposit_payments_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "deposit_payments_paypal_order_id_unique" UNIQUE("paypal_order_id"),
	CONSTRAINT "deposit_payments_paypal_capture_id_unique" UNIQUE("paypal_capture_id"),
	CONSTRAINT "deposit_payments_amount_positive" CHECK ("deposit_payments"."amount_cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "deposit_payments" ADD CONSTRAINT "deposit_payments_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_payments" ADD CONSTRAINT "deposit_payments_offer_version_id_offer_versions_id_fk" FOREIGN KEY ("offer_version_id") REFERENCES "public"."offer_versions"("id") ON DELETE cascade ON UPDATE no action;