CREATE TABLE "room_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"room_id" uuid,
	"number" varchar(24) NOT NULL,
	CONSTRAINT "room_units_number_format" CHECK ("room_units"."number" COLLATE "C" ~ '^[A-Za-z0-9]{1,24}$')
);
--> statement-breakpoint
ALTER TABLE "room_units" ADD CONSTRAINT "room_units_hotel_id_hotels_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_units" ADD CONSTRAINT "room_units_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "room_units_hotel_number_unique" ON "room_units" USING btree ("hotel_id",lower("number" COLLATE "C"));--> statement-breakpoint
CREATE INDEX "room_units_room_idx" ON "room_units" USING btree ("room_id");
--> statement-breakpoint
-- Keep the existing ordered array for older clients and rollback. Populate
-- only the new table. Fail atomically on invalid or conflicting legacy data.
LOCK TABLE public.rooms IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
INSERT INTO public.room_units (hotel_id, room_id, number)
SELECT r.hotel_id, r.id, n.number
FROM public.rooms r
CROSS JOIN LATERAL jsonb_array_elements_text(r.room_numbers) AS n(number)
WHERE r.deleted_at IS NULL;
--> statement-breakpoint
CREATE FUNCTION public.sync_room_units() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  assigned integer;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.room_numbers = OLD.room_numbers
     AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN
    RETURN NEW;
  END IF;

  -- Release removed numbers without losing the physical room's UUID.
  UPDATE public.room_units u SET room_id = NULL
  WHERE u.room_id = NEW.id AND (NEW.deleted_at IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(NEW.room_numbers) AS n(number)
    WHERE lower(n.number COLLATE "C") = lower(u.number COLLATE "C")
  ));
  IF NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;

  -- The unique index arbitrates concurrent assignments, including imports.
  INSERT INTO public.room_units AS u (hotel_id, room_id, number)
  SELECT NEW.hotel_id, NEW.id, n.number
  FROM jsonb_array_elements_text(NEW.room_numbers) AS n(number)
  ORDER BY lower(n.number COLLATE "C")
  ON CONFLICT (hotel_id, lower(number COLLATE "C")) DO UPDATE
    SET room_id = EXCLUDED.room_id, number = EXCLUDED.number
    WHERE u.room_id IS NULL OR u.room_id = NEW.id;
  GET DIAGNOSTICS assigned = ROW_COUNT;
  IF assigned <> jsonb_array_length(NEW.room_numbers) THEN
    RAISE unique_violation USING CONSTRAINT = 'room_units_hotel_number_unique',
      MESSAGE = 'Room number already assigned to another category.';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER rooms_sync_units
AFTER INSERT OR UPDATE OF room_numbers, deleted_at ON public.rooms
FOR EACH ROW EXECUTE FUNCTION public.sync_room_units();
--> statement-breakpoint
-- The deployment role creates tables separately from the application role.
-- Limit trigger access to roles that already read and write room inventory.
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
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.room_units TO %I', app_role);
  END LOOP;
END;
$migration$;
