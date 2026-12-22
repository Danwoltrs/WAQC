// src/lib/ss-tracker/derive.ts
// The tracker rows the page shows: base rows (derive-rows.ts) with requests, tab and stuffing added,
// the Done window applied and the sort. Pure.
import { daysBetween } from './dates'
import { buildBaseRows } from './derive-rows'
import { eventLogOf, nextNthOf, requestLogOf, stateOfRow, stuffingFactOf, tabOf } from './derive-status'
import type { TrackerInput } from './input'
import { DONE_DAYS, type SsRow } from './types'

/** Nulls last, then ascending. */
function compareNullsLast(a: string | null, b: string | null): number {
  if (a === b) return 0
  if (a == null) return 1
  if (b == null) return -1
  return a < b ? -1 : 1
}

export function buildTrackerRows(input: TrackerInput): SsRow[] {
  const pssById = new Map(input.pss.map(p => [p.id, p]))
  const rows = buildBaseRows(input).map((base): SsRow => {
    const { firstLeg: _firstLeg, legacyRowKeys: _legacy, ...shared } = base
    const state = stateOfRow(base, input.state)
    const stuffing = stuffingFactOf(state)
    const nextStep = state?.next_step ?? null
    const requests = requestLogOf(base, input.requests, input.priorSellerEmails, pssById.get(base.pssSampleId))
    return {
      ...shared,
      stuffing,
      nextStep,
      closedReason: state?.closed_reason ?? null,
      stateKey: state?.row_key ?? null,
      requests,
      nextNth: nextNthOf(requests),
      events: eventLogOf(base, input.events),
      tab: tabOf(base, stuffing, nextStep, requests),
    }
  })
  return rows
    .filter(r => !r.finishedOn || daysBetween(r.finishedOn, input.today) <= DONE_DAYS)
    .sort((a, b) =>
      compareNullsLast(a.shipMonth, b.shipMonth)
      || compareNullsLast(a.etd, b.etd)
      || a.contractLabel.localeCompare(b.contractLabel, undefined, { numeric: true }))
}
