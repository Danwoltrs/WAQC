# Reports for roasters and importers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let staff pick any company that is the QC client, importer or roaster on a certificate, and print or send it the SS, PSS, SS+PSS and Annual reports covering every certificate where it plays that role.

**Architecture:** The report subject becomes a company matched by role (new module `report-subject.ts`) instead of `sample.client_id`. QC clients keep today's behaviour; companies that are not QC clients ("party" reports) get a seller-first chain, a hidden shipper (masked at the row level, so no shipper name can leak), a Client column, and a sharing filter for roaster-only certificates. The picker reads one SECURITY INVOKER SQL function.

**Tech Stack:** Next.js 14, TypeScript, Supabase (PostgREST + SQL function), `@react-pdf/renderer`, vitest, shadcn/cmdk.

**Spec:** `docs/superpowers/specs/2026-12-13-company-reports-roasters-importers-design.md`

Work in the worktree `/Users/danielwolthers/Documents/GitHub/WAQC-company-reports` (branch `feat/company-reports`, from `origin/main`). Run tests with `npx vitest run <path>`; typecheck with `npx tsc --noEmit`.

## Global Constraints

- Never render `samples.tracking_number` (SAN-…) anywhere: UI, PDF, filenames, tests' expected text.
- Company names render via fantasy name first (`fantasy_name || name`), the existing `companyDisplayName` in `src/lib/report-data.ts:165`.
- QC-client reports must render the same rows, buckets and Sankey columns as before. Expected differences: Pazar gains importer-role certificates, Coffein gains roaster-role certificates, and a flow that was one straight line is no longer drawn.
- Sharing rule: X is client → always; X is importer → always; X is only the roaster → only when `qc_client_settings.certificates_to_all_parties = true` for (certificate's `client_id`, certificate's `laboratory_id`). No `PARTY_SEND_GO_LIVE` date limit.
- Party reports never contain a shipper name that differs from the seller name (seller falls back to shipper only when no seller is recorded).
- Page A of the period PDF has ~3pt of slack (536 of 539pt): no task may add height to Page A.
- SQL is pasted and applied by Daniel. Put it in `database/migrations/20261213000000_report_company_options.sql` and give it to him in full; never run it yourself.
- Route files under `src/app/api/**/route.ts` export only HTTP handlers (`next build` rejects other exports).
- Files stay under ~2000 lines.
- No emojis in UI. Inter typography per CLAUDE.md.

## Review Focus

1. **A QC client that is also roaster/importer on other clients' certificates (Pazar, Coffein):** its report includes them once each, uses the client layout (not party), and roaster-only certificates from clients with sharing off are left out. Tests in Task 2 and Task 4.
2. **A non-client company that is importer on some certificates and roaster on others:** role is decided by majority, ties go to importer, and every certificate still appears once. Test in Task 2.
3. **The sharing lookup fails (read error):** `fetchShareWithAllClients` fails closed (empty set) → roaster-only certificates are excluded, never included. Test in Task 4.
4. **Seller recorded, shipper different, on every surface of a party report** (appendix, ratings, Sankey, annual tables and monthly grids): the shipper name is absent from the PDF text layer. Tests in Task 5 and Task 6.
5. **A party company with zero certificates in the window** (picked from the list because of older certificates): the report renders its "No … certificates issued in this period" state rather than 404, same as a quiet QC client. Test in Task 4.

---

### Task 1: Picker data — SQL function, API route, option mapping

**Files:**
- Create: `database/migrations/20261213000000_report_company_options.sql`
- Create: `src/lib/reports/report-companies.ts`
- Create: `src/lib/reports/report-companies.test.ts`
- Create: `src/app/api/reports/companies/route.ts`

**Interfaces:**
- Produces:
  - SQL `public.report_company_options()` returning `(company_id uuid, display_name text, is_qc_client boolean, has_client_role boolean, has_importer_role boolean, has_roaster_role boolean, certs_3m int, certs_6m int, certs_12m int)`.
  - `export type CompanyRoleChip = 'QC client' | 'Importer' | 'Roaster'`
  - `export interface ReportCompanyOption { id: string; label: string; roles: CompanyRoleChip[]; certs3m: number; certs6m: number; certs12m: number }`
  - `export function toReportCompanyOptions(rows: ReportCompanyOptionRow[]): ReportCompanyOption[]` (`ReportCompanyOptionRow` = the SQL row shape, snake_case).
  - `GET /api/reports/companies` → `{ companies: ReportCompanyOption[] }`, 401 when signed out.

