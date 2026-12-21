-- Run as schema owner. Create a dedicated parkify_api LOGIN separately.
GRANT SELECT,INSERT,DELETE ON parkify.passes TO parkify_api;
GRANT SELECT,INSERT,UPDATE(payment,cancelled) ON parkify.upi TO parkify_api;
GRANT EXECUTE ON FUNCTION parkify.team_action(uuid,uuid,text) TO parkify_api;
GRANT SELECT,INSERT,UPDATE,DELETE ON parkify.applications TO parkify_api;
GRANT SELECT,INSERT,DELETE ON parkify.registration_sessions TO parkify_api;
GRANT UPDATE(digest) ON parkify.registration_sessions TO parkify_api;
GRANT USAGE ON SCHEMA parkify TO parkify_api;
GRANT SELECT ON parkify.lots, parkify.tariffs, parkify.staff, parkify.bays, parkify.stays, parkify.messages TO parkify_api;
-- PostgreSQL requires at least one UPDATE privilege to lock a row with FOR UPDATE.
GRANT UPDATE (id) ON parkify.staff TO parkify_api;
GRANT UPDATE (closed) ON parkify.bays TO parkify_api;
GRANT INSERT,UPDATE (demo,exited, received, collected_by, penalty, exit_key) ON parkify.stays TO parkify_api;
GRANT INSERT,UPDATE (resolved) ON parkify.messages TO parkify_api;
GRANT SELECT (action,created_at,subject) ON parkify.audit TO parkify_api;
GRANT INSERT ON parkify.audit TO parkify_api;
GRANT SELECT,INSERT,UPDATE,DELETE ON parkify.sessions,parkify.limits TO parkify_api;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['registration_sessions','applications','upi','passes','lots','tariffs','staff','sessions','limits','bays','stays','messages','audit']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS runtime ON parkify.%I',t);
    EXECUTE format('CREATE POLICY runtime ON parkify.%I FOR ALL TO parkify_api USING (true) WITH CHECK (true)',t);
  END LOOP;
END $$;