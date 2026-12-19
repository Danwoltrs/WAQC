-- Calibration flight locks: staff close a flight once it has been cupped.
-- Guests still see a locked flight's lots, but its scores and its ranking
-- are final: the phone shows them read only and the server refuses changes.
-- Unlocking opens it again. Until this runs no flight can be locked.

ALTER TABLE public.calibration_sessions
  ADD COLUMN IF NOT EXISTS locked_flights smallint[] NOT NULL DEFAULT '{}';
