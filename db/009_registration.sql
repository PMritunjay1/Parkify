CREATE TABLE parkify.registration_sessions (
 digest text PRIMARY KEY,
 application_id uuid NOT NULL UNIQUE,
 email text NOT NULL,
 role text NOT NULL CHECK(role IN ('manager','operator')),
 expires timestamptz NOT NULL DEFAULT now()+interval '24 hours'
);
ALTER TABLE parkify.registration_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON parkify.registration_sessions FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='parkify_api') THEN
 GRANT SELECT,INSERT,DELETE ON parkify.registration_sessions TO parkify_api;
 GRANT UPDATE(digest) ON parkify.registration_sessions TO parkify_api;
 CREATE POLICY runtime ON parkify.registration_sessions FOR ALL TO parkify_api USING(true) WITH CHECK(true);
 END IF;
END $$;