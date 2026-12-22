# SS tracker, Part 1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Samples → SS tracker page listing every approved-PSS contract shipment that still owes its shipment sample, with a hover summary, a drawer, stuffing-date and send-the-SS request emails counted 1st/2nd/3rd URGENT, a typed stuffing date, and We collect / They send.

**Architecture:** Pure derivation in `src/lib/ss-tracker/` turns loaded rows (WAQC samples, certificates, cupping, sys contracts and legs, tracker state) into `SsRow[]`. One staff-only GET route serves the rows; a POST route previews and sends request emails through the existing Graph `sendMail`; a PATCH route writes the stuffing fact, next step, close/reopen and SS matching. The page is a client component split into table, hover card, drawer and ask dialog. Part 2 (inbox reader) is a separate plan.

**Tech Stack:** Next.js 14 App Router, TypeScript, Supabase (service-role reads inside staff-gated routes), vitest + @testing-library/react, Tailwind tokens from `src/app/globals.css`, Microsoft Graph via `src/lib/graph/send.ts`.

**Spec:** `docs/superpowers/specs/2026-12-21-ss-tracker-stuffing-requests-design.md` (approved 2026-12-21). Mockup: `docs/superpowers/specs/prototypes/ss-tracker/Main.dc.html` (page, drawer, hover card) and `Ask.dc.html` (request email).

**Refinements found while planning (read with the spec):**
- A sys leg is cancelled when **`shipments.load_status = 'cancelled'`** (sys `shipments_load_status_check`, mig 0618: `pending`, `loaded`, `arrived`, `cancelled`, `delivered`; every sys rollup and commission query leaves cancelled legs out). The tracker drops a cancelled leg before rows, SS assignment and other legs; a contract whose every leg is cancelled finishes as `leg_cancelled` (Done: "Leg cancelled on sys"). A cancelled sys contract (`contracts.cancelled_at` not null) finishes as `contract_cancelled`. (Corrected in the final-review fix wave: this line first said sys had no cancelled state on a leg.)
- `shipments.shipment_month` is not a live column. Ship month for a sys row is the contract's `shipment_period_start` month, else the leg's ETD month; for a row with no leg, the PSS row's `shipment_month` text.
- **Reopen** sets `kept_open_at`; a kept-open row is never finished automatically again (except by SS received, contract cancelled or every sys leg cancelled).
- **Sandbox sends** (`MICROSOFT_GRAPH_TEST_RECIPIENT` set) are logged with `sandbox = true` and do **not** count towards 1st/2nd/3rd.

## Global Constraints

- The internal sample number never leaves the server: no query in this feature selects `samples.tracking_number`; no payload, email, CSV or file name contains it. Samples are named by certificate number, contracts by Wolthers nr / client ref.
- Company names through `companyDisplayName()` (`src/lib/contract-intake-mapping.ts`): fantasy name first.
- No emojis in the UI. No mock data in the app.
- Every real send: from `process.env.MICROSOFT_GRAPH_MAILBOX || 'qualitycontrol@wolthers.com'`, on behalf of the signed-in user (`senderEmail`/`senderName`), `saveToSentItems: true`, Cc always includes `HOUSE_CC` (`wolthers@wolthers.com`, from `resolve-panels.ts`). Sandbox: To = the test recipient, subject prefixed `[TEST] `, no Cc (as `send-unit.ts` does).
- Recipients prefill (spec D10): the shipper's external contacts with `routing_purposes` containing `qc_certificates` **or** `shipping_documents`, from `fetchOwnedContacts` for the PSS row's owner lab; never a fallback. Anderson may add/remove addresses by hand; every address must pass `isValidEmail` (`src/lib/html.ts`).
- Shipper = contract/sample shipper, unless empty or a T.B.I. placeholder (`'T.B.I.', 'T.B.I', 'TBI', 'TO BE INFORMED', ''`, compared trimmed upper-case), then the seller.
- Launch window: approved PSS certificate `issued_at >= '2026-11-01'`. Done tab keeps finished rows 30 days. A row with no sys leg finishes as "No SS received" 60 days after the end of its ship month. Logistics asks shown when within 14 days. "Ships soon" line when the nearest ETD is within 21 days.
- UI: Inter, 12 px table text, 32 px rows, one line per row with ellipsis, sticky header, table `min-width: 1240px`, drawer 400 px over the right of the table, hover card after 400 ms, radius tokens `--radius-container` 10px / `--radius-control` 6px / `--radius-badge` 4px, tables square, shared `PageHeader` (`src/components/layout/page-header.tsx`) and `Segmented` (`src/components/ui/segmented.tsx`).
- Date-only values (`'2026-12-20'`) are formatted without `new Date(...)` (no timezone shift). "Today" is the date in `America/Sao_Paulo`.
- Migrations: `database/migrations/`, idempotent, `set lock_timeout = '5s';`, RLS read policy `public.waqc_is_staff()`, no write policies (routes write with the service role). Daniel pastes the SQL; code that selects new columns is pushed only after he confirms it is applied.
- Files stay under ~500 lines each (house limit ~2000).
- Work in `/Users/danielwolthers/Documents/GitHub/WAQC-ss-tracker` on `feat/ss-tracker`. Commit per task. Do not push.

## Review Focus

1. **A date-only stuffing date or ETD shown a day early** in Brazil because it was parsed as UTC midnight. Expect `'2026-12-20'` → `20/12` everywhere. (Task 2: `formatDayMonth` test.)
2. **A double click on Send** sends two emails and logs two "3rd" requests. Expect the Send button disabled from click until the response. (Task 13: dialog test.)
3. **The same contract number typed differently** on two PSS rows (`' 40994/25'`, `'40994/25 '`, lower-case suffix) splits one contract into two rows. Expect one row. (Task 2: `contractKeyOf` test.)
4. **A shipper with no ticked contacts**: the composer opens with an empty To and the amber note; Send stays disabled until an address is added; nothing is filled in automatically. (Task 13: dialog test; Task 7: preview test `noTaggedContacts`.)
5. **Rows from another lab**: a user confined to Buenaventura must not send for, or change, a Santos row even if they post its row key. Expect 403. (Tasks 7 and 8: route tests.)

---

### Task 1: Database — tracker tables and the "PSS and SS" client setting

**Files:**
- Create: `database/migrations/20261226000000_ss_tracker.sql`
- Create: `database/migrations/20261226000001_ss_tracker_seed_clients.sql`

