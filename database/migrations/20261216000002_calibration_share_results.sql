-- Calibration: who sees whose results. Off (the default) is a personal
-- calibration: each guest sees their own scores against the table and the
-- Wolthers reference, and other cuppers by company only. On, everyone at the
-- table agreed to share: guests see each cupper by name, attribute by
-- attribute, on their phone and in their PDF.

ALTER TABLE public.calibration_sessions
  ADD COLUMN IF NOT EXISTS share_results boolean NOT NULL DEFAULT false;
