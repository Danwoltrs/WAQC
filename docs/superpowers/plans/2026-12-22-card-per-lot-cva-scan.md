# One Card per Lot + Specialty Scan — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every printed cupping card becomes one slim card per lot whose QR (the lot link, with its number) opens the right phone screen. Specialty cards open the CVA screen on their lot. Both phone screens get a scan button that jumps to a scanned card's tab. The CVA screen locks lots the way the commodity screen does.

**Architecture:**
- `card-table.ts` numbers specialty lots from their newest CVA session and commodity lots from their newest regular session. Print and phone share that one reader.
- A read-only route finds the caller's CVA session for a lot. `/cupping`'s `?lot=` hook and the new scan reader both use it.
- The scan reader is one shared component: a jsqr camera loop plus a pure `routeScan` that decides "switch tab / go to the other screen / not yours / not a card". It mounts on the lot title line of both phone screens.
- The print dialog prints slim lot cards (a new PDF module) by default. Today's full cards print only with "Paper forms" ticked.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Supabase (service role in routes), @react-pdf/renderer, `qrcode`, `jsqr` ^1.4 (already a dependency), lucide-react (`ScanQrCode`), vitest 2 + jsdom + @testing-library/react. Worktree `/Users/danielwolthers/Documents/GitHub/WAQC-cupping-qr`, branch `feat/card-qr-cva`.

**Spec:** `docs/superpowers/specs/2026-12-21-card-per-lot-cva-scan-design.md` (approved 2026-12-22; scan button placement per commit 6e4da6fc).

## Global Constraints

- **No SAN number.** `samples.tracking_number` is never shown, printed, linked or logged in new or touched code. Test fixtures contain no `SAN-` strings, except one test that proves a SAN value set on a card is *not* printed (Task 9).
- **A scan never writes.** No new code calls `POST /api/cupping/cva/session` or inserts or updates `cupping_sessions`.
- **No emojis** in the UI. **No mock data** in product code. **No SQL.**
- **Route files** (`route.ts`) export only HTTP handlers. Helpers go in `src/lib/...`.
- **Page size:** `src/app/cupping/page.tsx` is 1,931 lines. It gains only the state and prop for the specialty session id (Task 6), at most 6 lines. `CvaJourney.tsx` (757) and `lab-phone-view.tsx` (385) gain mounts only. The reader logic lives in `src/components/cupping/scan/`.
- **QR codes** keep the existing `QR_OPTIONS` (`errorCorrectionLevel: 'H'`). Every card QR is `cardQrLink(sample.id, process.env.NEXT_PUBLIC_SITE_URL || window.location.origin)`.
- **Exact copy** (verbatim):
  - Missing toast: title `This lot isn't in your cupping list.`, description `It may be finished, or not assigned to you.`
  - Reader prompt: `Point at a card's QR`
  - Reader, not a card: `Not a cupping card`
  - Reader, lookup failed: `Could not check this lot. Try again.`
  - Reader, camera refused: `Allow the camera for this site in your phone's settings.`
  - Scan button `aria-label`: `Scan a card`. Reader close `aria-label`: `Close scanner`.
  - Buttons: `Specialty lots`, `Commodity lots`. Print tick: `Paper forms`.
  - CVA tab and scan confirmation: `{n} · {reference}`, e.g. `3 · PSS 5149/26` (middle dot U+00B7, spaces around it).
  - Lock text: `scoreLockFor(...)` output (`SCORE_LOCK_PREFIX` + reason), never new wording.
- **Values:** `WAITING_CVA_DAYS = 14`. `SCAN_COOLDOWN_MS = 2000`. `LOT_CARDS_PER_A4 >= 12`. Scan button at least 40 px square. Reader height `33dvh` (the builder may raise it to at most `50dvh` if reads are poor on a real phone).
- **Running tests:** `npx vitest run <paths>`. Typecheck: `npx tsc --noEmit -p . 2>&1 | grep -E "<changed paths>"` must print nothing. The 19 pre-existing unhandled errors in untouched tests are out of scope.
- **Git:** commit on `feat/card-qr-cva` after each task. Never push.

## Review Focus

