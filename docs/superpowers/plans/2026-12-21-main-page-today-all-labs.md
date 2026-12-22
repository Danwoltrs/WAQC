# Main page: Today, and All labs for Santos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the QC main page with one that shows a lab what is waiting, and give Santos staff a separate page comparing all laboratories.

**Architecture:** Pure counting functions in `src/lib/dashboard/`, fed by small loaders, served by two GET routes that decide the viewer's laboratory first. Two client views in `src/components/dashboard/` draw what the routes return and count nothing themselves.

**Tech Stack:** Next.js 15 App Router, TypeScript, Tailwind, shadcn, Supabase, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-21-main-page-today-all-labs-design.md` (approved 2026-12-21). **Look:** `docs/superpowers/specs/prototypes/2026-12-21-main-page/` (`today`, `today-light`, `all-labs`, `lab-view-only`). Prototype figures are samples; never copy them into the app.

## Global Constraints

- Build from `origin/main` (`8b4712e7` or newer) in a new worktree, branch `feat/main-page`. Never from the `feat/certificate-print-list` checkout, and leave its uncommitted files alone.
- Commit per task in the worktree. Do not push or merge until Daniel asks. End commit messages with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- No migration is expected. If one is needed, stop and paste the SQL; Daniel applies it.
- `samples.tracking_number` is never selected, returned or shown. Companies are named with `companyDisplayName()`. No emojis. No mock data.
- All labs is for internal staff whose own lab is the head office. Not `readsAllLabs`, which is wider.
- One physical lot counts once: its key is `lab_source_sample_id ?? id`. Deleted samples and voided certificates never count. `carriesVerdict()` keeps type samples out of approved and rejected.
- Days and weeks follow Santos time (`REPORT_TZ`, `reportDay`, `santosDayRangeUtc`). Weeks start on Monday.
- Reads that can pass 1,000 rows use `selectAllPages` with a stable order; `.in()` lists use `selectInChunks`. Any read error is an error, never a zero.
- `PageHeader`, `Button`, `Segmented` and the existing tokens. Corners 10px containers, 6px controls, 4px badges, 0 inside tables. One filled green button per view.
- Route files export only handlers. Files stay under about 2,000 lines; tell Daniel if one passes 2,200.

## Review Focus

1. A lot with no container, ICO, sample number or certificate: shows its contract reference, else "No reference", never the SAN number. Test in Task 2.
2. A contract added weeks after a lot was decided: its new certificate must not count the lot again. Tests in Tasks 2 and 4.
3. A user with no laboratory: sees Santos's day, not every lab mixed together, and gets no All labs button. Test in Task 1.
4. Some reads use the service role, which skips the database's lab rule: another lab's lots must never reach a confined user, even with `?lab=` in the address. Test in Task 4.
5. Switching period or lab quickly: a slow earlier answer must not replace the newer one. Tests in Tasks 5 and 7.

---

### Task 1: Who is looking, and at which lab

**Files:**
- Modify: `src/lib/auth/lab-scope.ts`
- Create: `src/lib/dashboard/viewer.ts`
- Test: `src/lib/auth/lab-scope.test.ts` (extend, or create if missing), `src/lib/dashboard/viewer.test.ts`

**Interfaces — produces:**
```ts
// lab-scope.ts
export function seesAllLabs(scope: LabScope, isStaff: boolean): boolean   // isStaff && scope.isHq
// viewer.ts
export interface DashboardViewer {
  lab: { id: string; city: string; preCertCheck: boolean }
  readOnly: boolean        // looking at a lab that is not their own
  canSeeAllLabs: boolean
}
/** null = not internal staff (the route answers 403). Throws on a failed read. */
export async function loadDashboardViewer(db: SupabaseClient, userId: string, requestedLabId: string | null): Promise<DashboardViewer | null>
export function labCity(lab: { name: string; city: string | null; country: string | null }): string  // city, else shortLabName()
```

- [ ] **Step 1:** Create the worktree. Copy in the spec, this plan and the prototype folder, and commit them as `docs: main page design and plan`.
- [ ] **Step 2: Write the failing tests.**

| Caller | Requested lab | Expected |
|---|---|---|
| Santos `lab_personnel` | none | Santos, `readOnly: false`, `canSeeAllLabs: true` |
| Santos `lab_personnel` | Buenaventura | Buenaventura, `readOnly: true`, `canSeeAllLabs: true` |
| Santos `lab_personnel` | an id that is no lab | Santos, `readOnly: false` |
| Buenaventura `lab_quality_manager` | Santos | Buenaventura, `readOnly: false`, `canSeeAllLabs: false` |
| Global admin in Buenaventura | Santos | Buenaventura, `readOnly: false`, `canSeeAllLabs: false` |
| Global admin with no lab | Buenaventura | Santos, `readOnly: false`, `canSeeAllLabs: false` |
| `client`, `supplier`, `buyer` with Santos as lab | none | `null` |

  Also: a failed profile read throws, and `labCity` with no city returns `Wolthers Brazil` for the legal-entity name, never the legal name.
- [ ] **Step 3:** Run `npx vitest run src/lib/auth src/lib/dashboard`. Expected: FAIL, functions missing.
- [ ] **Step 4:** Implement with `loadLabScope`, `isInternalStaff` and `loadHqLabId` (for a user with no lab). Do not use `resolveLabView`: it lets global admins outside Santos through.
- [ ] **Step 5:** Run again. Expected: PASS. Commit `feat(dashboard): who sees which laboratory`.

### Task 2: The counting rules

**Files:**
- Create: `src/lib/dashboard/lots.ts`, `src/lib/dashboard/periods.ts`
- Test: `src/lib/dashboard/lots.test.ts`, `src/lib/dashboard/periods.test.ts`

**Interfaces — produces:**
```ts
// lots.ts
export type OpenStage = 'assign' | 'cup' | 'grade'
export function openStage(s: { status: string | null; workflow_stage: string | null }): OpenStage | null
export function nextStep(stage: OpenStage, cups: { done: number; assigned: number }): string
export function lotLabel(s: SampleLabelSource & { wolthers_contract_nr?: string | null; buyer_contract_nr?: string | null }): string

