# Lab Cupping on a Phone Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On phone-sized screens, `/cupping` shows the calibration phone layout (number tabs, the lot's title, attribute list with the score sheet, cup-defect drawer, aromas, comments) and saves each finished card, as it goes, to the same record the computer writes.

**Architecture:** The page keeps loading everything as today. A pure `lab-card` module takes over the page's card types, its taint classifier and its save body, so the phone and the computer send the same thing. A new `src/components/cupping/phone/` folder holds the translation between lab defects and calibration's cup marks, phone-only cards in localStorage, an autosave hook, a store over the page's maps, and the phone view, which is built from calibration's own pieces with two new optional props. `my-samples` gains a per-lot `score_lock`.

**Tech Stack:** Next.js 15.5 App Router, React 19, TypeScript, Tailwind, shadcn/ui, Supabase (service role in routes), vitest 2 + @testing-library/react on jsdom.

**Spec:** `docs/superpowers/specs/2026-12-21-lab-cupping-phone-design.md` (approved by Daniel 2026-12-21). Read it before starting; this plan argues from it.

## Global Constraints

- Never render `samples.tracking_number` (`SAN-xxxxx/yy`). A lot is named only by `sampleShortName(sample) ?? 'Sample'` (`src/lib/sample-reference.ts`).
- Shared calibration pieces (`src/components/calibration/**`) get only optional props, each defaulting to today's behaviour. `npx vitest run src/lib/calibration src/components/cupping/score-sheet.test.tsx` stays green.
- `src/app/cupping/page.tsx` stays under 2,000 lines (1,911 at `ef86e77e`).
- No database change, no SQL.
- No emojis in the UI. In spec `#22c55e`, out of spec `#ef4444`, house olive `#556b2f`.
- Lab text is English. Calibration pieces run on their default English context (`useI18n()` with no provider).
- Save timings are calibration's: debounce `600` ms, retry `4000` ms.
- Copy, exactly: `Cupping`, `On this phone`, `Saving…`, `Saved`, `Not saved`, `Locked`, `Full page`, `Phone view`, `Comments`, `Cup` (the Flavor descriptor's label), `Descriptor…` (its empty option), `Matches profile: {name}`, `Also on this card: {name} — edit on the computer`, `Lots` (the tab strip's label).
- Workspace `/Users/danielwolthers/Documents/GitHub/WAQC-cupping-phone`, branch `feat/cupping-phone`. Run every command from there. Commit after each task and never push. Daniel decides when it goes to `main`.
- Route files export only HTTP handlers (`next build` rejects other exports). Helpers go in `src/lib/`.
- End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Defects that no longer fit the cups.** Example: two saved defects of 6 cups each on a 10-cup lot. The one that can't be placed must pass through untouched, never shortened. Pinned in Task 4 by `passes through an entry that no longer fits the free cups`.
2. **A quality's defect that a pass-through entry already holds.** If a name is saved twice, or comes from a scanned bare name, the cup panel must not offer it, or the phone writes a second entry under the same name. Pinned in Task 4 by `gridDefects hides names held by pass-through entries`.
3. **Comments are one per lot, shared by every cupper** (`quality_assessments.cupping_comments`). An autosave that resends an untouched comment box would overwrite another cupper's newer comment with a stale copy. The phone sends `cupping_comments` only once this cupper has edited it on this lot. Pinned in Task 1 (`buildScoreBody leaves comments out when none are given`) and Task 7 (`sends cupping_comments only after the cupper writes one`).
4. **Leaving with a save pending:** the Full page switch, the page hiding, or the view unmounting. A finished card goes out at once with `keepalive`; an unfinished one stays on the phone. Pinned in Task 5 by `flushes with keepalive when the page hides` and `flushes on unmount`.
5. **A sent card that becomes unfinished again**, when the cupper clears an attribute. The lot now has a server row, so it keeps saving to the server and never goes back to phone-only. Pinned in Task 5 by `keeps saving to the server after a sent card is cleared`.

---

## File map

| File | Status | Responsibility |
|---|---|---|
| `src/lib/cupping/lab-card.ts` | new | The lab's card record types, taint classifier, loader parse of saved defects, save body, spec hint, Flavor descriptor list, finished/out-of-spec checks |
| `src/lib/cupping/score-lock.ts` | new | One lot's score lock (flag + the 423's message) |
| `src/lib/pre-certificate-lock.ts` | modify | Add a batched pre-certificate lookup for a whole queue |
| `src/app/api/cupping/my-samples/route.ts` | modify | Hand each lot its `score_lock` |
| `src/components/calibration/guest/attribute-input.tsx` | modify | Optional `outOfSpec` |
| `src/components/calibration/guest/cup-grid.tsx` | modify | Optional `intensityOptions`, `allowAdd` |
| `src/components/cupping/phone/cup-marks.ts` | new | Lab defects ⇄ calibration cup marks |
| `src/components/cupping/phone/local-card.ts` | new | Phone-only cards in localStorage |
| `src/components/cupping/phone/use-phone-autosave.ts` | new | Phone-only until finished, then debounced server saves |
| `src/components/cupping/phone/lab-card-store.ts` | new | The phone's view of the page's maps, plus the lot list |
| `src/components/cupping/phone/use-phone-view.ts` | new | Phone view or full page: breakpoint plus the remembered switch |
| `src/components/cupping/phone/phone-defects.tsx` | new | The cup drawer for one lot |
| `src/components/cupping/phone/lab-phone-view.tsx` | new | The phone screen |
| `src/app/cupping/page.tsx` | modify | Use `lab-card`, keep saved defects in the loader, switch to the phone view |

---

### Task 1: The lab card module, used by the page

**Files:**
- Create: `src/lib/cupping/lab-card.ts`
- Test: `src/lib/cupping/lab-card.test.ts`
- Modify: `src/app/cupping/page.tsx`:
  - lines 84-122: types and `classifyDefectAsTaint` move out;
  - lines 589-617: loader defects;
  - lines 757-773: `updateDefect`;
  - lines 798-813: `handleSaveCurrent` body;
  - lines 1228-1231: ScoreSheet hint;
  - line 1425: `isFlavorAttr`;
  - lines 1510 and 1621: the descriptor lists.

**Interfaces:**
- Consumes: `TaintFaultDefect` (`@/types/taint-fault-configuration`), `AttributeWithScale` (`@/types/cupping-templates`), `AttributeValidationRule` and `validateScoreAgainstRule` (`@/types/attribute-scales`), `CupperSensory` (`@/lib/sensory`).
- Produces (all exported from `src/lib/cupping/lab-card.ts`):

```ts
export interface CuppingAttribute { attribute: string; value: number | null }
export interface CuppingDefect {
  id: string
  name: string
  cups_affected: number
  intensity: number
  is_taint: boolean
  /** 1-based cups the phone placed it on, kept from the saved entry. */
  cups?: number[]
  /** The entry exactly as stored (object or bare-name string). Only on loaded entries, until edited. */
  saved?: unknown
}
export interface CuppingData { sample_id: string; attributes: CuppingAttribute[]; defects: CuppingDefect[] }
export interface DefectBuckets { taints: unknown[]; faults: unknown[] }
export interface CuppingScoreBody {
  attributes: CuppingAttribute[]
  flavor_descriptor: string | null
  defects: DefectBuckets
  cupping_comments?: string | null
  sensory?: CupperSensory
}
export function classifyDefectAsTaint(config: TaintFaultDefect | undefined, intensity: number): boolean
export function parseSavedDefects(saved: unknown): CuppingDefect[]
export function computerDefectBuckets(defects: CuppingDefect[]): DefectBuckets
export function buildScoreBody(input: {
  attributes: CuppingAttribute[]
  flavorDescriptor?: string | null
  defects: DefectBuckets
  /** undefined: leave the lot's comment alone (key omitted). */
  comments?: string | null
  sensory?: CupperSensory
}): CuppingScoreBody
export function specHint(rule: AttributeValidationRule | null | undefined): string | null
export const FLAVOR_DESCRIPTORS: readonly string[]
export function isFlavorAttribute(name: string): boolean
export function attributeOutOfSpec(attribute: AttributeWithScale, value: number | null): boolean
export function isCardFinished(attributes: AttributeWithScale[], values: CuppingAttribute[]): boolean
```

- [ ] **Step 1: Install dependencies and take a baseline**

Run: `npm ci && npx vitest run src/lib/calibration src/components/cupping`
Expected: install exits 0; every test passes. Note the count.

- [ ] **Step 2: Write the failing tests in `src/lib/cupping/lab-card.test.ts`**