**Interfaces:**
- Produces (tables, used by every later task):
  - `qc_client_settings.track_ss boolean not null default false`
  - `ss_tracker_rows` — one row per tracker row: `row_key text primary key`, `contract_key text not null`, `shipment_id uuid null`, `laboratory_id uuid null references laboratories(id)`, `stuffing_date date null`, `stuffing_time text null`, `stuffing_place text null`, `stuffing_source text null check (stuffing_source in ('typed','reply','paste'))`, `confirmed_by uuid null references profiles(id)`, `confirmed_at timestamptz null`, `next_step text null check (next_step in ('collect','send'))`, `next_step_by uuid null references profiles(id)`, `next_step_at timestamptz null`, `closed_reason text null`, `closed_by uuid null references profiles(id)`, `closed_at timestamptz null`, `kept_open_at timestamptz null`, `updated_at timestamptz not null default now()`. (The spec's `ss_stuffing`; renamed because it holds more than the stuffing fact.)
  - `ss_requests` — `id uuid pk default gen_random_uuid()`, `row_key text not null`, `contract_key text not null`, `shipment_id uuid null`, `pss_sample_id uuid not null references samples(id)`, `kind text not null check (kind in ('stuffing','send_ss'))`, `nth int not null check (nth >= 1)`, `batch_id uuid not null`, `email_message_id uuid null`, `to_recipients text[] not null`, `cc_recipients text[] not null default '{}'`, `subject text not null`, `lang text not null check (lang in ('en','pt'))`, `graph_conversation_id text null`, `internet_message_id text null`, `sandbox boolean not null default false`, `sent_by uuid not null references profiles(id)`, `sent_at timestamptz not null default now()`; index on `(row_key, kind)`.
  - `ss_events` — `id uuid pk`, `row_key text not null`, `kind text not null check (kind in ('stuffing_set','next_set','closed','reopened','ss_matched'))`, `payload jsonb not null default '{}'`, `actor uuid null references profiles(id)`, `at timestamptz not null default now()`; index on `row_key`.

- [ ] **Step 1: Write `20261226000000_ss_tracker.sql`**: header comment (what and why, as the 20261118000001 migration does), `set lock_timeout = '5s';`, `alter table public.qc_client_settings add column if not exists track_ss boolean not null default false;`, the three `create table if not exists` above, `alter table … enable row level security;` on each, and for each a `drop policy if exists …; create policy <table>_staff_read on public.<table> for select to authenticated using (public.waqc_is_staff());`. Wrap in `begin; … commit;`.

- [ ] **Step 2: Write `20261226000001_ss_tracker_seed_clients.sql`** as two pastes, each its own statement block:
  - Paste A (preview): `select qcs.company_id, qcs.laboratory_id, coalesce(c.fantasy_name, c.name) as client, l.name as lab from qc_client_settings qcs join companies c on c.id = qcs.company_id join laboratories l on l.id = qcs.laboratory_id where coalesce(c.fantasy_name,'') || ' ' || c.name ~* '(ahold|blaser|dunkin)' order by 3, 4;`
  - Paste B (apply): the same `where` as an `update qc_client_settings set track_ss = true … ;` with a comment telling Daniel to run Paste A first and remove any row that is not a QC client (e.g. a Blaser company that is not the buyer).

- [ ] **Step 3: Hand the SQL to Daniel.** Paste both files' contents in the reply and wait for "applied" before Task 5's code is pushed (the code can be written and tested before).

- [ ] **Step 4: Commit**

```bash
git add database/migrations/20261226000000_ss_tracker.sql database/migrations/20261226000001_ss_tracker_seed_clients.sql
git commit -m "feat(ss-tracker): tables + PSS and SS client setting (SQL)"
```

---

### Task 2: Types, keys, shipper and dates (pure)

**Files:**
- Create: `src/lib/ss-tracker/types.ts`
- Create: `src/lib/ss-tracker/keys.ts`, `src/lib/ss-tracker/keys.test.ts`
- Create: `src/lib/ss-tracker/dates.ts`, `src/lib/ss-tracker/dates.test.ts`

**Interfaces:**
- Produces `types.ts`:

```ts
export type SsTab = 'ask' | 'waiting' | 'check' | 'pickups' | 'send' | 'done'
export type RequestKind = 'stuffing' | 'send_ss'
export type NextStep = 'collect' | 'send'
export type FinishReason = 'received' | 'closed' | 'contract_cancelled' | 'sailed_without_ss' | 'no_ss_received'
export interface PssHistoryItem { certificateNumber: string | null; rejected: boolean; cuppedOn: string | null; decidedOn: string | null; reason: string | null }
export interface RequestLogItem { kind: RequestKind; nth: number; sentAt: string; sentByName: string | null; to: string[]; viaPssEmail: boolean }
export interface StuffingFact { date: string; time: string | null; place: string | null; source: 'typed' | 'reply' | 'paste'; confirmedByName: string | null; confirmedAt: string }
export interface SsRow {
  rowKey: string; contractKey: string; shipmentId: string | null; pssSampleId: string; laboratoryId: string | null
  legIndex: number | null; legCount: number | null; linkedToSys: boolean
  shipMonth: string | null            // 'YYYY-MM' when known, else the raw PSS text
  contractLabel: string               // Wolthers nr, else the client's contract nr
  clientId: string | null; clientName: string; clientRef: string | null; sellerRef: string | null
  quality: string | null; shipperId: string | null; shipperName: string; bags: number | null
  containersExpected: number; ssReceived: number; ssRejected: number
  vessel: string | null; etd: string | null; etdActual: boolean; booking: string | null
  milestone: string | null; milestoneAt: string | null; logisticsAskedOn: string | null
  otherLegs: { rowKey: string; legIndex: number; etd: string | null; vessel: string | null }[]
  pss: PssHistoryItem[]; approvedOnNth: number
  stuffing: StuffingFact | null; nextStep: NextStep | null
  requests: RequestLogItem[]; nextNth: Record<RequestKind, number>
  tab: SsTab; finished: FinishReason | null; finishedOn: string | null; closedReason: string | null
}
export const LAUNCH_DATE = '2026-11-01'
export const DONE_DAYS = 30
export const NO_LEG_GRACE_DAYS = 60
export const LOGISTICS_ASK_DAYS = 14
export const SHIPS_SOON_DAYS = 21
```

- Produces `keys.ts`: `normalizeContractNr(nr: string | null | undefined): string | null` (trim, collapse inner whitespace, upper-case; empty → null); `contractKeyOf(s: { contract_id: string | null; client_id: string | null; buyer_contract_nr: string | null; qc_client_contract_nr: string | null; wolthers_contract_nr: string | null }): string | null` → `c:<contract_id>`, else `n:<client_id>:<first non-empty of buyer, qc_client, wolthers nr, normalized>`, else `null`; `rowKeyOf(contractKey: string, shipmentId: string | null): string` → `` `${contractKey}|${shipmentId ?? 'none'}` ``; `isTbiShipper(name: string | null | undefined): boolean`; `pickShipperId(shipperId: string | null, sellerId: string | null, nameOf: (id: string) => string | null): string | null`.
- Produces `dates.ts`: `todayInBrazil(now: Date): string` (`'YYYY-MM-DD'` via `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })`); `formatDayMonth(d: string | null): string` (`'2026-12-20'` or an ISO timestamp → `'20/12'`; for timestamps, the Brazil date); `daysBetween(from: string, to: string): number` (date-only, UTC arithmetic on `Date.UTC`); `addDays(d: string, n: number): string`; `monthKey(raw: string | null): string | null` (`/^(\d{4})-(\d{2})/` → `'YYYY-MM'`); `monthEnd(key: string): string`; `formatShipMonth(key: string | null): string` (`'2026-12'` → `'Dec 26'`; non-key text returned as is).

- [ ] **Step 1: Write the failing tests**

```ts
// keys.test.ts
expect(normalizeContractNr(' 40994/25 ')).toBe('40994/25')
expect(normalizeContractNr('ir0008750-1')).toBe('IR0008750-1')
expect(normalizeContractNr('   ')).toBeNull()
const base = { contract_id: null, client_id: 'cl1', buyer_contract_nr: null, qc_client_contract_nr: null, wolthers_contract_nr: null }
expect(contractKeyOf({ ...base, contract_id: 'k1' })).toBe('c:k1')
expect(contractKeyOf({ ...base, buyer_contract_nr: ' 4500012345' })).toBe(contractKeyOf({ ...base, buyer_contract_nr: '4500012345 ' }))
expect(contractKeyOf({ ...base, wolthers_contract_nr: '43163/26' })).toBe('n:cl1:43163/26')
expect(contractKeyOf(base)).toBeNull()
expect(rowKeyOf('c:k1', null)).toBe('c:k1|none')
expect(isTbiShipper(' t.b.i. ')).toBe(true)
expect(isTbiShipper('Mitsui')).toBe(false)
const names: Record<string, string> = { s1: 'T.B.I.', s2: 'Cooxupé' }
expect(pickShipperId('s1', 's2', (id) => names[id] ?? null)).toBe('s2')
expect(pickShipperId(null, 's2', (id) => names[id] ?? null)).toBe('s2')
```

```ts
// dates.test.ts
expect(formatDayMonth('2026-12-20')).toBe('20/12')
expect(formatDayMonth('2026-12-21T01:30:00Z')).toBe('20/12') // 22:30 on the 20th in Brazil
expect(todayInBrazil(new Date('2026-12-21T02:00:00Z'))).toBe('2026-12-20')
expect(daysBetween('2026-12-17', '2026-12-21')).toBe(4)
expect(monthKey('2026-12-01')).toBe('2026-12')
expect(monthKey('Dec/26')).toBeNull()
expect(monthEnd('2026-02')).toBe('2026-02-28')
expect(formatShipMonth('2026-12')).toBe('Dec 26')
expect(formatShipMonth('Dec/26')).toBe('Dec/26')
```

- [ ] **Step 2: Run and see them fail.** Run (first time in this worktree: `npm ci`): `npx vitest run src/lib/ss-tracker/` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** `types.ts`, `keys.ts`, `dates.ts` with the signatures above.
- [ ] **Step 4: Run** `npx vitest run src/lib/ss-tracker/` — Expected: PASS.
- [ ] **Step 5: Commit** `git add src/lib/ss-tracker && git commit -m "feat(ss-tracker): row keys, shipper pick, Brazil dates"`

---

### Task 3: Row derivation — inclusion, legs, containers, SS matching, finishing

**Files:**
- Create: `src/lib/ss-tracker/derive-rows.ts`, `src/lib/ss-tracker/derive-rows.test.ts`
- Create: `src/lib/ss-tracker/input.ts` (input shapes only)

**Interfaces:**
- Consumes: Task 2.
- Produces `input.ts` (what the loader of Task 5 fills):

```ts
export interface PssIn { id: string; contract_id: string | null; client_id: string | null; laboratory_id: string | null; seller_id: string | null; exporter_id: string | null; buyer_contract_nr: string | null; qc_client_contract_nr: string | null; wolthers_contract_nr: string | null; seller_contract_nr: string | null; quality_description: string | null; bag_count: number | null; container_count: number | null; shipment_month: string | null; created_at: string; seller_requests: { stuffing?: boolean; ssPerContainer?: boolean } | null }
export interface SsIn { id: string; contract_id: string | null; client_id: string | null; linked_pss_sample_id: string | null; buyer_contract_nr: string | null; qc_client_contract_nr: string | null; wolthers_contract_nr: string | null; container_nr: string | null; created_at: string }
export interface CertIn { sample_id: string; certificate_number: string | null; is_rejected: boolean; issued_at: string | null; violations: string[] }
export interface ContractIn { id: string; contract_number: string | null; buyer_reference: string | null; seller_reference: string | null; quality_description: string | null; volume_bags: number | null; shipment_period_start: string | null; cancelled_at: string | null; shipper_id: string | null; seller_id: string | null }
export interface LegIn { id: string; contract_id: string; vessel_name: string | null; booking_number: string | null; etd: string | null; etd_actual: string | null; transport_milestone: string | null; transport_milestone_at: string | null; load_status: string | null; ss_required: boolean; container_numbers: string[] }
export interface StateIn { row_key: string; stuffing_date: string | null; stuffing_time: string | null; stuffing_place: string | null; stuffing_source: 'typed' | 'reply' | 'paste' | null; confirmed_by_name: string | null; confirmed_at: string | null; next_step: 'collect' | 'send' | null; closed_reason: string | null; closed_at: string | null; kept_open_at: string | null }
export interface RequestIn { row_key: string; kind: 'stuffing' | 'send_ss'; nth: number; sent_at: string; sent_by_name: string | null; to_recipients: string[]; sandbox: boolean }
export interface PriorSellerEmailIn { sample_id: string; sent_at: string; to: string[] }
export interface TrackerInput {
  today: string
  pss: PssIn[]; ss: SsIn[]; certs: Map<string, CertIn>  // latest non-revoked certificate per sample id
  cuppedOn: Map<string, string>                          // sample id → last cupping_scores.created_at
  contracts: Map<string, ContractIn>; legs: LegIn[]
  trackedClientLabs: Set<string>                         // `${client_id}|${laboratory_id}` with track_ss
  companyName: (id: string | null) => string             // companyDisplayName, '' when unknown
  state: Map<string, StateIn>; requests: RequestIn[]; priorSellerEmails: PriorSellerEmailIn[]
  logisticsAsks: { shipment_id: string; requested_at: string }[]
}
```

- Produces `derive-rows.ts`: `export interface BaseRow extends Omit<SsRow, 'requests' | 'nextNth' | 'tab' | 'stuffing' | 'nextStep' | 'closedReason'> { firstLeg: boolean }` and `buildBaseRows(input: TrackerInput): BaseRow[]` — returns rows **not yet filtered** for the Done window (Task 4 does that) with `finished`/`finishedOn` set.

Rules (spec §1, with the refinements above):
1. Group live PSS rows by `contractKeyOf`; drop rows whose key is null. A group's **approved PSS** = the group member with a certificate that is not rejected, latest `issued_at`; no such member → no row. Its `issued_at < LAUNCH_DATE` → no row.
2. Included when `trackedClientLabs.has(client_id|laboratory_id)` of the approved PSS, or any leg of its contract has `ss_required`.
3. Legs: the contract's legs (from `contract_id`) sorted by `etd ?? etd_actual` (nulls last), then id; one row per leg (`legIndex` 1-based, `legCount`), else one row with `shipmentId: null`. `firstLeg` = legIndex 1 or no legs.
4. `containersExpected` = leg `container_numbers.length` (the loader merges `shipment_containers` numbers in), else PSS `container_count`, else 1; never below 1.
5. SS of the contract: SS whose `linked_pss_sample_id` is any PSS of the group, else same `contract_id`, else same contract key. Distinct by normalized container (`normalizeContainerNr` from `src/lib/portal/portal-containers.ts`; SS without a container each count once). An SS whose container is on a leg goes to that leg; the rest fill legs in order up to each leg's `containersExpected`, overflow to the last leg. `ssRejected` counts those whose certificate is rejected.
6. `pss` history: every PSS of the group, oldest first; `reason` = first of `violations`; `approvedOnNth` = 1-based position of the approved PSS.
7. Finish, first that applies: `ssReceived >= containersExpected` → `received` (on = latest assigned SS `created_at` date); contract `cancelled_at` → `contract_cancelled`; state `closed_at` → `closed`; unless `kept_open_at`: leg sailed (`transport_milestone` in `loaded_on_vessel`/`departed_awaiting_docs`, or `load_status` in `loaded`/`arrived`/`delivered`, or `etd_actual <= today`) → `sailed_without_ss` (on = `etd_actual ?? transport_milestone_at ?? today`); no leg and `monthKey(shipMonth)` known and `today > addDays(monthEnd, 60)` → `no_ss_received` (on = that date).
8. Display fields: `contractLabel` = sys `contract_number` ?? Wolthers nr ?? client nr; `clientRef` = sys `buyer_reference` ?? `qc_client_contract_nr` ?? `buyer_contract_nr`; `sellerRef` = sys `seller_reference` ?? `seller_contract_nr`; `quality` = sys `quality_description` ?? PSS `quality_description`; `bags` = PSS `bag_count` ?? sys `volume_bags`; shipper = `pickShipperId(contract.shipper_id ?? pss.exporter_id, contract.seller_id ?? pss.seller_id)`; `milestone` = `MILESTONE_LABEL` (portal-containers) of `transport_milestone`; `logisticsAskedOn` = latest `logisticsAsks` for the leg within `LOGISTICS_ASK_DAYS`; `otherLegs` = the contract's other rows.

- [ ] **Step 1: Write the failing tests** (a small `fixture()` builder in the test file; one `it` per rule):

```ts
it('drops a contract whose approved PSS was certified before the launch date')      // issued_at '2026-10-31' → []
it('includes an untracked client only when a leg has ss_required')
it('makes one row per sys leg, ordered by ETD, with legIndex/legCount')            // 3 legs → keys …|l1, …|l2, …|l3; legIndex 1..3
it('groups PSS rows typed with different spacing into one contract')               // ' 4500012345' + '4500012345 '
it('history lists rejected PSS first and says approved on the 3rd sample')         // approvedOnNth === 3, pss[0].certificateNumber 'R-SAG-011986/26'
it('assigns an SS by container to its leg and fills the rest in leg order')
it('counts a rejected SS as received and in ssRejected')
it('finishes as received when every container has an SS')
it('finishes a sailed leg without SS as sailed_without_ss on the ETD actual')
it('does not auto-finish a kept-open row')
it('finishes a no-leg row 60 days after its ship month as no_ss_received')        // shipMonth '2026-11', today '2027-01-30' → finished; '2027-01-29' → open
it('finishes as contract_cancelled when the sys contract is cancelled')
it('never puts a tracking number on a row')                                        // JSON.stringify(rows) has no 'tracking_number' and no /SAN-\d/
```

- [ ] **Step 2: Run** `npx vitest run src/lib/ss-tracker/derive-rows.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement `buildBaseRows`** following rules 1–8.
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): derive rows per leg, SS matching, finishing"`

---

### Task 4: Row status — counting, tabs, cells, sorting

**Files:**
- Create: `src/lib/ss-tracker/derive-status.ts`, `src/lib/ss-tracker/derive-status.test.ts`
- Create: `src/lib/ss-tracker/derive.ts` (exports `buildTrackerRows`)

**Interfaces:**
- Consumes: `BaseRow`, `TrackerInput` (Task 3).
- Produces: `buildTrackerRows(input: TrackerInput): SsRow[]` (sorted by `shipMonth`, then `etd`, then `contractLabel`; finished rows kept only when `daysBetween(finishedOn, today) <= DONE_DAYS`); `stuffingCellText(row: SsRow): { text: string; tone: 'default' | 'check' | 'muted' }`; `askedCellText(row: SsRow, today: string): { text: string; urgent: boolean }`; `ordinal(n: number): string` (`1st`, `2nd`, `3rd`, `4th` … `11th`, `12th`, `13th`, `21st`).

Rules:
- `requests` = the row's non-sandbox `RequestIn` (newest first) plus, on the `firstLeg` row only, one `viaPssEmail` item per kind when the **approved** PSS row has `seller_requests.stuffing` (kind `stuffing`) / `seller_requests.ssPerContainer` (kind `send_ss`) and a matching `priorSellerEmails` entry (its `sent_at`, `to`; `nth: 1`).
- `nextNth[kind]` = count of that kind in `requests` + 1.
- `tab`: finished → `done`; stuffing confirmed and no next step → `check`; next step `collect` → `pickups`; `send` → `send`; any `stuffing` request → `waiting`; else `ask`.
- Stuffing cell: confirmed → `20/12 · collect` / `· send` / `· collect or send?`; else milestone `empty_to_shipper` → `At shipper 20/12` (milestone date) muted; else `—` muted.
- Asked cell: no stuffing request → `Not asked`; else `<ordinal> · 17/12 (4 d)`; urgent when the last nth ≥ 3, text `3rd URGENT · 17/12`.

- [ ] **Step 1: Write the failing tests**

```ts
expect(ordinal(1)).toBe('1st'); expect(ordinal(3)).toBe('3rd'); expect(ordinal(11)).toBe('11th'); expect(ordinal(22)).toBe('22nd')
it('counts the PSS approval email as stuffing request 1 on the first leg only')   // leg 1 nextNth.stuffing === 2, leg 2 === 1
it('counts ssPerContainer in the PSS email as send_ss request 1')
it('ignores sandbox requests when counting')                                       // 2 sandbox + 1 real → nextNth.stuffing === 2
it('puts rows on the right tab')                                                    // one case per tab
it('shows a confirmed stuffing date with the next step')                           // '20/12 · collect'
it('marks the 3rd request urgent')                                                  // { text: '3rd URGENT · 17/12', urgent: true }
it('keeps Done rows for 30 days only')                                              // finishedOn 31 days ago → absent
it('sorts by ship month, then ETD, then contract')
```

- [ ] **Step 2: Run** `npx vitest run src/lib/ss-tracker/derive-status.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `derive-status.ts` and `derive.ts`.
- [ ] **Step 4: Run** `npx vitest run src/lib/ss-tracker/` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): request counting, tabs, cells"`

---

### Task 5: Loader and GET /api/ss-tracker

**Files:**
- Create: `src/lib/ss-tracker/load.ts`
- Create: `src/app/api/ss-tracker/route.ts`, `src/app/api/ss-tracker/route.test.ts`

**Interfaces:**
- Consumes: `TrackerInput`, `buildTrackerRows`.
- Produces: `loadTrackerInput(db: SupabaseClient, opts: { labId: string | null; today: string }): Promise<TrackerInput>`; `loadTrackerRows(db, opts): Promise<SsRow[]>` (= load + build). `GET /api/ss-tracker?lab=<id>` → `{ rows: SsRow[]; labId: string | null; readOnly: boolean; today: string }`.

Queries (service role; `.in()` lists through `selectInChunks` from `src/lib/supabase-in-chunks.ts`):
1. `certificates` `sample_id, certificate_number, is_rejected, issued_at, compliance_violations, override_comment, status, is_latest` where `is_latest = true`, `status <> 'revoked'`, `is_rejected = false`, `issued_at >= LAUNCH_DATE` → seed sample ids.
2. `samples` (PSS columns of `PssIn`, plus `sample_type`, `deleted_at`, `laboratory_id`) for those ids, `sample_type = 'pss'`, `deleted_at is null`, and `laboratory_id = labId` when set → seed contract keys; then all live PSS rows of those contracts (by `contract_id`, and by `client_id` + the contract numbers) for history. Never select `tracking_number`.
3. Certificates (as 1, any decision) and `cupping_scores` `sample_id, created_at` for every PSS loaded; `violations` = `rejectionViolations(is_rejected, compliance_violations, override_comment)` from `src/lib/reports/rejection-reasons.ts`.
4. SS rows: `samples` `sample_type = 'ss'`, `deleted_at is null`, where `linked_pss_sample_id in (pss ids)` or `contract_id in (contract ids)` or (`client_id in` + any contract nr column in the numbers); and their latest certificates.
5. sys: `contracts` (columns of `ContractIn`) by id; `shipments` `id, contract_id, vessel_name, booking_number, etd, etd_actual, transport_milestone, transport_milestone_at, load_status, ss_required, container_numbers, shipment_containers!shipment_containers_shipment_id_fkey(container:containers!shipment_containers_container_id_fkey(container_number))` by `contract_id` (merge both container sources, normalized, distinct); `shipment_status_requests` `shipment_id, requested_at` for those legs with `requested_at >= today − 14 d`.
6. `qc_client_settings` `company_id, laboratory_id` where `track_ss = true`; plus PSS rows of tracked clients not yet seeded are already covered by step 1.
7. `companies` `id, name, fantasy_name` for every client/shipper/seller id → `companyName`.
8. `ss_tracker_rows`, `ss_requests` (with `profiles.full_name` of `confirmed_by` / `sent_by` resolved by a second query) for the row keys' contract keys.
9. Prior seller emails: `email_messages` `sent_at, to_recipients, metadata` where `metadata->>source in ('batch_approval','sample_approval')`, `metadata->>side = 'seller'`, `metadata->>sample_id in (approved PSS ids)`, and `metadata->>sandbox` not `'true'` (the read `src/lib/approval-notification/prior-sends.ts` does).

Route: `createClient` from `@/lib/supabase-server` → `auth.getUser()` (401) → `isInternalStaff(server, user.id)` from `@/lib/auth/sample-access` (403) → `loadLabScope` + `resolveLabView(scope, searchParams.get('lab'))` (`@/lib/auth/lab-scope`) → service-role client (as `src/app/api/certificates/batch-send/route.ts` builds `admin()`) → `loadTrackerRows`. `today = todayInBrazil(new Date())`.

- [ ] **Step 1: Write the failing route tests** (mock `@/lib/supabase-server`, `@/lib/auth/sample-access`, `@/lib/auth/lab-scope` and `@/lib/ss-tracker/load` with `vi.mock`, as `src/app/api/samples/route.test.ts` does):

```ts
it('401 without a user')
it('403 for a portal client account')                                   // isInternalStaff → false
it('passes the resolved lab view to the loader and returns readOnly')  // ?lab=other → loader called with { labId: 'other' }, body.readOnly === true
it('never returns a tracking number')                                   // loader rows stringified: no 'tracking_number', no /SAN-\d/
```

- [ ] **Step 2: Run** `npx vitest run src/app/api/ss-tracker/route.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `load.ts` and `route.ts` (route exports `GET` only; helpers live in `load.ts` — `next build` rejects other exports from route files).
- [ ] **Step 4: Run** — Expected: PASS. Then `npx tsc --noEmit -p .` — Expected: no new errors in `src/lib/ss-tracker` or `src/app/api/ss-tracker`.
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): loader + GET route"`

---

### Task 6: Request email builder (EN/PT, subject, URGENT)

**Files:**
- Create: `src/lib/ss-tracker/email.ts`, `src/lib/ss-tracker/email.test.ts`

**Interfaces:**
- Produces:

```ts
export interface EmailContractLine { contract: string; sellerRef: string | null; buyerRef: string | null; quality: string | null; bags: number | null; vessel: string | null; etd: string | null }
export interface RequestEmailInput {
  kind: RequestKind; nth: number; lang: 'en' | 'pt'
  shipperName: string; clientName: string; greeting: string   // greeting from resolvePanel ('all' → "Dear all,")
  lines: EmailContractLine[]; today: string
  lab: { name: string; addressLines: string[] } | null       // send_ss only
  signatureHtml: string | null
}
export function buildRequestSubject(i: Pick<RequestEmailInput, 'kind' | 'nth' | 'shipperName' | 'clientName' | 'lines'>): string
export function buildRequestEmail(i: RequestEmailInput): { subject: string; text: string; html: string }
```

Copy fixed by the spec (§5):
- Subject stuffing: `Stuffing date / <Shipper> for <Client> / Contract no. <nr>`; several: `Contract nos. <nr>, <nr>` (the plural rule of `quality-summary-render.ts:437`). send_ss: `Shipment sample / …`. nth ≥ 3: prefix `URGENT – <ordinal> request – ` (en dash).
- Body stuffing (EN): nth ≥ 3 first line `URGENT – this is our <ordinal> request.`; greeting `Dear <name>,`; `Please let us know the stuffing date, time and place for the contract(s) below, so we can draw the shipment sample (SS) at the warehouse, or arrange for you to send it to our lab.`; table Contract · Seller ref · Buyer ref · Quality · Bags · Vessel · ETD (Vessel/ETD columns only when any line has them); when the nearest ETD is within 21 days of `today`: `The first vessel leaves on <dd/mm>.`; `Please reply to this email with the date, time and warehouse address.`; signature.
- Body send_ss (EN): `Please send one shipment sample (SS) of each container of the contract(s) below to our lab:` + lab name and address lines + the table + `Please reply with the courier and tracking number once sent.`
- PT: same structure and table; wording by the implementer, in the tone of `src/lib/seller-requests/copy.ts`.
- HTML escapes every value (`escapeHtml` from `src/lib/html.ts`); table styled inline like the seller email's quality table.

- [ ] **Step 1: Write the failing tests**

```ts
expect(buildRequestSubject({ kind: 'stuffing', nth: 1, shipperName: 'Mitsui', clientName: 'Ahold', lines: [line('42977/26')] }))
  .toBe('Stuffing date / Mitsui for Ahold / Contract no. 42977/26')
expect(buildRequestSubject({ kind: 'stuffing', nth: 3, shipperName: 'Mitsui', clientName: 'Ahold', lines: [line('42977/26')] }))
  .toBe('URGENT – 3rd request – Stuffing date / Mitsui for Ahold / Contract no. 42977/26')
expect(buildRequestSubject({ kind: 'send_ss', nth: 1, shipperName: 'Eisa', clientName: 'Ahold', lines: [line('43163/26'), line('43254/26')] }))
  .toBe('Shipment sample / Eisa for Ahold / Contract nos. 43163/26, 43254/26')
it('opens the 3rd request with the URGENT line')
it('leaves out Vessel and ETD columns when no line has them')
it('mentions the first vessel when an ETD is within 21 days')        // today '2026-12-21', etd '2027-01-08' → 'The first vessel leaves on 08/01.'
it('send_ss prints the lab address')
it('escapes HTML in every value')                                     // quality '<b>x</b>' → '&lt;b&gt;x&lt;/b&gt;'
it('writes Portuguese when lang is pt')                               // text !== the EN text; still has the contract table
```

- [ ] **Step 2: Run** `npx vitest run src/lib/ss-tracker/email.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): request email builder"`

---

### Task 7: Recipients, send service and POST /api/ss-tracker/requests

**Files:**
- Modify: `src/lib/approval-notification/resolve-panels.ts:75-135` (`resolvePanel` gains `purposes: string[] = [QC_CERTIFICATES_PURPOSE]` as a 5th parameter; the tagged filter uses `purposes.some((p) => hasPurpose(r, p))`)
- Modify: `src/lib/approval-notification/resolve-panels.test.ts` (or the file that tests `resolvePanel`) — add one test
- Create: `src/lib/ss-tracker/send.ts`, `src/lib/ss-tracker/send.test.ts`
- Create: `src/app/api/ss-tracker/requests/route.ts`, `src/app/api/ss-tracker/requests/route.test.ts`

**Interfaces:**
- Consumes: `loadTrackerRows` (Task 5), `buildRequestEmail` (Task 6), `sendMail`/`GraphSentIds` (`src/lib/graph/send.ts`), `fetchOwnedContacts` + `ownerLabForSample` (`src/lib/qc-contacts/owned-rows.ts`), `sellerLanguage` (`src/lib/seller-requests/language.ts`).
- Produces:

```ts
export const SS_REQUEST_PURPOSES = ['qc_certificates', 'shipping_documents']
export interface RequestDraft { shipperId: string; shipperName: string; clientName: string; kind: RequestKind; nth: number; lang: 'en' | 'pt'; to: string[]; cc: string[]; greeting: string; subject: string; html: string; text: string; noTaggedContacts: boolean; rowKeys: string[] }
export function pickRows(rows: SsRow[], rowKeys: string[]): { rows: SsRow[] } | { error: 'unknown_row' | 'mixed_shippers' | 'finished_row' }
export async function draftRequest(db: SupabaseClient, rows: SsRow[], kind: RequestKind, opts: { lang?: 'en' | 'pt'; signatureHtml: string | null; today: string }): Promise<RequestDraft>
export async function sendRequest(db: SupabaseClient, draft: RequestDraft, rows: SsRow[], send: { to: string[]; cc: string[]; subject: string; userId: string; senderEmail?: string; senderName?: string }): Promise<{ batchId: string; sandbox: boolean }>
```

- `POST /api/ss-tracker/requests` body `{ action: 'preview' | 'send'; kind: RequestKind; rowKeys: string[]; lang?: 'en' | 'pt'; to?: string[]; cc?: string[]; subject?: string }` → preview: `RequestDraft`; send: `{ ok: true; batchId; nth }`.

Behaviour:
- `draftRequest`: nth = max of the rows' `nextNth[kind]`; contacts from `fetchOwnedContacts(db, [shipperId], await ownerLabForSample(db, rows[0].laboratoryId), { withEmailOnly: true, columns: 'id, company_id, email, name, nickname, role, is_primary, is_group, routing_purposes, owner_lab_id' })` mapped to `ContactRow` as `send-queue.ts:buildOwnedPanels` does → `resolvePanel(rows, shipperId, null, QC_MAILBOX, SS_REQUEST_PURPOSES)`; `lang` = opts.lang ?? `sellerLanguage(shipper company row)`; lab address from `laboratories` `name, address, city, zip_code` (send_ss); `noTaggedContacts` = To empty.
- `sendRequest`: sandbox when `MICROSOFT_GRAPH_TEST_RECIPIENT` is set (To = it, `[TEST] ` subject, no Cc); else Cc = dedupe(cc + `HOUSE_CC`). `sendMail({ mailbox: QC_MAILBOX, to, cc, subject, bodyText: text, bodyHtml: html, saveToSentItems: true, senderEmail, senderName, returnIds: true })`. Log one `email_messages` row (fields as `send-unit.ts:399-430`, `metadata: { source: 'ss_tracker', kind, batch_id, row_keys, sample_ids, nth, sandbox }`, `.select('id').single()`), then one `ss_requests` row per tracker row with **that row's own** `nextNth[kind]`, the conversation/internet ids when returned, `sandbox`.
- Route: 401 / 403 (`isStaffSampleManager`) as `batch-send/route.ts`; `resolveLabView` readOnly → 403; reload rows with `loadTrackerRows` (never trust client counts); `pickRows` errors → 400 with the code; send: every row passes `canUserManageSample(...).allowed && !labWriteBlock(...)` on `pssSampleId` (else 403), `to` non-empty and every address `isValidEmail` (else 400), Graph failure → 502 with the message and nothing logged.

- [ ] **Step 1: Write the failing tests**

```ts
// resolve-panels test
it('fills To from any of the given purposes')        // a shipping_documents contact is in To only when purposes include it

// send.test.ts (mock sendMail; fake db records inserts)
it('uses the highest next count of the rows for the email and each row logs its own nth')
it('copies head office on a real send')                                   // cc contains 'wolthers@wolthers.com'
it('sandbox: sends to the test recipient, [TEST] subject, logs sandbox true')
it('logs ss_tracker metadata with the batch id and row keys')
it('stores the conversation id when Graph returns ids')
it('logs nothing when Graph fails')                                       // sendMail rejects → no inserts, error rethrown

// route.test.ts
it('400 mixed_shippers when rows of two shippers are posted')
it('403 when a confined-lab user sends for another lab\'s row')            // labWriteBlock → 'blocked'
it('400 when To is empty or an address is invalid')
it('preview returns noTaggedContacts true and an empty To for a shipper with no ticked contacts')
it('computes nth from the database, not the request body')
```

- [ ] **Step 2: Run** `npx vitest run src/lib/approval-notification src/lib/ss-tracker/send.test.ts src/app/api/ss-tracker/requests` — Expected: new tests FAIL, existing pass.
- [ ] **Step 3: Implement** the `resolvePanel` parameter, `send.ts`, the route.
- [ ] **Step 4: Run** the same — Expected: PASS (existing `resolvePanel` callers unchanged).
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): request preview + send, shipping-documents contacts"`

