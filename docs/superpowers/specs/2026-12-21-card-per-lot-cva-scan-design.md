# One card per lot, and specialty cards open the CVA screen — design

Date: 2026-12-21. Builds on "Cupping card QR opens the phone cupping screen" (`2026-12-21-cupping-card-qr-opens-phone-design.md`, live on main 19a3d882) and the lab phone cupping screen (`2026-12-21-lab-cupping-phone-design.md`).

## Intent

Lab cuppers now score on their phones. Since 19a3d882 a commodity card's QR is a link (`<origin>/cupping?lot=<sample id>`) with the lot's number in its middle, and scanning it opens the phone cupping screen on that lot.

Specialty (CVA) cards were left out. They print one SCA Affective form per cupper per lot, and each form's QR holds `WAQC-CVA:<lot>::<template>:<cupper>`, a code nothing reads. A phone camera can do nothing with it.

Daniel's words:
- "the qr code should be the same for CVA, we should also be able to add the specialty scores through mobile"
- "A, same links, they can be cupped together, and the view on the tabs are different anyway"
- "Maybe we dont need the same layout anymore on the printed cards, since they will use cell phones?"
- "each sample can have their own qr code, opening to the sample they scan, but they only actually need to scan once, and can change samples using the tab"

So the printed card becomes a table marker: one card per lot, carrying the lot's details and a QR link with its number. A cupper scans any one card, the right screen opens on that lot, and the tabs take them through the rest.

## Goals

