-- Migration 20261226000001: switch the SS tracker on for the first clients
--
-- Two pastes, run one after the other. Run 20261226000000 first.
--
-- Paste A is a preview: it lists the QC client settings whose company name
-- matches Ahold, Blaser or Dunkin. Read it before running Paste B and note any
-- row that is not a QC client of ours (for example a Blaser company that is not
-- the buyer); Paste B must not switch that one on.

-- Paste A (preview, changes nothing)
select qcs.company_id,
       qcs.laboratory_id,
       coalesce(c.fantasy_name, c.name) as client,
       l.name as lab
from public.qc_client_settings qcs
join public.companies c on c.id = qcs.company_id
join public.laboratories l on l.id = qcs.laboratory_id
where (coalesce(c.fantasy_name,'') || ' ' || c.name) ~* '(ahold|blaser|dunkin)'
order by 3, 4;

-- Paste B (apply): same predicate as Paste A. If Paste A showed a row that is
-- not a QC client of ours, add "and qcs.company_id <> '<that id>'" first.
-- Idempotent: rows already on are skipped.
update public.qc_client_settings qcs
set track_ss = true
from public.companies c
where c.id = qcs.company_id
  and (coalesce(c.fantasy_name,'') || ' ' || c.name) ~* '(ahold|blaser|dunkin)'
  and qcs.track_ss is distinct from true;