---

### Task 8: PATCH /api/ss-tracker/row — stuffing, next step, close, reopen, match an SS

**Files:**
- Create: `src/lib/ss-tracker/row-actions.ts`, `src/lib/ss-tracker/row-actions.test.ts`
- Create: `src/app/api/ss-tracker/row/route.ts`, `src/app/api/ss-tracker/row/route.test.ts`

**Interfaces:**
- Produces: `PATCH /api/ss-tracker/row` body (zod, `zod/v4` as `seller-requests/types.ts`):

```ts
type RowAction =
  | { action: 'set_stuffing'; rowKey: string; date: string; time?: string | null; place?: string | null }   // date 'YYYY-MM-DD'
  | { action: 'set_next'; rowKey: string; next: 'collect' | 'send' | null }
  | { action: 'close'; rowKey: string; reason: string }       // 'No SS needed' | 'Shipped without SS' | 'Contract cancelled' | free text, 1..200 chars
  | { action: 'reopen'; rowKey: string }
  | { action: 'match_ss'; rowKey: string; ssSampleId: string }
```

→ `{ ok: true; row: SsRow }` (the row reloaded).
- `applyRowAction(db, row: SsRow, action: RowAction, userId: string): Promise<void>` in `row-actions.ts`: upserts `ss_tracker_rows` on `row_key` (with `contract_key`, `shipment_id`, `laboratory_id` from the row) and appends one `ss_events` row (`stuffing_set` with the values, `next_set`, `closed`, `reopened`, `ss_matched`). `set_stuffing` sets `stuffing_source: 'typed'`, `confirmed_by`, `confirmed_at = now()`. `reopen` clears `closed_*` and sets `kept_open_at = now()`. `match_ss` sets the SS row's `linked_pss_sample_id = row.pssSampleId` only when it is a live `ss` sample with no link yet (else 409).
- Route: auth as Task 7; row found via `loadTrackerRows` for the user's lab view (also finished rows); `canUserManageSample` + `labWriteBlock` on `pssSampleId`; readOnly → 403.

