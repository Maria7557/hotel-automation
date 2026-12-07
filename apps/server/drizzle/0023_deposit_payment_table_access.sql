-- The release runner creates tables as the migration role. Give the roles
-- that already write both offers and deliveries access to their payment records.
DO $migration$
DECLARE
  app_role name;
BEGIN
  FOR app_role IN
    SELECT grantee.rolname
    FROM pg_class AS relation
    CROSS JOIN LATERAL aclexplode(coalesce(relation.relacl, acldefault('r', relation.relowner))) AS permissions
    JOIN pg_roles AS grantee ON grantee.oid = permissions.grantee
    WHERE relation.oid IN ('public.offer_versions'::regclass, 'public.deliveries'::regclass)
      AND permissions.privilege_type IN ('SELECT', 'INSERT', 'UPDATE')
      AND grantee.rolname <> current_user
    GROUP BY grantee.rolname
    HAVING count(DISTINCT (relation.oid, permissions.privilege_type)) = 6
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.deposit_payments TO %I', app_role);
  END LOOP;
END;
$migration$;
