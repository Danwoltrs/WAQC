// src/lib/ss-tracker/row-actions.ts
// What is changed by hand on one tracker row: the confirmed stuffing date, the next step (we collect /
// they send), close and reopen, and an unlinked SS sample matched to the row's PSS. A row change is one
// upsert of the row's state on its row key plus one ss_events row; a match is one write to samples plus
// one ss_events row. Written with the service role: the route checks the caller first.
// No read names samples.tracking_number.
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod/v4'
import type { SsRow } from './types'

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

/** 'YYYY-MM-DD' and a day on the calendar: 2026-02-30 is not one. */
function isCalendarDate(value: string): boolean {
  const m = DATE_ONLY.exec(value)
  if (!m) return false
  const [y, month, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(Date.UTC(y, month - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === month - 1 && t.getUTCDate() === d
}

/** Optional short text: trimmed, at most `max` characters, an empty one taken as none. */
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null)
const rowKey = z.string().min(1)

/** The PATCH body: one action on one row. Everything about the row itself is re-read on the server. */
export const rowActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('set_stuffing'),
    rowKey,
    date: z.string().refine(isCalendarDate, 'A date as YYYY-MM-DD'),
    time: optionalText(20),
    place: optionalText(200),
  }),
  z.object({ action: z.literal('set_next'), rowKey, next: z.enum(['collect', 'send']).nullable() }),
  // 'No SS needed', 'Shipped without SS', 'Contract cancelled' or typed.
  z.object({ action: z.literal('close'), rowKey, reason: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal('reopen'), rowKey }),
  z.object({ action: z.literal('match_ss'), rowKey, ssSampleId: z.guid() }),
])

export type RowAction = z.infer<typeof rowActionSchema>

export type RowActionRefusal = 'not_an_ss' | 'already_linked' | 'other_client'

/** A match the SS sample does not allow; the route answers 409 with the code. */
export class RowActionRefused extends Error {
  readonly code: RowActionRefusal
  constructor(code: RowActionRefusal) {
    super(`SS tracker: the SS sample cannot be matched (${code})`)
    this.name = 'RowActionRefused'
    this.code = code
  }
}

type EventKind = 'stuffing_set' | 'next_set' | 'closed' | 'reopened' | 'ss_matched'
type RowChange = Exclude<RowAction, { action: 'match_ss' }>
interface Change { columns: Record<string, string | null>; kind: EventKind; payload: Record<string, unknown> }

/** The state a row's first write under its own key takes over from the earlier key it was read from. */
const INHERITED_COLUMNS = [
  'stuffing_date', 'stuffing_time', 'stuffing_place', 'stuffing_source', 'confirmed_by', 'confirmed_at',
  'next_step', 'next_step_by', 'next_step_at', 'closed_reason', 'closed_by', 'closed_at', 'kept_open_at',
] as const
const SS_COLS = 'id, sample_type, deleted_at, linked_pss_sample_id, client_id'

// PostgREST builders, untyped: the generated types do not know the tracker tables.
type Query = any

function failed(what: string, error: any): Error {
  return new Error(`SS tracker: could not ${what}: ${error?.message ?? String(error)}`)
}

/** The state columns an action sets and the event it logs. */
function changeOf(action: RowChange, userId: string, now: string): Change {
  switch (action.action) {
    case 'set_stuffing': {
      const time = action.time ?? null
      const place = action.place ?? null
      return {
        columns: {
          stuffing_date: action.date, stuffing_time: time, stuffing_place: place, stuffing_source: 'typed',
          confirmed_by: userId, confirmed_at: now,
        },
        kind: 'stuffing_set',
        payload: { date: action.date, time, place },
      }
    }
    case 'set_next':
      return {
        columns: action.next
          ? { next_step: action.next, next_step_by: userId, next_step_at: now }
          : { next_step: null, next_step_by: null, next_step_at: null },
        kind: 'next_set',
        payload: { next: action.next },
      }
    case 'close':
      return {
        columns: { closed_reason: action.reason, closed_by: userId, closed_at: now },
        kind: 'closed',
        payload: { reason: action.reason },
      }
    case 'reopen':
      return {
        columns: { closed_reason: null, closed_by: null, closed_at: null, kept_open_at: now },
        kind: 'reopened',
        payload: {},
      }
  }
}

