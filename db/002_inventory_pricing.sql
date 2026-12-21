-- Lot names are unique administrative identifiers. A rename cascades to the bays.
CREATE TABLE parkify.lots (
  name text PRIMARY KEY CHECK (length(btrim(name)) BETWEEN 1 AND 120 AND name=btrim(name))
);
INSERT INTO parkify.lots SELECT DISTINCT lot FROM parkify.bays;
ALTER TABLE parkify.bays ADD CONSTRAINT bay_lot FOREIGN KEY (lot) REFERENCES parkify.lots(name) ON UPDATE CASCADE;
ALTER TABLE parkify.bays ADD CHECK (length(code) BETWEEN 1 AND 40 AND code=btrim(code));
CREATE INDEX bay_inventory ON parkify.bays(kind,lot,code) WHERE NOT closed;

CREATE TABLE parkify.tariffs (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('Motorcycle','Compact','Large')),
  starts_at timestamptz NOT NULL,
  first_paise integer NOT NULL CHECK (first_paise BETWEEN 0 AND 1000000),
  next_paise integer NOT NULL CHECK (next_paise BETWEEN 0 AND 1000000),
  lost_paise integer NOT NULL CHECK (lost_paise BETWEEN 1 AND 1000000),
  UNIQUE (kind,starts_at)
);
INSERT INTO parkify.tariffs(kind,starts_at,first_paise,next_paise,lost_paise) VALUES
  ('Motorcycle','-infinity',1000,500,10000),
  ('Compact','-infinity',2500,1200,25000),
  ('Large','-infinity',5000,2500,50000);

ALTER TABLE parkify.stays ADD COLUMN tariff_id integer REFERENCES parkify.tariffs;
UPDATE parkify.stays s SET tariff_id=t.id FROM parkify.bays b
  JOIN parkify.tariffs t ON t.kind=b.kind WHERE s.bay=b.code;
ALTER TABLE parkify.stays ALTER COLUMN tariff_id SET NOT NULL;
ALTER TABLE parkify.stays ADD CHECK (plate ~ '^([A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$');
CREATE INDEX session_idle ON parkify.sessions(touched_at);
CREATE INDEX pending_messages ON parkify.messages(created_at) WHERE NOT resolved;

-- A tariff applies at entry, including for imports. Protect settled records even
-- if a future API handler forgets its state check.
CREATE FUNCTION parkify.guard_stay() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT t.id INTO STRICT NEW.tariff_id
    FROM parkify.tariffs t JOIN parkify.bays b ON b.kind=t.kind
    WHERE b.code=NEW.bay AND NOT b.closed AND t.starts_at<=NEW.entered
    ORDER BY t.starts_at DESC LIMIT 1;
  ELSIF OLD.exited IS NOT NULL OR NEW.tariff_id<>OLD.tariff_id THEN
    RAISE EXCEPTION 'Receipt and entry tariff are immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_stay BEFORE INSERT OR UPDATE ON parkify.stays
FOR EACH ROW EXECUTE FUNCTION parkify.guard_stay();

CREATE FUNCTION parkify.reject_tariff_edit() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Insert a new effective date instead' USING ERRCODE='23514';
END $$;
CREATE TRIGGER tariff_history BEFORE UPDATE OR DELETE ON parkify.tariffs
FOR EACH ROW EXECUTE FUNCTION parkify.reject_tariff_edit();

ALTER TABLE parkify.lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE parkify.tariffs ENABLE ROW LEVEL SECURITY;