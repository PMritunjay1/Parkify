-- Local example based on the old startup inventory. No staff credentials.
INSERT INTO parkify.lots(name) VALUES ('Main Lot A'),('Overflow Lot B'),('Economy Lot C');
INSERT INTO parkify.bays (code,lot,kind)
SELECT prefix || n, lot,
  CASE WHEN n <= 40 THEN 'Motorcycle' WHEN n <= 70 THEN 'Compact' WHEN n<=95 THEN 'Large' ELSE 'Auto' END
FROM (VALUES ('A','Main Lot A'),('B','Overflow Lot B'),('C','Economy Lot C')) AS lots(prefix,lot)
CROSS JOIN generate_series(1,100) AS n;
