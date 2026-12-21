-- Run once as owner, with old writers stopped, in a transaction.
-- Source is the FastAPI schema in public. Legacy timestamps must represent UTC.
-- Source rows remain untouched. No user credentials or payment assertions cross over.
LOCK TABLE public."ParkingLot", public."ParkingSpot", public."Vehicle", public."Ticket", public."Payment" IN SHARE MODE;
LOCK TABLE parkify.bays, parkify.stays IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM parkify.bays) OR EXISTS (SELECT FROM parkify.stays)
  THEN RAISE EXCEPTION 'Target must have empty bays and stays'; END IF;
  IF NOT EXISTS (SELECT FROM public."ParkingSpot")
  THEN RAISE EXCEPTION 'No source inventory'; END IF;
  IF EXISTS (
    SELECT FROM public."ParkingSpot" b
    LEFT JOIN public."ParkingLot" l ON l.lot_id=b.lot_id
    WHERE l.lot_id IS NULL OR length(b.spot_number) NOT BETWEEN 1 AND 40
      OR b.status IS DISTINCT FROM CASE WHEN EXISTS (
        SELECT FROM public."Ticket" t WHERE t.spot_id=b.spot_id AND t.status='active'
      ) THEN 'occupied' ELSE 'available' END
  ) THEN RAISE EXCEPTION 'Reconcile source inventory and occupancy'; END IF;
  IF EXISTS (
    SELECT FROM public."Ticket" t
    LEFT JOIN public."Vehicle" v ON t.vehicle_id=v.vehicle_id
    LEFT JOIN public."ParkingSpot" b ON b.spot_id=t.spot_id
    WHERE t.status='active' AND (
      t.exit_time IS NOT NULL OR b.spot_id IS NULL OR v.vehicle_id IS NULL
      OR v.vehicle_type IS DISTINCT FROM b.spot_size
      OR t.entry_time AT TIME ZONE 'UTC' > now()
      OR upper(translate(v.vehicle_number,' -','')) !~ '^([A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$'
      OR EXISTS (SELECT FROM public."Payment" p WHERE p.ticket_id=t.ticket_id)
    )
  ) THEN RAISE EXCEPTION 'Reconcile active tickets before import'; END IF;
END $$;

INSERT INTO parkify.lots(name) SELECT name FROM public."ParkingLot" ON CONFLICT DO NOTHING;
INSERT INTO parkify.bays(code,lot,kind)
SELECT b.spot_number,l.name,b.spot_size FROM public."ParkingSpot" b
JOIN public."ParkingLot" l USING(lot_id);
INSERT INTO parkify.staff(username,password_hash,role,enabled)
VALUES ('legacy-import','disabled','operator',false);
INSERT INTO parkify.stays(legacy_id,plate,bay,admitted_by,entry_key,entered)
SELECT t.ticket_id,upper(translate(v.vehicle_number,' -','')),b.spot_number,
  (SELECT id FROM parkify.staff WHERE username='legacy-import'),gen_random_uuid(),
  t.entry_time AT TIME ZONE 'UTC'
FROM public."Ticket" t JOIN public."Vehicle" v USING(vehicle_id)
JOIN public."ParkingSpot" b USING(spot_id)
WHERE t.status='active';
INSERT INTO parkify.audit(actor,action,subject)
SELECT admitted_by,'import',id::text FROM parkify.stays;