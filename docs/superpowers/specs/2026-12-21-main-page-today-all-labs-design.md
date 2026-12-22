# QC main page: Today, and All labs for Santos

Date: 2026-12-21. Status: approved by Daniel 2026-12-21.
Mockup: https://claude.ai/artifact/ARCRoJcH8QjBpQohGHdnpA (page "A and C together"; figures are samples).

## Why

The page everyone lands on "doesn't really do much". It repeats counts nobody acts on, and several are wrong:

- Processing Time is the age of decided lots up to now, not the time they took.
- Weekly Activity adds up weekdays over the latest 200 samples, not this week.
- Certificates Generated and its percentage count only within those 200 samples.
- The year grid reads without paging, so it can stop at the database's 1,000-row limit.
- The Assessment and Certificate buttons do nothing.

## What Daniel decided

- Version A (Today) and version C (All labs). Not version B.
- Only Santos staff can see All labs. They get a button for it on the main page.

## Goals

- The lab sees what is waiting, for how long, and what to clear before closing the day.
- Santos sees the four laboratories side by side, one click away.
- Every number is counted over all the rows it claims to cover.

Not in this work: the Overview, Supplier Review, Rejection Analysis and Reports pages, the client portal, and any new alert or email.

## Approaches

1. **Main page plus a separate All labs page, joined by a button (chosen).** The page has its own address, a back arrow, and its own lock on the server.
2. One page with a switch. Fewer files, but both sets of numbers and both access rules live in one screen.
3. Put C inside the Overview page. No new page, but Overview is open to every lab, so the Santos rule would cut through it.

## Page 1: Today (`/`)

**Header.** "Dashboard", then the lab's city and the date. Buttons: All labs (Santos staff only), Scan cards, New sample. Scan cards and New sample follow the permissions they have today.

**Strip.** Five stages. Clicking one filters the list; clicking it again clears the filter. One tick per lot, coloured by wait.

| Stage | Counts |
|---|---|
| To assign | live lots in `received`, plus any undecided lot in an older stage such as `roasting`, so none is hidden |
| On the cupping table | live lots in `analysis` |
| Grading left | `isAwaitingGrading` (cupped, grading not finished) |
| Decided today | lots whose first certificate was issued today, Santos time |
| Certificates to send | the "Send unsent" queue, last 28 days |

**Open lots.** Longest wait first, nine rows, then "Show all". Columns: Lot, Type, Client, Quality, Seller, Next step, Waiting. A row opens the sample. Below it, Decided today, with the reason on a rejected lot. A decided row opens its certificate.

**Before you close the day.** Rows with a zero are left out.

- Certificates to send: opens Certificates.
- Tins to label: today's rule from the QC Samples button; opens QC Samples.
- Lots not linked to sys: this lab's open sync issues; opens Sys sync.
- Rejected PSS, no new sample yet: rejected in the last 30 days, with no later PSS on the same Wolthers contract.
- Pre-certificates on standby: only for labs that use them; opens Standby.

**Last 12 weeks.** Approved and rejected lots per week, approval rate, days to certificate, lots a week.

**Phone.** The strip becomes two columns, and each lot takes two lines instead of a wide table.

## Page 2: All labs (`/dashboard/all-labs`)

- Period: 4 weeks, 12 weeks (default) or this year.
- Received, decided, approved and days to certificate, each against the period before.
- Lots decided per week.
- Laboratories: open, decided, approved, days. Every active lab, plus any other with lots in the period.
- Clients, lowest approval first, with bags and main rejection reason.
- Why lots were rejected: one reason per lot, the worst one, so the bars add up to the total.
- Clicking a lab opens its Today page, marked "View only", with no New sample or Scan cards.

## Who sees All labs

- Staff whose own laboratory is the head office (`isHq` in `lib/auth/lab-scope.ts`) and who are internal staff. Client, supplier and buyer logins never.
- The server checks it. For anyone else the button is absent, the address returns to the main page, and the data route answers 403.
- This is narrower than `readsAllLabs`, which also lets in global admins outside Santos and users with no laboratory. I follow Daniel's words: Santos only.
- Another lab's Today page (`/?lab=<id>`) follows the same rule. Anyone else gets their own lab.

## Counting rules

- One physical lot counts once, however many contracts it covers. Client reports count certificates per contract, so their totals can be higher.
- Deleted lots are left out. Type samples can be open but are never counted as approved or rejected (`carriesVerdict`).
- Waiting is in working days, Monday to Friday, since the lot arrived, or since its certificate was issued in the send stage. Amber from 3, red from 5. Holidays are not known, so they count.
- Days to certificate is the middle value from arrival to first certificate, so one stuck lot doesn't distort it.
- Days and weeks follow Santos time in every lab, as the reports do.

## How it is built

- Two server routes, `GET /api/dashboard/today` and `GET /api/dashboard/all-labs`, each checking the caller first. Counting lives in pure functions under `src/lib/dashboard/` with tests.
- Every long read goes through `selectAllPages`. Rejection reasons come from `rejection-reasons.ts`; the send count from `loadSendQueue`.
- `src/app/page.tsx` (about 1,000 lines) becomes a thin page plus components in `src/components/dashboard/`.
- Shared `PageHeader`, `Button` and `Segmented`; today's colours and corners, light and dark. No new palette or font.
- Lots are named by `sampleLabel`, then the contract reference. Never the SAN number. Companies by fantasy name.
- One block failing shows its own message and leaves the rest of the page working.
- The page reloads its numbers when the user returns to the tab and after New sample or Scan cards.
- No database change is expected. If one turns out to be needed, the SQL is pasted for Daniel to apply.

## Leaves the page

Welcome line, Total Users, New Client (stays under Clients), the Assessment and Certificate buttons, the weekday bars, and the year grid.

## Checks

- Tests: stage of each lot, working-day wait across a weekend, one lot with three contracts counting once, type samples, more than 1,000 rows, rejected PSS with and without a new sample.
- Access tests: Santos staff, another lab's staff, a global admin in another lab, a client login.
- Live: compare open lots with QC Samples and certificates to send with "Send unsent"; look at both pages in light, dark, at 1366 wide and on a phone.
