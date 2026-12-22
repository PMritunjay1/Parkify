-- Existing stays receive a number too. Keep the UUID as the QR and payment key.
ALTER TABLE parkify.stays
  ADD COLUMN ticket_number integer GENERATED ALWAYS AS IDENTITY
    (START WITH 10000000 MINVALUE 10000000 MAXVALUE 99999999 NO CYCLE),
  ADD CONSTRAINT stays_ticket_number_key UNIQUE (ticket_number),
  ADD CONSTRAINT stays_legacy_number_range
    CHECK (legacy_id NOT BETWEEN 10000000 AND 99999999);