- [ ] **Step 1: Write the SQL file**

Wrap in `BEGIN; … COMMIT;`. `LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public`. `GRANT EXECUTE … TO authenticated`. Logic:

```sql
WITH base AS (
  SELECT c.id AS cert_id, c.created_at, s.client_id, s.importer_id, s.roaster_id, s.laboratory_id
  FROM certificates c JOIN samples s ON s.id = c.sample_id
  WHERE s.deleted_at IS NULL
),
roles AS (
  SELECT cert_id, created_at, client_id AS company_id, 'client' AS role FROM base WHERE client_id IS NOT NULL
  UNION ALL
  SELECT cert_id, created_at, importer_id, 'importer' FROM base WHERE importer_id IS NOT NULL
  UNION ALL
  SELECT b.cert_id, b.created_at, b.roaster_id, 'roaster' FROM base b
  WHERE b.roaster_id IS NOT NULL
    AND ( b.roaster_id = b.client_id OR b.roaster_id = b.importer_id
          OR EXISTS (SELECT 1 FROM qc_client_settings q
                     WHERE q.company_id = b.client_id AND q.laboratory_id = b.laboratory_id
                       AND q.certificates_to_all_parties) )
)
```

Then group by company: `bool_or(role = …)` per role, `COUNT(DISTINCT cert_id) FILTER (WHERE created_at >= now() - interval 'N months')` for 3/6/12, cast to int. Join `companies`; display name `COALESCE(NULLIF(fantasy_name,''), name)`; exclude display name `'W&A QC'` (our own record, comment why). `ORDER BY certs_12m DESC, display_name`.

Append, commented out, the two check queries Daniel runs after applying:
1. `SELECT * FROM report_company_options() LIMIT 40;` — should match the 2026-12-13 preview except roaster rows from clients with sharing off.
2. `SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'report_recipients'::regclass AND contype = 'f';` — expect no FK on `client_id` to a dropped `clients` table. If one points elsewhere than `companies`, stop and report.

- [ ] **Step 2: Write the failing test** `report-companies.test.ts`

```ts
it('maps roles to chips in fixed order and counts to numbers', () => {
  const [o] = toReportCompanyOptions([{ company_id: 'b', display_name: 'Blaser', is_qc_client: true,
    has_client_role: true, has_importer_role: true, has_roaster_role: false, certs_3m: 148, certs_6m: 367, certs_12m: 374 }])
  expect(o).toEqual({ id: 'b', label: 'Blaser', roles: ['QC client', 'Importer'], certs3m: 148, certs6m: 367, certs12m: 374 })
})
it('a QC client with no client-role certificate still shows the QC client chip', () => { /* is_qc_client true, has_client_role false → roles includes 'QC client' */ })
it('keeps the server order', () => { /* two rows in → same order out */ })
```

- [ ] **Step 3: Run** `npx vitest run src/lib/reports/report-companies.test.ts` → FAIL (module missing).
- [ ] **Step 4: Implement** `toReportCompanyOptions` (chip `'QC client'` when `is_qc_client || has_client_role`) and the route: `createClient()` from `@/lib/supabase-server`, `auth.getUser()` → 401, `supabase.rpc('report_company_options')`, 500 with a logged error on failure, else `{ companies: toReportCompanyOptions(data ?? []) }`.
- [ ] **Step 5: Run** the test → PASS. `npx tsc --noEmit` → clean.
- [ ] **Step 6: Commit** `feat(reports): company picker data — report_company_options SQL + /api/reports/companies`

---

### Task 2: Report subject — who a report is for, and which certificates it may show

**Files:**
- Create: `src/lib/reports/report-subject.ts`
- Create: `src/lib/reports/report-subject.test.ts`
- Modify: `src/lib/report-data.ts:132-162` (`RawCertSampleRow.sample` gains `importer_id?`, `roaster_id?`, `laboratory_id?: string | null`, `client?: { name; fantasy_name; company_types?: string[] | null } | null`)
- Modify: `src/lib/report-data.ts:19` (`ClientSankeyType` gains `'party_roaster' | 'party_importer'`)

