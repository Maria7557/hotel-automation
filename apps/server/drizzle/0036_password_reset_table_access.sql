-- The deployment role owns the reset-token table. Grant access only to roles
-- that already manage Ospio users and authentication sessions.
DO $migration$
DECLARE
  app_role name;
BEGIN
  FOR app_role IN
    SELECT grantee.rolname
    FROM pg_class AS relation
    CROSS JOIN LATERAL aclexplode(coalesce(relation.relacl, acldefault('r', relation.relowner))) AS permissions
    JOIN pg_roles AS grantee ON grantee.oid = permissions.grantee
    WHERE grantee.rolname <> current_user
      AND (
        (relation.oid = 'public.users'::regclass AND permissions.privilege_type IN ('SELECT', 'INSERT', 'UPDATE'))
        OR
        (relation.oid = 'public.auth_sessions'::regclass AND permissions.privilege_type IN ('SELECT', 'INSERT', 'DELETE'))
      )
    GROUP BY grantee.rolname
    HAVING count(DISTINCT (relation.oid, permissions.privilege_type)) = 6
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.password_reset_tokens TO %I', app_role);
  END LOOP;
END;
$migration$;