export interface LotMember {          // a lab unit or one of its contract rows
  id: string; labSourceId: string | null; laboratoryId: string | null; createdAt: string; sampleType: string | null
  clientId: string | null; clientName: string | null; sellerName: string | null; quality: string | null
  bags60: number | null; label: string; wolthersNr: string | null
}
export interface LotCertificate { sampleId: string; number: string | null; createdAt: string; isRejected: boolean; violations: string[] }
export interface DecidedLot {
  lotId: string; certificateSampleId: string; laboratoryId: string | null; sampleType: string | null
  clientId: string | null; clientName: string | null; sellerName: string | null; quality: string | null; label: string
  receivedAt: string; decidedAt: string; rejected: boolean; reason: RejectionReasonKey | null; bags: number; contracts: string[]
}
export function buildDecidedLots(members: LotMember[], certificates: LotCertificate[]): DecidedLot[]
export function rejectedWithoutNewSample(rejected: DecidedLot[], laterPss: Array<{ lotId: string; createdAt: string; wolthersNr: string | null }>): DecidedLot[]
export interface Outcome { decided: number; approved: number; rejected: number; approvalRate: number | null; medianDays: number | null }
export function outcomeOfLots(lots: DecidedLot[]): Outcome

// periods.ts
export function workingDaysWaiting(sinceIso: string, now: Date): number
export function waitTone(days: number): 'none' | 'amber' | 'red'      // 3 and 5
export type AllLabsPeriod = '4w' | '12w' | 'year'
export interface PeriodWindows { start: string; end: string; prevStart: string; prevEnd: string; weeks: string[] }  // ISO instants; weeks = Monday YYYY-MM-DD
export function periodWindows(period: AllLabsPeriod, now: Date): PeriodWindows
export function countByWeek(lots: DecidedLot[], weeks: string[]): Array<{ week: string; approved: number; rejected: number }>
export function lotsAWeek(weeks: Array<{ approved: number; rejected: number }>): number   // complete weeks only (drops the last), rounded
```

Rules the types don't show:
- `openStage`: decided status (`approved`, `rejected`, `sent_to_clients`) or stage (`certified`, `rejected`) is `null`; `analysis` is `cup`; `isAwaitingGrading` is `grade`; anything else, including `roasting` and null, is `assign`.
- `decidedAt` is the lot's earliest certificate. The verdict and reason come from the lab unit's certificate, else the earliest one. The reason is `classifyRejection(...).worst`. Bags add up over the lot's contract rows, because each carries its contract's whole quantity.
- Days to certificate are elapsed calendar days with one decimal; the median of an even count is the mean of the middle two.
- `rejectedWithoutNewSample` ignores lots that are not PSS. A rejected PSS stays listed while any of its Wolthers contracts has no PSS lot created after it. A lot with no Wolthers contract is left out, since nothing can be matched.
- `4w` and `12w` are this week plus the 3 or 11 before it. The previous period is the same length, cut at the same point: shifted by 28 or 84 days, or by one year.

- [ ] **Step 1: Write the failing tests**, with `now = 2026-12-21T15:00:00Z` (a Monday).

```ts
expect(nextStep('cup', { done: 1, assigned: 3 })).toBe('Cupping, 1 of 3 done')
expect(nextStep('cup', { done: 0, assigned: 0 })).toBe('Cupping')
expect(nextStep('assign', { done: 0, assigned: 0 })).toBe('Assign cuppers')
expect(nextStep('grade', { done: 2, assigned: 2 })).toBe('Finish grading')
expect(lotLabel({ wolthers_contract_nr: '43318/26' })).toBe('43318/26')
expect(lotLabel({ buyer_contract_nr: 'IR0007621-1' })).toBe('IR0007621-1')
expect(lotLabel({})).toBe('No reference')
expect(lotLabel({ certificate_id: 'c', certificate_number: 'SAN-00940/26' })).toBe('No reference')
expect(workingDaysWaiting('2026-12-18T15:00:00Z', now)).toBe(1)   // Friday
expect(workingDaysWaiting('2026-12-19T15:00:00Z', now)).toBe(1)   // Saturday
expect(workingDaysWaiting('2026-12-14T15:00:00Z', now)).toBe(5)
expect(workingDaysWaiting('2026-12-21T02:00:00Z', now)).toBe(1)   // still Sunday in Santos
expect([2, 3, 4, 5].map(waitTone)).toEqual(['none', 'amber', 'amber', 'red'])
expect(periodWindows('12w', now).weeks).toHaveLength(12)
expect(periodWindows('12w', now).weeks[0]).toBe('2026-10-05')
expect(periodWindows('12w', now).prevEnd).toBe('2026-09-28T15:00:00.000Z')
expect(periodWindows('year', now).start).toBe('2026-01-01T03:00:00.000Z')
```

  Plus, by name: `one lot with three contracts and three certificates is one decided lot, bags added up`; `a certificate for a contract added later does not move decidedAt`; `a type sample is not a decided lot`; `the lab unit's verdict wins over a sibling's`; `openStage puts roasting under assign`; `no lots gives null rate and null days, not 0`; `a rejected PSS leaves the list only when every contract has a later PSS`; `lotsAWeek ignores the running week`.
- [ ] **Step 2:** Run `npx vitest run src/lib/dashboard`. Expected: FAIL.
- [ ] **Step 3:** Implement both files. No clock is read inside; `now` is always passed in.
- [ ] **Step 4:** Run again. Expected: PASS. Commit `feat(dashboard): counting rules for lots, waits and weeks`.

### Task 3: Share the send queue and tin label rules

**Files:**
- Modify: `src/lib/approval-notification/send-queue.ts`, `src/app/api/samples/tin-labels/pending-today/route.ts`
- Create: `src/lib/tin-labels-pending.ts`
- Test: `src/app/api/certificates/batch-send/queue/route.test.ts` (extend), `src/lib/tin-labels-pending.test.ts`

**Interfaces — produces:**
- `loadSendQueue` with `clientsView: true` also returns `unsent: Array<{ sampleId: string; issuedAt: string | null }>`, each certificate once, however many parties it is owed to. `clients` is unchanged.
- `tinLabelsPendingToday(db: SupabaseClient, now: Date, labId?: string): Promise<string[]>`, throwing on a failed read.

- [ ] **Step 1: Write the failing tests:** a certificate owed to both buyer and seller appears once in `unsent`; an empty queue returns `{ clients: [], unsent: [] }`; the tin helper returns one id for a lot with two contracts certified today, and leaves out another lab's lot when `labId` is given.
- [ ] **Step 2:** Run both test files. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. Move the tin query from the route into the helper. The route calls it without `labId` and its answer stays the same.
- [ ] **Step 4:** Run both files and `npx vitest run src/components/certificates src/components/samples`. Expected: PASS. Commit `refactor: share the unsent and tin label counts`.

### Task 4: `GET /api/dashboard/today`

**Files:**
- Create: `src/lib/dashboard/load-lots.ts`, `src/lib/dashboard/today.ts`, `src/app/api/dashboard/today/route.ts`
- Test: `src/lib/dashboard/load-lots.test.ts`, `src/app/api/dashboard/today/route.test.ts`

**Interfaces**
- Consumes: Tasks 1 to 3.
- Produces:
```ts
// load-lots.ts   (labId null = every laboratory; only the All labs route passes null)
export async function loadDecidedLots(db: SupabaseClient, range: { labId: string | null; start: string; end: string }): Promise<DecidedLot[]>

