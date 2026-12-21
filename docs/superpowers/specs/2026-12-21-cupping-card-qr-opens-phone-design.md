# Cupping card QR opens the phone cupping screen — design

Date: 2026-12-21. Builds on the lab phone cupping screen (`2026-12-21-lab-cupping-phone-design.md`, live on main 0511d9b6).

## Intent

Lab cuppers now score on the phone instead of writing on the paper card. The card still goes on the table: it names the lot and carries a QR code. Today that QR is plain text (`WAQC:<sample id>::<template id>`). Only the card scanner (OCR) reads it, to match a photographed handwritten card to its lot. A phone camera can do nothing with it.

Daniel's ask:
- "the qr codes, instead of reading what they note down, opens the cupping session"
- "use the 1, 2, 3... on the middle of the qr code too", like the calibration cards

A cupper points the phone camera at a card. The phone cupping screen opens on that lot, and the number in the middle of the QR is the number on the lot's tab.

## Goals

- Every commodity lab cupping card prints a lot number in the middle of its QR. Calibration cards already do this.
- That number is the lot's place in its cupping session, so card and phone agree. Daniel confirmed that one cupping table is one session.
- The QR is a link. Scanning it with the phone camera opens `/cupping` at that lot, signed in.
- The phone screen shows one table (session) at a time. Its tabs carry the card numbers, and a picker switches table when the cupper has more than one open.
- The card scanner keeps working: it reads both old (`WAQC:`) cards and new link cards.

## Non-goals

- Specialty (CVA) cards. Their Affective cards keep their own QR payload (`src/lib/cupping/cva-cards.ts`), and specialty lots never sit in a commodity session.
- The desktop full page layout. It keeps its tabs and order. Only the `?lot=` link also works there, opening that lot.
- The unused session QR-table PDF (`/api/cupping/sessions/[sessionId]/qr-codes`, `getCuppingSessionUrl` linking to a route that does not exist). Nothing in the UI calls it, and it is left as is.
- Voice comments. That is a separate brainstorm, still open.
- Any SQL.

## Anti-goals (a failure even if it works)

- A card number that does not match the phone tab for the same lot.
- Numbers that change after the cards are printed: a lot finishing, a lot being deleted, or a new lot being added must not renumber the others.
- The SAN number (`tracking_number`) appearing in the link, on the card, or on screen.
- An old card that the scanner can no longer read.

## Approaches considered

- **A — the number is the lot's place in its session's `sample_ids` (chosen by Daniel).**
  - Nothing in the app removes a lot from a commodity session.
  - Assigning cuppers either creates a session or merges new lots onto the end of an overlapping one (`samples-assigned/route.ts` ~136-215).
  - Sessions hold lab units only (siblings are refused, 400) and commodity lots only.
  - So `index + 1` in `sample_ids` is fixed for life, and a deleted or finished lot leaves a gap instead of renumbering.
  - Known weak spot: a re-cup assigned together with new lots joins the re-cup's older session, so the new cards may be numbered 14, 15, 16 instead of 1, 2, 3. Card and phone still match.
- **B — store the number at print time (one SQL column).** It guards against a session list changing, which does not happen today, and it costs a migration plus rules for reprints and late additions. It does not fix the "starts at 14" case either. Not chosen.
- **Numbering by print batch (1…N of what was selected).** Dropped. The phone cannot know which batch a card came from unless the batch is stored, which turns this into B.

## Design

### 1. One rule for a lot's number, worked out on the server

A pure helper in `src/lib/cupping/` gives each lot its table and number from a list of sessions:
- the lot's table is the newest commodity session holding it (by `session_date`, ties broken by `id`);
- the number is that session's `sample_ids.indexOf(lot) + 1`.

Both callers must feed it the same sessions, or card and phone can disagree. So one server function reads every commodity session that holds the given lots, in any status and whoever its cuppers are, and runs the helper on them. Both `/api/cupping/session-cuppers` (print) and `/api/cupping/my-samples` (phone) call that function and return each lot's table (id, date) and number.

The phone does not work this out from `my-samples`' own `sessions` list. That list only holds the cupper's own active and review sessions, so it can name a different table than the card did. *(My call, from the builder check.)*

Sessions exist when cards print. The print dialog opens automatically right after a successful cupper assignment (`handleCuppersAssigned` in `src/app/samples/qc/page.tsx`), and that assignment is what creates or extends the session. Reprints come later, when the session is already there.

### 2. The card

