# Reports for roasters and importers — design

Date: 2026-12-13 · Status: draft for Daniel's approval · Approach A (widen the existing reports)

## Why

The Reports page (`/dashboard/reports`) prints SS, PSS, SS+PSS and Annual reports for one **QC client** at a time. Many of the companies that buy the coffee we certify are not QC clients: importers such as OFI, Coffee America and Hamburg Coffee, and roasters such as Mother Parkers, Qusac and Reily Foods. Their coffee reaches us through several QC clients (Dunkin', Blaser, Ahold…), so today nobody can hand them one report of everything we certified for them.

Daniel wants to print and send a report to **the people working at a roaster or importer we pick**, carrying all their certificates across every QC client they buy through, in the same layout the QC clients already receive.

## Goals

- One search on the Reports page that finds any company that is the QC client, the importer or the roaster on at least one certificate.
- Each search result shows the company's role(s) and how many certificates it has in the last 3, 6 and 12 months.
- SS, PSS, SS+PSS and Annual reports for that company, with every certificate where it is the client, the importer or the roaster on the contract, counted once.
- Rejected certificates and their reasons stay on the report, exactly as on the client reports.
- Roasters only see certificates from QC clients that share with all parties; importers see everything (they pay for the certificate in the end).
- Roaster and importer reports never reveal a shipper the subject did not buy from: the seller is shown, the shipper only when it is the seller.
- Supply-chain flow (Sankey) when the company's chain has more than one company in a step; otherwise the normal bar-chart layout.
- The existing Send dialog and per-company saved recipients work for these companies unchanged.

## Non-goals

- No new report layout, card or PDF. Approach B (a separate "Buyer report") was rejected: it would duplicate the engine, which already happened once with the weekly/bi-weekly modules and was deleted for that reason.
- No merging of duplicate companies here. Coffein (two records) and Sucafina / SUCAFINA (two records) are merged on sys, which propagates to QC ([[company-merge-propagates-from-sys]]). Until then each record gets its own report.
- No fix for the open report-route security findings (IDOR / mail relay / SSRF). This work must not make them worse (see Constraints).
- No change to which certificates a pure QC-client report contains beyond the role rule below.

## Anti-goals

- **Never print the internal sample number** (`samples.tracking_number`, SAN-…). Certificate numbers and contract refs only (CLAUDE.md rule).
- **Never name the subject as a party it was not.** On a roaster's report, a contract whose importer is the QC client must show that QC client as importer, never the roaster (see "Importer name" below).
- Existing QC-client reports must not change, except where the role rule genuinely adds certificates (Pazar +4 as importer, Coffein +8 as roaster on the 12-month data below).

## Real data (Daniel ran the preview query, 2026-12-13, last 12 months)

| Company | QC client | As client | As importer | As roaster |
|---|---|---|---|---|
| Dunkin' | yes | 771 | 0 | 0 |
| Blaser | yes | 374 | 374 | 0 |
| Ahold | yes (tag roaster) | 372 | 372 | 0 |
| OFI | no (tag exporter) | 0 | 277 | 0 |
| Coffee America | no | 0 | 266 | 0 |
| Hamburg Coffee | no | 0 | 120 | 0 |
| Mother Parkers | no (roaster) | 0 | 0 | 110 |
| Qusac | no (roaster) | 0 | 0 | 67 |
| Reily Foods | no (roaster) | 0 | 0 | 55 |
| Pazar | yes | 26 | 30 | 0 |
| Coffein (QC client record) | yes (roaster) | 23 | 6 | 8 |
| W&A QC | yes | 17 | 0 | 0 |

For every QC client except Pazar and Coffein, the importer certificates are a subset of the client certificates. `company_types` tags are empty for many companies (Dunkin', Blaser, Floriana, Pazar), and OFI is tagged exporter while appearing only as importer, so **tags are not a usable role signal**.

## Decisions

### 1. The subject of a report is a company, matched by role

A certificate belongs to company X's report when its own sample row (not the lab unit) has:

- `client_id = X`, or
- `importer_id = X`, or
- `roaster_id = X`.

Each certificate counts once even when X fills two roles. Blank importer with `importer_is_qc_client = true` is covered by the `client_id` branch. Soft-deleted samples stay excluded, as today. Lab and origin are not filtered (cross-lab, as now).

**Sharing rule (Daniel, 2026-12-13).** Who may see a certificate depends on the role that brings it into the report:

| X is, on this certificate | Included |
|---|---|
| the QC client | always |
| the importer | always: the importer pays for the certificate in the end |
| only the roaster | only when the certificate's QC client has `qc_client_settings.certificates_to_all_parties = true` for the certificate's lab |

No start date applies: the 2026-11-10 party-send go-live (`PARTY_SEND_GO_LIVE`) does not limit reports, so the past year counts. The lookup reuses `fetchShareWithAllClients` / `shareKey(client_id, laboratory_id)` from `src/lib/approval-notification/send-queue.ts`; the performance fetch must add `laboratory_id` to its sample select. The picker counts (decision 5) apply the same rule, so a roaster's counts match its report; Mother Parkers' 110 in the table above will drop if Dunkin' has sharing off.

This replaces `reportRowClientId(c) === clientId` in `getPerformanceReportData` (`src/lib/reports/performance-data.ts`) and `getAnnualPerformanceReportData` (`src/lib/reports/annual-data.ts`). The certificate select must add `importer_id, roaster_id` and the QC client's name (`client:companies!samples_client_id_fkey(name,fantasy_name)`) on the sample.

Request parameters keep the name `client_id` in routes, recipients and the Send dialog (it is already a `companies.id`). Renaming them is out of scope.

### 2. The subject's role decides the chart chain

Compute the subject's **role** for the report:

- If the company is a QC client (`is_qc_client = true`), keep today's behaviour exactly: `resolveClientSankeyType(company_types, trading_roles)`. This keeps Dunkin', Blaser, Ahold and the rest identical.
- Otherwise, use its role on the certificates in the report window: **roaster** if it is the roaster on most of them, else **importer**.

Chains (columns of the Sankey):

| Role | Columns | Page A bar charts |
|---|---|---|
| QC client (today) | unchanged | unchanged (Seller, Importer) |
| Roaster (non-client) | Seller → Importer | Seller, Importer |
| Importer (non-client) | Seller → Roaster | Seller, Roaster |

Non-client chains start at the Seller: the shipper is hidden on these reports (decision 6).

Rule: **the subject is never charted against itself.** An importer report does not show an Importer bar chart (it would be one bar: itself); it shows its roaster customers instead. A new `ClientSankeyType` value is needed for the importer chain (e.g. `'importer_to_roaster'`); the existing `'importer'` value (2 columns, no flow) stays for QC clients typed buyer.

Appendix: hide the column naming the subject's own role (Importer column on an importer report, Roaster column on a roaster report), using the role, not `is_roaster` from tags.

### 3. When the Sankey is drawn

Today: drawn when the chain has more than two columns and at least one link. New rule, applied to every report: drawn only when **some column other than the subject has two or more companies** (the chain branches somewhere). A single straight line (one shipper → one seller → one importer) adds nothing and falls back to the bar-chart layout. Page placement (Page A when the bucket has no rejections, Page B otherwise, `sankeyOnChartsPage`) is unchanged.

This rule can remove a flow from an existing client report only when that flow was a single straight line.

### 4. Importer name on rows

`mapCertRowToReportRow` (`src/lib/report-data.ts`) falls back to `ctx.clientDisplay` (the report subject) when the importer is blank and `importer_is_qc_client` is set, or when the subject is a roaster-type client. With subjects that are not the QC client this is wrong. Both fallbacks move from the subject to the **certificate's own QC client** (new embed `client:companies!samples_client_id_fkey(name,fantasy_name,company_types)`):

- `importer_is_qc_client` set → importer = the certificate's QC client.
- Otherwise, the certificate's QC client is tagged roaster (the Ahold case: a roaster client is its own importer) → importer = that QC client.
- Otherwise blank stays blank ("Unknown importer" in the flow). A Dunkin' certificate with no importer is never shown with Dunkin' as importer on Mother Parkers' report. *(Builder's call, made by Claude: it keeps a roaster's report and the client's report agreeing about the same certificate.)*

The same rule replaces the `type === 'roaster' ? clientName` fallback inside `buildSankey`, so the flow never names the subject as its own importer. For QC-client reports the certificate's client and the subject are the same company, so their output does not change.

### 5. The picker

The QC-client dropdown (`/api/clients?is_qc_client=true`) is replaced by one searchable company picker:

```
[ Search companies…                                                 ]
  Dunkin'           QC client               440 · 3 mo  733 · 6 mo  771 · 12 mo
  Blaser            QC client · Importer    148 · 3 mo  367 · 6 mo  374 · 12 mo
  OFI               Importer                110 · 3 mo  253 · 6 mo  277 · 12 mo
  Mother Parkers    Roaster                  50 · 3 mo  108 · 6 mo  110 · 12 mo
```

- Chips show the roles the company actually has on certificates (QC client / Importer / Roaster), not `company_types`.
- Every company with at least one certificate in any role, ever, is listed; sorted by the 12-month count, busiest first. Names with no recent certificates sink to the bottom but stay findable by search.
- Windows: the last 3, 6 and 12 calendar months back from now.
- W&A QC (our own record) is excluded.
- Display name via `companyDisplayName()` (fantasy name first) ([[always-fantasy-names]]).

Data comes from one database function, e.g. `report_company_options()`, returning `company_id, display_name, is_qc_client, has_client_role, has_importer_role, has_roaster_role, certs_3m, certs_6m, certs_12m`. Daniel pastes and applies the SQL himself; the SQL goes in `database/migrations/` and is given to him in full.

The function is **SECURITY INVOKER**: it aggregates through the caller's row-level security, so the counts a user sees always match the reports that user can print. Lab-confined staff (`20261119000002_lab_scope.sql`) see only their lab's companies and counts. Staff-only access comes from the existing RLS on `samples`/`certificates`, not a helper function (`is_waqc_staff` may be missing on the live database). *(Builder's call, made by Claude.)*

### 6. Which parties a roaster or importer report names (Daniel, 2026-12-13)

Applies to reports whose subject is not a QC client (role roaster or importer). QC-client reports are unchanged.

- **Shipper hidden.** The subject sees who it bought from (the seller), never the seller's own source. When Volcafe bought from Veloso, the report shows Volcafe and never Veloso. When OFI sold OFI's own coffee, the seller is OFI anyway. In practice: every place that names the shipper shows the seller instead (seller falls back to the shipper only when no seller is recorded, which means they are the same company). This covers the Sankey (no Shipper column), the year-to-date ratings (seller table only, no shipper table), the appendix (no Shipper column), and on the Annual report the by-exporter pages (by seller instead).
- **Client shown.** Each certificate names the QC client it came through ("via Dunkin'"): a Client column in the appendix, taking the width the Shipper column gave up. A one-client report hides the column, the same way the Importer column hides itself today.
- **Roaster shown on importer reports.** Roaster bar chart on Page A, Roaster column in the appendix, Roaster column in the flow (decision 2).

### 7. Sending

Saved recipients live in `report_recipients (client_id, report_type)`. Its original foreign key to `clients(id)` went away with `DROP TABLE clients CASCADE` (migration `20260528000009`), so any company id stores fine. The builder confirms this on the live database with a query Daniel runs before relying on it. The Send dialog, house CC rules and email subject are unchanged.

## Constraints

- Next.js 14 + Supabase, `@react-pdf` PDFs, Inter fonts. Reuse `performance-data.ts`, `annual-data.ts`, `report-data.ts`, `performance-report.tsx`, the annual components and `report-routes.ts`; no parallel engine.
- **Page A fit is the binding layout constraint** (~536pt used of 539pt). Swapping the Importer chart for a Roaster chart must not add height. Check with real Inter, not the vitest Noto shim ([[pdf-page-fit-checking]]).
- `endDate` is exclusive; the YTD widening and the `forClientPeriod` / `inPeriod` re-filters must keep working with the new match rule.
- Certificate fetches are paged (`selectAllPages`) in the period report; the annual fetch is not. A roaster's subject filter runs in JS after the window fetch, as today, so query cost does not change.
- Supabase `.in()` filters over ~24KB must be chunked.
- The report routes only check that a user is signed in. The new picker and the role rule must not open them to non-staff users any further; the RPC is callable by staff only.
- Files stay under ~2000 lines.

## Approaches considered

- **A. Widen the existing reports (chosen).** The subject becomes a company matched as client, importer or roaster; all four reports, the Send dialog and recipients keep working. Cost: the data functions under every report change, so today's client reports are pinned by tests.
- **B. Separate "Buyer report".** Its own card, route and data function; client reports untouched. Rejected: two copies of the same logic that drift (the weekly/bi-weekly modules were deleted for exactly that).

## Tests the builder must add

- Pin today's client reports: fixtures for a Dunkin'-like final buyer, a Blaser-like importer client and an Ahold-like roaster client produce the same rows, buckets, Sankey columns and Sankey on/off as before (except the straight-line rule).
- Role match: a certificate where X is the roaster but not the client lands in X's report; one where X is client and importer counts once.
- Importer name: on a roaster report, a row with blank importer and `importer_is_qc_client` shows the certificate's QC client, not the roaster.
- Importer subject: Page A shows Seller + Roaster charts; appendix hides the Importer column.
- Sankey branch rule: straight line → no flow; one branching column → flow.
- Sharing: a roaster-only certificate from a client with sharing off for that lab is excluded; the same certificate is included on the importer's report; picker counts agree with the report.
- Shipper hidden: a roaster or importer report whose rows have seller Volcafe and shipper Veloso contains the text "Volcafe" and never "Veloso" anywhere in the PDF (render and search the text layer).

## Left to the builder

- Exact name of the new Sankey type and of the RPC, and the role threshold ("most of them") when a non-client is both importer and roaster.
- How W&A QC is identified for exclusion: an existing marker if one exists, otherwise its company id as a named constant.
- Whether the picker is built on the existing `SearchableSelect` or a small custom list; it must show chips and three counts per row.
- Annual report: apply the same chain and "never chart the subject against itself" rules to its seller/importer/roaster pages and its year Sankey.