// today.ts
export type Block<T> = { ok: true; data: T } | { ok: false }
export interface OpenLotRow { id: string; label: string; sampleType: string | null; client: string | null; quality: string | null; seller: string | null; stage: OpenStage; nextStep: string; waitingDays: number }
export interface DecidedRow { lotId: string; certificateSampleId: string; label: string; sampleType: string | null; client: string | null; quality: string | null; seller: string | null; rejected: boolean; reason: string | null }
export interface TodayData {
  lab: { id: string; city: string }; date: string; readOnly: boolean; canSeeAllLabs: boolean
  open: Block<OpenLotRow[]>                       // longest wait first
  decidedToday: Block<DecidedRow[]>
  toSend: Block<{ waitingDays: number[] }>        // one per certificate, longest first
  tins: Block<number>
  syncIssues: Block<number>
  rejectedPss: Block<Array<{ certificateSampleId: string; label: string; client: string | null; days: number }>>
  standby: Block<number> | null                   // null = this lab has no pre-certificates
  weeks: Block<{ weeks: Array<{ week: string; approved: number; rejected: number }>; outcome: Outcome; lotsAWeek: number }>
}
export async function loadToday(db: SupabaseClient, admin: SupabaseClient, viewer: DashboardViewer, now: Date): Promise<TodayData>
```

How it reads:
- `db` is the signed-in client and is used for everything except cupping sessions, cupping scores and the send queue, which need `admin`. **Every read filters by `viewer.lab.id`, whichever client it uses.** Sync issues are filtered through their sample's laboratory.
- The send queue gets `scope: { ownLabId: viewer.lab.id, isGlobal: false, isHq: false }`, so it holds only that lab's certificates, for a global admin too.
- `loadDecidedLots`: certificates in the range (`status = 'issued'`, `voided_at` null, sample not deleted, paged), then all members of those lots, then all their certificates, then `buildDecidedLots`, then keep `decidedAt` inside the range. The third read is what stops Review Focus 2.
- Cups: assigned is the union of `cupper_ids` over sessions in `setup`, `active` or `review` holding the lot (specialty panels stay in `setup`); done is how many of them have a `cupping_scores` row for it.
- Each block is caught and logged alone and becomes `{ ok: false }`.

- [ ] **Step 1: Write the failing tests** with a table-backed fake client like the one in `batch-send/queue/route.test.ts`:
  - 401 signed out; 403 for a client login, with no `samples` read.
  - `Buenaventura staff asking ?lab=<santos> get only Buenaventura rows in every block`.
  - `Santos staff asking ?lab=<buenaventura> get it with readOnly true`.
  - `1,200 open lots are all returned`.
  - `a lot decided in October whose new contract is certified today is not in decidedToday`.
  - `a failing cupping_sessions read turns only the open block to ok:false`.
  - `standby is null for a lab without pre_cert_check`.
  - `the JSON never contains "SAN-"`, with SAN numbers in the fixture rows.
- [ ] **Step 2:** Run `npx vitest run src/lib/dashboard src/app/api/dashboard`. Expected: FAIL.
- [ ] **Step 3:** Implement. The route reads `lab` from the query, answers 401, 403 or 200, and sets `dynamic = 'force-dynamic'`. Load the blocks in parallel.
- [ ] **Step 4:** Run again, with `src/app/api/route-exports.test.ts`. Expected: PASS. Commit `feat(dashboard): today route`.

### Task 5: The Today page

**Files:**
- Create in `src/components/dashboard/`: `today-view.tsx`, `stage-strip.tsx`, `open-lots.tsx`, `close-the-day.tsx`, `weeks-chart.tsx`, `use-dashboard-data.ts`, `qc-access-message.tsx`
- Modify: `src/app/page.tsx` (keeps only loading, login, no-role message and the view)
- Delete: `src/components/dashboard/activity-heatmap.tsx`
- Test: `src/components/dashboard/today-view.test.tsx`

**Interfaces — produces:**
```ts
export function useDashboardData<T>(url: string): { data: T | null; error: string | null; loading: boolean; reload: () => void }
export function WeeksChart(props: { weeks: Array<{ week: string; approved: number; rejected: number }>; size: 'small' | 'large' }): JSX.Element
```
`useDashboardData` aborts the earlier request when `url` changes, reloads when the tab becomes visible, and keeps the old numbers on screen while it reloads.

What it shows:
- Header: crumb "Dashboard", then "{city}, Monday 21 December". Actions: All labs (outline link to `/dashboard/all-labs`, only when `canSeeAllLabs`), Scan cards (outline, disabled until `/api/samples/check-cards-printed` says yes, as now), New sample (green, opens the existing intake dialog).
- View only: crumbs "All labs / {city}", back arrow to `/dashboard/all-labs`, a "View only" badge, no buttons. Rows and close-the-day lines are plain text, because the pages they open show the viewer's own lab.
- Links: open lot `sampleOpenHref(id)`; decided lot `certOpenHref(certificateSampleId)`; to send `/certificates`; tins `/samples/qc`; sync `/admin/sys-sync`; standby `/certificates/standby`; rejected PSS opens the certificate when there is one, or expands into the list when there are several.
- Stage tiles are buttons with `aria-pressed`. "Certificates to send" links to `/certificates`, since those are not open lots.
- A failed block says "Could not load this. Try again." with a retry. An empty list says "Nothing waiting". An empty rate or duration shows "–".
- Chart: approved `hsl(var(--primary))`, rejected `#ef4444`, a 2px gap between them, a hover and focus read-out per week, and a visually hidden table with the same numbers.
- Phone: two-column strip; each lot takes two lines (lot and wait, then client and next step).

