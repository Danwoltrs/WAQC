-- Calibration on a trip: a session knows its trip visit; label photos are kept with their lot.
BEGIN;

ALTER TABLE public.calibration_sessions
  ADD COLUMN IF NOT EXISTS trip_id uuid REFERENCES public.trips(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS trip_plan_item_id uuid REFERENCES public.trip_plan_items(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_calibration_sessions_trip_item
  ON public.calibration_sessions (trip_plan_item_id)
  WHERE trip_plan_item_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.calibration_sample_photos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES public.calibration_sessions(id) ON DELETE CASCADE,
  sample_id   uuid NOT NULL REFERENCES public.calibration_samples(id) ON DELETE CASCADE,
  path        text NOT NULL UNIQUE,
  position    smallint NOT NULL DEFAULT 1 CHECK (position >= 1),
  created_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calibration_sample_photos_sample
  ON public.calibration_sample_photos (sample_id, position);
CREATE INDEX IF NOT EXISTS idx_calibration_sample_photos_session
  ON public.calibration_sample_photos (session_id);

ALTER TABLE public.calibration_sample_photos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS calibration_sample_photos_staff_read ON public.calibration_sample_photos;
CREATE POLICY calibration_sample_photos_staff_read ON public.calibration_sample_photos
  FOR SELECT TO authenticated USING (public.waqc_is_staff());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('calibration-label-photos', 'calibration-label-photos', false, 10485760, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;

COMMIT;