- [ ] **Step 1: Write the failing tests**

```ts
it('set_stuffing stores the typed date and logs stuffing_set')
it('rejects a date that is not YYYY-MM-DD')                       // 400
it('reopen clears the close and sets kept_open_at')
it('match_ss links an unlinked SS and refuses one already linked')  // second → 409
it('403 for a row of another lab')
```

- [ ] **Step 2: Run** `npx vitest run src/lib/ss-tracker/row-actions.test.ts src/app/api/ss-tracker/row` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): row actions route"`

---

### Task 9: "PSS and SS" on the client's QC settings

**Files:**
- Modify: `src/components/clients/qc-config-panel.tsx` (add `trackSs: boolean` to the config data type at ~line 45, state next to `toleranceAutoApprove` ~line 91, reset ~line 130, save payload ~line 259, and the control near the tolerance switch ~line 607)
- Modify: `src/lib/qc-client-mapper.ts` (select `track_ss` with the settings columns ~line 40, map at ~line 300, the writable column list ~line 382, the save mapping ~line 574)
- Modify: `src/components/clients/client-detail-view.tsx` (~lines 73, 150), `src/app/clients/page.tsx` (~lines 310, 614), `src/components/clients/add-client-modal.tsx` (~lines 171, 213: default `false`)
- Test: `src/components/clients/qc-config-panel.test.tsx` (create if absent)

