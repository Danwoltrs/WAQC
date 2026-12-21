# Lab cupping on a phone, the calibration way

Date: 2026-12-21
Status: design, awaiting Daniel's approval (builder-checked 2026-12-21)

## Why

Lab cuppers score commodity lots on paper cards. Afterwards someone types
the cards into `/cupping` on a computer, or scans them with OCR. In the
calibration sessions, cuppers scored attributes and cup defects on their
own phones and loved how it felt. The calibration phone layout, with the
lots as number tabs across the top, would work for the lab every day too.

Today `/cupping` has a single layout. On a phone it is the desktop page
squeezed down: an attribute table with a spider chart beside it, a defects
panel of popovers, the sensory card, a comments box, a Save button and the
staff buttons. Only the slide-up score sheet (`components/cupping/score-sheet.tsx`)
works well on a phone, and calibration already shares it.

## Goals

- On a phone, `/cupping` looks and behaves like the calibration phone app
  (`/calibrate/[code]`): number tabs on top, the lot's title under them,
  attributes as a list that opens the score sheet, cup defects as circles
  in a drawer pinned to the bottom, one Aromas & flavours button, notes.
- Scores save as the cupper goes. There is no Save button.
- A score entered on a phone is the same record a score typed on the
  computer is. Validate & Review, certificates, reports and the panel
  average read it unchanged.

## Non-goals

- The computer layout of `/cupping` stays exactly as it is.
- The specialty (CVA) journey is untouched. It has its own phone flow.
- No ranking, results, flights, languages, join codes or guest seats.
  Lab cuppers sign in as today and see the lots assigned to them.
- No database change and no SQL.
- Paper cards and OCR scanning stay, for anyone not on a phone.

## Anti-goals (failure even if it works)

- Calibration changes or breaks. Every change to a shared calibration
  piece is an optional prop whose default is today's behaviour, and the
  calibration tests stay green.
- Validation sees a phone score differently from a typed one.
- Opening a lot on the phone loses or changes defects someone entered on
  the computer or by scanning.
- The internal sample number (SAN) appears anywhere. Lots are named only
  by `sampleShortName()`, as the computer tabs do today.

## Approaches

- **A. Reuse calibration's phone pieces as they are (chosen by Daniel).**
  A new lab phone view puts calibration's pieces together the way the
  guest app does: `SampleTabs`, `AttributeInput`, `ScoreSheet`, `CupGrid`,
  `CupDots`, `CupDrawer`, `SensoryWheelDialog`, `Brand`. A small
  translation layer turns the lab's data into those pieces' shapes and
  back. The pieces already use the lab's own types: attributes are
  `AttributeWithScale`, and `CalibrationDefect` is a subset of the lab's
  `TaintFaultDefect`. The only coupling is calibration's text provider,
  which the lab runs in English. Lab-only needs go in as optional props.
  It feels identical, and later calibration phone polish reaches the lab
  too.
- B. The same, after moving the shared pieces into a common cupping
  folder. The screen is the same, but files shipped this week get
  reshuffled for no visible gain.
- C. Copy the layout into lab-owned components. This can't break
  calibration, but the two copies drift apart and calibration's ongoing
  phone refinements never reach the lab.

## What the cupper sees

```
┌──────────────────────────────┐
│ ☰  Wolthers · Cupping  Saved │  slim sticky header
│ [1•][2•][3 ][4 ][5 ][6 ]  →  │  number tabs, status dot
│ <lot's own number>           │  title, 22 px
│ <container or type> · <quality>
│ ATTRIBUTES                   │
│ Fragrance               7.50 │  tap → score sheet slides up
│ Flavor                  7.25 │  out of spec → red
│   Cup  [ Rio ▾ ]             │  Flavor's descriptor
│ …                            │
│ [ Aromas & flavours    2/3 ] │  sensory wheel
│ Matches profile: <name> Y/N  │  only when the quality has one
│ Comments ___________________ │
├──────────────────────────────┤
│ Defects   ○ ○ ● ○ ○ ○ ○ ○  ^ │  drawer of cup circles
└──────────────────────────────┘
```

## Decided by Daniel

