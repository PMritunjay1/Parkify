ALTER TABLE parkify.messages ADD COLUMN gate text CHECK(gate IN ('entry','exit'));
ALTER TABLE parkify.messages ADD COLUMN requested_by uuid REFERENCES parkify.staff(id);
ALTER TABLE parkify.messages ADD CHECK ((gate IS NULL)=(requested_by IS NULL));
CREATE INDEX open_gate_help ON parkify.messages(created_at) WHERE gate IS NOT NULL AND NOT resolved;