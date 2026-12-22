// src/lib/ss-tracker/derive-status.ts
// The status layer on a base row: the request log and counting, the tab, and the two table cells
// that read from them. Pure.
import { MILESTONE_LABEL } from '@/lib/portal/portal-containers'
import { daysBetween, formatDayMonth, toBrazilDate } from './dates'
import type { BaseRow } from './derive-rows'
import type { EventIn, PriorSellerEmailIn, PssIn, RequestIn, StateIn } from './input'
import type { EventLogItem, NextStep, RequestKind, RequestLogItem, SsRow, SsTab, StuffingFact } from './types'

export function ordinal(n: number): string {
  const lastTwo = n % 100
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'
  return `${n}${suffix}`
}

const sentTime = (r: RequestLogItem): number => Date.parse(r.sentAt) || 0

/** What the row's state says about the stuffing date: only a confirmed date counts. */
export function stuffingFactOf(state: StateIn | undefined): StuffingFact | null {
  if (!state?.stuffing_date || !state.confirmed_at) return null
  return {
    date: state.stuffing_date,
    time: state.stuffing_time,
    place: state.stuffing_place,
    source: state.stuffing_source ?? 'typed',
    confirmedByName: state.confirmed_by_name,
    confirmedAt: state.confirmed_at,
  }
}

/** The state of a row: under its own key, else under the first earlier key that has one. */
export function stateOfRow(row: BaseRow, state: Map<string, StateIn>): StateIn | undefined {
  return state.get(row.rowKey) ?? row.legacyRowKeys.map(k => state.get(k)).find(st => st != null)
}

/**
 * The row's requests, newest first: its real (non-sandbox) sends, plus on the first-leg row the
 * credit for the PSS approval email when the approved PSS asked the seller for it.
 */
export function requestLogOf(
  row: BaseRow, requests: RequestIn[], priorEmails: PriorSellerEmailIn[], approvedPss: PssIn | undefined,
): RequestLogItem[] {
  const keys = new Set([row.rowKey, ...row.legacyRowKeys])
  const items: RequestLogItem[] = requests
    .filter(r => !r.sandbox && keys.has(r.row_key))
    .map(r => ({ kind: r.kind, nth: r.nth, sentAt: r.sent_at, sentByName: r.sent_by_name, to: r.to_recipients, viaPssEmail: false }))
  if (row.firstLeg && approvedPss) items.push(...pssEmailCredits(approvedPss, priorEmails))
  return items.sort((a, b) => sentTime(b) - sentTime(a))
}

function pssEmailCredits(pss: PssIn, priorEmails: PriorSellerEmailIn[]): RequestLogItem[] {
  const email = priorEmails
    .filter(e => e.sample_id === pss.id)
    .sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at))[0]
  if (!email) return []
  const asked: [RequestKind, boolean | undefined][] = [
    ['stuffing', pss.seller_requests?.stuffing],
    ['send_ss', pss.seller_requests?.ssPerContainer],
  ]
  return asked
    .filter(([, on]) => on)
    .map(([kind]) => ({ kind, nth: 1, sentAt: email.sent_at, sentByName: null, to: email.to, viaPssEmail: true }))
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** One stored change as the drawer lists it; null when its payload cannot be read. A match keeps no SS id. */
function eventItemOf(e: EventIn): EventLogItem | null {
  const p = (e.payload && typeof e.payload === 'object' ? e.payload : {}) as Record<string, unknown>
  const by = { at: e.at, byName: e.actor_name }
  switch (e.kind) {
    case 'stuffing_set': {
      const date = text(p.date)
      return date ? { ...by, kind: 'stuffing_set', date, time: text(p.time), place: text(p.place) } : null
    }
    case 'next_set':
      return p.next === 'collect' || p.next === 'send' || p.next === null ? { ...by, kind: 'next_set', next: p.next } : null
    case 'closed': return { ...by, kind: 'closed', reason: text(p.reason) }
    case 'reopened': return { ...by, kind: 'reopened' }
    case 'ss_matched': return { ...by, kind: 'ss_matched' }
    default: return null
  }
}

/** The changes made by hand on the row, under its own key or an earlier one, newest first. */
export function eventLogOf(row: BaseRow, events: EventIn[]): EventLogItem[] {
  const keys = new Set([row.rowKey, ...row.legacyRowKeys])
  return events
    .filter(e => keys.has(e.row_key))
    .map(eventItemOf)
    .filter((item): item is EventLogItem => item != null)
    .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0))
}

export function nextNthOf(requests: RequestLogItem[]): Record<RequestKind, number> {
  const count = (kind: RequestKind) => requests.filter(r => r.kind === kind).length + 1
  return { stuffing: count('stuffing'), send_ss: count('send_ss') }
}

export function tabOf(
  row: Pick<BaseRow, 'finished'>, stuffing: StuffingFact | null, nextStep: NextStep | null, requests: RequestLogItem[],
): SsTab {
  if (row.finished) return 'done'
  if (stuffing && !nextStep) return 'check'
  if (nextStep === 'collect') return 'pickups'
  if (nextStep === 'send') return 'send'
  if (requests.some(r => r.kind === 'stuffing')) return 'waiting'
  return 'ask'
}

export type CellTone = 'default' | 'check' | 'muted'

export function stuffingCellText(row: SsRow): { text: string; tone: CellTone } {
  if (row.stuffing) {
    const date = formatDayMonth(row.stuffing.date)
    if (row.nextStep === 'collect') return { text: `${date} · collect`, tone: 'default' }
    if (row.nextStep === 'send') return { text: `${date} · send`, tone: 'default' }
    return { text: `${date} · collect or send?`, tone: 'check' }
  }
  if (row.milestone === MILESTONE_LABEL.empty_to_shipper) {
    const at = formatDayMonth(row.milestoneAt)
    return { text: at ? `At shipper ${at}` : 'At shipper', tone: 'muted' }
  }
  return { text: '—', tone: 'muted' }
}

export function askedCellText(row: SsRow, today: string): { text: string; urgent: boolean } {
  const last = row.requests.filter(r => r.kind === 'stuffing').sort((a, b) => sentTime(b) - sentTime(a))[0]
  if (!last) return { text: 'Not asked', urgent: false }
  const date = formatDayMonth(last.sentAt)
  if (last.nth >= 3) return { text: `${ordinal(last.nth)} URGENT · ${date}`, urgent: true }
  const sentOn = toBrazilDate(last.sentAt)
  const age = sentOn ? ` (${daysBetween(sentOn, today)} d)` : ''
  return { text: `${ordinal(last.nth)} · ${date}${age}`, urgent: false }
}