- Calibration's phone layout for the lab's `/cupping` on phones (approach A).
- Tabs carry numbers 1…N. The lot's title (its own number and the rest)
  shows under the tabs, and that's all the identification there is.
- A phone card reaches the server once it is finished (option A below).
  It must not feel slow, and moving to the next lot saves.
- Defect intensities follow each quality's own spec.

## The design

### When the phone view shows

`/cupping` switches on calibration's own breakpoint, `useWide()` in
`components/calibration/guest/shell.tsx`: at least 1024 px wide, or at
least 880 px in landscape. Below that the phone view renders. At or above
it, today's page renders unchanged. The phone view never shows the
Cupping Table / Reports tabs or the staff buttons (Scan cards, Validate &
Review, Generate certificate, Edit). Those stay on the computer.

### Where the code goes

The page (`src/app/cupping/page.tsx`) is at 1,911 lines and must stay
under ~2,000. It only gains the switch and passes its existing data and
updaters down. The new code lives in `src/components/cupping/phone/`:

- the phone view component,
- a pure translation module (lab quality and record ⇄ calibration
  shapes), tested on its own,
- an autosave hook.

The page keeps loading everything as it does today: `/api/cupping/my-samples`,
`bulk-data`, quality attributes, defect configs, cups per sample, sensory
config. The phone view adds no new endpoint.

### Header and shell

The header is a slim sticky bar like the guest app's: `Brand`, "Cupping",
and the save state (Saving… / Saved / Not saved). The app's own phone
menu button (MainLayout's, below `lg`) stays reachable, so cuppers can
still get to other pages, and the header leaves room for it. Dark mode
comes free with the calibration pieces.

The header also has a "Full page" switch that shows today's computer
layout on this screen, and a matching "Phone view" switch back. The
device remembers the choice (localStorage). An upright iPad falls under
the breakpoint, and the scan dialog's camera capture suggests cards are
photographed on phones today. This switch keeps Scan cards, Validate &
Review, certificates, Edit and Reports reachable on any screen. Phone-sized
screens open on the phone view by default.

### Tabs and title

- The tabs are `SampleTabs` with `fill`, numbered 1…N in the order the page
  already lists the cupper's lots (`my-samples`, oldest sample first). That
  is the computer tabs' order, so "lot 3" on the phone is the third tab on
  the computer.
- Each tab carries a small dot for the lab's existing status from
  `getCuppingComplianceStatus`: green #22c55e in spec, red #ef4444 out of
  spec, nothing while unscored. A started but unfinished card (still on
  the phone, see Saving) shows a hollow ring instead. (That function returns pass or fail as
  soon as anything is scored, so there is no in-between dot.)
- The title under the tabs is the lot's own number (`sampleShortName`, 22 px,
  as calibration's title). One line under it gives the container number
  for an SS (else the sample type) and the quality name (the client's
  custom name first, as the computer shows it). Nothing else shows: no
  client, supplier or exporter, and never the SAN number.

### Attributes

- A list of `AttributeInput`, one per attribute of the lot's quality, in
  the quality's order (the loader already falls back to the standard
  template when a quality has none). Tapping one opens the shared `ScoreSheet`, as on
  calibration and on the computer today. The sheet's hint is the spec text
  the computer already builds ("Spec ≥80", "Spec 6-8").