**Interfaces:**
- Produces: the client config data field `trackSs: boolean` ⇄ `qc_client_settings.track_ss`.

- [ ] **Step 1: Write the failing test**: render the panel with `trackSs: false`; the control labelled `Samples` shows options `PSS only` and `PSS and SS` (use `Segmented`, `aria-label="Samples"`); choosing `PSS and SS` and saving calls `onSave` with `trackSs: true`.
- [ ] **Step 2: Run** `npx vitest run src/components/clients/qc-config-panel.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the control (helper text: `PSS and SS: approved contracts appear on the SS tracker.`) and the mapping.
- [ ] **Step 4: Run** — Expected: PASS; then `npx vitest run src/lib/qc-client-mapper` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(clients): PSS and SS setting"`

---

### Task 10: Page shell — route, menu, header, tabs, filters, table, CSV export

**Files:**
- Create: `src/app/samples/ss-tracker/page.tsx` (wraps `<SsTrackerPage />` in `MainLayout`, as `src/app/samples/other/page.tsx` does)
- Create: `src/components/ss-tracker/ss-tracker-page.tsx` (data fetch, tab/filter/search/selection state, hover and drawer state)
- Create: `src/components/ss-tracker/ss-table.tsx`, `src/components/ss-tracker/ss-table.test.tsx`
- Create: `src/lib/ss-tracker/csv.ts`, `src/lib/ss-tracker/csv.test.ts`
- Modify: `src/components/layout/left-sidebar.tsx:108-113` (insert after QC Samples: `{ title: 'SS tracker', href: '/samples/ss-tracker', icon: Ship, permission: 'view_samples' }`, `Ship` from `lucide-react`)
- Modify: `src/components/command-palette/nav-targets.ts` (add `{ label: 'SS tracker', href: '/samples/ss-tracker', keywords: 'shipment sample stuffing' }`)

