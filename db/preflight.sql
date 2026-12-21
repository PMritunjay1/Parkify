-- Supabase legacy audit. Return aggregate counts only.
SELECT
  (SELECT count(*) FROM public."ParkingLot") AS lots,
  (SELECT count(*) FROM public."ParkingSpot") AS bays,
  (SELECT count(*) FROM public."Ticket") AS tickets,
  (SELECT count(*) FROM public."Ticket" WHERE status='active') AS active,
  (SELECT count(*) FROM public."ParkingSpot" WHERE status='occupied') AS occupied,
  (SELECT count(*) FROM public."Payment") AS receipts,
  (SELECT count(*) FROM public."ContactMessage") AS messages,
  (SELECT count(*) FROM public."SystemUser") AS staff,
  (SELECT count(*) FROM public."Ticket" t JOIN public."Vehicle" v USING(vehicle_id)
    WHERE t.status='active' AND upper(translate(v.vehicle_number,' -',''))
    !~ '^([A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$') AS nonstandard,
  (SELECT count(*) FROM pg_namespace WHERE nspname='parkify') AS existing_schema,
  has_table_privilege('anon','public."SystemUser"','select') AS anon_access;