1. **Page re-render during the forwarding lookup.** `/cupping` re-renders while `useScanLot` waits for the specialty lookup (the queue array changes identity). The lookup must run once and must not be cancelled, so the scan still forwards. Pinned in Task 3.
2. **Two cards read in quick succession.** The reader sees card B while card A's lookup is still out. It acts on A only, with no double navigation and no toast for B. Pinned in Task 7.
3. **Phone locks or the cupper switches apps with the reader open.** The camera stops on hide and starts again on return while the reader is still open. No camera stays on after close. Pinned in Task 7.
4. **A device that stored print ticks before this change** (an old `showCvaQr` key in localStorage). Paper forms reads as off, and nothing breaks. Pinned in Task 10.
5. **A QR from another host or with an upper-case lot id** (a preview deploy's card, or a hand-typed link). It still routes to the lot, compared case-insensitively. Pinned in Task 7.

---

### Task 1: Specialty lots numbered from their CVA list

**Files:**
- Modify: `src/lib/cupping/card-table.ts` (`loadCardTables`, export `compareNewness`)
- Test: `src/lib/cupping/card-table.test.ts`

**Interfaces:**
- Consumes: `cvaSampleIds(db, ids): Promise<Set<string>>` and `CVA_SESSION_TYPE` from `src/lib/cupping-protocol-scope.ts`. It throws on a failed read, and that throw propagates.
- Produces: `export function compareNewness(a: CardTableSession, b: CardTableSession): number` (unchanged body, now exported; positive when `a` is newer). `loadCardTables(db, sampleIds)` keeps its signature. It returns specialty lots numbered from `session_type = 'cva'` sessions and the rest from `'regular'` sessions.

- [ ] **Step 1: Write the failing tests** in the `loadCardTables` describe. Mock `@/lib/cupping-protocol-scope` with `importOriginal`, keeping `CVA_SESSION_TYPE` and making `cvaSampleIds` a `vi.fn` that defaults to an empty set, so the existing tests keep passing. Add a fake db that answers by the `session_type` value given to `.eq` and records the ids given to `.overlaps`.

```ts
it('numbers a specialty lot from its CVA list and a commodity lot from its regular session', async () => {
  cvaSampleIds.mockResolvedValue(new Set(['spec']))
  // regular: { id:'r1', sample_ids:['x','comm'], session_date:'2026-12-20' }
  // cva:     { id:'c1', sample_ids:['spec'],     session_date:'2026-12-21' }
  const m = await loadCardTables(db, ['comm', 'spec'])
  expect(m.get('comm')).toEqual({ id: 'r1', date: '2026-12-20', number: 2 })
  expect(m.get('spec')).toEqual({ id: 'c1', date: '2026-12-21', number: 1 })
})
it('never numbers a specialty lot from a regular session', async () => {
  cvaSampleIds.mockResolvedValue(new Set(['spec']))
  // regular holds 'spec'; no cva session holds it
  expect((await loadCardTables(db, ['spec'])).has('spec')).toBe(false)
})
it('reads each session type only for its own lots', async () => {
  cvaSampleIds.mockResolvedValue(new Set(['spec']))
  await loadCardTables(db, ['comm', 'spec'])
  expect(overlapsBy.regular).toEqual([['comm']])
  expect(overlapsBy.cva).toEqual([['spec']])
})
it('skips the CVA read when no lot is specialty', async () => { /* overlapsBy.cva undefined */ })
it('throws when the specialty check fails', async () => {
  cvaSampleIds.mockRejectedValue(new Error('scope'))
  await expect(loadCardTables(db, ['a'])).rejects.toThrow('scope')
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/lib/cupping/card-table.test.ts`
Expected: FAIL. The specialty lot numbers from the regular session, and `overlapsBy.cva` is undefined.

- [ ] **Step 3: Implement.** In `loadCardTables`, split `sampleIds` by `cvaSampleIds(db, sampleIds)`. Run the existing chunked read once per type (`'regular'` over commodity ids, `CVA_SESSION_TYPE` over specialty ids), skipping a type with no ids. Merge the two `cardTables(...)` maps. Update the file's header comment: two sequences, one per screen. Export `compareNewness`.

- [ ] **Step 4: Run the tests and both callers' route tests**

Run: `npx vitest run src/lib/cupping/card-table.test.ts src/app/api/cupping/my-samples/route.test.ts src/app/api/cupping/session-cuppers/route.test.ts`
Expected: PASS. If a route test uses the real `card-table` and now trips on the specialty read, mock `cvaSampleIds` to an empty set in that test file. Do not change the route code.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cupping/card-table.ts src/lib/cupping/card-table.test.ts src/app/api/cupping/*/route.test.ts
git commit -m "feat(cupping): specialty lots take their card number from their CVA list"
```

---

### Task 2: Look up a lot's CVA session (route + client helpers)

**Files:**
- Create: `src/app/api/cupping/cva/lot-session/route.ts`
- Create: `src/app/api/cupping/cva/lot-session/route.test.ts`
- Create: `src/lib/cupping/lot-lookup.ts`
- Create: `src/lib/cupping/lot-lookup.test.ts`

**Interfaces:**
- Consumes: `compareNewness` (Task 1), `isLotId` (`card-qr.ts`), `CVA_SESSION_TYPE`.
- Produces:
  - `GET /api/cupping/cva/lot-session?lot=<uuid>`:
    - 200 `{ session_id: string }` for the newest `session_type = 'cva'` session, any status, whose `sample_ids` contains the lot and whose `cupper_ids` contains the caller.
    - 404 `{ error: 'Not on a specialty list' }` when there is none.
    - 400 for a missing or invalid lot, 401 when signed out, 500 when the read fails.
    - The response carries `Cache-Control: no-store`.
  - `findCvaSession(lotId: string): Promise<string | null>` in `lot-lookup.ts`. 200 gives `session_id`, 404 gives `null`, anything else (or a network error) throws `Error('Could not look up the lot')`.
  - `fetchCuppingQueueIds(): Promise<string[]>` in `lot-lookup.ts`. Calls `GET /api/cupping/my-samples?include_completed=true` (the same call `/cupping` makes) and returns `samples[].id`; a response that is not ok throws.

- [ ] **Step 1: Write the failing route tests.** Copy the fake-db pattern from `src/app/api/cupping/cva/[id]/route.test.ts`. The fake also records every `insert`/`update`/`upsert`/`delete` call.

```ts
it('401 when signed out')
it('400 when lot is not a uuid')                                    // ?lot=nope
it('answers the newest CVA session the caller is on', async () => {
  // sessions holding LOT: A (2026-12-10, cupper_ids ['me']), B (2026-12-20, ['me']), C (2026-12-21, ['other'])
  expect(await json(res)).toEqual({ session_id: 'B' })
})
it('404 when the caller is on no CVA session holding the lot')
it('reads only cva sessions holding the lot', /* .eq('session_type','cva') and .contains('sample_ids',[LOT]) */)
it('never writes', /* no insert/update/upsert/delete recorded */)
```

- [ ] **Step 2: Write the failing helper tests** (stub `fetch` globally):

```ts
it('findCvaSession: 200 gives the session id')  // fetch called with '/api/cupping/cva/lot-session?lot=' + LOT
it('findCvaSession: 404 gives null')
it('findCvaSession: 500 throws')               // rejects.toThrow('Could not look up the lot')
it('fetchCuppingQueueIds: the queue ids')       // '/api/cupping/my-samples?include_completed=true'
it('fetchCuppingQueueIds: a failed load throws')
```

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run src/app/api/cupping/cva/lot-session/route.test.ts src/lib/cupping/lot-lookup.test.ts`
Expected: FAIL, the modules are not found.