**Interfaces:**
- Consumes: `SsRow`, `stuffingCellText`, `askedCellText`, `formatShipMonth`, `formatDayMonth`; `GET /api/ss-tracker`.
- Produces: `<SsTable rows selected onToggle onToggleAll onOpen onHover activeRowKey />` where `onOpen(rowKey: string)` and `onHover(rowKey: string | null, rect: DOMRect | null)`; `rowsToCsv(rows: SsRow[]): string`.

Layout (mockup `Main.dc.html`):
- `PageHeader` crumbs `Samples` / `SS tracker`, `count` = rows in the current tab, actions (Part 2 adds `Read inbox now` later): outline `Export` (downloads `ss-tracker-<YYYY-MM-DD>.csv`), primary `Ask selected (n)` (disabled at 0; opens Task 13's dialog).
- Toolbar: `Segmented` with `To ask · Waiting reply · Check reply · Pickups · They send · All · Done` and counts (`All` = every row not on Done); Client filter (`Select`, clients present in the rows); Lab filter (labs the user may read, default own lab; changes `?lab=`); search (contract, client ref, seller ref, shipper, client, certificate numbers, container numbers of the leg), case-insensitive.
- Table columns and widths (percent of the table): checkbox 2.3 · Ship 3.5 · Contract 6.9 · Client 4.3 · Client ref 6.9 · **Quality 14.2** · Shipper 9.5 · Bags 3.8 · Cont. 2.7 · Vessel 7.9 · ETD 3.7 · PSS cert 8.2 · SS 2.7 · Stuffing 12.5 · Asked 10.9. Contract cell shows `42977/26 · 2/3` when `legCount > 1`. Vessel: `no sys` muted when `!linkedToSys`, `not set` muted when linked and empty. SS: `1/3`, red when `ssRejected > 0`. PSS cert: the approved PSS's certificate number. Header cells sort on click (default order from the loader).
- Read-only lab view: checkboxes and actions disabled.
- Loading: skeleton rows; error: the message and a Retry button; empty tab: one muted line `Nothing here.`

- [ ] **Step 1: Write the failing tests**

```ts
// csv.test.ts
it('writes one header line and one line per row, quoting commas and quotes')   // quality 'NY 2/3, "fine cup"' → '"NY 2/3, ""fine cup"""'
it('has the same columns as the table, without the checkbox')

// ss-table.test.tsx
it('renders one line per row with the contract leg suffix')                    // '42977/26 · 2/3'
it('shows no sys for a row without sys logistics')
it('calls onOpen with the row key on click and on Enter')
it('selecting the header checkbox selects every visible row')
```

- [ ] **Step 2: Run** `npx vitest run src/lib/ss-tracker/csv.test.ts src/components/ss-tracker` — Expected: FAIL.
- [ ] **Step 3: Implement** the page, table, CSV, menu and palette entries.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): page, table, filters, export, menu"`