In `print-cupping-cards-dialog.tsx`:
- **QR content:** becomes `<origin>/cupping?lot=<sample id>`. `<origin>` follows the calibration cards' rule (`guestUrl` in `src/components/calibration/staff/api.ts`: `NEXT_PUBLIC_SITE_URL`, else the page's origin). Keep `errorCorrectionLevel: 'H'`, which the number box needs.
- **Numbers:** the dialog asks the server for each lot's table and number. `/api/cupping/session-cuppers`, which it already calls, returns them next to the cuppers. It must read commodity sessions for this. Today it prefers the specialty roster.
- **Card order:** cards print sorted by table (oldest table first), then number, so the stack comes off the printer in table order. Cards without a number (specialty lots, lots with no session) follow in their current order. *(My call.)*
- **Always ask:** the dialog asks `session-cuppers` for the numbers every time it opens, not only when no cuppers were passed in. Print waits for that answer, as it already waits for the cuppers. If the numbers cannot be read, the cards print without them and the dialog says so in one line: "Lot numbers could not be loaded. These cards print without them; each QR still opens its lot." *(My call.)*
- **Number in the QR:** move `QrWithNumber` out of `src/components/pdf/calibration-sample-cards.tsx` into a shared PDF piece. Use it in both lab card documents (`thermal-cupping-card.tsx`, `thermal-cupping-card-a4.tsx`) and keep calibration on it. The font must also fit three digits.
- **No session:** a lot whose session cannot be found prints the link QR with no number. It still opens the lot.
- **Two tables in one print:** if the selected lots come from more than one table, the dialog shows a one-line note before Print: "These cards come from N cupping tables; each table is numbered from its own 1." It does not block printing, and a reprint of a single lot never shows it.
- **Reprints:** a reprint prints the new card (link and number). Old `WAQC:` cards already out stay readable by the scanner, but the phone camera cannot open them. *(My call.)*

### 3. Sign-in on the way in

A signed-out phone that scans a card must land on the lot after signing in.
- **Today:** middleware sends a signed-out visitor to `/` and drops the link. The login form honours `?next=` only for `/calibrate/<code>`.
- **Change:** in middleware, a signed-out visit to `/cupping?lot=<uuid>` redirects to `/?next=` plus `/cupping?lot=<uuid>`, URL-encoded with `encodeURIComponent`. An expired cookie counts as signed out, so it takes the same path. The login form also accepts exactly that shape: after password sign-in it goes there, and for Microsoft it passes it on to `/auth/callback?next=…`. The callback already accepts any same-site path (`safeNextPath`).
- **Allow-list stays narrow:** the login form accepts `/calibrate/<code>` or `/cupping?lot=<uuid>`, nothing else.
- **Clients are unaffected:** a signed-in client (external kind) still goes to the portal, as today, and the link is dropped.

### 4. The phone screen (`/cupping`, phone layout)

- **Table data:** each lot in `/api/cupping/my-samples` carries its table and number (section 1). The page groups the cupper's lots by table id. If one table's lots reached the cupper through different sessions, they still group together under the card's table.
- **Tabs:** the phone view shows one table, with lots in session order. Each tab shows the lot's number (`PhoneLot.number`), not its index on screen. Lots that are not in the queue (finished, deleted) are simply absent, so tabs can read 1, 3, 4.
- **Table picker:** when the cupper has more than one table, a picker sits in the header. Each table is labelled by its date and lot count, e.g. "21 Dec · 4 lots".
- **Default table, no scan:** the table holding the active lot. On first load, the newest table.
- **`?lot=<id>`:**
  - Once the queue has loaded, open that lot's table and select the lot, then clear the parameter, the same way `?scan=true` is cleared today.
  - If the lot is not in the cupper's queue, a toast says: "This lot isn't in your cupping list. It may be finished, or not assigned to you." Who may cup a lot does not change: scanning a card does not add you to its table. *(My call.)*
  - On the desktop layout the same parameter selects the lot.
- **No change** to autosave, the phone card store, locks or comments. Picking a table only narrows which lots the view gets.

### 5. The card scanner (OCR)

- **New links:** `parseQRContent` in `src/app/api/cupping/ocr/process-card/route.ts` also accepts a link whose path is `/cupping` and whose `lot` parameter is a UUID. It returns that sample id with no template id. The route already falls back to the lot's quality spec template, which is where the card took its template from (`sample.quality_spec.template` in the dialog).
- **Old cards:** they keep parsing exactly as before.
- **No other readers:** nothing else in `src/` reads the `WAQC:` card text.

## Constraints

- Never render `tracking_number`. Lots are named by `sampleShortName(sample) ?? 'Sample'`.
- No emojis in the UI. No mock data.
- Route files export only HTTP handlers.
- `src/app/cupping/page.tsx` is 1,921 lines. Put new page logic in `src/components/cupping/phone/` or `src/lib/cupping/` so the page stays under ~2,000 lines.
- No SQL. Trunk-based on `main`, pushed only when Daniel says.

## Left to the builder

- Exact table-picker control (segmented chips or a select) within the phone header's look.
- How `session-cuppers` returns the numbers (field name, shape), as long as both callers use the shared helper.
- Test layout, following the existing `*.test.ts(x)` beside each file.