/**
 * The state a row read under an earlier key (no legs yet, or known by number only) holds there; null when
 * the row's state is its own, or there is none.
 */
async function inheritedState(q: Query, row: SsRow): Promise<Record<string, unknown> | null> {
  if (!row.stateKey || row.stateKey === row.rowKey) return null
  const { data, error } = await q.from('ss_tracker_rows')
    .select(INHERITED_COLUMNS.join(', '))
    .eq('row_key', row.stateKey)
    .maybeSingle()
  if (error) throw failed('read the earlier tracker row', error)
  if (!data) return null
  return Object.fromEntries(INHERITED_COLUMNS.map((c) => [c, data[c] ?? null]))
}

async function logEvent(q: Query, rowKey: string, kind: EventKind, payload: Record<string, unknown>, actor: string) {
  const { error } = await q.from('ss_events').insert({ row_key: rowKey, kind, payload, actor })
  if (error) throw failed('log the change', error)
}

/**
 * Links an SS sample to the row's PSS: samples.linked_pss_sample_id, a plain column as SS intake writes
 * it (POST /api/samples). No trigger mirrors it to sys and no sibling copies it. Only a live SS with no
 * link yet, of the row's client when both are known. The write only lands while the link is still
 * empty, so a link written by someone else in between is never overwritten.
 */
async function linkSs(q: Query, row: SsRow, ssSampleId: string): Promise<void> {
  const { data: ss, error } = await q.from('samples').select(SS_COLS).eq('id', ssSampleId).maybeSingle()
  if (error) throw failed('read the SS sample', error)
  if (!ss || ss.deleted_at != null || ss.sample_type !== 'ss') throw new RowActionRefused('not_an_ss')
  if (ss.linked_pss_sample_id != null) throw new RowActionRefused('already_linked')
  if (ss.client_id && row.clientId && ss.client_id !== row.clientId) throw new RowActionRefused('other_client')

  const { data: linked, error: linkError } = await q.from('samples')
    .update({ linked_pss_sample_id: row.pssSampleId })
    .eq('id', ssSampleId)
    .eq('sample_type', 'ss')
    .is('deleted_at', null)
    .is('linked_pss_sample_id', null)
    .select('id')
  if (linkError) throw failed('link the SS sample', linkError)
  if (!linked?.length) throw new RowActionRefused('already_linked')
}

/**
 * Applies one action to one row, as `userId`. The row is the one the loader derived for the caller.
 * Throws RowActionRefused when a match is not allowed, and an Error when the database refuses a read
 * or write (nothing after a failed step is written).
 */
export async function applyRowAction(db: SupabaseClient, row: SsRow, action: RowAction, userId: string): Promise<void> {
  const q = db as Query
  if (action.action === 'match_ss') {
    await linkSs(q, row, action.ssSampleId)
    await logEvent(q, row.rowKey, 'ss_matched', { ssSampleId: action.ssSampleId }, userId)
    return
  }

  const now = new Date().toISOString()
  const { columns, kind, payload } = changeOf(action, userId, now)
  const own = {
    row_key: row.rowKey,
    contract_key: row.contractKey,
    shipment_id: row.shipmentId,
    laboratory_id: row.laboratoryId,
    updated_at: now,
  }
  const inherited = await inheritedState(q, row)
  if (inherited) {
    // The first write under the row's own key carries the earlier state over, so the change does not drop
    // it. Only while the own key has no row (ON CONFLICT DO NOTHING): a change saved there since this row
    // was loaded is never overwritten with the older state.
    const { error } = await q.from('ss_tracker_rows')
      .upsert({ ...inherited, ...own }, { onConflict: 'row_key', ignoreDuplicates: true })
    if (error) throw failed('carry the earlier tracker row over', error)
  }
  // The action's own columns only: whatever else the row holds stays as it is.
  const { error } = await q.from('ss_tracker_rows').upsert({ ...columns, ...own }, { onConflict: 'row_key' })
  if (error) throw failed('save the tracker row', error)
  await logEvent(q, row.rowKey, kind, payload, userId)
}
