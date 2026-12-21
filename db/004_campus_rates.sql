-- Activate after the API supports both pricing versions. Copy the current
-- hourly prices and one-time penalties without changing earlier tariff IDs.
INSERT INTO parkify.tariffs(kind,starts_at,first_paise,next_paise,lost_paise,policy,grace_minutes,daily_cap_paise)
SELECT DISTINCT ON (kind) kind,statement_timestamp(),first_paise,next_paise,lost_paise,
 'hourly_v2',10,CASE kind WHEN 'Motorcycle' THEN 4000 WHEN 'Compact' THEN 10000 WHEN 'Large' THEN 20000 END
FROM parkify.tariffs
WHERE starts_at<=statement_timestamp()
ORDER BY kind,starts_at DESC;