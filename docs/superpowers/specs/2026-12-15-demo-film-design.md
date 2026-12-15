# Demo film: one coffee's journey through Wolthers Quality Control

Date: 2026-12-15
Status: approved by Daniel 2026-12-15
Needed: a first cut this week

## Intent and why

Daniel wants something to show executives of roasters and importing companies
this week: how the QC system works, step by step, from a sample arriving to the
reports at the end. It must use invented companies and numbers, because the
viewers are (or compete with) the real clients in the database.

The viewer is a business person, not a lab person. They should come away with
three ideas: every coffee is checked against their own specification before it
ships; the result reaches everyone the same day; and every decision is traceable
(QR codes) and adds up to reports on their shippers.

## What gets made

A silent, captioned film of about two minutes, 16:9 (1920 x 1080), made from
still captures of the real system with slow camera moves (pan, zoom onto the
detail that matters) and one caption per scene. Delivered two ways:

1. A self-playing page (one HTML file plus its images) that plays full-screen in
   any browser, with pause and step keys for presenting live.
2. An MP4 of the same film, for email, WhatsApp or a meeting-room screen.

## Goals

- Real screens, real documents: the film shows the system exactly as it looks on
  `main` today, not mock-ups.
- Every company, person, contract number, certificate number, mark, container
  and reference visible in the film is invented. Wolthers & Associates, its lab
  cities and the product itself are the only real names.
- Captions an executive can read in passing: one sentence, outcome first, no lab
  jargon that is not on the screen.
- A first cut Daniel can watch within a day or two, then one round of changes.

## Non-goals

- No voice-over and no music. (Daniel can lay music under the MP4 in iMovie.)
- No click-through demo, no live demo environment, no demo mode in the product.
- No changes to the product's code on `main`.
- No client portal scenes. The services brief deliberately leaves the portal
  out; the film follows the brief. (My call; Daniel can reverse it.)
- Not a training video for lab staff.

## Anti-goals: what would make this a failure

- A real client, shipper, person, contract or certificate number readable in any
  frame.
- The internal sample number (`SAN-.../yy`) readable in any frame. The house rule
  applies to the film as to everything else.
- Anything written to the live database, or any email sent, while capturing.
- A caption that claims something the screen does not show or the system does
  not do.
- Emojis anywhere.

## Constraints found in the project

- There is one database, the live one, shared with sys. No staging copy, no seed
  data, no demo mode. Fake samples entered through the app would use up gap-free
  certificate numbers, appear in client reports and mirror to sys.
- The local checkout is on `feat/certificate-print-list`, 301 commits behind
  `origin/main`, with uncommitted work. It must not be used for captures and must
  not be disturbed.
- Certificates, bag sleeves, tin labels and reports are PDFs drawn on the server
  on the fly (`src/app/api/certificate/[slug]/pdf`, `src/app/api/reports/*`,
  `src/app/api/samples/bulk/print-tin-sleeves`). Their text cannot be swapped in
  the browser.
- The app is Next.js 15.5 with supabase-js; data reads and writes, in the browser
  and on the server, are HTTP requests to the Supabase project. The shell also
  listens on Supabase Realtime websockets (`left-sidebar.tsx`,
  `use-notifications.ts`), which would deliver live, unswapped notifications.
- The local server talks to more than Supabase: Microsoft Graph and Resend for
  mail, Gemini and Google Vision for OCR, an `mssql` test route.
- Some app GET routes write (the certificate PDF logs a download) and some app
  POST routes only read (bulk tin sleeves). The app's verb says nothing; only the
  Supabase request does.
- Every QR code encodes a live address,
  `https://qc.wolthers.com/certificate/<buyer>/<number>` (`src/lib/qr-code.ts`),
  and the lookup falls back to the number alone
  (`src/lib/certificate-slug.ts`), so an invented number that happens to exist
  would open a real certificate.
- The bag sleeve carries a QR code only once the lot has a certificate number
  (`src/app/api/samples/[id]/print-bag-sleeve/route.tsx`).
- The annual report on `main` is cover, performance and monthly pages. The flow
  chart and the rejection overview live in the period performance report
  (`src/components/pdf/reports/performance-report.tsx`).
- Invented-data fixtures already exist for the certificate and the annual report
  (`src/components/pdf/certificate/__fixtures__/`,
  `src/components/pdf/reports/annual/__fixtures__/`).
- This Mac has Chrome, Keynote and iMovie. No Playwright, no ffmpeg.
- Claude may not read `.env.local` (a standing permission rule).

## Approaches considered

1. **Self-playing film built from captured stills (chosen).** Captures of the
   real system with invented data, assembled into a page that plays by itself,
   plus an MP4. Least asked of Daniel, finishable this week. Trade-off: later
   edits go through Claude or the scene file, not drag-and-drop.
2. **Keynote.** Claude delivers stills and a caption script; Daniel assembles
   slides with Magic Move and exports a movie. Editable by hand forever, but
   hours of Daniel's own time and simpler motion.