---

### Task 11: Hover card

**Files:**
- Create: `src/components/ss-tracker/ss-hover-card.tsx`, `src/components/ss-tracker/ss-hover-card.test.tsx`
- Modify: `src/components/ss-tracker/ss-tracker-page.tsx` (hover timer + placement)

**Interfaces:**
- Consumes: `SsRow`, `onHover` from Task 10.
- Produces: `<SsHoverCard row anchor={{ top: number; left: number; placement: 'below' | 'above' }} />` and `hoverCardPlacement(rowRect: DOMRect, viewportHeight: number, estimatedHeight: number): { top: number; placement: 'below' | 'above' }`; `estimateHoverHeight(row: SsRow): number` = `150 + 52 × rejected PSS + 38 × approved PSS` (from the mockup).

Content (mockup): Wolthers nr; client · client ref; `<shipper> → <client> · <ship month>`; quality · bags · containers; heading `PSS · Approved on <ordinal> sample`; one line per PSS: `<ordinal>` · certificate number · `Cupped dd/mm · approved|rejected dd/mm` · reason (red) · Approved/Rejected chip; last line `SS <received>/<expected> received · <asked text>`. Width 380 px, `pointer-events: none`, opens after 400 ms of rest, closes on leave or scroll, never shown while the drawer is open for that row.

