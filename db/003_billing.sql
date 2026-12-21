-- Old tickets retain their original one-minute threshold and no daily cap.
ALTER TABLE parkify.tariffs
  ADD COLUMN policy text NOT NULL DEFAULT 'hourly_v1',
  ADD COLUMN grace_minutes integer,
  ADD COLUMN daily_cap_paise integer,
  ADD CONSTRAINT valid_billing_policy CHECK (
    (policy='hourly_v1' AND grace_minutes IS NULL AND daily_cap_paise IS NULL)
    OR (policy='hourly_v2' AND grace_minutes IS NOT NULL AND grace_minutes BETWEEN 0 AND 59
        AND daily_cap_paise IS NOT NULL AND daily_cap_paise BETWEEN first_paise AND 10000000)
  );