```ts
describe('parseSavedDefects', () => {
  it('keeps each saved entry, its cups and its bucket', () => {
    const phenol = { id: 'x', name: 'Phenol', cups_affected: 2, intensity: 1.5, is_taint: true, cups: [3, 4] }
    const mold = { name: 'Mold', cups_affected: 1, intensity: 4, is_taint: false }
    const out = parseSavedDefects({ taints: [phenol], faults: [mold] })
    expect(out[0]).toMatchObject({ name: 'Phenol', cups_affected: 2, intensity: 1.5, is_taint: true, cups: [3, 4] })
    expect(out[0].saved).toBe(phenol)
    expect(out[1]).toMatchObject({ name: 'Mold', is_taint: false })
    expect(out[1].cups).toBeUndefined()
  })
  it('names a scanned bare-name entry', () => {
    expect(parseSavedDefects({ taints: ['Phenol'], faults: [] })[0])
      .toMatchObject({ name: 'Phenol', cups_affected: 0, intensity: 1, is_taint: true, saved: 'Phenol' })
  })
  it('ignores cups that are not distinct whole cup numbers', () => {
    expect(parseSavedDefects({ taints: [{ name: 'A', cups_affected: 3, intensity: 1, cups: [0, 'a', 2.5] }] })[0].cups).toBeUndefined()
    expect(parseSavedDefects({ taints: [{ name: 'A', cups_affected: 2, intensity: 1, cups: [2, 2] }] })[0].cups).toBeUndefined()
  })
  it('gives each entry its own id', () => {
    const out = parseSavedDefects({ taints: ['A', 'B'], faults: [] })
    expect(new Set(out.map((d) => d.id)).size).toBe(2)
  })
  it('reads nothing from a missing or malformed value', () => {
    expect(parseSavedDefects(null)).toEqual([])
    expect(parseSavedDefects({})).toEqual([])
    expect(parseSavedDefects({ taints: 'x' })).toEqual([])
  })
})

describe('computerDefectBuckets', () => {
  it("sends today's entries, split by kind, without the saved copy", () => {
    const [a, b] = parseSavedDefects({ taints: [{ name: 'A', cups_affected: 1, intensity: 1 }], faults: [{ name: 'B', cups_affected: 1, intensity: 5 }] })
    const out = computerDefectBuckets([a, b])
    expect(out.taints).toHaveLength(1)
    expect(out.faults).toHaveLength(1)
    expect(out.taints[0]).toMatchObject({ id: a.id, name: 'A' })
    expect('saved' in (out.taints[0] as object)).toBe(false)
  })
})

describe('buildScoreBody', () => {
  const defects = { taints: [], faults: [] }
  it("matches the computer's body", () => {
    const body = buildScoreBody({ attributes: [], flavorDescriptor: '', defects, comments: '' })
    expect(body).toEqual({ attributes: [], flavor_descriptor: null, defects, cupping_comments: null })
    const sensory = { picks: [], profile_id: null, profile_match: null }
    expect(buildScoreBody({ attributes: [], defects, comments: null, sensory }).sensory).toBe(sensory)
  })
  it('leaves comments out when none are given', () => {
    expect('cupping_comments' in buildScoreBody({ attributes: [], defects })).toBe(false)
  })
})

describe('specHint', () => {
  it('words a minimum and a range', () => {
    expect(specHint({ type: 'minimum', min_value: 80 })).toBe('Spec ≥80')
    expect(specHint({ type: 'range', min_value: 6, max_value: 8 })).toBe('Spec 6-8')
    expect(specHint(null)).toBeNull()
  })
})

describe('attributeOutOfSpec', () => {
  const attr = { attribute: 'Body', scale: { type: 'numeric', min: 0, max: 10, increment: 0.25 }, validation_rule: { type: 'minimum', min_value: 6 } } as AttributeWithScale
  it("mirrors the computer table's per-row check", () => {
    expect(attributeOutOfSpec(attr, 5.5)).toBe(true)
    expect(attributeOutOfSpec(attr, 6)).toBe(false)
    expect(attributeOutOfSpec(attr, null)).toBe(false)
    expect(attributeOutOfSpec({ ...attr, validation_rule: undefined }, 1)).toBe(false)
  })
})

describe('isCardFinished', () => {
  const a = (attribute: string) => ({ attribute, scale: { type: 'boolean' } }) as AttributeWithScale
  it('needs every attribute scored; a No counts', () => {
    expect(isCardFinished([a('X'), a('Y')], [{ attribute: 'X', value: 1 }, { attribute: 'Y', value: null }])).toBe(false)
    expect(isCardFinished([a('X'), a('Y')], [{ attribute: 'X', value: 1 }, { attribute: 'Y', value: 0 }])).toBe(true)
    expect(isCardFinished([], [])).toBe(false)
  })
})

describe('classifyDefectAsTaint', () => {
  it('honours the taint range; null is always a fault; no config uses ≤ 3', () => {
    const cfg = { taint_range: { min: 0, max: 2 } } as TaintFaultDefect
    expect(classifyDefectAsTaint(cfg, 2)).toBe(true)
    expect(classifyDefectAsTaint(cfg, 2.5)).toBe(false)
    expect(classifyDefectAsTaint({ ...cfg, taint_range: null }, 1)).toBe(false)
    expect(classifyDefectAsTaint(undefined, 3)).toBe(true)
  })
})
```

Also add one test: `isFlavorAttribute` is true for `Flavor`, `flavor/bebida` and `FLAVOR`, and false for `Aftertaste`. Then add one more: `FLAVOR_DESCRIPTORS` equals `['Strong Rio', 'Rio', 'Rioy/Rio', 'Rioy', 'Hardish', 'Hard', 'Softish', 'Soft', 'S. Soft', 'Special']`.

- [ ] **Step 3: Run the tests to see them fail**

Run: `npx vitest run src/lib/cupping/lab-card.test.ts`
Expected: FAIL, because `./lab-card` cannot be resolved.

- [ ] **Step 4: Implement `src/lib/cupping/lab-card.ts`**

- `classifyDefectAsTaint` moves verbatim from `page.tsx:102-122`, doc comment included.
- `parseSavedDefects`:
  - Walk `taints`, then `faults`, each only if it is an array. Skip `null` items.
  - A string item: the name is the string, `cups_affected` 0, `intensity` 1.
  - An object item: `name` is `String(item.name ?? '')`, `cups_affected` is `Number(item.cups_affected) || 0`, `intensity` is `Number(item.intensity) || 1`. These are the loader's own `|| 0` and `|| 1`.
  - `is_taint` comes from the bucket.
  - `cups` is kept only when it is an array of distinct integers ≥ 1.
  - `saved` is the item itself.
  - `id` is `${Date.now()}-${Math.random()}`, as today.
- `computerDefectBuckets`: split by `is_taint`; each item is the entry minus `saved`.
- `buildScoreBody` follows `handleSaveCurrent`:
  - `flavor_descriptor` is `flavorDescriptor || null`;
  - `cupping_comments` is `comments || null` only when `comments !== undefined`, otherwise the key is left out;
  - `sensory` is present only when given.
- `attributeOutOfSpec`: `value !== null && !!attribute.validation_rule && !validateScoreAgainstRule(value, attribute.validation_rule).valid`. This is the computer table's row check (`page.tsx:1415`).
- `isCardFinished`: `attributes.length > 0`, and every attribute has a value in `values` that is neither `null` nor `undefined`.

- [ ] **Step 5: Run the tests to see them pass**

Run: `npx vitest run src/lib/cupping/lab-card.test.ts`
Expected: PASS.

- [ ] **Step 6: Point the page at the module**

In `src/app/cupping/page.tsx`:

- Delete the local `CuppingAttribute`, `CuppingDefect` and `CuppingData` interfaces and `classifyDefectAsTaint`. Import them from `@/lib/cupping/lab-card`.
- Loader: replace both `forEach` blocks under `if (userScore.defects)` with `defaultCuppingData.defects = parseSavedDefects(userScore.defects)`.
- `updateDefect`: the edited entry becomes `{ ...d, ...updates, saved: undefined }`. A computer edit must never leave a stale stored copy for the phone to resend.
- `handleSaveCurrent`: build the body with `buildScoreBody` instead of the inline object:
  - `attributes: cuppingData.attributes`
  - `flavorDescriptor: flavorDesc`
  - `defects: computerDefectBuckets(cuppingData.defects)`
  - `comments: cuppingCommentsMap.get(activeSampleId) ?? null` (the computer always sends the key)
  - `sensory: sensoryPayload`
- The ScoreSheet `hint` (around line 1229) becomes `specHint(validation_rule)`. Leave the table's `validationDisplay` (around line 1419) alone, because its text has no "Spec " prefix.
- `isFlavorAttr` becomes `isFlavorAttribute(attribute)`, and both inline descriptor arrays become `FLAVOR_DESCRIPTORS`.

