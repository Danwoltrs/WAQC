# Cupping Card QR Opens the Phone Screen — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A lab cupping card's QR becomes a link that opens the phone cupping screen at its lot. The lot's number (its place in its cupping session) is printed in the middle of the QR and shown on the phone tab.

**Architecture:**
- A pure helper gives each lot its table (newest commodity session holding it) and number (`index + 1` in that session's `sample_ids`).
- One server reader runs that helper over every commodity session holding the lots. The print route (`session-cuppers`) and the phone queue route (`my-samples`) both call that reader.
- The card QR link and the scanner's QR parsing live in one pure module.
- The phone view shows the active lot's table only, with a table picker.
- A `?lot=` hook on `/cupping` selects the scanned lot. Sign-in carries that link through `?next=`.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Supabase (service role in routes), @react-pdf/renderer, `qrcode`, vitest 2 + jsdom + @testing-library/react. Worktree `/Users/danielwolthers/Documents/GitHub/WAQC-cupping-qr`, branch `feat/cupping-qr`.

**Spec:** `docs/superpowers/specs/2026-12-21-cupping-card-qr-opens-phone-design.md`

## Global Constraints

- **No SAN number.** `samples.tracking_number` (SAN-xxxxx/yy) is never shown, never put in a link, never printed. Lots are named by `sampleShortName(sample) ?? 'Sample'`. Test fixtures must not contain `SAN-` strings either.
- **No emojis** in the UI. **No mock data** in product code.
- **Route files** (`route.ts`) export only HTTP handlers. Helpers go in `src/lib/...`.
- **Page size:** `src/app/cupping/page.tsx` is 1,921 lines and must stay under ~2,000. New logic goes in `src/components/cupping/phone/` or `src/lib/cupping/`.
- **No SQL.** Commit on `feat/cupping-qr`. Never push.
- **QR codes** keep `errorCorrectionLevel: 'H'` (the existing `QR_OPTIONS`); the number box needs it.
- **Exact copy** (verbatim, including punctuation):
  - two-table note: `These cards come from {N} cupping tables; each table is numbered from its own 1.`
  - numbers-failed note: `Lot numbers could not be loaded. These cards print without them; each QR still opens its lot.`
  - scan-miss toast: title `This lot isn't in your cupping list.`, description `It may be finished, or not assigned to you.`
  - table label: `{d MMM} · {n} lots` / `{d MMM} · 1 lot`, or `Table · {n} lots` when the session has no date. The date is formatted `en-GB` `{ day: 'numeric', month: 'short' }`, e.g. `21 Dec · 4 lots`.
- **Link shape:** `<origin>/cupping?lot=<sample uuid>`. `<origin>` is `process.env.NEXT_PUBLIC_SITE_URL || window.location.origin`, the same rule as calibration's `guestUrl` (`src/components/calibration/staff/api.ts:73`).
- **Specialty (CVA) cards** keep their own QR payload (`src/lib/cupping/cva-cards.ts`). The desktop full page keeps its tabs and order.
- **Running tests:** `npx vitest run <path>`. Typecheck: `npx tsc --noEmit -p . 2>&1 | grep -E "<changed paths>"` must print nothing.

## Review Focus

1. **Cupper on an older session.** A cupper reaches a lot through an older session while a newer session they are not on also holds it. The phone tab must show the card's number (the newer session's), grouped under that table. Pinned in Task 2.
2. **Unusable scanned lot.** A scanned link names a lot that is finished, deleted or not assigned to the cupper: the toast shows, nothing is selected, and the `?lot=` parameter is cleared. Pinned in Task 8.
3. **Three-digit number.** A lot numbered 100 or more still renders inside the QR box, and the PDF still renders. Pinned in Task 4.
4. **Crafted sign-in return.** A `next` value such as `//evil.com`, `/cupping?lot=<uuid>&x=1` or `/cupping?lot=nope` is rejected; only the exact allowed shapes pass. Pinned in Task 6.
5. **One print covering two tables.** Cards sort by table then number, and lots without a number go last. The count that triggers the two-table note counts distinct tables. Pinned in Task 1.

---

### Task 1: The card-table rule and its server reader

**Files:**
- Create: `src/lib/cupping/card-table.ts`
- Test: `src/lib/cupping/card-table.test.ts`