- [ ] **Step 1: Write the failing tests:** All labs button present for `canSeeAllLabs: true` and absent for `false`; view only has no New sample, no Scan cards and no row links; clicking a stage filters and clicking again clears; nine rows, then "Show all 23"; zero rows in close-the-day are left out; one failed block leaves the others on screen; after switching from lab A to lab B, A's late answer is ignored; New sample saved triggers a reload.
- [ ] **Step 2:** Run `npx vitest run src/components/dashboard`. Expected: FAIL.
- [ ] **Step 3:** Implement. Read `lab` with `useSearchParams` inside `<Suspense>`, or `next build` fails. Move the no-role message across with its wording unchanged.
- [ ] **Step 4:** Run the tests, `npx tsc --noEmit` and `npm run build`. Expected: PASS, with no new type errors against `origin/main`. Commit `feat(dashboard): Today replaces the old main page`.

### Task 6: `GET /api/dashboard/all-labs`

**Files:**
- Create: `src/lib/dashboard/all-labs.ts`, `src/app/api/dashboard/all-labs/route.ts`
- Test: `src/lib/dashboard/all-labs.test.ts`, `src/app/api/dashboard/all-labs/route.test.ts`

**Interfaces**
- Consumes: `loadDashboardViewer`, `loadDecidedLots` with `labId: null`, `periodWindows`, `countByWeek`, `outcomeOfLots`, `openStage`.
- Produces:
```ts
export interface AllLabsData {
  period: AllLabsPeriod
  received: { now: number; before: number }        // lab units registered, type samples included
  outcome: { now: Outcome; before: Outcome }
  weeks: Array<{ week: string; approved: number; rejected: number }>
  labs: Array<{ id: string; city: string; open: number } & Outcome>   // most decided first
  clients: Array<{ id: string | null; name: string; lots: number; bags: number; approvalRate: number; mainReason: string | null }>
  reasons: Array<{ label: string; count: number }>
}
export async function loadAllLabs(db: SupabaseClient, period: AllLabsPeriod, now: Date): Promise<AllLabsData>
```
Labs are those with `is_active`, plus any other with open or decided lots. Clients are sorted by lowest approval, then most lots; no client reads "No client". `mainReason` is the most frequent worst reason, ties going to the more severe. Reasons come from the same worst reasons, largest first.

