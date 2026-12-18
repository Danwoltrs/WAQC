-- Calibration lots: the farm, the producer and the altitude (metres above sea
-- level), for the guests' lot view, the TV, the report and the sample cards.
-- Varieties stay in `variety`, comma separated, now picked from a list.
-- Until this runs the app reads and saves lots without the three.

ALTER TABLE public.calibration_samples
  ADD COLUMN IF NOT EXISTS farm      text,
  ADD COLUMN IF NOT EXISTS producer  text,
  -- "1250", or a range "1100–1250"; see src/lib/calibration/sample-fields.ts.
  ADD COLUMN IF NOT EXISTS altitude  text;