**Interfaces:**
- Consumes: `excludeCvaSessions(query)` from `@/lib/cupping-protocol-scope`; `selectInChunks(ids, query)` from `@/lib/supabase-in-chunks`.
- Produces:
  ```ts
  export interface CardTableSession { id: string; sample_ids: string[] | null; session_date: string | null }
  export interface CardTable { id: string; date: string | null; number: number }
  export function cardTables(sessions: CardTableSession[], sampleIds: string[]): Map<string, CardTable>
  export async function loadCardTables(db: any, sampleIds: string[]): Promise<Map<string, CardTable>>
  export function sortCardsByTable<T extends { sample_id: string }>(cards: T[], tables: Map<string, CardTable>): T[]
  export function tableCount(tables: Map<string, CardTable>, sampleIds: string[]): number
  ```

- [ ] **Step 1: Write the failing tests**

```ts
describe('cardTables', () => {
  it('numbers a lot by its place in its session', () => {
    const m = cardTables([{ id: 's1', sample_ids: ['a', 'b', 'c'], session_date: '2026-12-01' }], ['b'])
    expect(m.get('b')).toEqual({ id: 's1', date: '2026-12-01', number: 2 })
  })
  it('takes the newest session holding the lot', () => {
    const m = cardTables([
      { id: 's1', sample_ids: ['a', 'b'], session_date: '2026-12-01' },
      { id: 's2', sample_ids: ['c', 'a'], session_date: '2026-12-20' },
    ], ['a'])
    expect(m.get('a')).toEqual({ id: 's2', date: '2026-12-20', number: 2 })
  })
  it('breaks a date tie by the id that sorts last', () => {
    const m = cardTables([
      { id: 'b-id', sample_ids: ['x'], session_date: '2026-12-20' },
      { id: 'a-id', sample_ids: ['y', 'x'], session_date: '2026-12-20' },
    ], ['x'])
    expect(m.get('x')?.id).toBe('b-id')
  })
  it('counts a session without a date as the oldest', () => {
    const m = cardTables([
      { id: 's1', sample_ids: ['a'], session_date: null },
      { id: 's2', sample_ids: ['z', 'a'], session_date: '2026-01-01' },
    ], ['a'])
    expect(m.get('a')?.id).toBe('s2')
  })
  it('leaves out a lot no session holds, and lots not asked for', () => {
    const m = cardTables([{ id: 's1', sample_ids: ['a', 'b'], session_date: '2026-12-01' }], ['a', 'q'])
    expect([...m.keys()]).toEqual(['a'])
  })
  it('ignores the same session listed twice (chunked reads)', () => {
    const s = { id: 's1', sample_ids: ['a', 'b'], session_date: '2026-12-01' }
    expect(cardTables([s, { ...s }], ['b']).get('b')?.number).toBe(2)
  })
})

describe('loadCardTables', () => {
  it('reads commodity sessions overlapping the lots and applies the rule')
  // fake db records the chain: expect .neq('session_type','cva') and .overlaps('sample_ids', [ids]) on 'cupping_sessions',
  // select includes 'id', 'sample_ids', 'session_date'; result map as cardTables would give
  it('throws when the read fails') // fake returns { data: null, error: { message: 'x' } } → rejects
  it('returns an empty map for no lots without reading') // from() never called
})

describe('sortCardsByTable', () => {
  it('sorts by table, oldest table first, then number; cards without a table follow in their order', () => {
    const t = new Map([
      ['a', { id: 'T2', date: '2026-12-20', number: 1 }],
      ['b', { id: 'T1', date: '2026-12-01', number: 2 }],
      ['c', { id: 'T1', date: '2026-12-01', number: 1 }],
    ])
    const cards = [{ sample_id: 'x' }, { sample_id: 'a' }, { sample_id: 'b' }, { sample_id: 'y' }, { sample_id: 'c' }]
    expect(sortCardsByTable(cards, t).map(c => c.sample_id)).toEqual(['c', 'b', 'a', 'x', 'y'])
  })
})

describe('tableCount', () => {
  it('counts distinct tables among the lots', () => {
    const t = new Map([
      ['a', { id: 'T1', date: null, number: 1 }],
      ['b', { id: 'T1', date: null, number: 2 }],
      ['c', { id: 'T2', date: null, number: 1 }],
    ])
    expect(tableCount(t, ['a', 'b'])).toBe(1)
    expect(tableCount(t, ['a', 'b', 'c', 'nope'])).toBe(2)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/cupping/card-table.test.ts`
Expected: FAIL, the module is not found.