- [ ] **Step 1: Write the failing tests**: `hoverCardPlacement` returns `below` with top = row bottom + 4 when it fits and `above` otherwise; the card text contains `Approved on 3rd sample` and the rejection reason for a 3-PSS row; it shows no element when `row` is null.
- [ ] **Step 2: Run** `npx vitest run src/components/ss-tracker/ss-hover-card.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement**; the page shows the card 400 ms after `onHover(rowKey, rect)` with no further move (fake timers in the test).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): hover summary card"`

---

### Task 12: Drawer — details, typed stuffing date, collect/send, history, close, match an SS

**Files:**
- Create: `src/components/ss-tracker/ss-drawer.tsx`, `src/components/ss-tracker/ss-drawer.test.tsx`
- Create: `src/components/ss-tracker/ss-stuffing-form.tsx`
- Modify: `src/components/ss-tracker/ss-tracker-page.tsx` (open/close, refresh a row from the PATCH response)

**Interfaces:**
- Consumes: `SsRow`; `PATCH /api/ss-tracker/row` (Task 8); `onAsk(kind: RequestKind, rowKeys: string[])` opening Task 13's dialog.
- Produces: `<SsDrawer row readOnly onClose onRowChange={(row: SsRow) => void} onAsk onOpenRow={(rowKey: string) => void} />`.

Sections, top to bottom (spec §3; body scrolls, footer pinned): header (client · client ref · ship month; Wolthers nr large; shipper · quality · bags · containers; close button; Esc closes); Logistics (vessel, ETD — `actual` when `etdActual`, booking, `milestone since dd/mm`, `SS r/e`; `otherLegs` as clickable lines; `Logistics asked the shipper dd/mm` when `logisticsAskedOn`; for unlinked rows `No sys contract. Ship month and containers come from the PSS.`); PSS (same list as the hover card); Stuffing (confirmed fact with who/when and `Edit`, and the `Segmented` `We collect / They send`; choosing `They send` calls `set_next` then `onAsk('send_ss', [rowKey])`); Requests (newest first: `<ordinal> stuffing request · dd/mm · <name> · to <emails>`, PSS-email items as `In the PSS approval email · dd/mm`); footer: primary `Ask for stuffing date` / `Ask again (<ordinal>)` / `Ask again (<ordinal>, URGENT)` from `nextNth.stuffing`, and when `nextStep === 'send'` `Ask to send the SS` (`nextNth.send_ss`); outline `Type stuffing date` (opens `SsStuffingForm`: date required, time, place; Save → `set_stuffing`); a `…` menu with `Close row` (reason select + free text) / `Reopen` / `Match an SS` (pick from live SS samples of the same client with no PSS link, labelled by certificate number, else container, else exporter sample number — never the internal number; fetched with the existing `/api/samples?sample_type=ss` list endpoint and filtered client-side).

- [ ] **Step 1: Write the failing tests**

```ts
it('labels the ask button by the next count')                       // nextNth.stuffing 3 → 'Ask again (3rd, URGENT)'
it('saving a typed date sends set_stuffing and shows the confirmed date')   // fetch mocked; '20/12'
it('They send records the next step and opens the send_ss request')       // onAsk called with ('send_ss', [rowKey])
it('closes on Escape')
it('read-only view disables every action')
```

- [ ] **Step 2: Run** `npx vitest run src/components/ss-tracker/ss-drawer.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): drawer with typed stuffing date and next step"`

---

### Task 13: Ask dialog (request composer)

**Files:**
- Create: `src/components/ss-tracker/ss-ask-dialog.tsx`, `src/components/ss-tracker/ss-ask-dialog.test.tsx`
- Modify: `src/components/ss-tracker/ss-tracker-page.tsx` (open from `Ask selected` and from the drawer; refresh rows after a send)

**Interfaces:**
- Consumes: `POST /api/ss-tracker/requests` (Task 7); `RecipientChips` (`src/components/samples/approval/recipient-chips.tsx`); `Dialog` (`src/components/ui/dialog.tsx`).
- Produces: `<SsAskDialog open kind rowKeys onClose onSent={() => void} />`. Rows of several shippers: the dialog groups `rowKeys` by `shipperId` (from the page's rows) and walks the groups in turn, title suffix `1 of 2`.

Layout (mockup `Ask.dc.html`, 820 px wide, max height 660 px): title `Ask <shipper> for the stuffing date` / `Ask <shipper> to send the SS`, chip `<ordinal> request` and, from the 3rd, `URGENT` in red; To (`RecipientChips`), Cc (`RecipientChips`, with the fixed line `wolthers@wolthers.com · always`), Subject (editable `Input`), `Segmented` EN/PT (re-previews), the email preview (scrolling, rendered HTML in a sandboxed `iframe srcDoc`), when `noTaggedContacts` the amber note `<shipper> has no contact ticked for QC certificates or shipping documents. Add an address, or tick a contact in sys.`; pinned footer: `Cancel`, outline `Copy me` (adds the user's email to Cc), primary `Send <ordinal> request`.

- [ ] **Step 1: Write the failing tests**

```ts
it('previews on open and shows the URGENT chip for a 3rd request')
it('disables Send while To is empty and shows the amber note')
it('disables Send from click until the response arrives')             // second click while pending → fetch called once
it('walks two shippers in turn: 1 of 2, then 2 of 2, then onSent')
it('switching to PT asks for a new preview with lang pt')
```

- [ ] **Step 2: Run** `npx vitest run src/components/ss-tracker/ss-ask-dialog.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(ss-tracker): request composer"`

---

### Task 14: Whole-branch checks and hand-over

**Files:** none new.

- [ ] **Step 1: Full test run.** `npx vitest run` — Expected: all new tests pass; any failure outside `ss-tracker`/`resolve-panels`/`qc-config-panel`/`qc-client-mapper` is checked against `main` (pre-existing flakes noted, not fixed here).
- [ ] **Step 2: Type check and build.** `npx tsc --noEmit -p .` then `npm run build` — Expected: build succeeds (route files export only handlers).
- [ ] **Step 3: Internal-number sweep.** `grep -rn "tracking_number" src/lib/ss-tracker src/app/api/ss-tracker src/components/ss-tracker` — Expected: no output.
- [ ] **Step 4: Line counts.** `wc -l src/lib/ss-tracker/*.ts src/components/ss-tracker/*.tsx src/app/api/ss-tracker/**/*.ts` — Expected: every file under ~500 lines.
- [ ] **Step 5: Browser check list for Daniel** (in the hand-over message, not a file): at 1366 × 700 with the menu folded — Ahold contracts listed with vessel/ETD; a Dunkin' row with `no sys`; hover card on a contract approved on a later PSS; drawer open, type a stuffing date, pick We collect → row moves to Pickups; Ask selected on two rows of one shipper → one email, preview correct, sandbox send arrives at the test recipient; Done tab after closing a row; Reopen.
- [ ] **Step 6: Hand-over.** Report commits, test/build output, the SQL status (Task 1 applied or not), and that nothing is pushed.