- New optional prop on `AttributeInput`: out of spec. When set, the value
  shows red (#ef4444), matching the computer's verdict via
  `validateScoreAgainstRule`. Calibration never passes it.
- No total. The lab page shows none, and inventing one would mean nothing
  to validation.
- The Flavor attribute keeps its descriptor (Strong Rio … Special, the
  same list as the computer). It is a native select on a line just under
  the Flavor row, writing to the same `flavor_descriptor`.

### Cup defects

Downstream readers expect **one entry per defect name per cupper**.
Validate & Review keys by name (`api/cupping/scores/aggregate/route.ts`).
Finalize and the page's max-taint and max-fault checks count entries
(`lib/cupping/settled-defects.ts`, `page.tsx` around line 287). The
certificate merges by name and keeps the highest count
(`lib/certificate-data.ts` around line 1343). The phone must produce
exactly that.

- `CupGrid` inside `CupDrawer`, with `CupDots` as the closed drawer's
  summary, exactly as calibration's phone. The lab has no bottom tab bar,
  so the drawer sits at the bottom edge (`--cal-dock` = 0 plus the safe
  area).
- The cup count is the lot's cups per sample (default 10), laid out as one
  row. More than 12 cups go in two rows (calibration's `MAX_CUPS` is 12).
- The defects offered are the quality's defect list, the same list the
  computer's add buttons show. New optional prop on `CupGrid` hides the
  "add your own defect" cell. The lab computer offers no free-typed
  defect, so the phone doesn't either. When a quality lists no defects
  and the card carries none, the drawer doesn't show.
- **Intensities follow the quality's spec** (Daniel). Each defect in the
  quality's Taints section has its own step (`TaintFaultDefect.increment`:
  0.25, 0.5 or 1) and maximum. The choices run from one step up to the
  maximum, in that step. A missing step is 0.5, the computer's default
  (`cupping-defects-panel.tsx`). A step of 0 or less is read as whole
  numbers (my call: "0" as "no decimals"). Calibration's `intensityChoices`
  offers whole steps only. A new optional prop on `CupGrid` supplies the
  choices, and calibration keeps whole steps. A fine step on a high
  maximum (0.25 up to 10 is 40 choices) must still fit a phone. The
  builder picks how: the strip wraps into rows, or turns into a stepper
  past a count.
- CVA lots are out of scope here, and they have no defect intensity to
  follow anyway: SCA-104 has the cupper mark cups non-uniform or
  defective and name the defect type (`cva/CupsStep.tsx`).
- **One intensity per defect per lot.** When the cupper picks an intensity
  for a defect on any cup, every cup marked with that defect on that lot
  takes the same intensity. The lab view does this to the value `CupGrid`
  hands back, so `CupGrid` itself is unchanged. What the cupper sees is
  exactly what is stored.
- Translation, lab config to cup grid: each `TaintFaultDefect` becomes a
  `CalibrationDefect` (name, max intensity, increment, taint range; null
  range means always a fault, the same meaning in both).
- Translation, cup marks to lab record: one entry per defect name,
  `{ name, cups_affected: <cups marked>, intensity, is_taint, cups: [<cup numbers>] }`,
  with `is_taint` from the lab's existing `classifyDefectAsTaint(config, intensity)`,
  split into `taints` and `faults` as `handleSaveCurrent` does. The extra
  `cups` field rides inside the JSON the route already stores as given, so
  no SQL is needed. Every reader ignores it.
- **The phone takes over a defect only when it can show it on cups**:
  the name is on the quality's list, it has exactly one saved entry, and
  that entry has a cup count between 1 and the lot's cups. Such an entry
  goes back on its saved `cups` when they still match its count, otherwise
  on the lowest-numbered free cups. From then on it is rebuilt from the
  marks.
- **Everything else passes through untouched.** This covers names not on
  the quality's list, a name saved more than once, entries with no cup
  count (OCR stores bare names, `scores/submit/route.ts`), and counts
  larger than the lot. Each save sends these back exactly as loaded, in
  their saved taint/fault bucket. The open drawer lists them read-only:
  "Also on this card: <name> — edit on the computer".
- **The page's loader changes too.** Today it rebuilds each saved defect
  with only name, count and intensity and a fresh id (`page.tsx` around
  line 609), which drops `cups` and loses the original entry. It must keep
  both so the phone can restore cups and pass entries through. The
  computer's own behaviour stays as it is.

### Aromas & flavours, profile, comments

- The Aromas & flavours button copies calibration's markup (it is inline
  in `sample-panel.tsx`, not a component). The dialog is the shared
  `SensoryWheelDialog` the lab already uses. Together they write the lab's sensory picks (cap `CUPPER_PICK_CAP`), the same
  value `SensoryCardRow` writes today. They show only when the lot's
  sensory config has notes enabled.
- The regional profile question ("Matches profile: <name>", Yes / No) sits
  under the button when the lot's quality has a profile. It is the same
  answer the computer's sensory card records.
- One Comments box writes `cupping_comments`. Calibration's
  "as it cooled" note has no field in the lab, so it is left out.

### Saving