- [ ] **Step 4: Implement both.** The route authenticates with `createClient` from `@/lib/supabase-server` and reads with a service-role client, as `cva/[id]` does. It selects `id, sample_ids, cupper_ids, session_date, created_at` with `.eq('session_type', CVA_SESSION_TYPE).contains('sample_ids', [lot])`. It keeps the sessions whose `cupper_ids` includes the caller, then picks the newest with `compareNewness`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/app/api/cupping/cva/lot-session/route.test.ts src/lib/cupping/lot-lookup.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/cupping/cva/lot-session src/lib/cupping/lot-lookup.ts src/lib/cupping/lot-lookup.test.ts
git commit -m "feat(cupping): read-only lookup of the caller's CVA session for a lot"
```

---

### Task 3: A scanned specialty card forwards from `/cupping`

**Files:**
- Modify: `src/components/cupping/phone/use-scan-lot.ts`
- Test: `src/components/cupping/phone/use-scan-lot.test.tsx`

**Interfaces:**
- Consumes: `findCvaSession` (Task 2).
- Produces: `useScanLot` gains an optional `findCvaSession?: (lotId: string) => Promise<string | null>`, defaulting to the Task 2 helper. Its callers are unchanged.

- [ ] **Step 1: Write the failing tests** (alongside the existing 10; the lookup is injected as a `vi.fn`):

```ts
it('forwards a lot that is not in the queue to its specialty list', async () => {
  find.mockResolvedValue('sess-1')
  // ?lot=LOT, queue without LOT
  await waitFor(() => expect(replace).toHaveBeenCalledWith(`/cupping/cva/sess-1?lot=${LOT}`))
  expect(onMissing).not.toHaveBeenCalled()
  expect(replace).not.toHaveBeenCalledWith('/cupping')
})
it('a lot on no specialty list is missing, as before')  // null → onMissing once, replace('/cupping')
it('a failed lookup is missing')                         // rejects → onMissing once, replace('/cupping')
it('the queue wins: a lot in the queue is never looked up')  // find not called
it('a failed queue load does not look up')               // failed: true → find not called
it('selects the opening lot on a phone while the lookup runs')
it('looks up once, even when the queue re-renders during the lookup', async () => {
  // pending promise; rerender with a new samples array of the same lots; then resolve
  expect(find).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(replace).toHaveBeenCalledWith(`/cupping/cva/sess-1?lot=${LOT}`))
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/components/cupping/phone/use-scan-lot.test.tsx`
Expected: FAIL. The new cases call `onMissing` right away.

- [ ] **Step 3: Implement.** When the lot is valid, the queue loaded and the lot is not in it:
  - On a phone, select the opening lot first.
  - Ask `findCvaSession(lowercased lot)`. A session id leads to `router.replace('/cupping/cva/<id>?lot=<lot>')` and nothing else.
  - `null` or a throw leads to `onMissing()` and then `router.replace('/cupping')`.
  - Keep `done` set before the await. Use a mounted ref, not the effect cleanup, to drop an answer after unmount: the effect re-runs when `samples` changes, and its cleanup must not cancel the lookup.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/components/cupping/phone/use-scan-lot.test.tsx`
Expected: PASS, all 17.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/phone/use-scan-lot.ts src/components/cupping/phone/use-scan-lot.test.tsx
git commit -m "feat(cupping): a scanned specialty card forwards to its CVA list"
```

---

### Task 4: The CVA screen opens on `?lot=` and numbers its tabs

**Files:**
- Modify: `src/app/cupping/cva/[sessionId]/page.tsx`
- Modify: `src/hooks/useCvaSession.ts` (signature, initial active lot, ~line 90)
- Modify: `src/components/cupping/cva/CvaJourney.tsx` (props; tab strip ~lines 472–506)
- Test: `src/hooks/useCvaSession.test.ts`, `src/components/cupping/cva/CvaJourney.test.tsx`

**Interfaces:**
- Produces:
  - `useCvaSession(sessionId: string, opts?: { initialLotId?: string | null })`.
  - `CvaJourney({ sessionId, initialLotId }: { sessionId: string; initialLotId?: string | null })`.
  - The page passes `initialLotId` only when `isLotId(searchParams.get('lot'))`, lower-cased.

- [ ] **Step 1: Write the failing tests**

```ts
// useCvaSession.test.ts
it('opens on the lot named by initialLotId')            // roster [l1,l2,l3], initialLotId 'l2' → activeId 'l2'
it('opens on the first lot when initialLotId is not in the session')  // 'zz' → 'l1'
// CvaJourney.test.tsx
it('numbers the lot tabs by their place in the session') // tab text '2 · EXP-2'; aria-label starts '2 · EXP-2'
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/hooks/useCvaSession.test.ts src/components/cupping/cva/CvaJourney.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement.**
  - On load, the hook picks `initialLotId` when the roster holds it, else `roster[0]`. Set both `activeId` and `activeRef`.
  - The tab label and its `aria-label` become `` `${i + 1} · ${s.reference}` ``.
  - The page reads `useSearchParams()`. If `next build` asks for a Suspense boundary, wrap the journey in `<Suspense fallback={null}>`.
  - The reference-slug address rewrite (~line 245) stays as it is.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/hooks/useCvaSession.test.ts src/components/cupping/cva/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/cupping/cva src/hooks/useCvaSession.ts src/hooks/useCvaSession.test.ts src/components/cupping/cva/CvaJourney.tsx src/components/cupping/cva/CvaJourney.test.tsx
git commit -m "feat(cva): open the scanned lot, number the lot tabs like the cards"
```

---

### Task 5: The CVA screen locks lots like the commodity screen

**Files:**
- Modify: `src/app/api/cupping/cva/[id]/route.ts` (GET sample select ~line 127 and sample map ~line 170; PUT after the "Sample not in session" check ~line 223)
- Modify: `src/hooks/useCvaSession.ts` (`CvaSampleMeta`, `persist`, the shared update path)
- Modify: `src/components/cupping/cva/CvaJourney.tsx` (lock notice)
- Test: `src/app/api/cupping/cva/[id]/route.test.ts`, `src/hooks/useCvaSession.test.ts`, `src/components/cupping/cva/CvaJourney.test.tsx`

**Interfaces:**
- Consumes: `scoreLockFor`, `SCORE_LOCK_PREFIX`, `ScoreLock` (`src/lib/cupping/score-lock.ts`); `computeContentLock` (`src/lib/sample-edit-permissions.ts`); `preCertificateLockedIds`, `withPreCertificateLock` (`src/lib/pre-certificate-lock.ts`).
- Produces:
  - Each GET sample carries `score_lock: ScoreLock`.
  - PUT on a locked lot answers 423 `{ error: '<SCORE_LOCK_PREFIX> <reason>' }` and writes nothing.
  - `CvaSampleMeta.score_lock?: ScoreLock | null`.
  - The hook returns `lockOf(id: string): ScoreLock | null`: the server's lock, or the message from a 423 it received.

- [ ] **Step 1: Write the failing tests.** Mock `@/lib/pre-certificate-lock` in the route test. Use a certificate date 10 days before the test's fixed "now" for the 7-day lock.

```ts
// route.test.ts
it("GET reports each lot's score lock", async () => {
  // lot-1 certificate_generated_at 10 days ago; lot-2 in preCertificateLockedIds; lot-3 open
  expect(lot1.score_lock.locked).toBe(true)
  expect(lot1.score_lock.message.startsWith(SCORE_LOCK_PREFIX)).toBe(true)
  expect(lot2.score_lock.locked).toBe(true)
  expect(lot3.score_lock).toEqual({ locked: false, message: null })
})
it('PUT refuses a locked lot with 423 and writes nothing')   // body.error starts with SCORE_LOCK_PREFIX; no cupping_scores write
it('PUT refuses a lot under a pre-certificate')              // withPreCertificateLock mock returns contentLocked
it('PUT saves an open lot as before')                        // 200 { ok: true }
// useCvaSession.test.ts
it('does not send edits for a locked lot')        // fake timers; setSectionValue on the locked lot; +1000 ms; only the GET was fetched
it('a 423 locks the lot with the server message') // PUT answers 423 { error: 'Cupping scores are locked and cannot be edited. X' } → lockOf(id).message is that
// CvaJourney.test.tsx
it("shows a locked lot's reason")
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run "src/app/api/cupping/cva/[id]/route.test.ts" src/hooks/useCvaSession.test.ts src/components/cupping/cva/CvaJourney.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement.**
  - GET adds `locked, scanned_at, certificate_generated_at` to the sample select. It reads `preCertificateLockedIds(admin, ctx.sampleIds)` once and sets `score_lock: scoreLockFor(s ?? {}, pre.has(id))`.
  - PUT reads `id, locked, scanned_at, certificate_generated_at` for the lot. It runs `withPreCertificateLock(admin, [sampleId], computeContentLock(row))` and answers 423 when locked, as `src/app/api/samples/[id]/cupping-score/route.ts:53-67` does.
  - In the hook, the shared update path returns before touching state or timers when `lockOf(id)?.locked`. `persist` records a 423's `error` as that lot's lock.
  - The journey shows `lockOf(activeId).message` under the header (same look as `lab-phone-view.tsx:224-228`). How far each control is disabled is the builder's call.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run "src/app/api/cupping/cva/" src/hooks/useCvaSession.test.ts src/components/cupping/cva/`
Expected: PASS, including the existing pass-mark and "never ships the lab number" tests.

- [ ] **Step 5: Commit**

```bash
git add "src/app/api/cupping/cva/[id]" src/hooks/useCvaSession.ts src/hooks/useCvaSession.test.ts src/components/cupping/cva/CvaJourney.tsx src/components/cupping/cva/CvaJourney.test.tsx
git commit -m "fix(cva): locked lots open read-only and their saves are refused"
```

---

### Task 6: "Specialty lots" and "Commodity lots" buttons

**Files:**
- Create: `src/lib/cupping/waiting-cva-session.ts`, `src/lib/cupping/waiting-cva-session.test.ts`
- Modify: `src/app/api/cupping/my-samples/route.ts` (before the first early return ~line 165; all three success bodies)
- Modify: `src/app/cupping/page.tsx` (state + the my-samples load ~line 409 + `LabPhoneView` prop ~line 1110)
- Modify: `src/components/cupping/phone/lab-phone-view.tsx` (header ~line 149)
- Modify: `src/components/cupping/cva/CvaJourney.tsx` (phones only)
- Test: `src/app/api/cupping/my-samples/route.test.ts`, `src/components/cupping/phone/lab-phone-view.test.tsx`, `src/components/cupping/cva/CvaJourney.test.tsx`

**Interfaces:**
- Consumes: `compareNewness`, `CardTableSession` (Task 1); `selectInChunks`.
- Produces:
  - `export const WAITING_CVA_DAYS = 14`.
  - `pickWaitingCvaSession(sessions: CardTableSession[], openLotIds: Set<string>): string | null` returns the newest session holding at least one open lot.
  - `loadWaitingCvaSessionId(db: any, userId: string, today: Date): Promise<string | null>`:
    - Reads `cva` sessions with `session_date >= today − 14 days` (ISO date) and the caller in `cupper_ids`, using `.filter('cupper_ids', 'cs', JSON.stringify([userId]))` as my-samples does.
    - Reads their lots' `id, lab_source_sample_id, deleted_at`, chunked.
    - Reads `quality_assessments` `sample_id, cva_passed, created_at` over the lab ids, chunked, newest first.
    - A lot is open when it is live and the newest row for its lab unit (`lab_source_sample_id ?? id`) is missing or has `cva_passed` null.
  - my-samples responses carry `specialty_session_id: string | null`. It is `null` on `surface=grading`, and `null` (logged) when the read fails.
  - `LabPhoneView` gains the prop `specialtySessionId?: string | null`.

- [ ] **Step 1: Write the failing tests**

```ts
// waiting-cva-session.test.ts
it('picks the newest session holding an open lot')
it('skips a session whose lots are all decided')
it('null when no session holds an open lot')
it('reads sessions from 14 days back')                 // today 2026-12-22 → .gte('session_date', '2026-12-08')
it('a deleted lot is not waiting')
it("a lot decided on its lab unit's newest row is not waiting")   // sibling row → lab unit row cva_passed true
it('a lot with no assessment row is waiting')
it('no sessions: null, without reading lots')
// my-samples route.test.ts (mock '@/lib/cupping/waiting-cva-session')
it('reports the waiting specialty session, even with no commodity sessions')  // early-return body has specialty_session_id 's1'
it('skips the specialty read on the grading surface')                         // loader not called; null
it('a failed specialty read does not fail the queue')                          // loader rejects → 200, null
// lab-phone-view.test.tsx
it('shows Specialty lots when a specialty session waits')   // link href '/cupping/cva/s1'
it('shows Specialty lots on an empty queue too')
it('no Specialty lots button without a waiting session')
// CvaJourney.test.tsx (useWide mocked false)
it('offers Commodity lots on a phone')                      // link href '/cupping'
it('no Commodity lots button on a wide screen')
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/lib/cupping/waiting-cva-session.test.ts src/app/api/cupping/my-samples/route.test.ts src/components/cupping/phone/lab-phone-view.test.tsx src/components/cupping/cva/CvaJourney.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement.**
  - my-samples computes the id right after the profile check, before any early return.
  - The page keeps it in state, set where it reads `data.user_profile`, and passes it to `LabPhoneView`.
  - In `LabPhoneView`, `Specialty lots` is a `next/link` styled like `Full page`, inside `header`, so the empty state shows it too.
  - In `CvaJourney`, `Commodity lots` is a link to `/cupping` shown when `!useWide()` (from `@/components/calibration/guest/shell`). The builder places it, visible without scrolling.

- [ ] **Step 4: Run the tests and the page typecheck**

Run: the Step 2 command, then `npx tsc --noEmit -p . 2>&1 | grep -E "cupping/page|lab-phone-view|CvaJourney|my-samples|waiting-cva"`
Expected: PASS; nothing printed. `wc -l src/app/cupping/page.tsx` ≤ 1,937.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cupping/waiting-cva-session.* src/app/api/cupping/my-samples src/app/cupping/page.tsx src/components/cupping/phone/lab-phone-view.* src/components/cupping/cva/CvaJourney.*
git commit -m "feat(cupping): Specialty lots / Commodity lots buttons between the phone screens"
```

---

### Task 7: The scan reader (routing, camera, button)

**Files:**
- Create in `src/components/cupping/scan/`:
  - `route-scan.ts` and `route-scan.test.ts`
  - `use-qr-camera.ts` and `use-qr-camera.test.tsx`
  - `scan-reader.tsx` and `scan-reader.test.tsx`
  - `scan-button.tsx`

**Interfaces:**
- Consumes: `parseCardQr`, `isLotId` (`card-qr.ts`); `useToast` (`@/hooks/use-toast`); `findCvaSession` (Task 2) as the reader's default lookup.
- Produces:

```ts
// route-scan.ts
export interface ScanLot { id: string; label: string }          // label: '{n} · {reference}'
export type ScanResult =
  | { kind: 'not-card' }
  | { kind: 'here'; lot: ScanLot }
  | { kind: 'go'; href: string }
  | { kind: 'missing' }
  | { kind: 'failed' }
export async function routeScan(raw: string, ctx: {
  here: ScanLot[]
  queueIds?: () => Promise<string[]>        // CVA screen only: the commodity queue
  findCvaSession: (lotId: string) => Promise<string | null>
}): Promise<ScanResult>
// use-qr-camera.ts
export type CameraStatus = 'idle' | 'starting' | 'reading' | 'denied' | 'unavailable'
export function useQrCamera(opts: { active: boolean; onCode: (text: string) => void }):
  { videoRef: React.RefObject<HTMLVideoElement | null>; status: CameraStatus }
// scan-reader.tsx
export const SCAN_COOLDOWN_MS = 2000
export function ScanReader(props: {
  open: boolean
  onClose: () => void
  here: ScanLot[]
  onHere: (lotId: string) => void
  onGo: (href: string) => void
  queueIds?: () => Promise<string[]>
  findCvaSession?: (lotId: string) => Promise<string | null>
}): JSX.Element | null
// scan-button.tsx
export function ScanButton(props: { onClick: () => void }): JSX.Element
```

`routeScan` order:
1. `parseCardQr`; not a lot uuid → `not-card`.
2. Compare lower-cased. In `here` → `here`.
3. In `queueIds()` → `go` `/cupping?lot=<id>`.
4. `findCvaSession` id → `go` `/cupping/cva/<id>?lot=<id>`.
5. Otherwise → `missing`.
6. Any throw → `failed`.

- [ ] **Step 1: Write the failing tests**

```ts
// route-scan.test.ts
it('a link card in this screen is here')
it('an upper-case lot id from another host is still here')   // 'https://preview.example.app/cupping?lot=<UPPER>'
it('an old WAQC paper form is read too')                      // 'WAQC:<id>:x'
it('an old WAQC-CVA code and a random string are not cards')
it('a lot in the commodity queue goes to /cupping?lot=')
it('the queue wins over a CVA list')                          // findCvaSession not called
it('a lot on a CVA list goes to /cupping/cva/<id>?lot=')
it('neither: missing')
it('a failed lookup: failed')
// use-qr-camera.test.tsx (mock navigator.mediaDevices.getUserMedia, HTMLCanvasElement.getContext, 'jsqr')
it('asks for the back camera')                // facingMode environment, audio false
it('hands a decoded code to onCode')
it('stops every track when closed and on unmount')
it('stops on page hide and starts again on show while open')
it('denied when the camera is refused')       // NotAllowedError → status 'denied'
// scan-reader.test.tsx (mock './use-qr-camera' to capture onCode)
it('a card in this screen: switches, confirms with its label, vibrates, closes')  // toast title '3 · PSS 5149/26'; navigator.vibrate called
it('the same code is acted on once within the cooldown')     // fake timers, two reads → onHere once
it('a second card read while a lookup is out is ignored')     // pending lookup; read B; resolve A → onGo once with A's href
it('not a card: shows "Not a cupping card" and keeps reading')
it("missing: the toast, and the reader stays open")           // onClose not called
it('failed: shows "Could not check this lot. Try again."')
it('camera refused: shows the settings line')
it('closed: renders nothing')
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/components/cupping/scan/`
Expected: FAIL, the modules are not found.

- [ ] **Step 3: Implement.**
  - `useQrCamera`:
    - Opens `getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })` while `active` and the page is visible. Set `playsInline` and `muted` on the video for iPhone Safari.
    - Decodes frames with `jsQR(imageData.data, w, h, { inversionAttempts: 'dontInvert' })` in a `requestAnimationFrame` loop on an offscreen canvas.
    - Stops every track on inactive, on `visibilitychange` to hidden, and on unmount.
    - No `navigator.mediaDevices` gives `unavailable`; `NotAllowedError` gives `denied`. Reuse the stop pattern in `src/components/dashboard/dashboard-scan-dialog.tsx`.
  - `ScanReader` is a fixed panel on the lower `33dvh`: the video (object-cover), the prompt, a message line and the close button. While a `routeScan` is in flight, every read is ignored; after acting, the same code is ignored for `SCAN_COOLDOWN_MS`.
  - `ScanButton` is a 40 px round button with lucide `ScanQrCode` and `aria-label` `Scan a card`.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/components/cupping/scan/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/scan
git commit -m "feat(cupping): QR scan reader that routes a card to its lot"
```

---

### Task 8: The scan button on both phone screens

**Files:**
- Modify: `src/components/cupping/phone/lab-phone-view.tsx` (title line ~line 222)
- Modify: `src/components/cupping/cva/CvaJourney.tsx` (header row ~lines 513–529)
- Test: `src/components/cupping/phone/lab-phone-view.test.tsx`, `src/components/cupping/cva/CvaJourney.test.tsx`

**Interfaces:**
- Consumes: `ScanButton`, `ScanReader`, `ScanLot` (Task 7); `fetchCuppingQueueIds` (Task 2).
- Phone cupping screen:
  - `here = store.lots.map(l => ({ id: l.id, label: `${l.number} · ${l.title}` }))`, covering every table, not only the visible one.
  - `onHere` is the same `select` the tabs use.
  - `onGo = router.push`. No `queueIds`.
- CVA screen:
  - `here = samples.map((s, i) => ({ id: s.id, label: `${i + 1} · ${s.reference}` }))`.
  - `onHere = setActive`, `queueIds = fetchCuppingQueueIds`, `onGo = router.push`.

- [ ] **Step 1: Write the failing tests** (mock `@/components/cupping/scan/scan-reader` to a stub that records its props):

```ts
// lab-phone-view.test.tsx
it('the scan button sits on the lot title line and opens the reader')  // button 'Scan a card' inside the title row; click → stub open
it('the reader can switch to a lot on another table')                  // here includes a lot from table 2
it('no scan button while the score sheet or the wheel is open')
// CvaJourney.test.tsx (useWide false)
it('the scan button sits in the header beside the reference and opens the reader')
it('the CVA reader also checks the commodity queue')                   // stub received queueIds
it('no scan button while the describe overlay is open')
it('no scan button on a wide screen')
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/components/cupping/phone/lab-phone-view.test.tsx src/components/cupping/cva/CvaJourney.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Phone cupping: the title becomes a flex row. The `h2` gets `min-w-0 flex-1 truncate`, with `ScanButton` at its right end. The button is hidden while `sheet !== null || wheelOpen`.
  - CVA: `ScanButton` goes in the header's right group, before `LiveScorePill`. It shows on phones only and is hidden while `describeOpen || gateOpen`.
  - Each screen owns one `readerOpen` state and renders `<ScanReader>`.

- [ ] **Step 4: Run the tests and the typecheck**

Run: `npx vitest run src/components/cupping/phone/ src/components/cupping/cva/`, then `npx tsc --noEmit -p . 2>&1 | grep -E "lab-phone-view|CvaJourney|cupping/scan"`
Expected: PASS; nothing printed.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/phone/lab-phone-view.* src/components/cupping/cva/CvaJourney.*
git commit -m "feat(cupping): scan button beside the lot reference on both phone screens"
```

---

### Task 9: The slim lot card (PDF)

**Files:**
- Create: `src/components/pdf/lot-card.tsx`, `src/components/pdf/lot-card.test.tsx`

**Interfaces:**
- Consumes: `ThermalCuppingCardData` (`thermal-cupping-card.tsx`); `QrWithNumber` (`qr-with-number.tsx`).
- Produces:

```ts
export const LOT_CARDS_PER_A4: number            // >= 12; 2 columns
interface LotCardDocumentProps {
  cards: ThermalCuppingCardData[]
  show_quality: boolean; show_buyer: boolean; show_supplier: boolean; show_exporter: boolean
}
export function LotCardThermalDocument(p: LotCardDocumentProps): JSX.Element  // one A6 landscape page per card
export function LotCardA4Document(p: LotCardDocumentProps): JSX.Element
```

The card shows only today's top part, with the fields and order of the header in `thermal-cupping-card.tsx` (the block above the score grid):
- the QR, drawn with `QrWithNumber` when `lot_number` is set and as a plain image otherwise;
- the house name and the contract/reference line;
- importer and exporter, by the show flags;
- the quality and the print date;
- `SCA CVA` when `is_cva`.

It has no attributes, cupper names, score grid or Affective form, and never shows `tracking_number`. The QR and number are larger than today's (they must read across a table). Sizes are the builder's call.

- [ ] **Step 1: Write the failing tests.** Reuse the `PIXEL`, `card()`, `render`/page-count and `markup` helpers from `thermal-cupping-card-number.test.tsx`.

```ts
it('one A6 page per lot')                                   // 3 cards → 3 pages
it('A4 holds LOT_CARDS_PER_A4 lots per page')               // N → 1 page; N+1 → 2; LOT_CARDS_PER_A4 >= 12
it('draws the lot number in the QR, three digits too')      // lot_number 7 and 104 both appear; PDF renders
it('SCA CVA on a specialty card only')
it('no score grid: no attribute or cupper names')           // 'Frag', 'Anderson' absent
it('never prints the SAN number')                           // tracking_number 'SAN-01234/26' absent
it('hides the buyer when show_buyer is off')
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/components/pdf/lot-card.test.tsx`
Expected: FAIL, the module is not found.

- [ ] **Step 3: Implement** `lot-card.tsx` (`@vitest-environment node` in the test).

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/components/pdf/`
Expected: PASS, including the existing card tests.

- [ ] **Step 5: Commit**

```bash
git add src/components/pdf/lot-card.tsx src/components/pdf/lot-card.test.tsx
git commit -m "feat(print): slim one-per-lot cupping card, thermal and A4"
```

---

### Task 10: The print dialog prints lot cards; "Paper forms" prints today's cards

**Files:**
- Create: `src/lib/cupping/print-cards.ts`, `src/lib/cupping/print-cards.test.ts`
- Modify:
  - `src/lib/cupping/cva-cards.ts` and `src/lib/cupping/cva-cards.test.ts`
  - `src/lib/sample-visibility.ts` and `src/lib/sample-visibility.test.ts`
  - `src/components/pdf/cva-affective-card.tsx` and `src/components/pdf/cva-affective-card.test.tsx`
  - `src/components/cupping/print-cupping-cards-dialog.tsx`

**Interfaces:**
- Consumes: `sortCardsByTable`, `CardTable` (`card-table.ts`); `LotCardThermalDocument`, `LotCardA4Document` (Task 9).
- Produces:
  - `SampleVisibilitySettings.paperForms: boolean` (default `false`), replacing `showCvaQr`.
  - `expandCvaCards(cards: ThermalCuppingCardData[], roster: CardRoster, opts: { blankCopies: number }): ThermalCuppingCardData[]`. Every copy keeps the lot's `qr_code` and `lot_number`. `ExpandedCard`, `CVA_QR_PREFIX` and `cvaQrPayload` are removed; `ANON_CUPPER_KEY`, `guestKey` and `cupper_key` stay.
  - `planCardPrint(cards: ThermalCuppingCardData[], tables: Map<string, CardTable>, roster: CardRoster, opts: { paperForms: boolean; blankCopies: number }): { layout: 'lot' | 'paper'; cards: ThermalCuppingCardData[] }`.
  - `CvaAffectiveCardFace` draws its QR with `QrWithNumber` when `lot_number` is set.

- [ ] **Step 1: Write the failing tests**

```ts
// print-cards.test.ts
it('by default: one card per lot, a mixed table in table order')  // layout 'lot'; commodity 1–2 (regular table) and specialty 1 (CVA table), each once, sorted by sortCardsByTable
it('paper forms: one Affective form per cupper per specialty lot, commodity once')  // layout 'paper'
it('paper forms: every copy keeps the lot link and its number')  // qr_code === lot's; lot_number kept
it('paper forms with nobody listed: blankCopies unnamed sets')
// cva-cards.test.ts: rewrite the qr / qr_payload cases to the new signature; payload tests go
// sample-visibility.test.ts
it('paper forms default off')
it('an object stored before paper forms existed reads paper forms off')  // stored { showCvaQr: false, showBuyer: false } → paperForms false, showBuyer false
it('persists the paper forms tick')
// cva-affective-card.test.tsx
it('draws the lot number in the QR when the card has one')
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/lib/cupping/print-cards.test.ts src/lib/cupping/cva-cards.test.ts src/lib/sample-visibility.test.ts src/components/pdf/cva-affective-card.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the helpers and the Affective QR.**

- [ ] **Step 4: Wire the dialog.**
  - Generate through `planCardPrint`. Drop the second `QRCode.toDataURL` pass: every card already carries its lot link QR.
  - `layout 'lot'` renders `LotCardThermalDocument` / `LotCardA4Document`; `'paper'` renders today's `ThermalCuppingCardDocument` / `ThermalCuppingCardA4Document`.
  - Replace the "show CVA QR" checkbox (~lines 796–820) with `Paper forms`, which toggles `paperForms`.
  - Show the cupper count and roster blocks (~lines 744–790) only when `paperForms` is ticked.
  - The predicted card count is `fullSamples.length` unless `paperForms` is ticked.
  - Remove every log line that prints `tracking_number` (~lines 316, 375, 376, 429, 436). The error at ~436 logs `sample.id` instead.
  - `uniqueSampleIds` stays for the stage commit.

- [ ] **Step 5: Run the tests, the typecheck and a SAN sweep**

Run:
- `npx vitest run src/lib/cupping/ src/lib/sample-visibility.test.ts src/components/pdf/`
- `npx tsc --noEmit -p . 2>&1 | grep -E "print-cupping-cards-dialog|cva-cards|print-cards|sample-visibility|cva-affective-card|lot-card"`
- `grep -n "tracking_number" src/components/cupping/print-cupping-cards-dialog.tsx`

Expected: PASS; nothing printed. The grep shows only the `tracking_number: string` type field and the `tracking_number: ''` card-data line, with no log line.

- [ ] **Step 6: Commit**

```bash
git add src/lib/cupping/print-cards.* src/lib/cupping/cva-cards.* src/lib/sample-visibility.* src/components/pdf/cva-affective-card.* src/components/cupping/print-cupping-cards-dialog.tsx
git commit -m "feat(print): one card per lot by default; Paper forms prints the full cards with the lot QR"
```

- [ ] **Step 7: Whole-branch check**

Run: `npx vitest run` and `npx tsc --noEmit -p .`
Expected: no new failures against main (only the 19 known unhandled errors), and the typecheck is clean on every path this plan touched. `wc -l src/app/cupping/page.tsx` ≤ 1,937.
