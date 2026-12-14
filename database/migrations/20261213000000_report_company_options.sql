-- Company picker for the Reports page: every company that appears on a
-- certificate as client, importer or roaster, with role flags and certificate
-- counts over the last 3 / 6 / 12 months.
-- A roaster counts only when it is also the client or importer on that sample,
-- or the client shares certificates with all parties (qc_client_settings).
BEGIN;

CREATE OR REPLACE FUNCTION public.report_company_options()
RETURNS TABLE (
  company_id uuid,
  display_name text,
  is_qc_client boolean,
  has_client_role boolean,
  has_importer_role boolean,
  has_roaster_role boolean,
  certs_3m int,
  certs_6m int,
  certs_12m int
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH base AS (
    SELECT c.id AS cert_id, c.created_at, s.client_id, s.importer_id, s.roaster_id, s.laboratory_id
    FROM certificates c
    JOIN samples s ON s.id = c.sample_id
    WHERE s.deleted_at IS NULL
  ),
  roles AS (
    SELECT cert_id, created_at, client_id AS company_id, 'client' AS role
    FROM base WHERE client_id IS NOT NULL
    UNION ALL
    SELECT cert_id, created_at, importer_id, 'importer'
    FROM base WHERE importer_id IS NOT NULL
    UNION ALL
    SELECT b.cert_id, b.created_at, b.roaster_id, 'roaster'
    FROM base b
    WHERE b.roaster_id IS NOT NULL
      AND ( b.roaster_id = b.client_id
            OR b.roaster_id = b.importer_id
            OR EXISTS (
              SELECT 1 FROM qc_client_settings q
              WHERE q.company_id = b.client_id
                AND q.laboratory_id = b.laboratory_id
                AND q.certificates_to_all_parties
            ) )
  ),
  agg AS (
    SELECT
      r.company_id,
      bool_or(r.role = 'client')   AS has_client_role,
      bool_or(r.role = 'importer') AS has_importer_role,
      bool_or(r.role = 'roaster')  AS has_roaster_role,
      COUNT(DISTINCT r.cert_id) FILTER (WHERE r.created_at >= now() - interval '3 months')::int  AS certs_3m,
      COUNT(DISTINCT r.cert_id) FILTER (WHERE r.created_at >= now() - interval '6 months')::int  AS certs_6m,
      COUNT(DISTINCT r.cert_id) FILTER (WHERE r.created_at >= now() - interval '12 months')::int AS certs_12m
    FROM roles r
    GROUP BY r.company_id
  )
  SELECT
    co.id AS company_id,
    COALESCE(NULLIF(btrim(co.fantasy_name), ''), co.name) AS display_name,
    COALESCE(co.is_qc_client, false) AS is_qc_client,
    a.has_client_role,
    a.has_importer_role,
    a.has_roaster_role,
    a.certs_3m,
    a.certs_6m,
    a.certs_12m
  FROM agg a
  JOIN companies co ON co.id = a.company_id
  -- 'W&A QC' is our own record, not a company anyone reports on.
  WHERE COALESCE(NULLIF(btrim(co.fantasy_name), ''), co.name) <> 'W&A QC'
  ORDER BY a.certs_12m DESC, display_name;
$$;

REVOKE EXECUTE ON FUNCTION public.report_company_options() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_company_options() TO authenticated;

COMMIT;

-- Checks to run after applying:
-- 1. Should match the 2026-12-13 preview, except roaster rows from clients with sharing off.
-- SELECT * FROM report_company_options() LIMIT 40;
-- 2. Expect no FK on client_id to a dropped clients table. If one points elsewhere than companies, stop and report.
-- SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'report_recipients'::regclass AND contype = 'f';