- [ ] **Step 1: Write the failing tests:** 401 signed out; 403 for Buenaventura staff, a global admin in Buenaventura, a global admin with no lab, and a client login, each with no `certificates` read; 200 for Santos `lab_personnel`; an unknown `period` falls back to `12w`; `labs, clients and weeks each add up to outcome.now.decided`; `reasons add up to outcome.now.rejected`; a lab with nothing decided has `approvalRate: null`; 1,200 certificates are all counted; the JSON has no "SAN-".
- [ ] **Step 2:** Run `npx vitest run src/lib/dashboard src/app/api/dashboard`. Expected: FAIL.
- [ ] **Step 3:** Implement with the signed-in client only; Santos staff may read every lab there.
- [ ] **Step 4:** Run again. Expected: PASS. Commit `feat(dashboard): all labs route, Santos staff only`.

### Task 7: The All labs page

**Files:**
- Create: `src/app/dashboard/all-labs/page.tsx`, `src/components/dashboard/all-labs-view.tsx`
- Test: `src/app/dashboard/all-labs/page.test.tsx`, `src/components/dashboard/all-labs-view.test.tsx`

**Interfaces — consumes:** `AllLabsData`, `useDashboardData`, `WeeksChart` (`large`), `loadDashboardViewer`.

The page is a server component. It calls `redirect('/')` unless `canSeeAllLabs`, then renders `<MainLayout><AllLabsView /></MainLayout>`. Header: back arrow and crumb "Dashboard", title "All labs", and `Segmented` with "4 weeks", "12 weeks" and "Year". Each lab name links to `/?lab=<id>`, except the viewer's own, which links to `/`. Layout follows `all-labs.html`; on a phone the blocks stack and the client table keeps Client, Lots and Approved. Below 80% a client's bar is red; the others are neutral.