**Interfaces:**
- Consumes: `fetchShareWithAllClients(db, pairs)`, `shareKey(companyId, labId)` from `src/lib/approval-notification/send-queue.ts:185-215`; `isRoasterCompany`, `resolveClientSankeyType` from `report-data.ts`.
- Produces (all exported from `report-subject.ts`):
  - `export const SUBJECT_COMPANY_SELECT = 'id, name, fantasy_name, logo_url, company_types, trading_roles, is_qc_client'`
  - `export const SUBJECT_SAMPLE_FIELDS = 'importer_id, roaster_id, laboratory_id, client:companies!samples_client_id_fkey(name,fantasy_name,company_types)'` (appended to both fetchers' sample select)
  - `export type SubjectRole = 'client' | 'importer' | 'roaster'`
  - `export interface SubjectCompanyRow { id: string; name: string | null; fantasy_name: string | null; logo_url: string | null; company_types: string[] | null; trading_roles: string[] | null; is_qc_client: boolean | null }` (the row `SUBJECT_COMPANY_SELECT` returns)
  - `export interface ReportSubject { id: string; display: string; logo_url: string | null; role: SubjectRole; isParty: boolean; isRoaster: boolean; sankeyType: ClientSankeyType }`
  - `export function rolesOn(c: RawCertSampleRow, subjectId: string): Set<SubjectRole>`
  - `export function sharedPairsNeeded(certs: RawCertSampleRow[], subjectId: string): Array<{ company_id: string; laboratory_id: string }>` (only certificates where the subject is the roaster and nothing else)
  - `export function visibleToSubject(c: RawCertSampleRow, subjectId: string, shared: Set<string>): boolean`
  - `export function resolveSubject(company: SubjectCompanyRow, certs: RawCertSampleRow[]): ReportSubject`
  - `export async function narrowToSubject(db: SupabaseClient<any>, company: SubjectCompanyRow, certs: RawCertSampleRow[]): Promise<{ subject: ReportSubject; certs: RawCertSampleRow[] }>` — drops soft-deleted samples, keeps `rolesOn(...).size > 0`, applies `visibleToSubject` with one `fetchShareWithAllClients` call, then `resolveSubject` on what survived.

Rules `resolveSubject` must follow:
- `is_qc_client` → `role 'client'`, `isParty false`, `isRoaster = isRoasterCompany(company_types)`, `sankeyType = resolveClientSankeyType(company_types, trading_roles)` (unchanged behaviour).
- Otherwise `isParty true`; `role 'roaster'` when certificates with the subject as roaster outnumber those with it as importer, else `'importer'` (ties and zero certificates → importer); `sankeyType` `'party_roaster'` / `'party_importer'`; `isRoaster = role === 'roaster'`.
- `display = fantasy_name || name`.

- [ ] **Step 1: Write failing tests** in `report-subject.test.ts`, with plain row fixtures (helper `cert({ client, importer, roaster, lab })`):
  - `rolesOn` returns `{'client','importer'}` for a certificate where X is client and importer.
  - `visibleToSubject`: X roaster-only, shared set lacks the pair → false; contains `shareKey(client, lab)` → true; X importer with sharing off → true; X client → true.
  - `sharedPairsNeeded` lists only roaster-only certificates and skips those with a null lab or client.
  - `resolveSubject`: QC client tagged roaster → `{ role: 'client', isParty: false, isRoaster: true, sankeyType: 'roaster' }`; non-client with 3 roaster + 1 importer certs → `party_roaster`; 2 + 2 → `party_importer`; 0 certs → `party_importer`.
  - `narrowToSubject` with a fake db whose `qc_client_settings` read returns `{ data: null, error: {...} }` → the roaster-only certificate is excluded (fails closed).
  - Same certificate where X is client and roaster appears once in the output.
- [ ] **Step 2: Run** `npx vitest run src/lib/reports/report-subject.test.ts` → FAIL.
- [ ] **Step 3: Implement** the module and the two type extensions in `report-data.ts`. `narrowToSubject` skips the settings read when `sharedPairsNeeded` is empty.
- [ ] **Step 4: Run** → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** `feat(reports): report subject — match a company as client, importer or roaster, with the sharing rule`

---

### Task 3: Row mapping, shipper mask and the Sankey chain

**Files:**
- Modify: `src/lib/report-data.ts` — `WeeklySSCertRow` (line 48), `mapCertRowToReportRow` (229), `buildSankey` (464)
- Create: `src/lib/reports/sankey-visibility.ts` + `.test.ts`
- Modify: `src/lib/report-data.test.ts` (or the existing tests of `buildSankey`/`mapCertRowToReportRow`; find them with `grep -rln "buildSankey\|mapCertRowToReportRow" src --include=*.test.ts`)
- Modify callers for the new signatures: `src/lib/reports/performance-data.ts` (`toPerformanceRow`, `buildBucketSankey`), `src/lib/reports/annual-row.ts` (`toAnnualRow`), `src/lib/reports/annual-data.ts` (`buildAnnualAggregates`)

**Interfaces:**
- Produces:
  - `WeeklySSCertRow.client_name: string | null` — the certificate's own QC client, display name.
  - `mapCertRowToReportRow(c: RawCertSampleRow): WeeklySSCertRow` — the `ctx` parameter is removed. Importer = `companyDisplayName(s.importer)` ?? (`s.importer_is_qc_client` ? client display) ?? (`isRoasterCompany(s.client?.company_types)` ? client display) ?? `null`.
  - `export function maskShipper<T extends WeeklySSCertRow>(row: T): T` in `report-data.ts`: sets `exporter_name = seller_name?.trim() || exporter_name`, mutates and returns the row.
  - `buildSankey(approvedRows, scorecard, type, height?, layoutOpts?)` — the `clientName` parameter is removed. Blank importer → `'Unknown importer'`. Columns: `final_buyer` / `roaster` / `importer` unchanged; `party_roaster` → `['Seller', 'Importer']`; `party_importer` → `['Seller', 'Roaster']`. Party chains put the seller at column 0 carrying `approvalRate` from the scorecard (rows are masked, so scorecard names are sellers), and link seller → importer or seller → roaster (blank roaster → `'Unsold'`).
  - `export function sankeyVisible(type: ClientSankeyType, columns: string[], layout: SankeyLayoutResult): boolean` in `sankey-visibility.ts`: `layout.links.length > 0` AND some column holds ≥ 2 nodes AND (`columns.length > 2` OR type starts with `'party_'`).

- [ ] **Step 1: Write failing tests**
  - Pin: a raw row for an Ahold-like client (client `company_types: ['roaster']`, importer blank, `importer_is_qc_client` false) maps `importer_name` to the client's display name, as before.
  - New: a Dunkin'-like client (no tags), importer blank, `importer_is_qc_client` false → `importer_name` null; with `importer_is_qc_client` true → `'Dunkin''`.
  - `client_name` is the client's fantasy name.
  - `maskShipper({ exporter_name: 'Veloso', seller_name: 'Volcafe' })` → exporter `'Volcafe'`; seller blank → exporter stays `'OFI'`.
  - `buildSankey` with `party_importer` returns columns `['Seller','Roaster']` and a link Volcafe → Mother Parkers; no node labelled with a shipper.
  - `sankeyVisible`: one seller → one importer, `party_roaster` → false; two sellers → true; client type `importer` (2 columns) with branching → false (unchanged gate); `final_buyer` straight line of 4 single nodes → false.
- [ ] **Step 2: Run** the touched test files → FAIL.
- [ ] **Step 3: Implement**, then update every caller to the new signatures; replace both `showSankey: … columns.length > 2 && …links.length > 0` expressions (performance-data `buildBucketSankey`, annual-data `buildAnnualAggregates`) with `sankeyVisible(type, columns, layout)`. `chainGrids` in annual-data stays `sankeyType === 'final_buyer'` for now (Task 6 extends it).
- [ ] **Step 4: Run** `npx vitest run src/lib` → all PASS (update only fixtures that passed `ctx`/`clientName`; any expected-value change other than a straight-line flow disappearing is a regression to fix, not a fixture to edit). `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** `feat(reports): importer named from the certificate's own client; party chains start at the seller; flow only when the chain branches`

---

### Task 4: Period report data on the subject

**Files:**
- Modify: `src/lib/reports/performance-data.ts:154-175` (types), `320-367` (`aggregateBucket`), `470-666` (`getPerformanceReportData`)
- Test: `src/lib/reports/performance-data.test.ts`

**Interfaces:**
- Consumes: Task 2 `SUBJECT_COMPANY_SELECT`, `SUBJECT_SAMPLE_FIELDS`, `narrowToSubject`, `ReportSubject`; Task 3 `maskShipper`, `sankeyVisible`, new `buildSankey`.
- Produces:
  - `BucketAggregate.byRoaster: GroupPerf[]` (`groupBy(rows, r => r.roaster_name)`).
  - `PerformanceReportData.client` gains `role: SubjectRole` and `is_party: boolean`; `is_roaster` now comes from `subject.isRoaster`; `sankey_type` from `subject.sankeyType`.
  - `PerformanceReportData.ratings.shippers` is `[]` on party reports.
  - The params key stays `clientId` (spec §1).

- [ ] **Step 1: Write failing tests** (extend `fakeSupabase` with `settings?: unknown[]` served for `qc_client_settings`, and let `companies` return a per-test company):
  - Subject is a non-client roaster `mr-1`: certificates with `roaster_id: 'mr-1'` from client A (sharing on for lab L) and client B (sharing off) → only A's certificate in `ss.rows`; `client.is_party` true; `client.role` `'roaster'`.
  - Subject is a non-client importer: certificate with `importer_id` = subject from client B (sharing off) → included.
  - Party report: no row has an `exporter_name` that differs from its `seller_name` when a seller is set; `ratings.shippers` is `[]`.
  - Pin: the existing `client-1` fixtures (QC client) produce the same `ss.rows` certificate numbers, `byExporter` names and `ratings.shippers` length as before this change.
  - Pazar-like: QC client that is importer on a certificate whose `client_id` is another company → certificate included; `client.is_party` false.
  - Quiet party company: no certificates in the window → returns data with empty buckets (not null).
- [ ] **Step 2: Run** `npx vitest run src/lib/reports/performance-data.test.ts` → new tests FAIL.
- [ ] **Step 3: Implement**: select the company with `SUBJECT_COMPANY_SELECT`; add `SUBJECT_SAMPLE_FIELDS` to the certificate select; replace the `reportRowClientId(...) === clientId` filter with `narrowToSubject`; after mapping, `maskShipper` every row when `subject.isParty`; pass `subject.sankeyType` to the Sankey; shippers rating → `[]` on party reports.
- [ ] **Step 4: Run** the file and `npx vitest run src/lib` → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** `feat(reports): period reports for any company — client, importer or roaster, with the sharing rule`

---

### Task 5: Period report PDF for party reports

**Files:**
- Modify: `src/components/pdf/reports/performance-report.tsx:350-420` (`ChartsPage`, `CertsPage`)
- Modify: `src/components/pdf/reports/cert-appendix-table.tsx` (columns at line 41; props at 197-220)
- Modify: `src/components/pdf/reports/supplier-rating-table.tsx:88-115`
- Test: `src/components/pdf/reports/performance-report.test.ts`, `cert-appendix-table.test.ts`, `supplier-rating-table.test.ts`, `performance-report.page-fit.test.tsx`

**Interfaces:**
- Consumes: Task 4 `data.client.role`, `data.client.is_party`, `bucket.byRoaster`; `WeeklySSCertRow.client_name`.
- Produces:
  - `CertAppendixTable` props `hideShipperCol?: boolean`, `showClientCol?: boolean`; a `{ key: 'client', label: 'Client' }` column using the weight the shipper column frees (70).
  - `SupplierRatingTables` renders the seller table alone, full width, when `shippers` is empty and `sellers` is not.

Rules:
- Page A second chart: `Roaster {kind}` from `b.byRoaster` when `data.client.role === 'importer' && data.client.is_party`; otherwise `Importer {kind}` as today. Same `barWidth`/`barHeight`: no height change.
- Appendix on party reports: `hideShipperCol`; `showClientCol` when the bucket's rows name more than one distinct `client_name`; `hideImporterCol` also when `role === 'importer'`; `hideRoasterCol={data.client.is_roaster}` as today.

- [ ] **Step 1: Write failing tests**
  - Render a party-importer report from a fixture whose rows have seller `Volcafe`, shipper `Veloso`, roasters `Mother Parkers` and `Reily Foods`, two clients. The PDF text layer (use the existing text-extraction helper in `performance-report.test.ts`) contains `Roaster SS`, `Volcafe`, `Client`, `Mother Parkers`, and does **not** contain `Veloso` or `By shipper`.
  - Render a QC-client fixture: text still contains `Importer SS` and `By shipper` (pin).
  - `SupplierRatingTables` with `shippers=[]` renders `By seller` and not `By shipper`.
  - Page fit: add a party-importer case to `performance-report.page-fit.test.tsx`; `REJECTION REASONS` stays on page 1 for the rejected-path fixture. Confirm with real Inter per memory note `pdf-page-fit-checking` before claiming fit.
- [ ] **Step 2: Run** the four test files → new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/components/pdf/reports` → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** `feat(reports): party report PDF — roaster chart for importers, client column, no shipper`

---

### Task 6: Annual report on the subject

**Files:**
- Modify: `src/lib/reports/annual-data.ts:100` (client type), `190-233` (`buildAnnualAggregates`), `263-354` (`getAnnualPerformanceReportData`)
- Modify: `src/lib/reports/annual-row.ts` (`toAnnualRow` drops `ctx`, per Task 3)
- Modify: `src/components/pdf/reports/annual/performance-page.tsx:57`, `monthly-page.tsx:45`, `annual-report.tsx:30-80`
- Test: `src/lib/reports/annual-data.test.ts`, `src/components/pdf/reports/annual/annual-report.test.tsx`

**Interfaces:**
- Consumes: Task 2 `narrowToSubject`, `SUBJECT_*`; Task 3 `maskShipper`, `sankeyVisible`.
- Produces: `AnnualPerformanceReportData.client` gains `role: SubjectRole`, `is_party: boolean`; `buildAnnualAggregates` opts gain `isParty: boolean`.

Rules:
- Same subject match, sharing rule and `maskShipper` as Task 4. The annual certificate fetch moves to `selectAllPages` (a year can pass 1000 rows; the period fetch already pages).
- Party reports: `PerformancePage` omits the `By shipper` table; `MonthlyPage` omits the `By shipper` grid; chain grids: `party_importer` → `byRoaster` only; `party_roaster` → `byImporter` only; `final_buyer` unchanged.
- QC-client annual reports unchanged.

- [ ] **Step 1: Write failing tests**
  - `getAnnualPerformanceReportData` for a non-client roaster: sharing-off certificate excluded; rows masked; `client.is_party` true.
  - Party-importer annual render: text contains `By seller` and `By roaster`, not `By shipper` and not `Veloso`.
  - Pin: the existing annual fixture's section keys from `annualSections` are unchanged for a QC client.
  - 1,001 certificates in the year → all counted (paging).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/lib/reports src/components/pdf/reports/annual` → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** `feat(reports): annual review for any company — seller-first for importers and roasters`

---

### Task 7: The company picker on the Reports page

**Files:**
- Create: `src/components/reports/company-report-picker.tsx` + `.test.tsx`
- Modify: `src/app/dashboard/reports/page.tsx:46-140`

**Interfaces:**
- Consumes: Task 1 `GET /api/reports/companies`, `ReportCompanyOption`.
- Produces: `export function CompanyReportPicker(props: { options: ReportCompanyOption[]; value: string; onValueChange: (id: string) => void; loading?: boolean }): JSX.Element`.

Rules:
- Popover + cmdk `Command` list. Each `CommandItem` uses `value={option.label}` plus `keywords={[option.id]}` and selects by id. Never `value={uuid}`: it breaks type-to-search (memory note `cmdk-combobox-value-trap`).
- Row: name left; role chips (12px, muted border, 4px radius); right-aligned `N · 3 mo   N · 6 mo   N · 12 mo` in muted 12px tabular numbers.
- Trigger placeholder `Select a company`; search placeholder `Search companies…`; empty `No companies found`.
- Page: replace the `/api/clients?is_qc_client=true&limit=500` load with `/api/reports/companies`; toast titles `Pick a company` / `Could not load companies`. Everything downstream keeps passing the id as `client_id`.

- [ ] **Step 1: Write failing tests** (`@testing-library/react`): typing `moth` leaves only `Mother Parkers`; a row shows `Importer` chip and `277 · 12 mo` for an OFI option; selecting calls `onValueChange('ofi-id')`.
- [ ] **Step 2: Run** `npx vitest run src/components/reports/company-report-picker.test.tsx` → FAIL.
- [ ] **Step 3: Implement** the component and wire the page.
- [ ] **Step 4: Run** → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** `feat(reports): one company search with roles and 3/6/12-month certificate counts`

---

### Task 8: Whole-branch verification and hand-off

- [ ] **Step 1:** `npx vitest run` → all pass (report the count). `npx tsc --noEmit` → clean. `npm run build` → succeeds (on this Mac, IPv4 preload may be needed, see memory note `route-files-export-only-handlers`).
- [ ] **Step 2:** `grep -rn "tracking_number" src/lib/reports src/components/pdf/reports src/components/reports src/app/api/reports` → no new hits rendered to people.
- [ ] **Step 3:** Give Daniel the full SQL from `20261213000000_report_company_options.sql` to paste, plus the two check queries.
- [ ] **Step 4:** After he applies it: hand-off note listing what to check in the browser — the picker (OFI, Mother Parkers, Blaser), a Mother Parkers SS report (no Dunkin' certificates if Dunkin' sharing is off; no shipper names), an OFI report (Roaster chart, Client column), and a Blaser report unchanged. Pushing to `main` waits for Daniel's go.
