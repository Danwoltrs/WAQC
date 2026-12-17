-- Calibration guests: the report by email, and companies asking to register.

-- ── 1. The report by email ─────────────────────────────────────────────────
-- A guest may have the PDF emailed. The address is never stored: the phone
-- keeps it. Only when the last email went out, so a seat cannot be used to
-- send mail in a loop.
ALTER TABLE public.calibration_participants
  ADD COLUMN IF NOT EXISTS report_emailed_at timestamptz;

-- ── 2. "Register your company" ────────────────────────────────────────────
-- A guest's request, reviewed by Wolthers staff on the session page. Linking
-- it to a client in the register also links the company on the table's list.
CREATE TABLE IF NOT EXISTS public.calibration_company_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      uuid NOT NULL REFERENCES public.calibration_sessions(id) ON DELETE CASCADE,
  participant_id  uuid REFERENCES public.calibration_participants(id) ON DELETE SET NULL,
  company_name    text NOT NULL,
  country         text,
  role            text NOT NULL DEFAULT 'other'
                  CHECK (role IN ('buyer', 'roaster', 'importer', 'exporter', 'producer', 'other')),
  contact_name    text NOT NULL,
  email           text NOT NULL,
  phone           text,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'linked', 'declined')),
  company_id      uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  decided_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decided_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calibration_company_requests_session
  ON public.calibration_company_requests (session_id, created_at);

-- Contact details: no policy at all, read by the service role only (staff routes).
ALTER TABLE public.calibration_company_requests ENABLE ROW LEVEL SECURITY;