- [ ] **Step 3: Implement `src/lib/cupping/card-table.ts`**

`loadCardTables`:
- `selectInChunks(sampleIds, chunk => excludeCvaSessions(db.from('cupping_sessions').select('id, sample_ids, session_date')).overlaps('sample_ids', chunk))`. `sample_ids` is a Postgres array, and `.overlaps` is already used in `src/app/api/cupping/cva/session/route.ts:46`.
- No status filter.
- Throw an `Error` when the read returns an error.

`sortCardsByTable` must be a stable sort.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/cupping/card-table.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cupping/card-table.ts src/lib/cupping/card-table.test.ts
git commit -m "feat(cupping): a lot's card number is its place in the newest commodity session holding it"
```

---

### Task 2: Both routes hand out the card table

**Files:**
- Modify: `src/app/api/cupping/my-samples/route.ts` (after the queue is filtered and before `samplesWithStatus`, ~line 296-317)
- Modify: `src/app/api/cupping/session-cuppers/route.ts`
- Test: `src/app/api/cupping/my-samples/route.test.ts`
- Create test: `src/app/api/cupping/session-cuppers/route.test.ts`

**Interfaces:**
- Consumes: `loadCardTables`, `CardTable` (Task 1).
- Produces:
  - `my-samples`: each lot gains `card_table: CardTable | null`.
  - `session-cuppers`: the response gains `tables: Record<string, CardTable>` (keyed by sample id) on every 200 answer, plus `tables_error: true` when the table read failed.

- [ ] **Step 1: Write the failing tests**

In `my-samples/route.test.ts`, teach `fakeDb` the `overlaps` op: a row matches when `r[col]` shares any id with the argument array. Let a test fail only a read whose chain includes `overlaps`. Failing every `cupping_sessions` read would trip the route's earlier session read and pass for the wrong reason. Then add:

```ts
it('hands each lot its card table, from the newest commodity session holding it even when the caller is not on it', async () => {
  // sessions: s1 (caller on it, active, session_date '2026-12-01', sample_ids ['other', 'lot1'])
  //           s2 (caller NOT on it, status 'review', '2026-12-20', sample_ids ['lot1'])
  //           cva1 (session_type 'cva', '2026-12-30', sample_ids ['lot1']) — must be ignored
  // expect lot1.card_table toEqual { id: 's2', date: '2026-12-20', number: 1 }
})
it('answers 500 when the card-table read fails, rather than lots without their numbers', async () => {
  // expect res.status 500, with error 'Failed to load cupping tables'
})
it('the grading surface does not read card tables', async () => {
  // surface=grading: no chain with 'overlaps' on cupping_sessions; every lot has card_table null
})
```

In the new `session-cuppers/route.test.ts`, mock `@/lib/supabase-server` and `@supabase/supabase-js` the way `my-samples/route.test.ts` does:

```ts
it('returns each lot\'s card table next to the cuppers')            // tables: { lot1: { id, date, number } }
it('returns tables even when no roster session matches the lots')  // cuppers [], tables filled
it('still returns the cuppers and flags tables_error when the table read fails') // tables {}, tables_error true
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/app/api/cupping/my-samples/route.test.ts src/app/api/cupping/session-cuppers/route.test.ts`
Expected: FAIL, `card_table` and `tables` are undefined.

- [ ] **Step 3: Implement**

`my-samples`:
- Call `loadCardTables(supabaseAdmin, queue ids)`. If it throws, log and answer `500 { error: 'Failed to load cupping tables' }`.
- Skip the read on `surface=grading`, as the pre-certificate read already is.
- Set `card_table: tables.get(sample.id) ?? null` on each lot.

`session-cuppers`:
- Add a module-level service-role client, built the same way as `my-samples` (lines 14-23).
- Read the tables with it before the roster lookup, so every 200 answer carries them. The empty `sample_ids` answer carries `tables: {}`.
- If the read throws, log it and answer `tables: {}`, `tables_error: true`, with the cuppers as before.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/app/api/cupping/my-samples/route.test.ts src/app/api/cupping/session-cuppers/route.test.ts`
Expected: PASS, including the existing `my-samples` tests.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/cupping/my-samples src/app/api/cupping/session-cuppers
git commit -m "feat(cupping): the cupper queue and the card print read each lot's table and number the same way"
```

---

### Task 3: The card QR link, and the scanner reading it

**Files:**
- Create: `src/lib/cupping/card-qr.ts`
- Test: `src/lib/cupping/card-qr.test.ts`
- Modify: `src/app/api/cupping/ocr/process-card/route.ts:571-627` (`parseQRContent`)

**Interfaces:**
- Produces:
  ```ts
  export function isLotId(value: unknown): value is string            // UUID shape, case-insensitive
  export function cardQrLink(sampleId: string, origin: string): string // `${origin without trailing '/'}/cupping?lot=${sampleId}`
  export interface CardQr { sample_id: string; template_id?: string }
  export function parseCardQr(raw: string): CardQr | null
  ```
  `card-qr.ts` imports nothing, because middleware code imports it (Task 6).

- [ ] **Step 1: Write the failing tests**

```ts
const LOT = '0f8a2c1e-3b4d-4e5f-8a9b-0c1d2e3f4a5b'
const TPL = '11111111-2222-4333-8444-555555555555'

