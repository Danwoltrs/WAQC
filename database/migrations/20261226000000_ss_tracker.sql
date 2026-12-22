-- Migration 20261226000000: SS tracker tables and the "PSS and SS" client setting
--
-- The SS tracker page follows each PSS contract until its shipment sample (SS)
-- is received. It needs three small tables and one client flag:
--   qc_client_settings.track_ss  the client is followed on the tracker
--   ss_tracker_rows              one row per tracker row: the stuffing fact
--                                (date, time, place, who confirmed it), the
--                                chosen next step, and the closed state
--   ss_requests                  every stuffing / send-SS email asked of the
--                                shipper (its nth request, thread ids for the
--                                reply matcher, sandbox sends flagged)
--   ss_events                    audit trail of the changes on a row
--
-- Actor columns are plain uuid without a foreign key to profiles: an FK to
-- that table takes locks on a table every live request reads. The tables are
-- written only by service-role routes; staff may read.
--
-- DDL only, every statement is idempotent, so a re-paste after a lock timeout
-- is safe.
--
-- lock_timeout: it alters qc_client_settings and adds FKs to samples and
-- laboratories. Rather than queue behind a long transaction, give up after 5s;
-- re-paste when it is quiet.

begin;

set lock_timeout = '5s';

alter table public.qc_client_settings
  add column if not exists track_ss boolean not null default false;

create table if not exists public.ss_tracker_rows (
  row_key text primary key,
  contract_key text not null,
  shipment_id uuid null,
  laboratory_id uuid null references public.laboratories(id),
  stuffing_date date null,
  stuffing_time text null,
  stuffing_place text null,
  stuffing_source text null check (stuffing_source in ('typed','reply','paste')),
  confirmed_by uuid null,
  confirmed_at timestamptz null,
  next_step text null check (next_step in ('collect','send')),
  next_step_by uuid null,
  next_step_at timestamptz null,
  closed_reason text null,
  closed_by uuid null,
  closed_at timestamptz null,
  kept_open_at timestamptz null,
  updated_at timestamptz not null default now()
);

create table if not exists public.ss_requests (
  id uuid primary key default gen_random_uuid(),
  row_key text not null,
  contract_key text not null,
  shipment_id uuid null,
  pss_sample_id uuid not null references public.samples(id),
  kind text not null check (kind in ('stuffing','send_ss')),
  nth int not null check (nth >= 1),
  batch_id uuid not null,
  email_message_id uuid null,
  to_recipients text[] not null,
  cc_recipients text[] not null default '{}',
  subject text not null,
  lang text not null check (lang in ('en','pt')),
  graph_conversation_id text null,
  internet_message_id text null,
  sandbox boolean not null default false,
  sent_by uuid not null,
  sent_at timestamptz not null default now()
);

create index if not exists idx_ss_requests_row_kind
  on public.ss_requests (row_key, kind);

create table if not exists public.ss_events (
  id uuid primary key default gen_random_uuid(),
  row_key text not null,
  kind text not null check (kind in ('stuffing_set','next_set','closed','reopened','ss_matched')),
  payload jsonb not null default '{}',
  actor uuid null,
  at timestamptz not null default now()
);

create index if not exists idx_ss_events_row
  on public.ss_events (row_key);

alter table public.ss_tracker_rows enable row level security;
drop policy if exists ss_tracker_rows_staff_read on public.ss_tracker_rows;
create policy ss_tracker_rows_staff_read on public.ss_tracker_rows
  for select to authenticated using (public.waqc_is_staff());

alter table public.ss_requests enable row level security;
drop policy if exists ss_requests_staff_read on public.ss_requests;
create policy ss_requests_staff_read on public.ss_requests
  for select to authenticated using (public.waqc_is_staff());

alter table public.ss_events enable row level security;
drop policy if exists ss_events_staff_read on public.ss_events;
create policy ss_events_staff_read on public.ss_events
  for select to authenticated using (public.waqc_is_staff());

commit;
