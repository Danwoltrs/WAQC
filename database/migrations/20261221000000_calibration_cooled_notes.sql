-- Calibration scores: what the cupper noticed as the cup cooled, kept apart
-- from their main note so the report can show how each lot held up.
-- Until this runs the app saves scores without it.

ALTER TABLE public.calibration_scores
  ADD COLUMN IF NOT EXISTS cooled_notes text;