it('builds the link from the origin, without a double slash', () => {
  expect(cardQrLink(LOT, 'https://qc.wolthers.com')).toBe(`https://qc.wolthers.com/cupping?lot=${LOT}`)
  expect(cardQrLink(LOT, 'https://qc.wolthers.com/')).toBe(`https://qc.wolthers.com/cupping?lot=${LOT}`)
})
it('reads the new link, from any host', () => {
  expect(parseCardQr(`https://preview.example.app/cupping?lot=${LOT}`)).toEqual({ sample_id: LOT })
})
it('rejects a link to another page or without a lot uuid', () => {
  expect(parseCardQr(`https://qc.wolthers.com/samples?lot=${LOT}`)).toBeNull()
  expect(parseCardQr('https://qc.wolthers.com/cupping?lot=nope')).toBeNull()
})
it('keeps reading old cards: WAQC:sample::template', () => {
  expect(parseCardQr(`WAQC:${LOT}::${TPL}`)).toEqual({ sample_id: LOT, template_id: TPL })
})
it('keeps reading old cards: WAQC:sample:x (no template)', () => {
  expect(parseCardQr(`WAQC:${LOT}:x`)).toEqual({ sample_id: LOT })
})
it('keeps reading legacy JSON', () => {
  expect(parseCardQr(JSON.stringify({ sample_id: LOT, tracking_number: 'x', template_id: TPL }))).toEqual({ sample_id: LOT, template_id: TPL })
})
it('returns null for anything else', () => {
  expect(parseCardQr('hello')).toBeNull()
})
it('isLotId accepts a uuid only', () => {
  expect(isLotId(LOT)).toBe(true); expect(isLotId('x')).toBe(false); expect(isLotId(undefined)).toBe(false)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/cupping/card-qr.test.ts`
Expected: FAIL, the module is not found.

- [ ] **Step 3: Implement `card-qr.ts`, and switch the route to it**

- **`WAQC:` and JSON branches:** move them out of the route unchanged, including the rule that the template id is taken only when the last part is a UUID.
- **New-link branch:** `new URL(raw)` inside try. The pathname is `/cupping`, a trailing `/` is allowed, and the `lot` param must pass `isLotId`.
- **In the route:** `parseQRContent(raw)` becomes `const qr = parseCardQr(raw); return qr ? { sample_id: qr.sample_id, tracking_number: '', template_id: qr.template_id, type: 'cupping_card' } : null`. Nothing reads `qrResult.tracking_number`, and the route still exports only its handler.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/cupping/card-qr.test.ts`
Expected: PASS.

Then run the typecheck on the route.
Expected: nothing printed.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cupping/card-qr.ts src/lib/cupping/card-qr.test.ts src/app/api/cupping/ocr/process-card/route.ts
git commit -m "feat(cupping): the card QR is a link to the lot; the scanner reads it and every older card"
```

---

### Task 4: The number in the middle of the lab card QR

**Files:**
- Create: `src/components/pdf/qr-with-number.tsx`
- Modify: `src/components/pdf/calibration-sample-cards.tsx:160-185` (delete the local `QrWithNumber` and import the shared one with `ink={INK}`)
- Modify: `src/components/pdf/thermal-cupping-card.tsx` (`ThermalCuppingCardData` ~line 88-110; the QR `<Image>` ~line 354)
- Modify: `src/components/pdf/thermal-cupping-card-a4.tsx` (the QR `<Image>` ~line 359)
- Test: `src/components/pdf/thermal-cupping-card-number.test.tsx`

**Interfaces:**
- Produces:
  - `export function QrWithNumber({ src, position, size, ink = '#000000' }: { src: string; position: number; size: number; ink?: string })`. The font is `box * (position > 99 ? 0.44 : position > 9 ? 0.56 : 0.7)`. Everything else is as today's calibration version.
  - `ThermalCuppingCardData.lot_number?: number`.
  - Both card documents draw `QrWithNumber` (size 60 on thermal, 50 on A4, matching `styles.qrCode`) when `card.lot_number` is set, and the plain `<Image>` otherwise.

- [ ] **Step 1: Write the failing tests**

Use the `markup()` and `render()` helpers and the 1x1 `PIXEL`, as in `src/components/pdf/cva-affective-card.test.tsx:9-68`. The card fixture uses a plain `sample_number` such as `EXP-7`, with no SAN.

```ts
it('prints the lot number in the middle of the QR on the thermal card', () => {
  expect(markup(<ThermalCuppingCardDocument cards={[card({ lot_number: 7 })]} {...common} />)).toMatch(/>7</)
})
it('prints the lot number on the A4 card', () => {
  expect(markup(<ThermalCuppingCardA4Document cards={[card({ lot_number: 12 })]} {...common} />)).toMatch(/>12</)
})
it('prints no number when the card has none', () => {
  expect(markup(<ThermalCuppingCardDocument cards={[card({})]} {...common} />)).not.toMatch(/>7</)
})
it('renders a three-digit number', async () => {
  const pdf = await render(<ThermalCuppingCardDocument cards={[card({ lot_number: 104 })]} {...common} />)
  expect(pdf.startsWith('%PDF')).toBe(true)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/pdf/thermal-cupping-card-number.test.tsx`
Expected: FAIL. `lot_number` is not drawn, and tsc rejects the unknown field.

- [ ] **Step 3: Implement**

Do it as the Interfaces block says. Calibration keeps its look by passing `ink={INK}`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/pdf/`
Expected: PASS, including the existing calibration and CVA card tests.

- [ ] **Step 5: Commit**

```bash
git add src/components/pdf
git commit -m "feat(cupping): lab cupping cards print the lot number in the middle of the QR, like calibration cards"
```

---

### Task 5: The print dialog prints the link, the number and the table order

**Files:**
- Modify: `src/components/cupping/print-cupping-cards-dialog.tsx`:
  - session fetch, ~165-180 and 222-241;
  - QR content, 366-372;
  - card data, 388-416;
  - sorting before `expandCvaCards`, ~436;
  - notes in the pre-print pane.

**Interfaces:**
- Consumes:
  - `cardQrLink` (Task 3);
  - `sortCardsByTable`, `tableCount`, `CardTable` (Task 1);
  - `session-cuppers` → `{ cuppers, guests, tables, tables_error? }` (Task 2);
  - `ThermalCuppingCardData.lot_number` (Task 4).

- [ ] **Step 1: Ask for the tables every time**

- **Always fetch:** call `/api/cupping/session-cuppers` on every open, not only when `assignedCuppers` is empty.
- **Cuppers:** keep using its cuppers only as today's fallback (`effectiveCuppers` is unchanged).
- **Tables:** keep `tables: Map<string, CardTable>` and `tablesError: boolean` in state. A failed fetch or a non-OK answer counts as `tablesError`.
- **Print waits:** Print stays blocked while this fetch is in flight (the existing `cuppersLoading` guard; rename it if it now reads wrong).

- [ ] **Step 2: Print the link and the number**

- **QR content:** `cardQrLink(sample.id, process.env.NEXT_PUBLIC_SITE_URL || window.location.origin)` with the existing `QR_OPTIONS`.
- **Card data:** add `lot_number: tables.get(sample.id)?.number`.
- **Template:** `template_id` stays on the card data, because the specialty payload uses it.
- **Comment:** replace the old `WAQC:` comment with one line saying the QR opens the lot on a phone and the scanner reads it too.

- [ ] **Step 3: Order and notes**

- **Order:** `cards = sortCardsByTable(cards, tables)` before `expandCvaCards`.
- **Two-table note:** above the Print button, show it when `tableCount(tables, samples.map(s => s.id)) > 1`, using the copy in Global Constraints with N filled in.
- **Failure note:** show the numbers-failed note when `tablesError` is set.
- **Style:** both notes are plain 12 px muted text, not alerts, and neither blocks Print.

- [ ] **Step 4: Verify**

Run the typecheck on the dialog. Expected: nothing printed.

Run: `npx vitest run src/components/cupping src/lib/cupping`
Expected: PASS.

Ruling: the dialog gets no render test. It has none today, and its loads (`loadFullSampleData`, react-pdf) make one heavy. Its logic lives in the helpers tested in Tasks 1, 3 and 4, and the task review checks the wiring.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/print-cupping-cards-dialog.tsx
git commit -m "feat(cupping): cards print the lot link and number in table order, and say when a print spans tables"
```

---

### Task 6: Sign-in comes back to the scanned lot

**Files:**
- Modify: `src/lib/auth/route-access.ts`
- Test: `src/lib/auth/route-access.test.ts`
- Modify: `middleware.ts:80`
- Modify: `src/components/auth/login-form.tsx:14-21` and its two call sites (~lines 69 and 89)

**Interfaces:**
- Consumes: `isLotId` (Task 3).
- Produces:
  ```ts
  /** The page to return to after sign-in: '/calibrate/<code>' or '/cupping?lot=<uuid>', exactly; anything else null. */
  export function signInReturn(next: string | null | undefined): string | null
  /** A signed-out visit to /cupping?lot=<uuid> keeps the lot through sign-in; every other decision passes through. */
  export function withSignInReturn(decision: RouteDecision, pathname: string, search: string): RouteDecision
  ```

- [ ] **Step 1: Write the failing tests**

```ts
const LOT = '0f8a2c1e-3b4d-4e5f-8a9b-0c1d2e3f4a5b'
describe('signInReturn', () => {
  it('accepts the calibration page and the cupping lot link, exactly', () => {
    expect(signInReturn('/calibrate/abc123')).toBe('/calibrate/abc123')
    expect(signInReturn(`/cupping?lot=${LOT}`)).toBe(`/cupping?lot=${LOT}`)
  })
  it('refuses everything else', () => {
    for (const v of [null, '', '/dashboard', '//evil.com', '/cupping?lot=nope', `/cupping?lot=${LOT}&x=1`, `/cupping/?lot=${LOT}`, 'https://evil.com/cupping?lot=' + LOT]) {
      expect(signInReturn(v)).toBeNull()
    }
  })
})
describe('withSignInReturn', () => {
  it('sends a signed-out scan to sign-in with the lot as next', () => {
    expect(withSignInReturn(to('/'), '/cupping', `?lot=${LOT}`)).toEqual(to(`/?next=${encodeURIComponent(`/cupping?lot=${LOT}`)}`))
  })
  it('keeps only the lot when other params ride along', () => {
    expect(withSignInReturn(to('/'), '/cupping', `?x=1&lot=${LOT}`)).toEqual(to(`/?next=${encodeURIComponent(`/cupping?lot=${LOT}`)}`))
  })
  it('leaves every other case alone', () => {
    expect(withSignInReturn(to('/'), '/cupping', '?lot=nope')).toEqual(to('/'))
    expect(withSignInReturn(to('/'), '/dashboard', `?lot=${LOT}`)).toEqual(to('/'))
    expect(withSignInReturn(allow, '/cupping', `?lot=${LOT}`)).toEqual(allow)
    expect(withSignInReturn(to('/portal'), '/cupping', `?lot=${LOT}`)).toEqual(to('/portal'))
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/auth/route-access.test.ts`
Expected: FAIL, the functions are not exported.

- [ ] **Step 3: Implement**

- **`signInReturn`:** keeps calibration's regex `^\/calibrate\/[a-z0-9]{6,32}$`. For the cupping link, it parses `next` and requires pathname `/cupping`, a single search param `lot` that passes `isLotId`, and a value that starts with `/cupping?lot=`.
- **Middleware:** `if (!user) return applyDecision(withSignInReturn(decideRouteAccess(pathname, null), pathname, request.nextUrl.search), request, response)`.
- **Login form:** replace `calibrationReturn()` with `signInReturn(new URLSearchParams(window.location.search).get('next'))` at both call sites. Password sign-in still does `window.location.replace(back)`, and Microsoft still passes `?next=` to `/auth/callback`. Calibration behaviour is unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/auth/route-access.test.ts`
Expected: PASS, including the existing cases.

Then run the typecheck on `middleware.ts` and `login-form.tsx`.
Expected: nothing printed.

- [ ] **Step 5: Commit**

```bash
git add src/lib/auth/route-access.ts src/lib/auth/route-access.test.ts middleware.ts src/components/auth/login-form.tsx
git commit -m "feat(auth): signing in after scanning a cupping card lands on that lot"
```

---

### Task 7: The phone view shows one table, numbered like the cards

**Files:**
- Modify: `src/components/cupping/phone/lab-card-store.ts`
- Modify: `src/components/cupping/phone/lab-phone-view.tsx` (header ~139-168)
- Test: `src/components/cupping/phone/lab-card-store.test.ts`
- Test: `src/components/cupping/phone/lab-phone-view.test.tsx`

**Interfaces:**
- Consumes: `CardTable` (Task 1).
- Produces:
  ```ts
  // PhoneLotSource gains:  card_table?: CardTable | null
  // PhoneLot gains:        tableId: string | null   (number = card_table.number, else index + 1)
  export interface PhoneTable { id: string | null; label: string; lotIds: string[] }
  export function tableLabel(date: string | null, count: number): string
  export function groupTables(samples: PhoneLotSource[]): PhoneTable[]   // newest table first; lots by number; table-less lots last, one group, page order
  export function openingLotId(samples: PhoneLotSource[]): string | null  // first lot of groupTables()[0]
  // LabCardStore gains:    tables: PhoneTable[]
  ```
  `store.lots` keeps every lot, so autosave keeps covering all of them. It is ordered as `groupTables` orders them.

- [ ] **Step 1: Write the failing tests**

In `lab-card-store.test.ts`:

```ts
it('numbers a lot by its card table, else by its place in the list', () => {
  expect(toPhoneLot({ ...src('a'), card_table: { id: 'T', date: null, number: 5 } }, 0, null)).toMatchObject({ number: 5, tableId: 'T' })
  expect(toPhoneLot(src('a'), 2, null)).toMatchObject({ number: 3, tableId: null })
})
it('labels a table by its date and lot count', () => {
  expect(tableLabel('2026-12-21T12:00:00Z', 4)).toBe('21 Dec · 4 lots')
  expect(tableLabel('2026-12-21T12:00:00Z', 1)).toBe('21 Dec · 1 lot')
  expect(tableLabel(null, 2)).toBe('Table · 2 lots')
})
it('groups lots into tables, newest first, lots by number, table-less lots last', () => {
  // a: T1 (2026-12-01) #3, b: T2 (2026-12-20) #1, c: T1 #1, d: no table
  expect(groupTables([a, b, c, d]).map(t => [t.id, t.lotIds])).toEqual([['T2', ['b']], ['T1', ['c', 'a']], [null, ['d']]])
})
it('opens on the first lot of the newest table', () => {
  expect(openingLotId([a, b, c, d])).toBe('b'); expect(openingLotId([])).toBeNull()
})
```

In `lab-phone-view.test.tsx`, build the store as the file already does, with lots on two tables:

```ts
it('shows only the active lot\'s table, with the card numbers on the tabs')
// active lot on T1 holding #1 and #3 → tab buttons read '1' and '3'; T2's lot is not a tab
it('switches table from the picker and opens that table\'s first lot')
// choose T2 in the control named 'Table' → setActiveId called with T2's first lot id
it('has no table picker when the cupper has one table')
// queryByRole(..., { name: 'Table' }) is null
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/cupping/phone/lab-card-store.test.ts src/components/cupping/phone/lab-phone-view.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement**

**Store** (`lab-card-store.ts`):
- `toPhoneLot` sets `number: sample.card_table?.number ?? index + 1` and `tableId: sample.card_table?.id ?? null`.
- `buildLabCardStore` orders `lots` by `groupTables` and exposes `tables`.
- `tableLabel` uses `toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })`.

**View** (`lab-phone-view.tsx`):
- **Tabs:** only `store.lots.filter(l => l.tableId === lot.tableId)`.
- **Picker:** when `store.tables.length > 1`, show it in the header with the accessible name `Table` and the current table selected. The control type is the builder's call (chips or a native select), in the header's existing look.
- **Choosing a table:** calls the view's existing `select(table.lotIds[0])`, so the lot being left is flushed as on any tab change.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/cupping/phone`
Expected: PASS, including every existing phone test.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/phone
git commit -m "feat(cupping): the phone shows one cupping table at a time, its tabs numbered like the cards"
```

---

### Task 8: `/cupping?lot=` opens the scanned lot

**Files:**
- Create: `src/components/cupping/phone/use-scan-lot.ts`
- Test: `src/components/cupping/phone/use-scan-lot.test.tsx`
- Modify: `src/app/cupping/page.tsx` (`Sample` type gains `card_table?: CardTable | null`; one hook call inside `CuppingPageContent`, which already sits in `<Suspense>`)

**Interfaces:**
- Consumes: `isLotId` (Task 3); `openingLotId`, `PhoneLotSource` (Task 7).
- Produces:
  ```ts
  export function useScanLot(opts: {
    samples: PhoneLotSource[]
    loading: boolean
    phone: boolean
    setActiveId: (id: string) => void
    onMissing: () => void
  }): void
  ```
  It acts once per page mount, the first time `loading` is false:
  - **Valid `lot` param:** select the lot if it is in `samples`, else call `onMissing()`. Either way, clear the param with `router.replace('/cupping')`.
  - **Invalid `lot` param:** clear it.
  - **No param, phone layout:** select `openingLotId(samples)` when it is non-null.
  - **No param, desktop:** do nothing.

- [ ] **Step 1: Write the failing tests**

Mock `next/navigation` (`useSearchParams`, `useRouter` with a `replace` spy), and use `renderHook`.

```ts
it('selects the scanned lot once the queue has loaded, and clears the link')
// lot=LOT in samples; loading true → nothing; rerender loading false → setActiveId(LOT), replace('/cupping')
it('says so when the scanned lot is not in the queue')
// onMissing called once, setActiveId not called, replace('/cupping')
it('ignores a lot param that is not a uuid, and clears it')
it('opens the newest table on the phone when nothing was scanned')
// setActiveId(openingLotId(samples)), replace not called
it('leaves the selection alone on the computer when nothing was scanned')
it('acts once: a later reload of the queue does not move the cupper')
// rerender with new samples and loading true→false again → setActiveId called once in total
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/cupping/phone/use-scan-lot.test.tsx`
Expected: FAIL, the module is not found.

- [ ] **Step 3: Implement the hook and wire the page**

The page calls:

```ts
useScanLot({
  samples, loading, phone: view.phone, setActiveId: setActiveSampleId,
  onMissing: () => toast({ title: "This lot isn't in your cupping list.", description: 'It may be finished, or not assigned to you.' }),
})
```

The page passes `samples` (which now carry `card_table`) into `buildLabCardStore` unchanged.

- [ ] **Step 4: Verify**

Run: `npx vitest run src/components/cupping src/app/cupping src/lib/cupping src/lib/auth src/app/api/cupping src/components/pdf`
Expected: PASS.

Run: `wc -l src/app/cupping/page.tsx`
Expected: under 2,000.

Run the typecheck on `src/app/cupping/page.tsx` and `src/components/cupping/phone/`.
Expected: nothing printed.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/phone/use-scan-lot.ts src/components/cupping/phone/use-scan-lot.test.tsx src/app/cupping/page.tsx
git commit -m "feat(cupping): scanning a card opens its lot on the cupping screen"
```

---

### Task 9: Whole-branch check

- [ ] **Step 1:** `npx vitest run`. Expected: everything passes, except the 19 known unhandled errors from untouched files (`CvaJourney.test.tsx` and the `sample-intake-form.*.test.tsx` files). Any new failure stops the branch.
- [ ] **Step 2:** `npx tsc --noEmit -p . 2>&1 | grep -E "card-table|card-qr|qr-with-number|thermal-cupping-card|print-cupping-cards-dialog|route-access|middleware|login-form|cupping/phone|cupping/page|my-samples|session-cuppers|process-card"`. Expected: nothing.
- [ ] **Step 3:** `npx next lint --dir src --dir middleware.ts 2>&1 | grep -E "Error"`. Expected: no errors.
- [ ] **Step 4:** `git grep -n -E "tracking_number" -- src/lib/cupping/card-table.ts src/lib/cupping/card-qr.ts src/components/pdf/qr-with-number.tsx src/components/cupping/phone/use-scan-lot.ts`. Expected: nothing.
- [ ] **Step 5:** These need a real phone and printer, so they go to Daniel:
  1. Print cards for a new table and check the numbers 1…N in the QR middles.
  2. Scan with the iPhone camera, signed in: the lot opens, and its tab number matches the card.
  3. Scan while signed out: after sign-in, the phone lands on the lot.
  4. Two open tables: the picker switches between them.
  5. A photographed new card still scans on the computer.
  6. An old printed card still scans on the computer.
