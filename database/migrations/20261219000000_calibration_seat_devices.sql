-- Calibration: one seat per person, on any device.
--
-- A seat could only be found again from the token on the phone that took it:
-- another phone, another browser or a cleared one got a new, empty seat, and
-- the cupper's scores looked lost. Now:
--   1. A seat keeps a token per device. The first stays on the seat row
--      (calibration_participants.token_hash); later devices are listed here.
--   2. A seat taken while signed in to WAQC records the user, staff and
--      client portal alike (profile_id only ever held staff), so the same
--      login finds it again on any device.

-- ── 1. More devices on a seat ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.calibration_participant_tokens (
  -- SHA-256 of the bearer token the device holds.
  token_hash      text PRIMARY KEY,
  participant_id  uuid NOT NULL REFERENCES public.calibration_participants(id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calibration_participant_tokens_participant
  ON public.calibration_participant_tokens (participant_id);

-- Service role only, like the other calibration tables.
ALTER TABLE public.calibration_participant_tokens ENABLE ROW LEVEL SECURITY;

-- ── 2. The WAQC user behind a seat ────────────────────────────────────────
ALTER TABLE public.calibration_participants
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Staff seats already know their user: profiles.id is the auth user.
UPDATE public.calibration_participants
   SET user_id = profile_id
 WHERE user_id IS NULL AND profile_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_calibration_participants_user
  ON public.calibration_participants (session_id, user_id) WHERE user_id IS NOT NULL;
