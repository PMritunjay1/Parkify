ALTER TABLE parkify.staff DROP CONSTRAINT staff_role_check;
ALTER TABLE parkify.staff ADD CONSTRAINT staff_role_check CHECK(role IN ('admin','operator','manager','records','kiosk'));
CREATE TABLE parkify.passes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 plate text NOT NULL CHECK(length(plate) BETWEEN 7 AND 12),
 kind text NOT NULL CHECK(kind IN ('Motorcycle','Compact','Large')),
 expires timestamptz NOT NULL DEFAULT now()+interval '30 minutes'
);
CREATE INDEX ON parkify.passes(expires);
ALTER TABLE parkify.passes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON parkify.passes FROM PUBLIC;
CREATE INDEX ON parkify.audit(created_at DESC);
DO $$
BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='parkify_api') THEN
 GRANT SELECT (action,created_at,subject) ON parkify.audit TO parkify_api;
 GRANT SELECT,INSERT,DELETE ON parkify.passes TO parkify_api;
 CREATE POLICY runtime ON parkify.passes FOR ALL TO parkify_api USING(true) WITH CHECK(true);
 END IF;
END $$;