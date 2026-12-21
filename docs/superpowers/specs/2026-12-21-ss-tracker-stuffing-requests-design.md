# SS tracker: stuffing-date requests — design

Date: 2026-12-21 · Status: for Daniel's approval (builder check done, his answers in)
Mockup (approved): https://claude.ai/artifact/MRfauLNpswHzercpUPBBrz — canvas source copied to `docs/superpowers/specs/prototypes/ss-tracker/` (Main = the page, Ask = the request email).

## Why

Anderson (lab, Santos) has to draw a shipment sample (SS) from every container of a contract whose pre-shipment sample (PSS) we approved. To do that he needs the stuffing date, time and place, so he can either collect the SS at the warehouse or ask the shipper to send it. Today he keeps a spreadsheet per client (`docs/prompts/Shipment-tracking/Ahold.xlsx`, tab SHIPMENT: ship month, Wolthers nr, Ahold ref, quality, shipper, bags, PSS certificate, SS certificate) and asks the logistics team, who ask the shipper. The tracker lets him see every open contract in one list and ask the shipper himself, with the app reading the answer.

## Decisions taken with Daniel (2026-12-21)

- **D1** One new page under Quality Control (Samples menu) listing every contract whose PSS is approved and whose SS is still owed.
- **D2** Contracts linked to sys show the vessel, ETD and booking from sys. Contracts with no sys logistics (Dunkin'-type QC-only clients) still appear; the only way to learn their stuffing date is to ask the supplier.
- **D3** Asking is an email from the app, composed in an email-centred view. The app shows when we last asked and counts the requests 1st, 2nd, 3rd; from the 3rd on the email says URGENT.
- **D4** The app reads the shipper's reply (to avoid typing errors) and Anderson verifies it. Nothing counts until he confirms.
- **D5** After confirming the date, Anderson records **We collect** (the row goes on a Pickups list) or **They send** (a second email asks the shipper to send the SS to the lab, counted 1st/2nd/3rd the same way).
- **D6** Spreadsheet-like: single lines only, no second lines. Clicking a row opens a drawer over the right side. Built for a small laptop screen (1366 wide); the menu is folded to icons.
- **D7** Resting the mouse on a row shows a summary card: the contract, every PSS sample with its certificate, when it was cupped and when it was approved or rejected (and why), "Approved on 3rd sample", SS received so far and where the request stands.
- **D8** The Quality column is the widest column; full quality specs fit.
- **D9** Approach A: everything in the QC app, in two parts (below).
- **D10** Requests go to the shipper's contacts ticked **QC certificates** and those ticked **Shipping documents** (the people logistics asks about shipments today).
- **D11** The list starts with contracts whose PSS was certified on or after 1 Nov 2026. A shipment that sails without its SS leaves the list by itself as "Sailed without SS"; a row with no ship data leaves 60 days after its ship month as "No SS received".
- **D12** Which clients: those set as **PSS and SS** on their QC settings. Ahold, Blaser and Dunkin' at launch; any client set that way later appears by itself.

## Goals

1. One list of every contract still owing an SS, with the facts Anderson's spreadsheet holds plus vessel/ETD from sys and the request status.
2. Ask a shipper for the stuffing date in a few clicks, one email covering all of that shipper's open contracts.
3. See at a glance who has been asked, when, how many times, and who has not answered.
4. Get the stuffing date into the row without typing it (Part 2), with Anderson's confirmation.
5. Record who draws the SS, and chase "they send" the same way.

## Non-goals

- No change to sys and no sys migration. Sys data is read only.
- No automatic reminders. A request goes out only when Anderson presses Send.
- The app never moves, flags, marks as read or deletes anything in the qualitycontrol@ mailbox. People keep using it in Outlook.
- No reading of any mailbox other than qualitycontrol@.
- No change to SS intake. The SS is registered as today; the tracker only reads it.
- No route planning or staff assignment for pickups.

## Anti-goals (a failure even if it works)

- The internal sample number (SAN-xxxxx/yy) appears anywhere: page, card, drawer, email, export, file name. Contracts are named by Wolthers nr / client ref; samples by certificate number.
- A date read from a mail counts before Anderson confirms it.
- The composer prefills anyone who is not a contact of the shipper ticked QC certificates or Shipping documents (no fallback to a primary or random contact), or an email leaves without head office (wolthers@wolthers.com) in CC.
- The QC app can read mailboxes other than qualitycontrol@ when Part 2 ships.
- A request is sent without Anderson pressing Send.
- Logistics already asked the shipper this week and Anderson cannot see it.

## Constraints

- The QC app and sys share one Supabase database (`ojyonxplpmhvcgaycznc`). Sys tables (`contracts`, `shipments`, `shipment_containers`/`containers`, `shipment_status_requests`) are read server-side with the service role inside a staff-gated route, the way `src/lib/portal/portal-containers.ts` already reads vessel/ETD. Select logistics fields only: no price, commission or freight column.
- Company names through `companyDisplayName()` (fantasy name first).
- Email: from qualitycontrol@ via `src/lib/graph/send.ts`, on behalf of the signed-in user (existing sender stamp), house CC locked, recipients from `resolvePanel` (`src/lib/approval-notification/resolve-panels.ts`, `qc_certificates` only, no fallback), logged to `email_messages` like every QC send.
- Part 2 needs, before it ships: the Exchange lock on the QC app (in place and tested 2026-12-21: qualitycontrol@ Granted, wolthers@ Denied); Graph application permission **Mail.ReadWrite** with admin consent on QC-email-sys; an `ANTHROPIC_API_KEY` for the QC app on Vercel; Vercel cron every 10 minutes (sys runs 10-minute crons; confirm the QC project's plan allows it).
- Migrations: `database/migrations/`, idempotent, `lock_timeout`, pasted by Daniel. Code that selects new columns ships after its SQL is applied.
- Files stay under ~2000 lines; the page is split into components from the start.
- UI tokens as the app uses today: Inter, green primary, 10/6/4 px corners, square tables, shared `PageHeader`, `Segmented`.

## Approaches considered

- **A. Everything in the QC app, two parts (chosen).** Part 1: the page, hover card, drawer, request emails with counting, typed stuffing date, We collect / They send, Pickups. Part 2: the inbox reader. Part 1 needs nothing from Azure, so Anderson gets the list and the emails first; the reading switches on when Azure is done.
- **B. Keep the request history on sys's shipments board** (`shipment_status_requests`). Logistics would see QC's asks, but Dunkin'-type contracts have no sys shipment (the table needs `shipment_id`), it needs a sys migration and couples the two deploys, and it pulls the work back towards logistics. Rejected; its useful part (seeing logistics' asks) is in A read-only.
- **C. A in one release.** Simpler to test end to end, but nothing reaches Anderson until Azure, the key and the reader are done. Rejected.

## Design

### 1. Which rows appear

**A row is one shipment of a contract** (my call). For a contract linked to sys, each sys leg (`shipments` row) is a row: the stuffing date, the requests and the SS count belong to that leg, because each leg is stuffed on its own day. A contract shipping in three legs shows three lines (Contract cell "42977/26 · 2/3"). A contract with no sys shipment is one row.

**The contract** a row belongs to (my call): `samples.contract_id` when set; otherwise the client plus the contract number (`buyer_contract_nr`, else `wolthers_contract_nr`, trimmed and upper-cased). This is what groups the PSS history (§4) and what SS samples are matched against. Dunkin'-type lots usually have no `contract_id`, so for them it is client + contract number.

A row is on the list when all of these hold:

1. The contract has an approved PSS: a live PSS row of the contract with an approved, non-revoked certificate. Earlier rejected PSS samples of the same contract are its history (§4). If a later PSS of the same contract is approved, requests and stuffing facts stay with the contract (they are stored against the contract and the leg, not against one PSS row).
2. An SS is owed: the client is set as **PSS and SS** (D12; new `qc_client_settings.track_ss boolean not null default false`, shown on the client's QC settings as "Samples: PSS only / PSS and SS"), for sys-linked and QC-only contracts alike, **or** the sys leg has `ss_required = true`. The client setting is the main signal: sys does not set `ss_required` for Ahold's legs (they carry false while real SS samples sit on the contract — sys `src/lib/shipment-update/data.ts`, the comment above `resolvedSs`), so the column alone would leave Ahold off the list. The migration turns it on for Ahold, Blaser and Dunkin' (every lab row of each). `qc_client_settings` rows are per client and lab, so the setting is too.
3. Its approved PSS was certified on or after **1 Nov 2026** (D11), and it is not finished (below).

**Containers expected** per row: the leg's containers (`shipment_containers`, else `shipments.container_numbers` length); with no sys leg, the PSS row's `container_count`; else 1.

**SS received** per row (my call): live SS samples (`sample_type = 'ss'`, not deleted) of the contract, found in this order: `linked_pss_sample_id` on any PSS row of the contract → `contract_id` → same client and contract number. One per distinct container. An SS whose container number is on a leg counts for that leg; the rest fill the earliest open leg first. A rejected SS counts as received (the SS cell shows the result in red; Anderson asks again by hand). The drawer has **Match an SS** for an SS that matched nothing: picking it sets its `linked_pss_sample_id` (the SS intake already allows that link).

**Finished** (leaves the open tabs; shown under Done for 30 days):
- SS received ≥ containers expected; or
- Anderson closes it with a reason ("No SS needed", "Shipped without SS", "Contract cancelled", free text); it can be reopened from Done; or
- the sys leg is cancelled; or
- the ship sailed without the SS (D11): a sys leg loaded on the vessel (`transport_milestone` `loaded_on_vessel` or later) or with `etd_actual` in the past, with SS missing, goes to Done as "Sailed without SS", in red; a row with no sys leg goes to Done as "No SS received" 60 days after the end of its ship month. Anderson can reopen either.

### 2. The page

`/samples/ss-tracker`, Samples menu entry **SS tracker** right after QC Samples, Ctrl+K target. Internal lab staff only (§9), lab-scoped like the QC Samples page with a Lab filter (default: the user's lab).

Header: crumbs "Samples / **SS tracker**", count, **Export** (CSV of the current view, same columns), **Ask selected (n)**.

Toolbar: segmented tabs with counts — **To ask · Waiting reply · Check reply · Pickups · They send · All · Done** — then Client filter, Lab filter, search (contract, client ref, shipper, container, certificate number).

Table (one line per row, cells truncate with an ellipsis, header sticky, 12 px text, row height 32): checkbox · Ship · Contract · Client · Client ref · **Quality** (widest) · Shipper · Bags · Cont. · Vessel · ETD · PSS cert · SS (received/expected) · Stuffing · Asked. Column widths as in the mockup.

- **Ship:** month of the sys leg (`shipment_month`, else ETD month), else the PSS `shipment_month`.
- **Vessel / ETD:** from sys; "no sys" (muted) and "—" when not linked; "not set" when the leg has no vessel yet.
- **Stuffing**, best thing known, in this order: confirmed date + "· collect"/"· send"/"· collect or send?" → "Check" chip + date read → "At shipper dd/mm" (sys `transport_milestone = 'empty_to_shipper'`) → "—".
- **Asked:** "Not asked" → "2nd · 17/12 (4 d)" → red chip "3rd URGENT" + date.
- Default sort: Ship month, then ETD, then contract number. Column headers sort.

Tabs (each row is in exactly one; "All" = every open row):
- **To ask:** no stuffing request yet.
- **Waiting reply:** asked, nothing confirmed, no reading waiting.
- **Check reply:** a reading waits for confirmation, or a date is confirmed but neither We collect nor They send is picked.
- **Pickups:** confirmed and We collect; sorted by stuffing date.
- **They send:** confirmed and They send.
- **Done:** finished in the last 30 days.

### 3. The drawer

A click on a row (or its contract number, for the keyboard) opens a 400 px drawer over the right of the table, with a close button; Esc closes it. Sections, top to bottom, the body scrolling and the two buttons pinned at the bottom:

1. Header: client · client ref · ship month; Wolthers nr large; shipper · quality · bags · containers.
2. Logistics (sys): vessel, ETD, booking, container step ("Empty at shipper since 20/12"), SS received; the contract's other legs as one line each (click opens that row). If logistics asked this shipper about this leg in the last 14 days (`shipment_status_requests`), one line: "Logistics asked the shipper 19/12". Not linked: "No sys contract. Ship month and containers come from the PSS."
3. PSS: the same list as the hover card (§4).
4. Reading to check (Part 2): who it came from and when, the sentence quoted with the stuffing part highlighted, editable Date / Time / Place, **Confirm** and **Not a stuffing date**.
5. Stuffing confirmed: date, time, place, who confirmed; segmented **We collect / They send**; Edit.
6. Requests: newest first, each request (kind, nth, date, who sent it, to whom), replies read, confirmations, close events.
7. Pinned buttons: **Ask for stuffing date** / **Ask again (2nd)** / **Ask again (3rd, URGENT)**; when They send is picked, **Ask to send the SS**. Next to it **Type stuffing date** (Part 1) / **Paste a reply** (Part 2). Close row (with reason) in a small menu.

### 4. The hover card

Shown after the pointer rests ~400 ms on a row, beside the Contract column; opens above the row near the bottom of the screen; it does not take clicks. Content (mockup): Wolthers nr, client · client ref; shipper → client · ship month; quality · bags · containers; **PSS** with "Approved on Nth sample", then one line per PSS sample of this contract, oldest first: nth, certificate number (rejected ones carry their `R-` number), "Cupped dd/mm · approved/rejected dd/mm", rejection reason in red, Approved/Rejected chip; last line "SS 1/3 received · <request status>".

- PSS samples of a contract: every live PSS row on the same contract (`contract_id`, else the same Wolthers nr), ordered by registration.
- Cupped: when that sample's cupping was finished. Approved/rejected: the certificate's `issued_at`. Reason: the rejection reasons the certificate already prints.

### 5. Asking (emails)

Two kinds of request, each counted on its own per contract row: **stuffing** (ask for the stuffing date) and **send_ss** (ask them to send the SS).

- **Composer:** opened from Ask selected or the drawer. One email per shipper: ticking rows of two shippers opens two emails in turn (the dialog says "1 of 2"). The mockup's Ask screen is the layout: To (chips), Cc (wolthers@wolthers.com, always), Subject, EN/PT, the email itself, Copy me, Cancel / **Send Nth request**. The email scrolls; the footer stays pinned (small screens).
- **Shipper:** the contract's shipper; when that is empty or a "T.B.I." placeholder, the seller (sys `pressure_board` rule, mig 0353).
- **Recipients** (D10): the shipper's external contacts ticked `qc_certificates` **or** `shipping_documents` (sys contact "Receives" ticks), with the rest of `resolvePanel`'s rules unchanged (`src/lib/approval-notification/resolve-panels.ts`: group inboxes go to To only when no person is ticked; Cc = qualitycontrol@ and wolthers@wolthers.com; greeting by nickname / first name or "Dear all"). `resolvePanel` gains an optional list of purposes, default `['qc_certificates']`, so every existing caller is unchanged. Anderson can add or remove an address by hand, as the certificate composer allows; nobody tagged → the amber note the certificate composer shows; never a fallback.
- **Language:** `sellerLanguage()` (`src/lib/seller-requests/language.ts`) on the shipper company; EN/PT switch in the composer.
- **Subject:** `Stuffing date / <Shipper> for <Client> / Contract no(s). <Wolthers nrs>`; send_ss: `Shipment sample / <Shipper> for <Client> / Contract no(s). …`. From the 3rd request: prefixed `URGENT – 3rd request – `.
- **Body (stuffing):** from the 3rd request a first line "URGENT – this is our 3rd request."; greeting; "Please let us know the stuffing date, time and place for the contract(s) below, so we can draw the shipment sample (SS) at the warehouse, or arrange for you to send it to our lab."; table Contract · Seller ref · Buyer ref · Quality · Bags · Vessel · ETD (vessel/ETD only when known); a line with the nearest ETD when one is within 21 days; "Please reply to this email with the date, time and warehouse address."; the sender's signature (existing signatures). PT text alongside, same structure.
- **Body (send_ss):** asks them to send one SS per container to the lab, with the lab's address (`laboratories.address`, city, zip) and the contracts table.
- **Counting:** a row's nth for a kind = its previous requests of that kind + 1. The approved-PSS seller email counts as an earlier request when it carried the tick: `samples.seller_requests.stuffing = true` → stuffing request #1; `seller_requests.ssPerContainer = true` → send_ss request #1 (my call). "Sent" = a non-sandbox `email_messages` row with `metadata.source` in (`batch_approval`, `sample_approval`), `metadata.side = 'seller'`, `metadata.sample_id` = the PSS row (as `src/lib/approval-notification/prior-sends.ts` reads them); its time is the request time. The drawer lists it as "In the PSS approval email". The PSS approval email counts only for the contract's first open leg (my call). When the rows in one email have different counts, each row logs its own nth and the email uses the highest (and URGENT if that is ≥ 3).
- **Logging:** one `email_messages` row per email (`metadata.source = 'ss_tracker'`, `kind`, `batch_id`, sample ids) and one `ss_requests` row per contract row. Send with `returnIds: true` so the Graph conversation id is stored; before Mail.ReadWrite is granted the send falls back to `/sendMail` without ids (existing behaviour) and the reply is matched by its text.
- `MICROSOFT_GRAPH_TEST_RECIPIENT` keeps working as for every QC email.

### 6. Confirming and what comes next

- **Type stuffing date** (Part 1) and **Confirm** (Part 2) write the row's stuffing fact: date (required), time (optional), place (text), source (typed / reply / paste), who and when. Editing later writes a new fact; the drawer shows the history.
- **We collect** puts the row on Pickups; it stays there until the SS arrives. **They send** opens the send_ss composer and the row moves to They send.
- **Not a stuffing date** dismisses a reading; the row returns to Waiting reply.
- **Close row** needs a reason; it can be reopened from Done.

### 7. Part 2: the inbox reader

- `GET /api/cron/ss-inbox`, every 10 minutes, `Authorization: Bearer $CRON_SECRET` (the `lab-activity-report` pattern), refuses to run unconfigured. It reads qualitycontrol@'s Inbox with a Graph delta query and keeps the delta link in a watermark row; and, because people file mail into folders in Outlook, it also looks up each open request's conversation across the whole mailbox (Graph messages filtered by `conversationId`) (my call). It never changes the mailbox.
- Trigger (my call): Vercel cron if the QC project's plan allows a 10-minute schedule (today its crons are daily/weekly, so check the plan when planning); otherwise Supabase `pg_cron` + `pg_net` calling the same route with the secret. A **Read inbox now** button on the page runs it on demand either way.
- Each new message: skip mail from @wolthers.com and automatic replies. A message is a **candidate** when it is in the conversation of an `ss_requests` email, or its subject/body names an open row's Wolthers nr, client ref, seller ref or container, or it mentions stuffing (estufagem, ovação, stuffing). Non-candidates are recorded by id only (so they are never read again) and nothing else is stored.
- Candidates go to Claude with the body text and any PDF or image attachment under 5 MB. Claude returns, per contract it can identify: whether the mail gives stuffing information, date, time, place, the exact sentence, and its confidence. Relative dates ("amanhã", "next Tuesday") are resolved against the mail's received time in Brazil time. The call is logged (model, tokens, outcome).
- **Matching:** the request's conversation → the rows of that request email; otherwise the references Claude found → rows; one reading per row. A mail with stuffing information that matches no open row goes to an **Unmatched** list (a link at the top of the page when it is not empty) where Anderson attaches it to a row or dismisses it.
- The reading waits under Check reply with the highlighted sentence (§3). Nothing changes on the row until Anderson confirms.
- **Paste a reply** runs the same extraction on pasted text, for replies that went to someone's own address.
- The page header shows "Inbox read hh:mm" and, when the last run failed, a muted warning with the error.

### 8. Data (new; names are proposals)

- `qc_client_settings.track_ss boolean not null default false` — "PSS and SS" on the client's QC settings panel (D12); the migration sets it for Ahold, Blaser and Dunkin'.
- `ss_requests` — one row per tracker row per email: the contract key (`contract_id`, else client + contract number), `shipment_id` (sys leg, null when none), `sample_id` (the approved PSS row when sent), `kind` (stuffing | send_ss), `nth`, `batch_id`, `email_message_id`, `to`, `cc`, `subject`, `lang`, `graph_conversation_id`, `sent_by`, `sent_at`.
- `ss_stuffing` — the current state per tracker row (contract key + `shipment_id`): date, time, place, source, `reading_id`, confirmed by/at, `next` (collect | send | null) with by/at, `closed_reason`, closed by/at. Every change also appends to `ss_events` (the drawer history).
- `ss_inbound_mails` (Part 2) — Graph message id (unique), conversation id, received at, from, subject, status (skipped | candidate | read | unmatched | dismissed); body excerpt only for candidates.
- `ss_readings` (Part 2) — per inbound mail and row: date, time, place, quote, confidence, status (pending | confirmed | dismissed), decided by/at.
- `ss_inbox_watermark` (Part 2) — mailbox, delta link, last run, last status, last error.

RLS on every table: internal QC staff read; writes only through the API routes. No portal or client access.

### 9. Routes and access

- `GET /api/ss-tracker` — the rows (one query set, chunked `.in()` for sys reads, `selectInChunks`), lab-scoped.
- `POST /api/ss-tracker/requests` — compose preview and send.
- `PATCH /api/ss-tracker/row` — stuffing fact, next step, close/reopen, Match an SS (body names the contract key and leg).
- Part 2: `POST /api/ss-tracker/readings/[id]` (confirm / dismiss / attach), `POST /api/ss-tracker/paste`, `POST /api/ss-tracker/read-now`, `GET /api/cron/ss-inbox`.
- View: internal lab users with `view_samples`. Send, confirm, close: `isStaffSampleManager` + `canUserManageSample` per row, `labWriteBlock` as the certificate sends use.

### 10. Rollout

- **Part 1:** SQL (track_ss with Ahold/Blaser/Dunkin' on, ss_requests, ss_stuffing, ss_events) → code. Check with Anderson on a real week.
- **Part 2:** only after Mail.ReadWrite is consented and `ANTHROPIC_API_KEY` is set (the lock already tests Denied for wolthers@). SQL (inbound mails, readings, watermark) → code → cron in `vercel.json`. First runs: watch the Unmatched list and the readings Anderson corrects.

## Left to the builder

- Component split, query shape and caching of the rows route; whether `ss_events` and `ss_stuffing` merge.
- Which Claude model and prompt (read the claude-api skill when planning), the extraction schema, and the confidence threshold below which a reading is shown with a warning.
- Exact Portuguese wording (mirror the seller email's tone).
- CSV vs XLSX export (CSV unless an XLSX writer is already a dependency).
- How "cupped" is dated for a sample, from the existing cupping records.
- Tests: row derivation (inclusion, containers, finished), counting and URGENT, shipper fallback, matching, date resolution, route gates. Every surface checked for the internal sample number.