- **A card reaches the server once it is finished** (Daniel, option A).
  Validation counts a cupper as finished on a lot as soon as they have any
  saved score row for it (`api/cupping/validate/route.ts` around line
  144), and that row is what the minimum-cuppers gate and the panel
  average use. So the phone must not create the row early.
  - Finished means every attribute of the lot's quality has a score (a
    yes/no attribute answered). Defects, aromas, profile and comments are
    optional, as on the computer.
  - Until then the card lives on the phone (localStorage, keyed by cupper
    and lot), written on every change. A reload or a dropped signal loses
    nothing. The header says "On this phone" for that lot.
  - The moment the last attribute is scored, the card goes to the server.
    From then on every change saves as below.
  - A lot that already has this cupper's row on the server (scored on the
    computer, or sent earlier) saves straight away from the first change.
  - **Moving to another lot saves** (Daniel): switching tab or leaving the
    page sends a finished card at once, without waiting for the 600 ms
    pause. An unfinished card stays on the phone (sending it would make a
    half card count as finished, the thing A avoids). Its tab shows a
    hollow ring instead of the pass/fail dot, so the cupper sees which
    lots still need finishing.
  - It is not slow: writing to the phone is instant, and the server save
    runs in the background while the cupper keeps scoring. Nothing on
    screen waits for it.
  - Accepted cost: a card never finished stays on that phone and never
    reaches the computer.
- Every change schedules a save of that lot 600 ms later, as calibration
  does. The payload is exactly what `handleSaveCurrent` sends today:
  attributes, `flavor_descriptor`, `defects { taints, faults }`,
  `cupping_comments`, `sensory`. It goes to the same
  `POST /api/samples/[id]/cupping-score`.
- Only one save per lot is in flight at a time. A change made meanwhile
  saves after it with the newest state. A network failure retries after
  4 s, as calibration does, and the header says "Not saved" until it
  lands. Pending saves flush when the cupper switches lot or the page
  hides.
- A 423 (lot locked: the 7-day certificate lock, the OCR scan lock, or a
  pre-certificate on a sibling contract) turns that lot read-only and
  shows the route's message. It is not retried.
- A lot already locked when loaded opens read-only. `my-samples` gains a
  per-lot `score_lock` (locked yes/no plus the message). It is worked out
  with the same helpers the save route uses (`computeContentLock`,
  `withPreCertificateLock`). This is a server change, not a database
  change. OCR submit locks a lot that stays in the queue, so this case is
  real.
- The page mutates its maps in place (`setCuppingDataMap(new Map(cuppingDataMap))`).
  The autosave must save the lot's state after an update lands, not a
  value captured before it.
- The same cupper scoring one lot on the phone and the computer at the
  same time: the last save wins, as with two computer tabs today.
  Accepted.

### Empty and error states

- No lots assigned: calibration's `Notice`, carrying the wording the
  computer already shows when nothing is assigned.

## Constraints

- Never render the SAN number (`samples.tracking_number`).
- Shared calibration pieces get only optional props, each defaulting to
  today's behaviour, so nothing changes for calibration.
- Files stay under ~2,000 lines. The page stays under it after the
  switch and the loader change.
- Commodity sessions only, as `my-samples` already guarantees.
- Workspace: `WAQC-cupping-phone` on `feat/cupping-phone`, cut from
  `origin/main` at `ef86e77e`. It goes to `main` when Daniel says push.

## Left to the builder

- How the page hands its state to the phone view (props, or a small hook
  pulled out of the page if the props get unwieldy). Either way the page
  stays under the line limit.
- Exact header markup around MainLayout's phone menu button.
- How the out-of-spec prop and the hide-add prop are spelled.
- Test layout: unit tests for the translation module (both directions,
  one entry per name, one intensity per defect, increment steps, fallback
  placement, pass-through of every kind above, taint classification),
  the autosave hook (phone-only until finished, send on finish, send on
  lot switch, straight save when a server row exists, debounce, in-flight
  queue, retry, 423), and the phone
  view (numbers, title, no SAN, staff tools absent). The calibration
  suite must still pass.

## How we'll know it works

Daniel and a lab cupper score a real session on their phones. The scores
then show up in Validate & Review on the computer exactly as typed scores
would, with the same panel average, the same taint/fault verdicts and the
same certificate.
