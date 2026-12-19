-- Calibration: a guest who emails themselves the report leaves that address
-- on their seat. When they later open a calibration account with the same
-- email (the sign-in link proves it is theirs), every such cupping joins
-- their history, wherever they cupped. Until this runs, the report email
-- still sends; the address just is not kept.

ALTER TABLE public.calibration_participants
  ADD COLUMN IF NOT EXISTS report_email text;

CREATE INDEX IF NOT EXISTS calibration_participants_report_email_idx
  ON public.calibration_participants (report_email)
  WHERE report_email IS NOT NULL AND account_id IS NULL;
