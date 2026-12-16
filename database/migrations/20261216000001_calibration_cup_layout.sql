-- Calibration: up to 12 cups per lot, and how the cups stand on the table, so
-- the phone shows them in the same arrangement the cupper sees in front of them.
--   row       sideways: one line across
--   two_rows  two lines across, the first one holding the odd cup
--   column    upright: one line going away from the cupper
--   triangle  rows of 1, 2, 3, 4 ... from the apex

ALTER TABLE public.calibration_sessions
  DROP CONSTRAINT IF EXISTS calibration_sessions_cups_per_sample_check;

ALTER TABLE public.calibration_sessions
  ADD CONSTRAINT calibration_sessions_cups_per_sample_check CHECK (cups_per_sample BETWEEN 1 AND 12);

ALTER TABLE public.calibration_sessions
  ADD COLUMN IF NOT EXISTS cup_layout text NOT NULL DEFAULT 'row'
    CHECK (cup_layout IN ('row', 'two_rows', 'column', 'triangle'));