- [ ] **Step 1: Write the failing tests:** the page redirects Buenaventura staff and a global admin outside Santos, and renders for Santos; the view asks for `period=4w` after clicking "4 weeks"; a late `12w` answer does not replace `4w`; a lab with nothing decided shows "–"; the Buenaventura link is `/?lab=<id>`.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests and `npm run build`. Expected: PASS. Commit `feat(dashboard): All labs page`.

### Task 8: Check the whole thing

- [ ] **Step 1:** Run `npm run test:run`, `npx tsc --noEmit` and `npm run build`. Compare any failure with a clean `origin/main` and report both lists.
- [ ] **Step 2:** Search the changed files for `tracking_number`, `console.log` and emojis. Expected: none, apart from code that moved unchanged.
- [ ] **Step 3:** Start the app and look at both pages beside the prototypes: light, dark, 1366 wide and 390 wide. If sign-in is not possible, say so and use the component tests; do not claim it was seen.
- [ ] **Step 4:** Give Daniel this read-only query. It lists the admins who will not get the All labs button:

```sql
SELECT p.full_name, p.qc_role, l.city AS laboratory
FROM profiles p
LEFT JOIN laboratories l ON l.id = p.laboratory_id
WHERE (p.is_global_admin OR p.qc_role IN ('global_admin', 'global_quality_admin'))
  AND lower(coalesce(l.type, '')) <> 'hq'
ORDER BY p.full_name;
```

- [ ] **Step 5:** Hand over with the live checks left for Daniel: open lots against QC Samples, certificates to send against "Send unsent", and signing in as a Buenaventura user to see no button. Ask before pushing.
