ALTER TABLE parkify.staff ADD COLUMN email text UNIQUE, ADD COLUMN manager_seat smallint;
ALTER TABLE parkify.sessions ADD COLUMN remembered boolean NOT NULL DEFAULT false;
-- Even simultaneous approvals cannot commit a third active manager.
CREATE FUNCTION parkify.assign_seat() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.role='manager' AND NEW.enabled THEN
   IF NEW.manager_seat IS NULL THEN
     SELECT n INTO NEW.manager_seat FROM generate_series(1,2) n WHERE NOT EXISTS
      (SELECT FROM parkify.staff WHERE manager_seat=n) ORDER BY n LIMIT 1;
     IF NEW.manager_seat IS NULL THEN RAISE EXCEPTION 'Manager limit reached' USING ERRCODE='P0001'; END IF;
   END IF;
 ELSE NEW.manager_seat=NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assign_seat BEFORE INSERT OR UPDATE ON parkify.staff FOR EACH ROW EXECUTE FUNCTION parkify.assign_seat();
UPDATE parkify.staff SET enabled=enabled WHERE role='manager';
ALTER TABLE parkify.staff ADD UNIQUE(manager_seat), ADD CHECK (
 (role='manager' AND enabled AND manager_seat IS NOT NULL AND manager_seat IN (1,2))
 OR ((role<>'manager' OR NOT enabled) AND manager_seat IS NULL));

CREATE TABLE parkify.applications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL,
 role text NOT NULL CHECK(role IN ('manager','operator')), password_hash text NOT NULL,
 proof text NOT NULL UNIQUE, binding text UNIQUE,
 verified boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE parkify.applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON parkify.applications FROM PUBLIC;
-- Only this narrowly scoped procedure may create or enable staff through the app.
CREATE FUNCTION parkify.team_action(actor_id uuid,target uuid,decision text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE scope text; req parkify.applications%ROWTYPE;
BEGIN
 SELECT CASE role WHEN 'admin' THEN 'manager' WHEN 'manager' THEN 'operator' END INTO scope
 FROM parkify.staff WHERE id=actor_id AND enabled FOR UPDATE;
 IF scope IS NULL THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
 IF decision IN ('approve','reject') THEN
   DELETE FROM parkify.applications WHERE id=target AND role=scope AND (verified OR decision='reject') RETURNING * INTO STRICT req;
   IF decision='approve' THEN
     INSERT INTO parkify.staff(username,email,password_hash,role) VALUES('pf-'||left(target::text,8),req.email,req.password_hash,scope);
   END IF;
 ELSIF decision IN ('suspend','restore') THEN
   UPDATE parkify.staff SET enabled=(decision='restore') WHERE id=target AND role=scope;
   IF NOT FOUND THEN RAISE NO_DATA_FOUND; END IF;
   DELETE FROM parkify.sessions WHERE staff_id=target;
 ELSE RAISE NO_DATA_FOUND;
 END IF;
 INSERT INTO parkify.audit(actor,action,subject) VALUES(actor_id,decision,target::text);
END $$;
REVOKE EXECUTE ON FUNCTION parkify.team_action(uuid,uuid,text) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='parkify_api') THEN
 GRANT EXECUTE ON FUNCTION parkify.team_action(uuid,uuid,text) TO parkify_api;
 GRANT SELECT,INSERT,UPDATE,DELETE ON parkify.applications TO parkify_api;
 CREATE POLICY runtime ON parkify.applications FOR ALL TO parkify_api USING(true) WITH CHECK(true);
 END IF;
END $$;