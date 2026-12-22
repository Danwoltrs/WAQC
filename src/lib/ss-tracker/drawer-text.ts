// src/lib/ss-tracker/drawer-text.ts
// The words of the row drawer: the ask buttons, the history lines (requests and changes), the row's
// facts, which menu actions a row offers, and what a refused change says. Pure.
import { formatDayMonth } from './dates'
import { ordinal } from './derive-status'
import type { EventLogItem, RequestLogItem, SsRow } from './types'

/** The reasons a row is closed with by hand; anything else is typed under "Other…". */
export const CLOSE_REASONS = ['No SS needed', 'Shipped without SS', 'Contract cancelled'] as const

const countSuffix = (nth: number): string => (nth >= 3 ? `${ordinal(nth)}, URGENT` : ordinal(nth))

/** 'Ask for stuffing date', then 'Ask again (2nd)', from the 3rd 'Ask again (3rd, URGENT)'. */
export function askStuffingLabel(nth: number): string {
  return nth <= 1 ? 'Ask for stuffing date' : `Ask again (${countSuffix(nth)})`
}

/** 'Ask to send the SS', then '(2nd)', from the 3rd '(3rd, URGENT)'. */
export function askSendLabel(nth: number): string {
  return nth <= 1 ? 'Ask to send the SS' : `Ask to send the SS (${countSuffix(nth)})`
}

/** '2nd stuffing request · 17/12 · Anderson · to a@x, b@y'; a credit for the PSS approval email says so. */
export function requestLine(item: RequestLogItem): string {
  const what = `${ordinal(item.nth)} ${item.kind === 'send_ss' ? 'send SS' : 'stuffing'} request`
  const day = formatDayMonth(item.sentAt)
  if (item.viaPssEmail) return [what, 'In the PSS approval email', day].filter(Boolean).join(' · ')
  return [what, day, item.sentByName, item.to.length ? `to ${item.to.join(', ')}` : null].filter(Boolean).join(' · ')
}

/** What a change made by hand says, then the day and who: 'Closed: No SS needed · 19/12 · Anderson'. */
export function eventLine(item: EventLogItem): string {
  const what = (() => {
    switch (item.kind) {
      case 'stuffing_set': {
        const when = [formatDayMonth(item.date), item.time].filter(Boolean).join(' ')
        return [`Stuffing date set to ${when}`, item.place].filter(Boolean).join(' · ')
      }
      case 'next_set':
        return item.next === 'collect' ? 'Next step: We collect' : item.next === 'send' ? 'Next step: They send' : 'Next step cleared'
      case 'closed': return item.reason ? `Closed: ${item.reason}` : 'Closed'
      case 'reopened': return 'Reopened'
      case 'ss_matched': return 'SS matched'
    }
  })()
  return [what, formatDayMonth(item.at), item.byName].filter(Boolean).join(' · ')
}

export interface HistoryLine { at: string; text: string; dot: 'urgent' | 'confirmed' | 'plain' }

/** The drawer's history: the row's requests and its changes together, newest first. */
export function historyOf(row: Pick<SsRow, 'requests' | 'events'>): HistoryLine[] {
  const lines: HistoryLine[] = [
    ...row.requests.map((r): HistoryLine => ({ at: r.sentAt, text: requestLine(r), dot: r.nth >= 3 ? 'urgent' : 'plain' })),
    ...row.events.map((e): HistoryLine => ({ at: e.at, text: eventLine(e), dot: e.kind === 'stuffing_set' ? 'confirmed' : 'plain' })),
  ]
  return lines.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0))
}

/** Why a row left the open tabs; `alarm` when the SS was missed. Null while the row is open. */
export function finishedText(row: Pick<SsRow, 'finished' | 'closedReason'>): { text: string; alarm: boolean } | null {
  switch (row.finished) {
    case null: return null
    case 'received': return { text: 'SS received', alarm: false }
    case 'closed': return { text: row.closedReason ? `Closed · ${row.closedReason}` : 'Closed', alarm: false }
    case 'contract_cancelled': return { text: 'Contract cancelled', alarm: false }
    case 'leg_cancelled': return { text: 'Leg cancelled on sys', alarm: false }
    case 'sailed_without_ss': return { text: 'Sailed without SS', alarm: true }
    case 'no_ss_received': return { text: 'No SS received', alarm: true }
  }
}

export function etdText(row: Pick<SsRow, 'etd' | 'etdActual'>): string {
  if (!row.etd) return '—'
  return `${formatDayMonth(row.etd)}${row.etdActual ? ' actual' : ''}`
}

/** 'Empty container at shipper since 20/12', '—' when sys has no step for the leg. */
export function containerStepText(row: Pick<SsRow, 'milestone' | 'milestoneAt'>): string {
  if (!row.milestone) return '—'
  const since = formatDayMonth(row.milestoneAt)
  return since ? `${row.milestone} since ${since}` : row.milestone
}

/** Another leg of the contract: 'Leg 2/3 · MSC Ines · ETD 20/01'. */
export function legLine(leg: SsRow['otherLegs'][number], legCount: number | null): string {
  const etd = formatDayMonth(leg.etd)
  return [
    legCount != null ? `Leg ${leg.legIndex}/${legCount}` : `Leg ${leg.legIndex}`,
    leg.vessel?.trim() || 'vessel not set',
    etd ? `ETD ${etd}` : null,
  ].filter(Boolean).join(' · ')
}

/**
 * The drawer's menu: Close an open row; Reopen a row closed by hand or finished for a missed SS (a received
 * SS, a cancelled contract or a leg cancelled on sys stays finished); Match an SS while the row still misses one.
 */
export function menuActionsOf(row: Pick<SsRow, 'finished' | 'ssReceived' | 'containersExpected'>) {
  const open = row.finished === null
  return {
    close: open,
    reopen: row.finished === 'closed' || row.finished === 'sailed_without_ss' || row.finished === 'no_ss_received',
    match: open && row.ssReceived < row.containersExpected,
  }
}

const REFUSALS: Record<string, string> = {
  already_linked: 'Already linked',
  not_an_ss: 'That sample is not a live SS.',
  other_client: 'That SS is of another client.',
}

/** What the drawer shows when PATCH /api/ss-tracker/row does not answer 200. */
export function rowChangeError(status: number, body: unknown): string {
  const code = typeof (body as { error?: unknown } | null)?.error === 'string' ? (body as { error: string }).error : null
  if (status === 409 && code && REFUSALS[code]) return REFUSALS[code]
  if (status === 404) return 'This row is no longer on the list.'
  if (status === 400) return 'Could not save: check the fields.'
  if (status === 401) return 'Your session has ended. Sign in again.'
  if (status === 403) return code || 'You cannot change this row.'
  return 'Could not save the change'
}
