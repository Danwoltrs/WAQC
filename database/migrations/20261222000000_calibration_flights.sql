-- Calibration flights: a session's lots split into rounds cupped one after
-- the other. Each lot belongs to a flight (1, 2, 3 ...); the session names
-- the flight on the table now. Guests see that flight and the ones before
-- it, rank each flight on its own, and the report shows a section a flight.
-- Lot numbers (position) do not change, so the printed cards still match.
-- Until this runs every lot is in flight 1, as before.

ALTER TABLE public.calibration_samples
  ADD COLUMN IF NOT EXISTS flight smallint NOT NULL DEFAULT 1;

ALTER TABLE public.calibration_sessions
  ADD COLUMN IF NOT EXISTS active_flight smallint NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calibration_samples_flight_check') THEN
    ALTER TABLE public.calibration_samples
      ADD CONSTRAINT calibration_samples_flight_check CHECK (flight BETWEEN 1 AND 99);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calibration_sessions_active_flight_check') THEN
    ALTER TABLE public.calibration_sessions
      ADD CONSTRAINT calibration_sessions_active_flight_check CHECK (active_flight BETWEEN 1 AND 99);
  END IF;
END $$;
