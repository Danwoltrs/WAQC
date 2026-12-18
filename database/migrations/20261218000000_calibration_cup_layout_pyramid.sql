-- Calibration: a fifth way the cups can stand on the table.
--   pyramid  two lines across, the other way up from two_rows: the odd cup
--            in the second line (2 over 3)
-- The column's CHECK was declared inline, so Postgres named it
-- calibration_sessions_cup_layout_check.

ALTER TABLE public.calibration_sessions
  DROP CONSTRAINT IF EXISTS calibration_sessions_cup_layout_check;

ALTER TABLE public.calibration_sessions
  ADD CONSTRAINT calibration_sessions_cup_layout_check
    CHECK (cup_layout IN ('row', 'two_rows', 'pyramid', 'column', 'triangle'));