3. **Live screen recording (Screen Studio or similar).** The most "live" look,
   but needs a separate demo copy of the whole system first. Too much for this
   week.

Daniel picked 1 on 2026-12-15, and confirmed "about two minutes", captions, no
voice.

## How the invented world is made (Claude's call, not yet seen by Daniel)

Building a parallel fake database is out of reach this week, and entering fake
samples in the live one is ruled out. So the film uses real records, read-only,
with their identities swapped before anything reaches the screen:

- **A separate copy of the app at current `main`** runs on this Mac (a git
  worktree outside the working checkout). It reads the live database.
- **A swap layer sits on every Supabase response**, in the capture browser and in
  the local server, so that screens and server-drawn PDFs (certificate, sleeve,
  tin label) both come out with invented identities:
  - company names (legal and fantasy), people, emails and phone numbers map to an
    invented pool through a dictionary built from the live `companies`,
    `contacts` and `profiles` lists at capture time;
  - contract numbers, certificate numbers, client and shipper references, ICO
    marks, container and seal numbers are remapped by pattern to invented values
    that keep their format (a certificate still reads like `SAG-0xxxxx/26`);
  - `tracking_number` is blanked;
  - logos are replaced by a neutral invented mark or removed.
  The same real value always maps to the same invented value, so a lot keeps one
  identity from intake to report.
- **Nothing leaves the local copy except reads.** The block is default-deny, in
  the capture browser and in the local server alike: the only traffic allowed out
  is sign-in, Supabase reads, and RPCs on a short reviewed read-only list. Every
  Supabase insert, update and delete, every other RPC, the Realtime websockets,
  and every other host (Graph, Resend, Gemini, Vision, SQL Server) is stopped.
  The block is decided on the Supabase request itself, never on the app route's
  verb. A blocked write answers as if it had succeeded where the page needs that
  to keep rendering (the certificate download log, for one).
- **Forms are filled but never saved.** The intake scene is the wizard typed
  with invented values and captured before the last button.
- **Three real lots carry the story**, chosen by the builder: one mainstream lot
  with complete grading, a multi-cupper session and an issued certificate (so
  its sleeve prints a QR code); one specialty lot with a finalized Coffee Value
  Assessment; one rejected lot for the verdict scene.
- **QR codes never open a certificate.** In the local copy every QR code is
  drawn to encode one safe address, `https://www.wolthers.com` (proposal, see
  Open questions), so a viewer who points a phone at the film lands on the
  company site, not on a real certificate or an error page. Invented certificate
  numbers are also drawn from a range checked to hold no real certificate.