The computer keeps sending the same body. Two side effects:
- an entry saved with `cups` now keeps them on a computer save;
- a scanned bare-name defect now shows, and saves back, its name. Today the loader read `'Phenol'.name`, so the name came back blank.

- [ ] **Step 7: Verify**

Run:
```bash
npx vitest run src/lib/cupping src/components/cupping
npx tsc --noEmit -p . 2>&1 | grep -E "src/(app/cupping/page|lib/cupping/lab-card)" ; echo "tsc-filtered-exit:$?"
wc -l src/app/cupping/page.tsx
```
Expected:
- all tests pass;
- the grep prints nothing (`tsc-filtered-exit:1`);
- the page is under 1,911 lines.

- [ ] **Step 8: Commit**

```bash
git add src/lib/cupping/lab-card.ts src/lib/cupping/lab-card.test.ts src/app/cupping/page.tsx
git commit -m "refactor(cupping): the lab card record in its own module; the loader keeps each saved defect and its cups"
```

---

### Task 2: Each lot's score lock in my-samples

**Files:**
- Modify: `src/lib/pre-certificate-lock.ts` (add after `withPreCertificateLock`)
- Modify: `src/lib/pre-certificate-lock.test.ts`
- Create: `src/lib/cupping/score-lock.ts`
- Test: `src/lib/cupping/score-lock.test.ts`
- Modify: `src/app/api/cupping/my-samples/route.ts`:
  - the samples `select` at line 207 adds `locked, scanned_at, certificate_generated_at`;
  - `samplesWithStatus` at line 301 adds `score_lock`.
- Modify: `src/app/api/samples/[id]/cupping-score/route.ts:63`, so the 423 text uses `SCORE_LOCK_PREFIX`. The text itself is unchanged.
- Modify: `src/app/api/cupping/my-samples/route.test.ts`

**Interfaces:**
- Consumes: `computeContentLock`, `LockableSample` (`@/lib/sample-edit-permissions`), `PRE_CERTIFICATE_LOCK_MESSAGE` (`@/lib/pre-certificate`).
- Produces:

```ts
// src/lib/pre-certificate-lock.ts
export async function preCertificateLockedIds(db: SupabaseClient<any>, sampleIds: string[]): Promise<Set<string>>
// src/lib/cupping/score-lock.ts
export interface ScoreLock { locked: boolean; message: string | null }
export const SCORE_LOCK_PREFIX = 'Cupping scores are locked and cannot be edited.'
export function scoreLockFor(sample: LockableSample, preCertificate: boolean): ScoreLock
```

`my-samples` adds `score_lock: ScoreLock` to every sample it returns.

- [ ] **Step 1: Write the failing tests**

`src/lib/cupping/score-lock.test.ts`:
```ts
const open = { locked: false, scanned_at: null, certificate_generated_at: null }
it('leaves an open lot open', () => expect(scoreLockFor(open, false)).toEqual({ locked: false, message: null }))
it("locks a scanned lot with the save route's words", () => {
  const l = scoreLockFor({ locked: true, scanned_at: '2026-12-01T00:00:00Z', certificate_generated_at: null }, false)
  expect(l.locked).toBe(true)
  expect(l.message).toMatch(/^Cupping scores are locked and cannot be edited\. .*OCR scan/)
})
it('locks a lot 7 days after its certificate', () => {
  const eight = new Date(Date.now() - 8 * 86_400_000).toISOString()
  expect(scoreLockFor({ ...open, certificate_generated_at: eight }, false).message).toMatch(/7 days/)
})
it('locks a lot with a pre-certificate', () =>
  expect(scoreLockFor(open, true).message).toBe(`${SCORE_LOCK_PREFIX} ${PRE_CERTIFICATE_LOCK_MESSAGE}`))
it("keeps the lot's own reason over a pre-certificate", () =>
  expect(scoreLockFor({ locked: true, scanned_at: '2026-12-01T00:00:00Z', certificate_generated_at: null }, true).message).toMatch(/OCR scan/))
```

In `src/lib/pre-certificate-lock.test.ts`, extend the fake's `then` so a `certificates` query that is awaited directly resolves to `{ data: opts.certificates ?? [], error: opts.certificatesError ?? null }`. Then add:
```ts
describe('preCertificateLockedIds', () => {
  const two = [...lot, { id: 'lab2', lab_source_sample_id: null }]
  it('locks every lot whose contract group holds a pre-certificate', async () => {
    const d = db({ samples: two, certificates: [{ sample_id: 'sib1' }] })
    expect(await preCertificateLockedIds(d as never, ['lab', 'lab2'])).toEqual(new Set(['lab']))
  })
  it('asks the certificates once, for every group member', async () => {
    const d = db({ samples: two, certificates: [] })
    await preCertificateLockedIds(d as never, ['lab', 'lab2'])
    expect(d.calls.filter((c) => c[0] === 'certificates' && c[2] === 'sample_id')).toHaveLength(1)
    expect(certIds(d)).toEqual(['lab', 'lab2', 'sib1', 'sib2'])
  })
  it('fails closed on a failed read', async () =>
    expect(await preCertificateLockedIds(db({ samplesError: { code: 'X' } }) as never, ['lab', 'lab2'])).toEqual(new Set(['lab', 'lab2'])))
  it('treats a database without the setting as unlocked', async () =>
    expect(await preCertificateLockedIds(db({ samples: two, certificatesError: { code: '42703' } }) as never, ['lab'])).toEqual(new Set()))
  it('reads nothing for no lots', async () => {
    const d = db({})
    expect(await preCertificateLockedIds(d as never, [])).toEqual(new Set())
    expect(d.calls).toHaveLength(0)
  })
})
```

