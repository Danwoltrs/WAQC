-- 20261216000000_calibration_sessions.sql
--
-- Calibration mode: an open cupping with buyers and exporters (Dunkin, Ahold,
-- the exporters behind the lots). Wolthers sets the session up and grades the
-- green beforehand or with the guests watching; everyone at the table scans a
-- sample card's QR code with a phone and cups every sample of the session, no
-- login needed. At the end the session reveals charts of what the table found.
--
-- These lots are NOT `samples` rows on purpose. A samples row is a contract
-- lot: it feeds billing (qc_billing_feed), finance views, certificates,
-- reports and the sys mirror (shipment_samples.waqc_ref). A calibration lot is
-- none of those, so it lives in its own tables and cannot leak into them.
--
-- Access: RLS is on for every table. The guest pages never touch these tables
-- with their own key: every read and write goes through /api/calibrate/*,
-- which uses the service role and checks the guest's token. Staff screens go
-- through /api/calibration/*, also service role, behind a staff check. The
-- SELECT policies below only let staff read directly (SQL editor, ad hoc
-- tools); nothing else is granted.
--
-- Guest tokens and account sign-in links are stored as SHA-256 hashes only.
--
-- Paste-safe for the Supabase editor. Safe to run twice.

BEGIN;

-- ── 1. Sessions ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.calibration_sessions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The public code in every QR link (/calibrate/<code>). Unguessable: the
  -- code IS the invitation to the table.
  code              text NOT NULL UNIQUE,
  title             text NOT NULL,
  session_date      date NOT NULL DEFAULT CURRENT_DATE,
  location          text,
  laboratory_id     uuid REFERENCES public.laboratories(id) ON DELETE SET NULL,
  -- draft: being set up, guests cannot join yet
  -- open: guests join and cup
  -- revealed: results are shown to the table; scores are still editable
  -- closed: read-only; results stay visible
  status            text NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'open', 'revealed', 'closed')),
  -- Blind: cards and guest tabs show only the sample number until reveal.
  blind             boolean NOT NULL DEFAULT false,
  cups_per_sample   smallint NOT NULL DEFAULT 5 CHECK (cups_per_sample BETWEEN 1 AND 10),
  -- Snapshot of the cupping form at creation: {source, source_id, name,
  -- attributes: AttributeWithScale[], defects: TaintFaultDefect[]}. A later
  -- template edit never changes a past calibration.
  form              jsonb NOT NULL,
  -- Show the green grading to the guests before reveal (grading done with
  -- them looking). Never before reveal in a blind session.
  show_grading      boolean NOT NULL DEFAULT false,
  default_locale    text NOT NULL DEFAULT 'en' CHECK (default_locale IN ('en', 'pt', 'zh', 'ja')),
  notes             text,
  created_by        uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  opened_at         timestamptz,
  revealed_at       timestamptz,
  closed_at         timestamptz,
  deleted_at        timestamptz
);

CREATE INDEX IF NOT EXISTS idx_calibration_sessions_date
  ON public.calibration_sessions (session_date DESC) WHERE deleted_at IS NULL;

-- ── 2. Companies at the table ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.calibration_session_companies (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    uuid NOT NULL REFERENCES public.calibration_sessions(id) ON DELETE CASCADE,
  -- A company from the register when there is one; the name is always kept.
  company_id    uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  name          text NOT NULL,
  role          text NOT NULL DEFAULT 'buyer'
                CHECK (role IN ('buyer', 'roaster', 'importer', 'exporter', 'producer', 'other')),
  display_order smallint NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calibration_session_companies_session
  ON public.calibration_session_companies (session_id);

-- ── 3. Lots on the table ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.calibration_samples (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id       uuid NOT NULL REFERENCES public.calibration_sessions(id) ON DELETE CASCADE,
  -- 1-based table order; the number printed big on the card.
  position         smallint NOT NULL CHECK (position >= 1),
  name             text NOT NULL,
  origin           text,
  region           text,
  exporter         text,
  -- Seller's lot / contract / sample reference, as the table knows it.
  reference        text,
  variety          text,
  process          text,
  crop_year        text,
  screen           text,
  quality          text,
  notes            text,
  -- Green grading by Wolthers: {moisture, water_activity, density, color,
  -- screens: {sieve: pct}, defects: {name: count}, defect_template,
  -- primary, secondary, total, quakers, roast_notes, notes, graded_by,
  -- graded_at}. Shape is owned by src/lib/calibration/grading.ts.
  grading          jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX IF NOT EXISTS idx_calibration_samples_session
  ON public.calibration_samples (session_id, position);

-- ── 4. Optional guest accounts (passwordless, email-verified) ─────────────
-- Not auth.users: that table is shared with sys.wolthers.com, and a guest who
-- only wants their cupping history must not become a pending sys login.
CREATE TABLE IF NOT EXISTS public.calibration_accounts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name  text,
  locale        text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'pt', 'zh', 'ja')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

-- One row per emailed sign-in link and per signed-in browser.
--   kind 'link'    : the token in the emailed link, single use, 30 minutes.
--   kind 'session' : the cookie a verified browser holds, 180 days.
-- pending_participant_ids: the guest rows the browser asked to attach when it
-- requested the link; attached only once the email is verified.
CREATE TABLE IF NOT EXISTS public.calibration_account_tokens (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id               uuid REFERENCES public.calibration_accounts(id) ON DELETE CASCADE,
  email                    text NOT NULL,
  kind                     text NOT NULL CHECK (kind IN ('link', 'session')),
  token_hash               text NOT NULL UNIQUE,
  pending_participant_ids  uuid[] NOT NULL DEFAULT '{}',
  locale                   text,
  next_path                text,
  expires_at               timestamptz NOT NULL,
  used_at                  timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calibration_account_tokens_email
  ON public.calibration_account_tokens (email, created_at DESC);

-- ── 5. People at the table ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.calibration_participants (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id         uuid NOT NULL REFERENCES public.calibration_sessions(id) ON DELETE CASCADE,
  display_name       text NOT NULL,
  company_name       text,
  session_company_id uuid REFERENCES public.calibration_session_companies(id) ON DELETE SET NULL,
  -- Joined while signed in to WAQC as staff: the Wolthers reference cupper.
  is_host            boolean NOT NULL DEFAULT false,
  profile_id         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  account_id         uuid REFERENCES public.calibration_accounts(id) ON DELETE SET NULL,
  locale             text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'pt', 'zh', 'ja')),
  -- SHA-256 of the bearer token the guest's phone holds.
  token_hash         text NOT NULL UNIQUE,
  -- Preferred lots, best first: calibration_samples ids.
  preference_order   uuid[] NOT NULL DEFAULT '{}',
  preference_note    text,
  joined_at          timestamptz NOT NULL DEFAULT now(),
  last_seen_at       timestamptz NOT NULL DEFAULT now(),
  removed_at         timestamptz
);

CREATE INDEX IF NOT EXISTS idx_calibration_participants_session
  ON public.calibration_participants (session_id);
CREATE INDEX IF NOT EXISTS idx_calibration_participants_account
  ON public.calibration_participants (account_id) WHERE account_id IS NOT NULL;

-- ── 6. Scores: one row per participant per lot ────────────────────────────
CREATE TABLE IF NOT EXISTS public.calibration_scores (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      uuid NOT NULL REFERENCES public.calibration_sessions(id) ON DELETE CASCADE,
  sample_id       uuid NOT NULL REFERENCES public.calibration_samples(id) ON DELETE CASCADE,
  participant_id  uuid NOT NULL REFERENCES public.calibration_participants(id) ON DELETE CASCADE,
  -- {attribute name: value} for the session form's attributes.
  attributes      jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Sum of the numeric attributes, computed by the server on save.
  total           numeric(6,2),
  -- Per-cup defects: [{cup: 1, defect: "Phenolic", intensity: 2}]. One
  -- defect per cup at most; a clean cup has no entry.
  cup_defects     jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Flavour-wheel paths, each 1-3 strings (src/lib/cva/flavor-wheel-data.ts).
  descriptors     jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sample_id, participant_id)
);

CREATE INDEX IF NOT EXISTS idx_calibration_scores_session
  ON public.calibration_scores (session_id);

-- ── 7. updated_at ─────────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS calibration_sessions_updated_at ON public.calibration_sessions;
CREATE TRIGGER calibration_sessions_updated_at
  BEFORE UPDATE ON public.calibration_sessions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS calibration_samples_updated_at ON public.calibration_samples;
CREATE TRIGGER calibration_samples_updated_at
  BEFORE UPDATE ON public.calibration_samples
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS calibration_scores_updated_at ON public.calibration_scores;
CREATE TRIGGER calibration_scores_updated_at
  BEFORE UPDATE ON public.calibration_scores
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ── 8. RLS: service role for the app, read-only for staff ─────────────────
ALTER TABLE public.calibration_sessions           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calibration_session_companies  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calibration_samples            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calibration_participants       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calibration_scores             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calibration_accounts           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calibration_account_tokens     ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS calibration_sessions_staff_read ON public.calibration_sessions;
CREATE POLICY calibration_sessions_staff_read ON public.calibration_sessions
  FOR SELECT TO authenticated USING (public.waqc_is_staff());

DROP POLICY IF EXISTS calibration_session_companies_staff_read ON public.calibration_session_companies;
CREATE POLICY calibration_session_companies_staff_read ON public.calibration_session_companies
  FOR SELECT TO authenticated USING (public.waqc_is_staff());

DROP POLICY IF EXISTS calibration_samples_staff_read ON public.calibration_samples;
CREATE POLICY calibration_samples_staff_read ON public.calibration_samples
  FOR SELECT TO authenticated USING (public.waqc_is_staff());

DROP POLICY IF EXISTS calibration_participants_staff_read ON public.calibration_participants;
CREATE POLICY calibration_participants_staff_read ON public.calibration_participants
  FOR SELECT TO authenticated USING (public.waqc_is_staff());

DROP POLICY IF EXISTS calibration_scores_staff_read ON public.calibration_scores;
CREATE POLICY calibration_scores_staff_read ON public.calibration_scores
  FOR SELECT TO authenticated USING (public.waqc_is_staff());

-- calibration_accounts and calibration_account_tokens: no policy at all.
-- Emails and token hashes are read by the service role only.

-- ── 9. Renumber a session's lots in one statement ─────────────────────────
-- The (session_id, position) unique key is DEFERRABLE INITIALLY DEFERRED, so
-- swapping two positions in one UPDATE is checked at commit, not per row.
-- p_ids must list every lot of the session, in the new order.
CREATE OR REPLACE FUNCTION public.calibration_reorder_samples(p_session uuid, p_ids uuid[])
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  UPDATE public.calibration_samples s
     SET position = o.ord
    FROM unnest(p_ids) WITH ORDINALITY AS o(id, ord)
   WHERE s.id = o.id
     AND s.session_id = p_session;
$$;

REVOKE EXECUTE ON FUNCTION public.calibration_reorder_samples(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calibration_reorder_samples(uuid, uuid[]) TO service_role;

COMMIT;

-- Verify (run separately):
-- SELECT table_name FROM information_schema.tables
--  WHERE table_schema = 'public' AND table_name LIKE 'calibration_%' ORDER BY 1;
-- Expected: 7 rows.
