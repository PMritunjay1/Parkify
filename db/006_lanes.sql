ALTER TABLE parkify.bays DROP CONSTRAINT bays_kind_check,
 ADD CHECK (kind IN ('Compact','Large','Motorcycle','Auto'));
ALTER TABLE parkify.tariffs DROP CONSTRAINT tariffs_kind_check,
 ADD CHECK (kind IN ('Compact','Large','Motorcycle','Auto'));
ALTER TABLE parkify.passes DROP CONSTRAINT passes_kind_check,
 ADD CHECK (kind IN ('Compact','Large','Motorcycle','Auto'));
-- Reclassify only unused space. Never relabel a historical or occupied bay.
WITH ranked AS (
 SELECT code,row_number() over(partition by lot order by length(code) desc,code desc) AS n
 FROM parkify.bays WHERE kind='Large' AND NOT closed
 AND NOT EXISTS(SELECT FROM parkify.stays WHERE bay=code)
)
UPDATE parkify.bays SET kind='Auto' WHERE code IN (SELECT code FROM ranked WHERE n<=5);

ALTER TABLE parkify.tariffs DROP CONSTRAINT valid_billing_policy,
 ADD COLUMN weekly_cap_paise int,
 ADD CONSTRAINT valid_billing_policy CHECK (
 (policy='hourly_v1' AND grace_minutes IS NULL AND daily_cap_paise IS NULL AND weekly_cap_paise IS NULL)
 OR (grace_minutes IS NOT NULL AND grace_minutes BETWEEN 0 AND 59 AND (
 (policy='hourly_v2' AND daily_cap_paise IS NOT NULL AND daily_cap_paise BETWEEN first_paise AND 10000000 AND weekly_cap_paise IS NULL)
 OR (policy='weekly' AND daily_cap_paise IS NULL AND weekly_cap_paise IS NOT NULL AND weekly_cap_paise BETWEEN first_paise AND 10000000)))
 );
INSERT INTO parkify.tariffs(kind,starts_at,first_paise,next_paise,lost_paise,policy,grace_minutes,weekly_cap_paise) VALUES
 ('Motorcycle',statement_timestamp(),1000,500,10000,'weekly',10,28000),
 ('Auto',statement_timestamp(),1500,800,15000,'weekly',10,42000),
 ('Compact',statement_timestamp(),2500,1200,25000,'weekly',10,70000),
 ('Large',statement_timestamp(),5000,2500,50000,'weekly',10,140000);

ALTER TABLE parkify.stays ADD COLUMN demo boolean NOT NULL DEFAULT false,
 ADD CHECK(NOT demo OR (exited IS NOT NULL AND received=0));
CREATE TABLE parkify.upi (
 qr text PRIMARY KEY, stay uuid NOT NULL REFERENCES parkify.stays,
 amount int NOT NULL CHECK(amount>0), image text NOT NULL,
 expires timestamptz NOT NULL, payment text UNIQUE, cancelled boolean NOT NULL DEFAULT false,
 CHECK(NOT cancelled OR payment IS NULL)
);
CREATE UNIQUE INDEX one_qr ON parkify.upi(stay) WHERE NOT cancelled;
ALTER TABLE parkify.upi ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON parkify.upi FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='parkify_api') THEN
 GRANT UPDATE(demo) ON parkify.stays TO parkify_api;
 GRANT SELECT,INSERT,UPDATE(payment,cancelled) ON parkify.upi TO parkify_api;
 CREATE POLICY runtime ON parkify.upi FOR ALL TO parkify_api USING(true) WITH CHECK(true);
 END IF;
END $$;