In `src/app/api/cupping/my-samples/route.test.ts`, mock the lookup. Use `vi.hoisted` so each test can set its answer, with the default `new Set()`:
```ts
const preCert = vi.hoisted(() => ({ preCertificateLockedIds: vi.fn(async () => new Set<string>()) }))
vi.mock('@/lib/pre-certificate-lock', () => preCert)
```
Then add:
- `hands each lot its score lock`. Seed `lot-commodity` with `locked: true, scanned_at: '2026-12-01T00:00:00Z'`. Its `score_lock.locked` is `true`, and an open lot gets `{ locked: false, message: null }`.
- `locks a lot whose contract group holds a pre-certificate`. With the mock answering `new Set(['lot-commodity'])`, that lot's `score_lock.locked` is `true`.
- `asks for pre-certificates once, for the whole queue`. The mock is called once, with the ids of the samples returned.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/lib/cupping/score-lock.test.ts src/lib/pre-certificate-lock.test.ts src/app/api/cupping/my-samples/route.test.ts`
Expected: FAIL. `score-lock` and `preCertificateLockedIds` don't exist, and `score_lock` is missing from the response.

- [ ] **Step 3: Implement**

- `scoreLockFor`:
  - `const lock = computeContentLock(sample)`.
  - If the lot is content-locked: `{ locked: true, message: \`${SCORE_LOCK_PREFIX} ${lock.message}\` }`.
  - Else, if it has a pre-certificate: the same shape with `PRE_CERTIFICATE_LOCK_MESSAGE`.
  - Else: `{ locked: false, message: null }`.
- `preCertificateLockedIds`, the same rule as `hasPreCertificate` but for many lots in three reads:
  1. Read the samples' own `id, lab_source_sample_id`. Each lot's lab unit is `lab_source_sample_id ?? id`.
  2. Read the members whose `lab_source_sample_id` is in those lab units.
  3. Read certificates `select('sample_id').in('sample_id', allGroupIds).not('standby_at', 'is', null).is('voided_at', null)`, with no `.limit()`.
  - A lot is locked when any member of its group has such a certificate.
  - A missing column (`isMissingColumn`) on the certificates read gives an empty set.
  - Any other failed read, or a thrown error, gives every input id (fail closed, as `hasPreCertificate` does).
- Route:
  - Compute `const preLocked = await preCertificateLockedIds(supabaseAdmin as any, queue.map((s: any) => s.id))` once, after `queue` is final.
  - Add `score_lock: scoreLockFor(sample, preLocked.has(sample.id))` to each sample.
  - Export nothing new from the route file.
- Save route line 63: `` `${SCORE_LOCK_PREFIX} ${scoreLock.message}` ``.

- [ ] **Step 4: Run the tests to see them pass**

Run the same command as Step 2. Expected: PASS, including every existing test in the three files.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pre-certificate-lock.ts src/lib/pre-certificate-lock.test.ts src/lib/cupping/score-lock.ts src/lib/cupping/score-lock.test.ts src/app/api/cupping/my-samples/route.ts src/app/api/cupping/my-samples/route.test.ts "src/app/api/samples/[id]/cupping-score/route.ts"
git commit -m "feat(cupping): my-samples tells each lot whether its scores are locked, and why"
```

---

### Task 3: Two optional props on calibration's phone pieces

**Files:**
- Modify: `src/components/calibration/guest/attribute-input.tsx`:
  - `AttributeInputProps`, lines 15-21;
  - `ScoreBox`, line 107;
  - `AttributeInput`, line 183 and its three branches.
- Modify: `src/components/calibration/guest/cup-grid.tsx`:
  - `CupGridProps`, lines 12-22;
  - `cells`, line 130;
  - `IntensityStrip`, lines 362-394, and its call sites at 287-293 and 328-335.
- Test: `src/components/calibration/guest/attribute-input.test.tsx` (new)
- Test: `src/components/calibration/guest/cup-grid.test.tsx` (new)

**Interfaces:**
- Produces:
  - `AttributeInputProps.outOfSpec?: boolean`. When true:
    - the score box gets `aria-invalid="true"` and red text (`text-[#ef4444]`);
    - on yes/no, the chosen pill's text is red.
    - The default is today's look.
  - `CupGridProps.intensityOptions?: (defect: CalibrationDefect) => number[]`, the intensities offered for a form defect, in order.
    - Default: `intensityChoices(defect)`, today's 1…max on one line.
    - When given: the strip shows those values, at most 8 to a line, wrapping.
  - `CupGridProps.allowAdd?: boolean`.
    - Default `true`.
    - `false` drops the "Add a defect" cell, and with it the typed-defect form. The defect cells fill lines of three, and the last line may be short.
- `IntensityStrip` takes `values: number[]` and `wrap?: boolean` in place of `max`:
  - its columns are `wrap ? Math.min(8, values.length) : values.length`;
  - it shows each value as `{n}`;
  - it passes `n` to `kindOf` and `onPick`.
  - The added-defect strip passes `values` = 1…`addedMax`, and no `wrap`.

- [ ] **Step 1: Write the failing tests**

`attribute-input.test.tsx`:
```ts
const body = { attribute: 'Body', scale: { type: 'numeric', min: 0, max: 10, increment: 0.25 } } as AttributeWithScale
it('marks an out-of-spec score', () => {
  render(<AttributeInput attribute={body} value={5} onChange={() => {}} outOfSpec />)
  expect(screen.getByRole('textbox', { name: 'Body' })).toHaveAttribute('aria-invalid', 'true')
})
it('leaves the score as it was without the prop', () => {
  render(<AttributeInput attribute={body} value={5} onChange={() => {}} />)
  expect(screen.getByRole('textbox', { name: 'Body' })).not.toHaveAttribute('aria-invalid')
})
```

`cup-grid.test.tsx` uses `phenol = { name: 'Phenol', max_intensity: 3, increment: 1, taint_range: { min: 1, max: 2 } }`, and a helper that opens cup 1 (`getByRole('button', { name: /^Cup 1/ })`), then the `Phenol` cell:
- `offers the add-defect cell by default`: after opening cup 1, a button named `Add a defect` exists.
- `hides the add-defect cell when allowAdd is false`: none exists.
- `offers whole intensities by default`: the group `Phenol: Intensity` holds buttons `1`, `2` and `3` only.
- `offers the given intensities, eight to a line`. Give `intensityOptions={() => Array.from({ length: 40 }, (_, k) => (k + 1) * 0.25)}`, then:
  - expect 40 buttons in the group;
  - expect the group's `style.gridTemplateColumns` to be `repeat(8, minmax(0, 1fr))`;
  - click `2.25`; `onChange` was last called with `[{ cup: 1, defect: 'Phenol', intensity: 2.25 }]`.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/components/calibration/guest`
Expected: FAIL. `outOfSpec`, `allowAdd` and `intensityOptions` have no effect yet, and the default-behaviour tests pass already.

- [ ] **Step 3: Implement the three props as specified above**

- [ ] **Step 4: Run the tests to see them pass, and calibration's**

Run: `npx vitest run src/components/calibration src/lib/calibration src/components/cupping/score-sheet.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/calibration/guest/attribute-input.tsx src/components/calibration/guest/cup-grid.tsx src/components/calibration/guest/attribute-input.test.tsx src/components/calibration/guest/cup-grid.test.tsx
git commit -m "feat(calibration): optional out-of-spec mark, intensity list and no add-defect cell, for the lab's phone"
```

---

### Task 4: Cup marks ⇄ lab defects

**Files:**
- Create: `src/components/cupping/phone/cup-marks.ts`
- Test: `src/components/cupping/phone/cup-marks.test.ts`

**Interfaces:**
- Consumes:
  - from Task 1: `CuppingDefect`, `DefectBuckets`, `classifyDefectAsTaint`;
  - from `@/lib/calibration/types`: `CalibrationDefect`, `CupDefect`, `CupLayout`;
  - `TaintFaultDefect`.
- Produces:

```ts
export function labIntensityChoices(defect: Pick<CalibrationDefect, 'increment' | 'max_intensity'>): number[]
export function toCalibrationDefects(names: string[], configs: Map<string, TaintFaultDefect>): CalibrationDefect[]
export interface PhoneDefects { marks: CupDefect[]; passThrough: CuppingDefect[] }
export function splitForPhone(defects: CuppingDefect[], offered: CalibrationDefect[], cups: number): PhoneDefects
export function gridDefects(offered: CalibrationDefect[], passThrough: CuppingDefect[]): CalibrationDefect[]
export function oneIntensityPerDefect(prev: CupDefect[], next: CupDefect[]): CupDefect[]
export function fromPhone(marks: CupDefect[], passThrough: CuppingDefect[], configs: Map<string, TaintFaultDefect>): CuppingDefect[]
export function phoneDefectBuckets(defects: CuppingDefect[]): DefectBuckets
export function phoneCupLayout(cups: number): CupLayout
```

**Rules (from the spec, "Cup defects"):**
- `labIntensityChoices`:
  - The step is `increment`. A missing or non-finite step is `0.5`, and a step of 0 or less is `1`.
  - The maximum is `max_intensity` when finite and above 0, else `10`.
  - Values are `step, 2·step, …` up to the maximum (with `1e-9` slack), each rounded to 2 decimals.
- `toCalibrationDefects`:
  - Keeps the list order and drops repeated names.
  - With a config: `{ name, max_intensity: cfg.max_intensity ?? 10, increment: cfg.increment ?? 0.5, taint_range: cfg.taint_range }`.
  - Without one: `max_intensity` 10, `increment` 0.5, `taint_range: { min: 0, max: 3 }`. That is the computer's no-config `≤ 3` rule.
- `splitForPhone`. An entry is taken over only when all of these hold:
  - its name is in `offered`;
  - its name occurs exactly once in `defects`;
  - `cups_affected` is an integer from 1 to `cups`.

  Placement:
  1. Taken entries whose `cups` are valid (length = `cups_affected`, all within 1…`cups`, none already used) go on those cups.
  2. The rest go, in their original order, on the lowest-numbered free cups.
  3. An entry with too few free cups left passes through.

  Output:
  - `marks` holds one `{ cup, defect: name, intensity }` per placed cup, sorted by cup, with no `kind`.
  - `passThrough` holds every other entry, as the same objects, in their original order.
- `gridDefects`: `offered` minus every name that appears in `passThrough`.
- `oneIntensityPerDefect`:
  - Find the cup in `next` whose mark is new, or differs from `prev` in defect or intensity.
  - If there is one, every mark in `next` with that defect takes its intensity.
  - If there is none (a cup was cleared), return `next` unchanged.
- `fromPhone`:
  - Group the marks by defect, in order of each defect's first cup.
  - Each group gives `{ id: \`phone:${name}\`, name, cups_affected: group.length, intensity, is_taint: classifyDefectAsTaint(configs.get(name), intensity), cups: sortedCups }`. It has no `saved`.
  - Append `passThrough` unchanged.
- `phoneDefectBuckets`: each entry is sent as `saved` when `saved !== undefined`. Otherwise it is sent as `{ name, cups_affected, intensity, is_taint }`, plus `cups` when present. Bucket by `is_taint`.
- `phoneCupLayout`: `'row'` up to 12 cups, `'two_rows'` above.

- [ ] **Step 1: Write the failing tests in `cup-marks.test.ts`**

Fixtures:
- `configs` maps `Phenol` to `{ taint_range: { min: 0, max: 2 }, max_intensity: 5, increment: 0.5 }` and `Mold` to `{ taint_range: null, max_intensity: 5, increment: 0.25 }`;
- `offered = toCalibrationDefects(['Phenol', 'Mold'], configs)`;
- `entry(name, count, extra?)` builds a `CuppingDefect`.

Tests:
- `labIntensityChoices`:
  - `{increment: 0.25, max_intensity: 1}` gives `[0.25, 0.5, 0.75, 1]`;
  - a missing increment with max 2 gives `[0.5, 1, 1.5, 2]`;
  - increment 0 with max 3 gives `[1, 2, 3]`;
  - `{0.25, 10}` gives 40 values, the last of them `10`.
- `toCalibrationDefects`:
  - maps the config fields;
  - a name without a config gets `{ max_intensity: 10, increment: 0.5, taint_range: { min: 0, max: 3 } }`;
  - repeated names are dropped and the order is kept.
- `splitForPhone`:
  - `restores saved cups that still match the count`: Phenol, count 2, `cups: [3, 7]`, gives marks on cups 3 and 7.
  - `places an entry without cups on the lowest free cups`: Phenol `[1, 2]` and Mold count 2 with no cups. Mold lands on 3 and 4.
  - `ignores saved cups that no longer match the count`: count 3 with `cups: [1, 2]` gives cups 1, 2 and 3.
  - `passes through a name saved more than once`: two Phenol entries give `marks` `[]` and both entries in `passThrough`.
  - `passes through a name not on the quality's list`.
  - `passes through an entry with no cup count`: `parseSavedDefects({ taints: ['Phenol'] })[0]`.
  - `passes through a count larger than the lot`: 12 on 10 cups.
  - `passes through an entry that no longer fits the free cups` (Review Focus 1): Phenol 6 and Mold 6 on 10 cups. Phenol takes cups 1-6, and Mold is in `passThrough` with `cups_affected` still 6.
  - `keeps pass-through entries as the very objects loaded`: `toBe`.
- `gridDefects hides names held by pass-through entries` (Review Focus 2): two Phenol entries pass through, so the result is `[Mold]` only.
- `oneIntensityPerDefect`:
  - changing cup 2 of two Phenol cups to 2 gives both 2;
  - a new Phenol cup at 1.5 gives every Phenol cup 1.5;
  - clearing a cup leaves the rest as they were.
- `fromPhone`:
  - `writes one entry per defect with its cups and count`: Phenol on cups 5 and 2 at 1.5 gives `{ name: 'Phenol', cups_affected: 2, intensity: 1.5, is_taint: true, cups: [2, 5] }`.
  - `classifies by the quality's taint range`: Phenol at 3 gives `is_taint: false`, and Mold at 1 gives `false`.
  - `appends pass-through entries untouched`.
  - `round-trips`: `splitForPhone(fromPhone(marks, [], configs), offered, 10).marks` equals `marks`.
- `phoneDefectBuckets`:
  - `sends an untouched loaded entry exactly as stored`: an entry with `saved: 'Phenol'` and `is_taint: true` gives `taints` `['Phenol']`.
  - `sends a phone entry with its cups`: the item `toEqual`s `{ name, cups_affected, intensity, is_taint, cups }`, with no `id`.
- `phoneCupLayout`: 10 gives `'row'`, 12 gives `'row'`, 13 gives `'two_rows'`.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/components/cupping/phone/cup-marks.test.ts`
Expected: FAIL, because the module can't be resolved.

- [ ] **Step 3: Implement `cup-marks.ts` to the rules above**

- [ ] **Step 4: Run the tests to see them pass**

Same command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/phone/cup-marks.ts src/components/cupping/phone/cup-marks.test.ts
git commit -m "feat(cupping): translate lab defects to cup marks and back, one entry per defect, everything else passed through"
```

---

### Task 5: Phone-only cards and the autosave hook

**Files:**
- Create: `src/components/cupping/phone/local-card.ts`
- Test: `src/components/cupping/phone/local-card.test.ts`
- Create: `src/components/cupping/phone/use-phone-autosave.ts`
- Test: `src/components/cupping/phone/use-phone-autosave.test.tsx`

**Interfaces:**
- Consumes: `CuppingDefect` and `CuppingScoreBody` from Task 1; `ScoreLock` from Task 2; `CupperSensory`.
- Produces:

```ts
// local-card.ts
export interface LocalCard {
  v: 1
  attributes: Record<string, number | null>
  flavor_descriptor: string | null
  defects: CuppingDefect[]
  /** null: the cupper has not touched this lot's comments. */
  comments: string | null
  sensory: CupperSensory | null
  updated_at: string
}
export function localCardKey(cupperId: string, sampleId: string): string // `waqc:cupping-phone:${cupperId}:${sampleId}`
export function readLocalCard(cupperId: string, sampleId: string): LocalCard | null // null when missing, unparsable or v !== 1; never throws
export function writeLocalCard(cupperId: string, sampleId: string, card: LocalCard): void // swallows storage errors
export function removeLocalCard(cupperId: string, sampleId: string): void

// use-phone-autosave.ts
export const SAVE_DELAY_MS = 600
export const RETRY_MS = 4_000
export type PhoneSaveState = 'idle' | 'local' | 'saving' | 'saved' | 'error' | 'locked'
export interface AutosaveLot { id: string; hasServerRow: boolean; lock: ScoreLock | null }
export interface PhoneAutosaveConfig {
  cupperId: string
  lots: AutosaveLot[]
  bodyFor: (sampleId: string) => CuppingScoreBody | null
  localCardFor: (sampleId: string) => LocalCard | null
  finished: (sampleId: string) => boolean
  restore: (sampleId: string, card: LocalCard) => void
}
export interface PhoneAutosave {
  stateOf: (sampleId: string) => PhoneSaveState
  lockMessage: (sampleId: string) => string | null
  /** Call after every edit of a lot. */
  changed: (sampleId: string) => void
  /** Call when the cupper moves off a lot. */
  leave: (sampleId: string) => void
}
export function usePhoneAutosave(config: PhoneAutosaveConfig): PhoneAutosave
```

**Behaviour (spec, "Saving"):**
- **Reading state.** Keep the latest `config` in a ref, refreshed on every render. Read `bodyFor`, `finished` and `localCardFor` only after React has committed the edit, through that ref. The page mutates its maps in place, so a value captured in the event handler can be stale.
- **Which lots are on the server.** Each lot starts from `hasServerRow` and is marked on the server after its first 2xx.
- **First sight of a lot** (an effect keyed on the lot ids):
  - locked → state `locked`, and `lockMessage` = `lock.message`;
  - else, on the server → `removeLocalCard` (the server wins);
  - else, if `readLocalCard` finds a card → `restore(id, card)` and state `local`.
- **`changed(id)`** records the id and bumps a state tick. An effect then handles it after commit:
  - a locked lot is ignored;
  - not on the server and not finished → `writeLocalCard(localCardFor(id))`, state `local`, no request;
  - not on the server and finished → send now;
  - on the server → re-arm a 600 ms timer, then send.
- **`leave(id)`**: if a timer is armed for the lot, send now. An unfinished phone-only card stays where it is.
- **Sending:**
  - `fetch('/api/samples/${id}/cupping-score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bodyFor(id)), keepalive })`, with the body read at send time.
  - One request per lot is in flight at a time. A change during a flight sends once more after it settles, with the newest body.
  - 2xx → the lot is on the server, `removeLocalCard`, state `saved` (or `saving` if another send is queued).
  - 423 → state `locked`, and `lockMessage` = the response JSON's `error` (fallback `This lot is locked.`). Timers are cleared, and that lot is never sent again.
  - Any other 4xx → state `error`, no retry. The next change tries again.
  - 5xx or a thrown error → state `error`, and a retry after 4 s, which reads the newest body.
- **Leaving the page.** `visibilitychange` to hidden, and `pagehide`, send every lot with an armed timer, with `keepalive: true`. So does unmount.
- `stateOf` is `idle` for a lot it knows nothing about.

- [ ] **Step 1: Write the failing tests**

`local-card.test.ts`:
- a card round-trips;
- the key is `waqc:cupping-phone:me:a`;
- an unparsable value reads `null`;
- `v: 2` reads `null`;
- `writeLocalCard` doesn't throw when `localStorage.setItem` throws (`vi.spyOn(Storage.prototype, 'setItem')`).

`use-phone-autosave.test.tsx` setup:
- `vi.useFakeTimers()`;
- `vi.stubGlobal('fetch', fetchMock)`;
- `localStorage.clear()` in `beforeEach`;
- `renderHook` from `@testing-library/react` over a config whose `bodyFor`, `finished` and `localCardFor` read a mutable `state` object.

The tests:
1. `keeps an unfinished card on the phone`. No fetch; `readLocalCard('me','a')` equals `localCardFor('a')`; `stateOf('a')` is `local`.
2. `sends the card the moment it is finished, without waiting`. A lot with no server row and `finished: true`. Right after `act(() => changed('a'))`, and with no timer advanced, fetch has been called once: URL `/api/samples/a/cupping-score`, `POST`, and the body is `bodyFor('a')`. After a 200, the phone card is gone and the state is `saved`.
3. `saves a lot with a server row 600 ms after the last change`. Two changes 300 ms apart; no call 599 ms after the second, one call at 600 ms.
4. `reads the lot when the save goes out, not when it changed`. Mutate `state` after `changed`; the request carries the mutated value.
5. `sends a finished card at once on leave`. A server-row lot: `changed`, then `leave`, and the call happens with no timer advanced.
6. `leaves an unfinished card on the phone on leave`. No call.
7. `one save in flight per lot; a change meanwhile goes after it with the newest state`. The first call stays pending. After a change and 600 ms there is still only one call. Once the first resolves, a second call carries the newest body.
8. `retries a failed save after 4 s`. The fetch rejects and the state is `error`. One call at +3999 ms, two at +4000 ms.
9. `a locked answer stops that lot`. A 423 with `{ error: 'Cupping scores are locked and cannot be edited. X' }` gives state `locked` and that `lockMessage`. There are no more calls after 10 s, nor after another `changed`.
10. `a lot locked on load never saves`. With `lock: { locked: true, message: 'm' }`, the state is `locked` and `lockMessage` is `m`; `changed` sends no request and writes no phone card.
11. `restores a card kept on the phone`. Seed a card before mount for a lot with no server row. `restore` is called with it, and the state is `local`.
12. `drops a phone card once the lot has a server row`. A card is present and `hasServerRow` is true. `restore` isn't called, and the card is removed.
13. `keeps saving to the server after a sent card is cleared` (Review Focus 5). The card finishes and gets a 200. Then `finished` becomes false and `changed` is called. At 600 ms a call goes out, and no phone card is written.
14. `flushes with keepalive when the page hides`. A server-row lot gets `changed`. Set `document.visibilityState` to `hidden` (`Object.defineProperty`) and dispatch `visibilitychange`. The call has `keepalive: true`.
15. `flushes on unmount` (Review Focus 4). `changed`, then `unmount()`. One call, with `keepalive: true`.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/components/cupping/phone/local-card.test.ts src/components/cupping/phone/use-phone-autosave.test.tsx`
Expected: FAIL, because the modules can't be resolved.

- [ ] **Step 3: Implement both modules to the behaviour above**

- [ ] **Step 4: Run the tests to see them pass**

Same command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/phone/local-card.ts src/components/cupping/phone/local-card.test.ts src/components/cupping/phone/use-phone-autosave.ts src/components/cupping/phone/use-phone-autosave.test.tsx
git commit -m "feat(cupping): phone cards stay on the phone until finished, then save as the cupper goes"
```

---

### Task 6: The store over the page's maps

**Files:**
- Create: `src/components/cupping/phone/lab-card-store.ts`
- Test: `src/components/cupping/phone/lab-card-store.test.ts`

**Interfaces:**
- Consumes:
  - from Task 1: `CuppingData`, `CuppingDefect`;
  - from Task 2: `ScoreLock`;
  - from Task 4: `toCalibrationDefects`;
  - from Task 5: `LocalCard`;
  - `SensoryConfig` (`@/components/cupping/commodity/use-sensory-card`), `CupperSensory`, `sampleShortName`, `AttributeWithScale`, `TaintFaultDefect`, `CalibrationDefect`.
- Produces:

```ts
export interface PhoneLotSource {
  id: string
  sample_type: string
  container_nr?: string | null
  ico_number?: string | null
  exporter_sample_number?: string | null
  offer_number?: string | null
  quality_spec?: { template?: { name_en?: string } | null } | null
  has_user_score?: boolean
  score_lock?: ScoreLock | null
}
export interface PhoneLot { id: string; number: number; title: string; subtitle: string; hasServerRow: boolean; lock: ScoreLock | null }
export function toPhoneLot(sample: PhoneLotSource, index: number, qualityName: string | null): PhoneLot

export interface LabCardStoreDeps {
  cupperId: string
  samples: PhoneLotSource[]
  activeId: string
  setActiveId: (id: string) => void
  emptyText: { title: string; body: string }
  cuppingDataMap: Map<string, CuppingData>
  setCuppingDataMap: (next: Map<string, CuppingData>) => void
  attributesMap: Map<string, AttributeWithScale[]>
  availableDefectsMap: Map<string, string[]>
  defectConfigsMap: Map<string, Map<string, TaintFaultDefect>>
  cupsPerSampleMap: Map<string, number>
  clientQualityMap: Map<string, { custom_name?: string }>
  flavorDescriptorMap: Map<string, string>
  setFlavorDescriptorMap: (update: (prev: Map<string, string>) => Map<string, string>) => void
  cuppingCommentsMap: Map<string, string>
  setCuppingCommentsMap: (update: (prev: Map<string, string>) => Map<string, string>) => void
  sensory: {
    configMap: Record<string, SensoryConfig>
    valueMap: Record<string, CupperSensory | null>
    setValue: (sampleId: string, v: CupperSensory) => void
    payloadFor: (sampleId: string) => CupperSensory | undefined
  }
  status: (sampleId: string) => 'pass' | 'fail' | 'pending'
}
export interface LabCardStore {
  cupperId: string
  lots: PhoneLot[]
  activeId: string
  setActiveId: (id: string) => void
  emptyText: { title: string; body: string }
  card: (id: string) => CuppingData | undefined
  attributes: (id: string) => AttributeWithScale[]
  offeredDefects: (id: string) => CalibrationDefect[]
  defectConfigs: (id: string) => Map<string, TaintFaultDefect>
  cups: (id: string) => number
  flavorDescriptor: (id: string) => string | null
  comments: (id: string) => string
  sensoryConfig: (id: string) => SensoryConfig | null
  sensoryValue: (id: string) => CupperSensory | null
  sensoryPayload: (id: string) => CupperSensory | undefined
  status: (id: string) => 'pass' | 'fail' | 'pending'
  setAttribute: (id: string, attribute: string, value: number | null) => void
  setDefects: (id: string, defects: CuppingDefect[]) => void
  setFlavorDescriptor: (id: string, value: string | null) => void
  setComments: (id: string, value: string) => void
  setSensory: (id: string, value: CupperSensory) => void
  localCard: (id: string, commentsTouched: boolean) => LocalCard | null
  restore: (id: string, card: LocalCard) => void
}
export function buildLabCardStore(deps: LabCardStoreDeps): LabCardStore
```

**Rules:**
- `toPhoneLot`:
  - `number` is `index + 1`.
  - `title` is `sampleShortName(sample) ?? 'Sample'`.
  - `subtitle` joins two parts with ` · `, skipping empty parts:
    - first, the container for an SS when it differs from the title; otherwise the type word: `{ pss: 'PSS', ss: 'SS', type: 'Type sample', specialty: 'Specialty' }`, falling back to the raw value;
    - then the quality name.
  - `hasServerRow` is `!!has_user_score`.
  - `lock` is `score_lock ?? null`.
- The lot's quality name is `clientQualityMap.get(id)?.custom_name || sample.quality_spec?.template?.name_en || null`, as the computer shows it (`page.tsx:1273`).
- `setAttribute` and `setDefects` follow the page's own pattern. Mutate that lot's `CuppingData` in place, then call `setCuppingDataMap(new Map(cuppingDataMap))`, so the full page sees the same objects.
- `setFlavorDescriptor(id, null)` deletes the key. Other values set it.
- `cups` falls back to 10. `offeredDefects` is `toCalibrationDefects(availableDefectsMap.get(id) ?? [], configs)`.
- `localCard` returns `null` when the lot has no card. Otherwise it captures the attributes as a record, the flavor descriptor, the defects, `comments: commentsTouched ? comments(id) : null`, the sensory value, and an ISO `updated_at`.
- `restore`:
  - sets only the attributes the lot still has;
  - replaces the defects;
  - sets the flavor descriptor when it isn't null, and the comments when they aren't null;
  - calls `sensory.setValue` when sensory isn't null.
  - All of it happens in one `setCuppingDataMap` call plus the functional map updates.

- [ ] **Step 1: Write the failing tests in `lab-card-store.test.ts`**

- `names a lot by its own number, never the SAN`. Input: `{ id: 'a', tracking_number: 'SAN-01234/26', sample_type: 'pss', exporter_sample_number: 'EXP-9' }`. The title is `EXP-9`, and `JSON.stringify(toPhoneLot(...))` does not contain `SAN-`.
- `numbers lots in the order given`: index 2 gives number 3.
- `subtitle: the container for an SS, else the type, then the quality`:
  - an SS with `ico_number: '002/1234/0001'`, `container_nr: 'MSCU123'` and quality `Brazil NY2` gives `MSCU123 · Brazil NY2`;
  - a PSS gives `PSS · Brazil NY2`.
- `does not repeat the title in the subtitle`. An SS with no ICO and container `MSCU123` gives title `MSCU123` and subtitle `SS · Brazil NY2`.
- `takes the client's quality name first`. A `custom_name` of `Dulce` puts `Dulce` in the subtitle; without one, the template's `name_en` is used.
- `setAttribute updates the card the page renders`. `setCuppingDataMap` receives a new Map, and the card's `Body` is 7.
- `restore applies a phone card, skipping attributes the quality no longer has`. A card with `{ Body: 7, Gone: 5 }` sets `Body` to 7 and adds no `Gone`. The defects are replaced; the flavor descriptor and comments are set; `sensory.setValue` is called.
- `restore leaves the comments alone when the card never touched them`. `comments: null` leads to no `setCuppingCommentsMap` call.
- `offers the quality's defects in its order, with its settings`.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/components/cupping/phone/lab-card-store.test.ts`
Expected: FAIL, because the module can't be resolved.

- [ ] **Step 3: Implement `lab-card-store.ts` to the rules above**

- [ ] **Step 4: Run the tests to see them pass**

Same command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/phone/lab-card-store.ts src/components/cupping/phone/lab-card-store.test.ts
git commit -m "feat(cupping): the phone's view of the cupping page's lots and cards"
```

---

### Task 7: The phone view

**Files:**
- Create: `src/components/cupping/phone/use-phone-view.ts`
- Test: `src/components/cupping/phone/use-phone-view.test.tsx`
- Create: `src/components/cupping/phone/phone-defects.tsx`
- Create: `src/components/cupping/phone/lab-phone-view.tsx`
- Test: `src/components/cupping/phone/lab-phone-view.test.tsx`

**Interfaces:**
- Consumes:
  - from Task 1: `buildScoreBody`, `specHint`, `FLAVOR_DESCRIPTORS`, `isFlavorAttribute`, `attributeOutOfSpec`, `isCardFinished`;
  - from Task 3: `AttributeInput` (`outOfSpec`, `onOpen`) and `CupGrid` (`allowAdd`, `intensityOptions`), plus `CupDots`;
  - from Task 4: `splitForPhone`, `gridDefects`, `oneIntensityPerDefect`, `fromPhone`, `labIntensityChoices`, `phoneDefectBuckets`, `phoneCupLayout`;
  - from Task 5: `usePhoneAutosave`, `PhoneSaveState`;
  - from Task 6: `LabCardStore`, `PhoneLot`.
  - Also `SampleTabs` (`@/components/calibration/sample-tabs`), `Brand`, `Notice` and `useWide` (`@/components/calibration/guest/shell`), `CupDrawer`, `ScoreSheet`, `SensoryWheelDialog`, `useI18n`, `CUPPER_PICK_CAP` and `leafTerm` (`@/lib/sensory`).
- Produces:

```ts
// use-phone-view.ts
export const FULL_PAGE_KEY = 'waqc:cupping:full-page'
export function usePhoneView(): { phone: boolean; wide: boolean; fullPage: boolean; setFullPage: (on: boolean) => void }
// phone = !wide && !fullPage. fullPage is read from localStorage ('1') in an effect; setFullPage writes or removes the key.

// phone-defects.tsx
export function PhoneDefects(props: {
  cups: number
  offered: CalibrationDefect[]
  configs: Map<string, TaintFaultDefect>
  defects: CuppingDefect[]
  disabled: boolean
  onChange: (next: CuppingDefect[]) => void
}): JSX.Element | null

// lab-phone-view.tsx
export function LabPhoneView(props: { store: LabCardStore; onFullPage: () => void }): JSX.Element
```

**PhoneDefects:**
- Split with `splitForPhone`. The cup panel offers `gridDefects(offered, passThrough)`.
- Render nothing when the panel offers no defect and there are no marks and no pass-through entries.
- Otherwise render `<CupDrawer label={i.t('defects')} summary={<CupDots cups defects={offered} value={marks} />}>` containing:
  - `<CupGrid cups layout={phoneCupLayout(cups)} defects={grid} value={marks} allowAdd={false} intensityOptions={labIntensityChoices} disabled onChange={(next) => onChange(fromPhone(oneIntensityPerDefect(marks, next), passThrough, configs))} />`;
  - then one line per pass-through entry: `Also on this card: {name} — edit on the computer`, using `Unnamed defect` for an empty name.

**LabPhoneView:**

*Outer element.* A root div with a ref, styled `--cal-dock: env(safe-area-inset-bottom, 0px)`.

*Header.* Sticky (`sticky top-0 z-20`), left padding `pl-[60px]` so it clears MainLayout's menu button (fixed `left-3`, 40 px). It holds:
- `Brand`;
- `Cupping` at 15 px bold;
- the active lot's save state at 12 px, red for `error`:
  - `local` → `On this phone`
  - `saving` → `Saving…`
  - `saved` → `Saved`
  - `error` → `Not saved`
  - `locked` → `Locked`
  - `idle` → empty
- a `Full page` button (`h-9 rounded-full border-[0.5px] px-3 text-[13px]`) that calls `onFullPage`.

*Lot tabs.* `SampleTabs`, also in the header, with `fill`, `label="Lots"`, `idPrefix="lab-tab-"`, and `tabs = lots.map(l => ({ id, number, children: <StatusDot/> }))`. `StatusDot` shows:

| State | Mark | Screen-reader text |
|---|---|---|
| Save state `local` | Hollow ring (`border-[1.5px] border-muted-foreground`) | "On this phone" |
| `status(id)` is pass | `#22c55e` dot | "In spec" |
| `status(id)` is fail | `#ef4444` dot | "Out of spec" |
| pending | none | none |

*Empty.* With no lots, show the header and `<Notice title={emptyText.title} body={emptyText.body} />`.

*Body.* `main` with `px-4 pt-4 pb-[calc(140px+env(safe-area-inset-bottom))]`, in this order:
1. `h2` (22 px, semibold) with `lot.title`, then a 13 px muted line with `lot.subtitle`.
2. When read-only (`lot.lock?.locked || stateOf(id) === 'locked'`): a muted rounded note with `lockMessage(id) ?? lot.lock?.message`. Every input is disabled.
3. Section `Attributes`. For each attribute:
   - `AttributeInput` with `outOfSpec={attributeOutOfSpec(a, v)}` and `onOpen` (when not read-only) opening the sheet at that index.
   - Right after the row where `isFlavorAttribute(a.attribute)`: a line with the label `Cup` and a native `<select>`, whose options are `Descriptor…` (value `''`) and then `FLAVOR_DESCRIPTORS`. It calls `setFlavorDescriptor(id, v || null)`.
4. The `ScoreSheet`:
   - items: `{ key: a.attribute, label: a.attribute, hint: specHint(a.validation_rule), scale, value }`;
   - `format={(n) => String(n)}`;
   - `accentClassName="bg-[#556b2f] text-white"`;
   - the page's English `text`.
5. When `sensoryConfig(id)?.notesEnabled`:
   - chips of `leafTerm(pick)`;
   - calibration's button markup, copied from `sample-panel.tsx:136-145`, labelled `i.t('aromas_flavors')` with the count `` `${n} of ${CUPPER_PICK_CAP}` ``;
   - `SensoryWheelDialog` with `cap={CUPPER_PICK_CAP}`, title `i.t('aromas_flavors')` and `readOnly`. Its `onSave` calls `setSensory(id, { picks, profile_id: config.profile?.id ?? null, profile_match: value?.profile_match ?? null })`.
6. When `sensoryConfig(id)?.profile`: `Matches profile: {name}` with a Yes / No pair (`aria-pressed`). Picking the same answer again clears it to `null`, as `SensoryCardRow` does.
7. Label `Comments` with a `textarea` (16 px text, so iOS does not zoom) showing `comments(id)`. A change calls `setComments`, adds the lot to the touched set (a `useRef<Set<string>>`), then calls `changed`.
8. `PhoneDefects` for the lot, with `onChange={(d) => { setDefects(id, d); changed(id) }}`.

*Every edit* calls `autosave.changed(id)` after the store setter.

*Changing lot.* `autosave.leave(activeId)`, then `setActiveId(next)`, then `rootRef.current?.scrollIntoView({ block: 'start' })`. The page scrolls inside MainLayout, not the window.

*Autosave config:*
- `lots`: `{ id, hasServerRow, lock }`.
- `bodyFor(id)`: `card(id) ? buildScoreBody({ attributes: card.attributes, flavorDescriptor: flavorDescriptor(id), defects: phoneDefectBuckets(card.defects), comments: touched.has(id) ? comments(id) : undefined, sensory: sensoryPayload(id) }) : null`.
- `localCardFor(id)`: `localCard(id, touched.has(id))`.
- `finished(id)`: `isCardFinished(attributes(id), card(id)?.attributes ?? [])`.
- `restore(id, c)`: `store.restore(id, c)`; if `c.comments !== null`, add the lot to the touched set.

- [ ] **Step 1: Write the failing tests**

`use-phone-view.test.tsx` stubs `window.matchMedia` with `Object.defineProperty`, as `DescribeOverlay.test.tsx:129` does:
- `opens the phone view on a phone-sized screen`: `matches: false` gives `phone` true and `wide` false.
- `remembers the full page on this device`: `setFullPage(true)` gives `phone` false and `localStorage[FULL_PAGE_KEY] === '1'`. A fresh `renderHook` reads it back. `setFullPage(false)` removes it.
- `never shows the phone view on a wide screen`: `matches: true` gives `phone` false.

`lab-phone-view.test.tsx` setup:
- a `Harness` that holds plain `Map` state, the way the page does, and renders `<LabPhoneView store={buildLabCardStore({...})} onFullPage={onFullPage} />`;
- `fetch` stubbed and fake timers;
- three PSS lots, `EXP-1` to `EXP-3`, each with `tracking_number: 'SAN-0000x/26'`;
- attributes `Fragrance`, numeric 0-10 by 0.25 with `{ type: 'minimum', min_value: 6 }`, and `Flavor`, numeric;
- quality `Brazil NY2`.

The tests:
1. `numbers the lots and titles the one in view`. Tabs `1`, `2` and `3` (role `tab`); heading `EXP-1`; the line `PSS · Brazil NY2`.
2. `never shows the SAN`. `container.textContent` does not contain `SAN-`.
3. `has none of the computer's staff tools`. No button matching `/Scan Cards|Validate|Generate Certificate|^Edit$/`, and no `Reports`.
4. `marks a started, unfinished lot as on this phone`. Type `7` into `Fragrance`. The first tab contains `On this phone`, so does the header, and no fetch is made.
5. `shows an out-of-spec score in red`. Type `5` into `Fragrance`; that textbox has `aria-invalid="true"`.
6. `the Flavor row carries its descriptor`. The combobox `Cup` lists `Descriptor…` followed by `FLAVOR_DESCRIPTORS`. Picking `Rio`, then finishing the card, sends `flavor_descriptor: 'Rio'`.
7. `sends cupping_comments only after the cupper writes one` (Review Focus 3).
   - Score both attributes: the request body has no `cupping_comments` key.
   - Type `Sweet` into `Comments` and advance 600 ms: the next body has `cupping_comments: 'Sweet'`.
8. `switching lot sends a finished card at once`. Lot 1 has `has_user_score: true`. Change an attribute, click tab `2`, and the fetch has happened with no timer advanced.
9. `a locked lot opens read-only with its message`. Lot 1's `score_lock` is `{ locked: true, message: 'Cupping scores are locked and cannot be edited. Sample is locked after OCR scan validation. Quality fields can no longer be edited.' }`. The message shows, and the `Fragrance` textbox is disabled.
10. `Full page hands over to the computer layout`. Clicking `Full page` calls `onFullPage`.
11. `hides the defects drawer when the quality lists none and the card has none`. No element is named `Defects`.
12. `lists defects the phone cannot place`. The card has two `Phenol` entries from `parseSavedDefects`, and the text `Also on this card: Phenol — edit on the computer` appears twice.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/components/cupping/phone/use-phone-view.test.tsx src/components/cupping/phone/lab-phone-view.test.tsx`
Expected: FAIL, because the modules can't be resolved.

- [ ] **Step 3: Implement `use-phone-view.ts`, `phone-defects.tsx` and `lab-phone-view.tsx` as specified**

Keep each file under ~400 lines. If `lab-phone-view.tsx` grows past that, move the aromas and profile block into `phone-sensory.tsx` in the same folder.

- [ ] **Step 4: Run the tests to see them pass**

Same command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/cupping/phone/use-phone-view.ts src/components/cupping/phone/use-phone-view.test.tsx src/components/cupping/phone/phone-defects.tsx src/components/cupping/phone/lab-phone-view.tsx src/components/cupping/phone/lab-phone-view.test.tsx
git commit -m "feat(cupping): the lab's phone cupping screen, built from the calibration phone pieces"
```

---

### Task 8: Switch the page to the phone view on phones

**Files:**
- Modify: `src/app/cupping/page.tsx`:
  - the `Sample` interface, lines 46-75;
  - the top of `CuppingPageContent`, line 139;
  - the Ctrl+S effect, lines 388-397;
  - after the `if (loading)` return, line 1121;
  - the action buttons, around line 1185.

**Interfaces:**
- Consumes: `usePhoneView` and `LabPhoneView` from Task 7; `buildLabCardStore` from Task 6; `ScoreLock` from Task 2.

- [ ] **Step 1: Wire it**

- `Sample` gains `offer_number?: string`, `has_user_score?: boolean` and `score_lock?: ScoreLock | null`. The route already sends all three, `score_lock` since Task 2.
- At the top of `CuppingPageContent`: `const view = usePhoneView()`. It must come before any early return.
- The Ctrl+S handler returns early when `view.phone`. Add `view.phone` to the effect's dependencies. A keyboard save in the phone view would create a server row for an unfinished card.
- Right after the `if (loading) { … }` block, and before `samples.length === 0`:

```tsx
if (view.phone) {
  return (
    <MainLayout>
      <LabPhoneView store={buildLabCardStore({ /* every LabCardStoreDeps field from the page's own state */ })} onFullPage={() => view.setFullPage(true)} />
    </MainLayout>
  )
}
```

Fill in the deps as follows:
- `cupperId`: `userProfile?.id ?? ''`.
- `status`: `(id) => getCuppingComplianceStatus(id).status`.
- `sensory`: `sensoryCard`.
- `setFlavorDescriptorMap` and `setCuppingCommentsMap`: the page's setters (React accepts the functional form).
- `emptyText`, the computer's empty-state words:
  - `title`: `No samples assigned to you`;
  - `body`: `You don't have any samples assigned for cupping.`, then either `Samples must be assigned to you through a cupping session.` (when `userProfile?.is_cupper || userProfile?.is_q_grader`) or `You need to be designated as a cupper to see cupping samples.`

Then add the way back. Among the TabsList action buttons, before `Scan Cards`: `{view.fullPage && !view.wide && (<Button variant="outline" size="sm" onClick={() => view.setFullPage(false)}><Smartphone className="h-4 w-4 mr-2" />Phone view</Button>)}`. Add `Smartphone` to the lucide import.

- [ ] **Step 2: Verify the whole branch**

Run:
```bash
npx vitest run src/lib/cupping src/lib/calibration src/lib/pre-certificate-lock.test.ts src/components/cupping src/components/calibration src/app/api/cupping/my-samples
npx tsc --noEmit -p . 2>&1 | grep -E "src/(app/cupping/page|lib/cupping|lib/pre-certificate-lock|components/cupping/phone|components/calibration/guest/(cup-grid|attribute-input)|app/api/cupping/my-samples|app/api/samples/\[id\]/cupping-score)" ; echo "tsc-filtered-exit:$?"
npx next lint --file src/app/cupping/page.tsx --dir src/components/cupping/phone --dir src/lib/cupping
wc -l src/app/cupping/page.tsx src/components/cupping/phone/*.ts src/components/cupping/phone/*.tsx
git grep -n "tracking_number" -- src/components/cupping/phone
```
Expected:
- every test passes, and calibration's counts match the Task 1 baseline;
- the tsc grep prints nothing (`tsc-filtered-exit:1`);
- lint shows no errors;
- `page.tsx` is under 2,000 lines;
- `tracking_number` appears only in test fixtures.

- [ ] **Step 3: Commit**

```bash
git add src/app/cupping/page.tsx
git commit -m "feat(cupping): phones get the calibration-style cupping screen; Full page keeps the computer layout in reach"
```

- [ ] **Step 4: Hand over for the live check (Daniel, not the implementer)**

The worktree has no `.env.local`, so a browser check needs Daniel's environment. The live check:
1. **iPhone width (390 px).** `/cupping` opens on the phone view:
   - numbered tabs;
   - the lot's title;
   - attributes open the score sheet;
   - the cup drawer marks cups with the quality's own steps;
   - the aromas button and comments are there.
2. **Phone-only until finished.** Score part of a card and reload: it's still there ("On this phone"), with a hollow ring on its tab. Finish it, and it reaches Validate & Review on a computer.
3. **Leaving the lot.** Switch lot right after a change to a finished card. The save goes out (check the network tab).
4. **Upright iPad.** Full page brings back Scan cards and Validate & Review, and Phone view returns.
5. **Locked lot.** A certified lot older than 7 days opens read-only, with the lock message.
6. **A lot with defects entered on the computer.** The phone shows them on cups. Scanned or duplicated ones are listed as "edit on the computer" and come back unchanged after a phone save.
