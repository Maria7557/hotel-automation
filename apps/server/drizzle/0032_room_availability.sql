CREATE TABLE "room_availability" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid,
	"room_unit_id" uuid,
	"night" date NOT NULL,
	"available_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_availability_target" CHECK (
      ("room_availability"."room_id" IS NOT NULL AND "room_availability"."room_unit_id" IS NULL AND "room_availability"."available_count" >= 0)
      OR ("room_availability"."room_id" IS NULL AND "room_availability"."room_unit_id" IS NOT NULL AND "room_availability"."available_count" = 0)
    )
);
--> statement-breakpoint
ALTER TABLE "room_availability" ADD CONSTRAINT "room_availability_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_availability" ADD CONSTRAINT "room_availability_room_unit_id_room_units_id_fk" FOREIGN KEY ("room_unit_id") REFERENCES "public"."room_units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "room_availability_category_night" ON "room_availability" USING btree ("room_id","night");--> statement-breakpoint
CREATE UNIQUE INDEX "room_availability_unit_night" ON "room_availability" USING btree ("room_unit_id","night");
--> statement-breakpoint
-- The application may run as a different role from the migration owner.
-- Only inventory writers can manage the new, independently resettable rows.
DO $migration$
DECLARE
  app_role name;
BEGIN
  FOR app_role IN
    SELECT grantee.rolname
    FROM pg_class AS relation
    CROSS JOIN LATERAL aclexplode(coalesce(relation.relacl, acldefault('r', relation.relowner))) AS permissions
    JOIN pg_roles AS grantee ON grantee.oid = permissions.grantee
    WHERE relation.oid = 'public.rooms'::regclass
      AND permissions.privilege_type IN ('SELECT', 'INSERT', 'UPDATE')
      AND grantee.rolname <> current_user
    GROUP BY grantee.rolname
    HAVING count(DISTINCT permissions.privilege_type) = 3
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.room_availability TO %I', app_role);
  END LOOP;
END;
$migration$;
