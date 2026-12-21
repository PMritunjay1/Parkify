-- After a verified backup, run in the SAME transaction as import-open.sql.
-- Empty non-writable views prevent legacy create_all from re-seeding public tables.
CREATE SCHEMA parkify_archive;
REVOKE ALL ON SCHEMA parkify_archive FROM PUBLIC;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ParkingLot','ParkingSpot','Vehicle','Ticket','Payment','Penalty','SystemUser','ContactMessage']
  LOOP
    EXECUTE format('ALTER TABLE public.%I SET SCHEMA parkify_archive',t);
    EXECUTE format('ALTER TABLE parkify_archive.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON parkify_archive.%I FROM PUBLIC',t);
    EXECUTE format('CREATE VIEW public.%I WITH (security_invoker=true) AS SELECT * FROM parkify_archive.%I WHERE false WITH LOCAL CHECK OPTION',t,t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
    IF EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN
      EXECUTE format('REVOKE ALL ON parkify_archive.%I,public.%I FROM anon',t,t);
    END IF;
    IF EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN
      EXECUTE format('REVOKE ALL ON parkify_archive.%I,public.%I FROM authenticated',t,t);
    END IF;
  END LOOP;
END $$;