- **Numbers.** Daniel asked for "fake names and numbers", so:
  - identities and every reference number are invented, as above;
  - the report scenes are not real reports with names swapped. They are drawn
    locally through the real report components from fully invented figures
    (volumes, approval rates, rejection reasons, flows), using the invented
    shipper pool, in the way the existing fixtures do. No real commercial figure
    appears in the film;
  - on the single-lot screens (grading, cupping, certificate) the lab readings
    of the real lot stay as recorded (defect counts, screen sizes, moisture,
    scores), attached to an invented identity. They are measurements of one
    sample, not commercial data. (Claude's call.)
- **Every still is checked before it enters the film**: a text scan of the
  captured page or PDF against the list of real names and number patterns; every
  QR code in the still decoded and compared with the safe address; Claude
  looking at the image; and finally Daniel. The film is only about fifteen
  stills, so each can be looked at properly. The stills are the only thing that
  leaves this Mac.

Fallback if the server-side swap proves stubborn: capture the screens from the
live site with the swap done in the browser only, and draw the certificate,
sleeve and tin label locally from invented data through the existing PDF
components, as the reports already are.

One step needs Daniel: the copy of the app needs the environment file, which
Claude may not read. It is the same file, on the same Mac, that the working
checkout already uses; nothing new is exposed. Daniel copies `.env.local` into
the worktree himself (one command the builder will hand him), and signs in once
in the capture browser.

## Invented names (proposal; Daniel can rename any)

The builder checks each by web search so none is a real coffee company.

| Role | Invented name |
|------|---------------|
| Roaster (the buyer) | Alder & Finch Coffee Roasters |
| Importer | Kestrel Bay Trading |
| Shipper, mainstream lot | Serra do Vale Exportadora |
| Producer, specialty lot | Fazenda Pedra Clara |
| Other shippers in the reports | a pool of about twelve more in the same style |
| Cuppers and contacts | invented first names and initials |

Wolthers & Associates and the lab cities stay real.

## Storyboard

The order is the one Daniel gave: create the sample, grade, cup (mainstream and
specialty), sleeves with QR codes, tins with QR codes, reports at the end. Six
chapters shown as a quiet progress line: Arrive, Grade, Cup, Certify, Trace,
Report. About 124 seconds.

| # | Sec | Chapter | On screen | Camera | Caption (draft) |
|---|-----|---------|-----------|--------|-----------------|
| 1 | 6 | | Title card, Wolthers mark | still | Every coffee you buy, checked before it ships. |
| 2 | 10 | Arrive | New-sample wizard, contract number typed, parties filled in | wide, then push in on the contract and parties | A sample arrives. One contract number brings in the buyer, the shipper and the quality agreed. |
| 3 | 12 | Grade | Grading screen for the mainstream lot | wide, then down the defect and screen-size lines to the pass and fail marks | Defects, screen size and moisture, measured against your own specification, line by line. |
| 4 | 12 | Cup | Cupping session, mainstream lot, several cuppers | across the cuppers' scores to the final score | Cupped by a panel, each taster scoring alone. The final score is the panel's. |
| 5 | 12 | Cup | Coffee Value Assessment wheel and profile, specialty lot | slow move around the wheel, then the profile | Specialty lots get a full flavour profile, not only a score. |
| 6 | 8 | Certify | Result on the sample: approved, and another lot rejected with its reason | cut between the two | The answer is plain: approved, or rejected with the reason. |
| 7 | 10 | Certify | Certificate PDF | full page, then push in on the result and the QR code | The certificate is issued the same day. |
| 8 | 8 | Certify | Send screen with the results email preview | push in on the recipients | Buyer, importer and shipper receive the result together. |
| 9 | 8 | Trace | Bag sleeve print preview | push in on the QR code | The sample travels on in a sleeve carrying its own QR code. |
| 10 | 8 | Trace | Public certificate page inside a phone outline | scroll | One scan, and the certificate verifies online. |
| 11 | 8 | Trace | Tin label, then the storage map | cut from label to shelf position | A reference tin stays in the lab, labelled and mapped to its shelf. |
| 12 | 16 | Report | Weekly report page, then the shipper-performance, rejection-overview and flow-chart pages of the period performance report | two or three stills, slow pans | Every week, all certificates in one report. Every period, how each shipper performed, and why lots were rejected. |
| 13 | 6 | | Closing card | still | Santos, Colombia, Guatemala. Wolthers Quality Control. |

Rules for the builder while filling this in:

- A caption may only say what its frame shows. If a screen does not support the
  draft caption, change the caption, not the truth. Wording is the builder's to
  tighten; Daniel reviews all thirteen in the first cut.
- The certificate and QR scenes use the mainstream lot (the public page shows no
  cupping data for specialty lots yet).
- Scene 11: Daniel described the tins as carrying QR codes. The builder confirms
  what the tin label on `main` prints and words the caption to match.
- The storage scene depends on the storage map looking presentable with real
  data; if it does not, the scene is the tin label alone.
- Scene 12 is drawn from invented figures (see Numbers above), so its pages can
  be composed to look their best: a healthy spread of shippers, a few rejections
  with reasons, a readable flow chart.

## Look of the film

- The app in light mode, captured at a desktop width that shows the full shell,
  at double pixel density so push-ins stay sharp.
- Stage: 16:9, a calm neutral background; each still sits as a rounded "window"
  with a soft shadow; PDFs sit as paper sheets.
- Captions: Inter, one line where possible, lower third, charcoal on a light
  band, never over the detail being shown. The app's green is used only for the
  chapter line and the title card.
- Motion: slow, eased, one move per shot, cross-fades between scenes. Nothing
  bounces or spins.
- Keys on the page: space pauses, arrows step scene by scene, F goes full-screen.

## What is left to the builder

- The capture tooling (Playwright is the expected choice), the exact mechanism of
  the swap layer on the server side, the read-only RPC allow-list.
- The timeline format, the player code, and how the MP4 is produced (rendering
  the page frame by frame and encoding is the expected route; ffmpeg can come
  from an npm package so nothing is installed system-wide).
- Which real lots, session and client reports to use.
- The invented name pool beyond the table above.
- Exact camera rectangles and timings within the scene lengths.

## Where things go

- `docs/demo-film/`: the player page, the checked stills, the scene and caption
  file, and a short README on how to re-capture a scene.
- `scripts/demo-film/`: capture script, swap layer, leak scan.
- Not in git: the real-to-invented dictionary, raw captures before checking, the
  MP4 (it goes to `docs/demo-film/out/`, ignored).
- Nothing is committed or pushed until Daniel says so. The work is built on a
  branch from current `main`, in the worktree, so the stale checkout is untouched.

## Decisions from Daniel

Answered by Daniel on 2026-12-15 ("approved", with the three decisions as
proposed):

1. The method is accepted: local copy of the app, live database read-only,
   identities swapped, all writes and outside traffic blocked. Daniel copies
   `.env.local` into the worktree and signs in once.
2. Every QR code in the film opens `https://www.wolthers.com`.
3. The closing card shows `qualitycontrol@wolthers.com` under the lab cities.
   (Claude's reading of "as proposed": the mailbox was the option named; Daniel
   sees the card in the first cut and can swap it for a name and number.)