1. One card per lot, commodity and specialty alike. The card keeps only today's top part: QR with the lot number in its middle, the house name, the lot's contract and reference line, importer/exporter (by the print screen's existing visibility ticks), quality, print date, and "SCA CVA" on specialty lots. No score grid, no SCA form.
2. Every card's QR is the same kind of link: `<origin>/cupping?lot=<sample id>` (`cardQrLink`, unchanged).
3. A specialty lot's number is its place in its CVA list: `index + 1` in `sample_ids` of the newest `session_type = 'cva'` session holding the lot. Commodity numbering is unchanged (newest `session_type = 'regular'` session). The two sequences are separate: a mixed table can have a commodity 1 and a specialty 1, each matching its own screen's tabs (Daniel: "the view on the tabs are different anyway").
4. Scanning a specialty card opens the CVA screen on that lot, when the scanner is listed on a CVA session holding it.
5. The CVA screen opens on the lot named by `?lot=`, and its lot tabs show the same numbers as the cards.
6. One scan is enough on a mixed table: the phone cupping screen offers a way to the specialty lots, and the CVA screen a way back to the commodity lots.
7. A "Paper forms" tick on the print screen, off by default, prints today's full cards (commodity grid card; one Affective form per cupper per specialty lot) for guests or a day without phones. Their QR is the same lot link with the number.

## Non-goals

- The flavor wheel's phone layout (piece 2, approved separately from a screenshot).
- Guests joining a lab cupping with name, company and optional e-mail, as in calibration (piece 3, its own design; needs SQL). Until it ships, guests score on paper forms.
- A recorder for the "freely elicited" descriptors and comments (piece 4).
- Reading old specialty cards: their `WAQC-CVA:` QR never opened anything and still won't.
- The card scanner (OCR): it keeps reading commodity paper forms (both `WAQC:` and link QRs). A card without a grid has nothing to read.
- Any SQL.

## Anti-goals

- A scan never creates a CVA session and never adds anyone to a panel. Today `POST /api/cupping/cva/session` mints a session for a lot the caller isn't listed on; the scan must not call it.
- The SAN lab number (`samples.tracking_number`) is never shown, printed, linked or logged in new code.

## Approaches considered

- **A. Same link on every card (chosen by Daniel).** The cupping page receives every scan. A lot that isn't in the commodity queue is looked up as a specialty lot on a CVA list the caller is on; found, the page forwards to the CVA screen on it. One link format; sign-in return needs no new entry.
- **B. A separate link for specialty cards** straight to the CVA side. Saves one hop per scan, but means two link formats, another sign-in return entry, and still needs A's forwarding for any link that lands on `/cupping`. More work for the same result.
- **Rejected: link to the CVA session id.** Breaks when a lot is reassigned and a new list is made.

## Design

### 1. The card (print dialog + PDF documents)

- `print-cupping-cards-dialog.tsx` builds one card per lot by default. `expandCvaCards` (one per cupper) runs only when "Paper forms" is ticked.
- The QR of every card, paper forms included, is `cardQrLink(sample.id, origin)`; `cvaQrPayload` / the `WAQC-CVA` prefix and the "show CVA QR" tick retire (nothing reads them).
- `lot_number` comes from the card tables (section 2) for specialty lots too. The Affective form draws it with `QrWithNumber`, like the commodity card.
- Thermal: one A6 landscape label per lot (label stock unchanged). The slim card uses the label for a larger QR and number, so it reads across a cupping table.
- A4: slim cards pack more per page than today's 8 (2 columns; the builder fits as many rows as stay readable and cuttable, at least 12 per page).
- "Paper forms" is remembered per device like the other print ticks (`sample-visibility` settings).
- The dialog's cupper count / roster fields matter only for paper forms; with the tick off they hide.

### 2. Card numbers for specialty lots (`src/lib/cupping/card-table.ts`)

- `loadCardTables` today reads `session_type = 'regular'` only. It gains the specialty source: for lots whose newest holder is a `session_type = 'cva'` session, the number is their place there. Ranking stays session_date, then created_at, then id, newest wins, within each type.
- A lot is numbered from one type only: specialty lots (by `cvaSampleIds`) from CVA sessions, the rest from regular sessions. (The 2026-12-21 case: lot 43334/26 sat in a regular session as lot 1 before its quality was corrected to CVA; its live row now numbers from its CVA list.)
- A specialty lot in no CVA session gets no number and sorts after the numbered cards, as a commodity lot without a table does today. No fallback to a regular session: that is exactly the stale case above. (My call.)
- Every `session_type = 'cva'` session counts, whatever its status (the enum is setup, active, review, completed). A roster made at assignment and a session someone opened themselves from the CVA picker look alike (both 'setup'), so a later self-opened session holding the lot would renumber a reprint. That is rare (it needs someone not on the list to open the lot), and it does not change the screen of the cuppers on the list. (My call; cost if wrong: a reprint after such an open shows another number.)
- session-cuppers (print) and my-samples (phone) keep using the one helper, so card and screen agree.

### 3. Scan forwarding (`/cupping`)

- New read-only route, e.g. `GET /api/cupping/cva/lot-session?lot=<uuid>`: answers `{ session_id }` for the newest `session_type = 'cva'` session, any status, that holds the lot and has the caller in `cupper_ids` (the same membership rule `POST /api/cupping/cva/session` uses to find a roster), else 404. Ranking as in section 2. It never writes. A finished session opens the way the CVA screen opens one today.
- `useScanLot`: when the lot is valid, the queue loaded, and the lot isn't in the queue, it asks that route before calling the lot missing. The queue here is what `/cupping` loads (`my-samples` without `surface=grading`): commodity lots only, so a specialty lot is never "in the queue". Found: `router.replace('/cupping/cva/<session_id>?lot=<lot>')`. Not found: today's toast ("This lot isn't in your cupping list.") and, on a phone, the opening lot. Same on a computer.
- `src/app/cupping/page.tsx` is 1,931 lines: the forwarding lives in the hook or a helper, not the page.
- Sign-in return is unchanged: a signed-out scan returns to `/cupping?lot=…`, which then forwards.

### 4. The CVA screen

- `/cupping/cva/[sessionId]` reads `?lot=<uuid>`; when that lot is in the session, the journey opens on it, else on its first lot as today. The address bar's reference slug rewrite still runs after.
- The lot tabs show the number before the reference ("3 · PSS 5149/26"). The number is `index + 1` in the session's `sample_ids`: `GET /api/cupping/cva/[id]` returns the lots in exactly that order and the journey neither sorts nor hides any (checked), so it matches the card printed from the same list.

### 5. Between the two screens (phones)

- The phone cupping screen shows a "Specialty lots" button when the caller is in `cupper_ids` of a CVA session that is not 'completed' and holds at least one lot; it opens the newest such session. my-samples reports that session id from session rows alone, no per-lot read (one extra query, skipped on `surface=grading`).
- The CVA screen shows a "Commodity lots" button to `/cupping` on phones.

## Constraints

- Never show, print, link or log `tracking_number` (SAN). The print dialog's existing `console.log` of it goes while the file is open.
- No emojis in UI. Route files export only HTTP handlers. Files under ~2,000 lines (`cupping/page.tsx` 1,931).
- Existing tests keep passing; the 19 pre-existing unhandled errors in untouched tests stay out of scope.

## Review focus

- A lot that is both in the caller's commodity queue and in a CVA list: the queue wins (no forwarding).
- A scanned specialty lot whose CVA session is finished: forwarding still opens it read-only as the journey does today, or the toast if the caller isn't listed.
- A signed-out scan of a specialty card returns through sign-in and forwards.
- A mixed print: commodity and specialty cards in one A4 document, numbered from their own lists, in table order.
- "Paper forms" ticked: commodity grid cards and per-cupper Affective forms, every QR the lot link with its number.

## Left to the builder

- Exact slim card layout and sizes on A6 and A4; the A4 count per page.
- Route and prop names; the button wording beyond "Specialty lots" / "Commodity lots".
