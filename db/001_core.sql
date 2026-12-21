CREATE SCHEMA parkify;
REVOKE ALL ON SCHEMA parkify FROM PUBLIC;

CREATE TABLE parkify.staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE CHECK (username = lower(username)),
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('operator','admin')),
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE parkify.sessions (
  digest text PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES parkify.staff ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  touched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON parkify.sessions(staff_id);
CREATE TABLE parkify.limits (
  bucket text PRIMARY KEY,
  hits int NOT NULL DEFAULT 1,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON parkify.limits(expires_at);

CREATE TABLE parkify.bays (
  code text PRIMARY KEY,
  lot text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('Motorcycle','Compact','Large')),
  closed boolean NOT NULL DEFAULT false
);
CREATE TABLE parkify.stays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_id integer UNIQUE,
  plate text NOT NULL,
  bay text NOT NULL REFERENCES parkify.bays,
  admitted_by uuid NOT NULL REFERENCES parkify.staff,
  entry_key uuid NOT NULL UNIQUE,
  entered timestamptz NOT NULL DEFAULT clock_timestamp(),
  exited timestamptz,
  collected_by uuid REFERENCES parkify.staff,
  received int CHECK (received >= 0),
  penalty int NOT NULL DEFAULT 0 CHECK (penalty >= 0),
  exit_key uuid UNIQUE,
  CHECK (exited IS NULL OR exited >= entered),
  CHECK ((exited IS NULL AND collected_by IS NULL AND received IS NULL AND exit_key IS NULL AND penalty = 0)
      OR (exited IS NOT NULL AND collected_by IS NOT NULL AND received IS NOT NULL AND exit_key IS NOT NULL AND received >= penalty))
);
CREATE UNIQUE INDEX active_plate ON parkify.stays(plate) WHERE exited IS NULL;
CREATE UNIQUE INDEX active_bay ON parkify.stays(bay) WHERE exited IS NULL;
CREATE INDEX ON parkify.stays(entered DESC);
CREATE INDEX ON parkify.stays(exited) WHERE exited IS NOT NULL;
CREATE INDEX ON parkify.stays(plate, entered DESC);

CREATE TABLE parkify.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved boolean NOT NULL DEFAULT false
);
CREATE TABLE parkify.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor uuid NOT NULL REFERENCES parkify.staff,
  action text NOT NULL,
  subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Additional guard if the schema is ever exposed via the Supabase Data API.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['staff','sessions','limits','bays','stays','messages','audit']
  LOOP
    EXECUTE format('ALTER TABLE parkify.%I ENABLE ROW LEVEL SECURITY',t);
  END LOOP;
END $$;
