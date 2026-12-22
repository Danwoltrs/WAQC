import { escapeHtml } from '@/lib/html'
import { daysBetween, formatDayMonth, toBrazilDate } from './dates'
import { ordinal } from './derive-status'
import { PT_ORDINAL, REQUEST_COPY } from './email-copy'
import { SHIPS_SOON_DAYS, type RequestKind } from './types'

export interface EmailContractLine {
  contract: string; sellerRef: string | null; buyerRef: string | null; quality: string | null
  bags: number | null; vessel: string | null; etd: string | null
}
export interface RequestEmailInput {
  kind: RequestKind; nth: number; lang: 'en' | 'pt'
  shipperName: string; clientName: string; greeting: string
  lines: EmailContractLine[]; today: string
  lab: { name: string; addressLines: string[] } | null
  signatureHtml: string | null
}

const URGENT_FROM = 3

function distinctContracts(lines: EmailContractLine[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const l of lines) {
    const c = l.contract.trim()
    if (c && !seen.has(c)) { seen.add(c); out.push(c) }
  }
  return out
}

/** Always English, in the batch-subject format of the QC emails. */
export function buildRequestSubject(i: Pick<RequestEmailInput, 'kind' | 'nth' | 'shipperName' | 'clientName' | 'lines'>): string {
  const nrs = distinctContracts(i.lines)
  const what = i.kind === 'stuffing' ? 'Stuffing date' : 'Shipment sample'
  const parts = [`${what} / ${i.shipperName} for ${i.clientName}`]
  if (nrs.length) parts.push(`Contract no${nrs.length > 1 ? 's' : ''}. ${nrs.join(', ')}`)
  const subject = parts.join(' / ')
  return i.nth >= URGENT_FROM ? `URGENT – ${ordinal(i.nth)} request – ${subject}` : subject
}

/** The earliest ETD that is today or later and within the ships-soon window. */
function firstVesselDate(lines: EmailContractLine[], today: string): string | null {
  let best: string | null = null
  for (const l of lines) {
    const d = l.etd ? toBrazilDate(l.etd) : null
    if (!d) continue
    const away = daysBetween(today, d)
    if (away < 0 || away > SHIPS_SOON_DAYS) continue
    if (!best || d < best) best = d
  }
  return best
}

interface Column { heading: string; cell: (l: EmailContractLine) => string }

function columnsOf(i: RequestEmailInput): Column[] {
  const h = REQUEST_COPY[i.lang].headings
  const cols: Column[] = [
    { heading: h.contract, cell: (l) => l.contract },
    { heading: h.sellerRef, cell: (l) => l.sellerRef ?? '' },
    { heading: h.buyerRef, cell: (l) => l.buyerRef ?? '' },
    { heading: h.quality, cell: (l) => l.quality ?? '' },
    { heading: h.bags, cell: (l) => (l.bags == null ? '' : String(Math.round(l.bags))) },
  ]
  if (i.lines.some((l) => l.vessel)) cols.push({ heading: h.vessel, cell: (l) => l.vessel ?? '' })
  if (i.lines.some((l) => l.etd)) cols.push({ heading: h.etd, cell: (l) => formatDayMonth(l.etd) })
  return cols
}

const TABLE_STYLE =
  'width:100%;border-collapse:collapse;font-family:Helvetica,Arial,sans-serif;font-size:10pt;color:#1a1a1a;margin:4px 0 18px;'
const TH_STYLE = 'text-align:left;padding:6px 8px;background:#556b2f;color:#ffffff;font-weight:600;font-size:9pt;'
const TD_STYLE = 'text-align:left;padding:6px 8px;border-bottom:1px solid rgba(0,0,0,0.08);vertical-align:top;'
const P_STYLE = 'margin:0 0 12px;font-family:Helvetica,Arial,sans-serif;font-size:10pt;color:#1a1a1a;'

function tableText(cols: Column[], lines: EmailContractLine[]): string {
  const rows = lines.map((l) => cols.map((c) => c.cell(l)).join(' | '))
  return [cols.map((c) => c.heading).join(' | '), ...rows].join('\n')
}

function tableHtml(cols: Column[], lines: EmailContractLine[]): string {
  const head = cols.map((c) => `<th style="${TH_STYLE}">${escapeHtml(c.heading)}</th>`).join('')
  const body = lines
    .map((l) => `<tr>${cols.map((c) => `<td style="${TD_STYLE}">${escapeHtml(c.cell(l))}</td>`).join('')}</tr>`)
    .join('')
  return `<table style="${TABLE_STYLE}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

export function buildRequestEmail(i: RequestEmailInput): { subject: string; text: string; html: string } {
  const copy = REQUEST_COPY[i.lang]
  const plural = distinctContracts(i.lines).length > 1
  const cols = columnsOf(i)

  // Paragraphs before the table, then paragraphs after it; each is plain text.
  const before: string[] = []
  if (i.nth >= URGENT_FROM) before.push(copy.urgent(i.lang === 'pt' ? PT_ORDINAL(i.nth) : ordinal(i.nth)))
  before.push(copy.greeting(i.greeting))
  before.push(i.kind === 'stuffing' ? copy.intro.stuffing(plural) : copy.sendToLab(plural))

  const labLines = i.kind === 'send_ss' && i.lab ? [i.lab.name, ...i.lab.addressLines].filter((s) => s.trim()) : []

  const after: string[] = []
  const vessel = i.kind === 'stuffing' ? firstVesselDate(i.lines, i.today) : null
  if (vessel) after.push(copy.firstVessel(formatDayMonth(vessel)))
  after.push(copy.closing[i.kind])

  const sig = i.signatureHtml
  const subject = buildRequestSubject(i)

  const text = [
    ...before,
    ...(labLines.length ? [labLines.join('\n')] : []),
    tableText(cols, i.lines),
    ...after,
    ...(sig ? [] : [copy.signOff]),
  ].join('\n\n')

  const p = (s: string, extra = ''): string => `<p style="${P_STYLE}${extra}">${escapeHtml(s)}</p>`
  const htmlBefore = before.map((s, idx) => (idx === 0 && i.nth >= URGENT_FROM ? p(s, 'font-weight:600;color:#a51d12;') : p(s)))
  const htmlLab = labLines.length
    ? `<p style="${P_STYLE}">${labLines.map((s) => escapeHtml(s)).join('<br/>')}</p>`
    : ''
  const htmlSign = sig ?? `<p style="${P_STYLE}">${escapeHtml(copy.signOff).replace(/\n/g, '<br/>')}</p>`
  const html = [...htmlBefore, htmlLab, tableHtml(cols, i.lines), ...after.map((s) => p(s)), htmlSign].join('')

  return { subject, text, html }
}
