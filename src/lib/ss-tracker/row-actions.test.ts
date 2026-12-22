import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Row actions: what each one writes to ss_tracker_rows (one upsert on the row key, with the row's own
 * contract, leg and lab), the one ss_events row it logs, and the SS match on samples. The database is
 * the in-memory stand-in, which records every write and refuses a read of the internal sample number.
 */

import { fakeDb, type Row } from './__fixtures__/fake-db'
import { applyRowAction, RowActionRefused, rowActionSchema } from './row-actions'
import type { SsRow } from './types'

const NOW = '2026-12-21T13:00:00.000Z'
const KEY = 'c:k1|l1'
const SS1 = '0f3c6a52-9a43-4c1e-8d0b-6a1e2f3b4c51'
const SS2 = '7d2e1b40-3c5a-4f6e-9a8b-1c2d3e4f5a62'

const ssRow = (over: Partial<SsRow> = {}): SsRow => ({
  rowKey: KEY, contractKey: 'c:k1', shipmentId: 'l1', pssSampleId: 'p1', laboratoryId: 'lab-santos',
  legIndex: 1, legCount: 1, linkedToSys: true, shipMonth: '2026-12', contractLabel: '43163/26',
  clientId: 'cl1', clientName: 'Ahold', clientRef: '4500012345', sellerRef: 'S-77', quality: 'Brazil NY 2/3 17/18 fine cup',
  shipperId: 'sh1', shipperName: 'Cooxupe', bags: 320, containersExpected: 1, ssReceived: 0, ssRejected: 0,
  containerNumbers: [], vessel: 'MSC Anna', etd: '2026-12-28', etdActual: false, booking: 'BK1',
  milestone: null, milestoneAt: null, logisticsAskedOn: null, otherLegs: [],
  pss: [{ certificateNumber: 'SAG-011995/26', rejected: false, cuppedOn: null, decidedOn: null, reason: null }],
  approvedOnNth: 1, stuffing: null, nextStep: null, requests: [], nextNth: { stuffing: 1, send_ss: 1 }, events: [],
  tab: 'ask', finished: null, finishedOn: null, closedReason: null, stateKey: null,
  ...over,
})

/** A stored tracker row, every state column empty unless given. */
const stored = (row_key: string, over: Row = {}): Row => ({
  row_key, contract_key: 'c:k1', shipment_id: null, laboratory_id: 'lab-santos',
  stuffing_date: null, stuffing_time: null, stuffing_place: null, stuffing_source: null, confirmed_by: null, confirmed_at: null,
  next_step: null, next_step_by: null, next_step_at: null, closed_reason: null, closed_by: null, closed_at: null,
  kept_open_at: null, updated_at: '2026-12-18T12:00:00.000Z', ...over,
})

const ss = (id: string, over: Row = {}): Row => ({
  id, sample_type: 'ss', deleted_at: null, linked_pss_sample_id: null, client_id: 'cl1', laboratory_id: 'lab-santos', ...over,
})

const ROW_COLUMNS = { row_key: KEY, contract_key: 'c:k1', shipment_id: 'l1', laboratory_id: 'lab-santos', updated_at: NOW }

const act = (db: ReturnType<typeof fakeDb>, body: unknown, row: SsRow = ssRow()) =>
  applyRowAction(db as any, row, rowActionSchema.parse(body), 'user-1')

const event = (kind: string, payload: Row) =>
  ({ table: 'ss_events', rows: [expect.objectContaining({ row_key: KEY, kind, payload, actor: 'user-1' })] })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
})
afterEach(() => { vi.useRealTimers() })

describe('rowActionSchema', () => {
  const stuffing = (over: Row) => rowActionSchema.safeParse({ action: 'set_stuffing', rowKey: KEY, date: '2026-12-20', ...over })

  it('rejects a date that is not YYYY-MM-DD or not on the calendar', () => {
    expect(stuffing({}).success).toBe(true)
    expect(stuffing({ date: '2028-02-29' }).success).toBe(true)
    for (const date of ['20/12/2026', '2026-12-2', '2026-12-20T00:00:00Z', ' 2026-12-20', '2026-02-30', '2026-13-01', '2027-02-29', '', null]) {
      expect(stuffing({ date }).success, String(date)).toBe(false)
    }
  })

  it('trims time and place, takes an empty one as none, and bounds their length', () => {
    expect(stuffing({ time: ' 08:00 ', place: '  Armazem 3, Santos ' }).data).toMatchObject({ time: '08:00', place: 'Armazem 3, Santos' })
    expect(stuffing({ time: '   ', place: '' }).data).toMatchObject({ time: null, place: null })
    expect(stuffing({ time: null }).data).toMatchObject({ time: null, place: null })
    expect(stuffing({ time: 'x'.repeat(20), place: 'y'.repeat(200) }).success).toBe(true)
    expect(stuffing({ time: 'x'.repeat(21) }).success).toBe(false)
    expect(stuffing({ place: 'y'.repeat(201) }).success).toBe(false)
  })

  it('close needs a reason of 1 to 200 characters; set_next takes collect, send or null', () => {
    const close = (reason: unknown) => rowActionSchema.safeParse({ action: 'close', rowKey: KEY, reason })
    expect(close('  No SS needed ').data).toMatchObject({ reason: 'No SS needed' })
    expect(close('r'.repeat(200)).success).toBe(true)
    expect(close('   ').success).toBe(false)
    expect(close('r'.repeat(201)).success).toBe(false)
    const next = (body: Row) => rowActionSchema.safeParse({ action: 'set_next', rowKey: KEY, ...body }).success
    expect([next({ next: 'collect' }), next({ next: 'send' }), next({ next: null })]).toEqual([true, true, true])
    expect([next({}), next({ next: 'pickup' })]).toEqual([false, false])
  })

  it('match_ss needs a sample id; an unknown action is refused', () => {
    expect(rowActionSchema.safeParse({ action: 'match_ss', rowKey: KEY, ssSampleId: SS1 }).success).toBe(true)
    expect(rowActionSchema.safeParse({ action: 'match_ss', rowKey: KEY, ssSampleId: 'SAN-01234/26' }).success).toBe(false)
    expect(rowActionSchema.safeParse({ action: 'delete', rowKey: KEY }).success).toBe(false)
    expect(rowActionSchema.safeParse({ action: 'reopen', rowKey: '' }).success).toBe(false)
  })
})

describe('applyRowAction', () => {
  it('set_stuffing stores the typed date and logs stuffing_set', async () => {
    const db = fakeDb({})
    await act(db, { action: 'set_stuffing', rowKey: KEY, date: '2026-12-20', time: ' 08:00 ', place: 'Armazem 3' })
    expect(db.upserts).toEqual([{ table: 'ss_tracker_rows', rows: [{
      ...ROW_COLUMNS, stuffing_date: '2026-12-20', stuffing_time: '08:00', stuffing_place: 'Armazem 3',
      stuffing_source: 'typed', confirmed_by: 'user-1', confirmed_at: NOW,
    }] }])
    expect(db.inserts).toEqual([event('stuffing_set', { date: '2026-12-20', time: '08:00', place: 'Armazem 3' })])
  })

  it('set_next records who chose it and leaves the stuffing alone; null clears the choice', async () => {
    const db = fakeDb({ ss_tracker_rows: [stored(KEY, { stuffing_date: '2026-12-20', confirmed_at: '2026-12-18T12:00:00Z' })] })
    await act(db, { action: 'set_next', rowKey: KEY, next: 'collect' }, ssRow({ stateKey: KEY }))
    expect(db.upserts[0].rows).toEqual([{ ...ROW_COLUMNS, next_step: 'collect', next_step_by: 'user-1', next_step_at: NOW }])
    expect(db.rows.ss_tracker_rows[0]).toMatchObject({ stuffing_date: '2026-12-20', next_step: 'collect' })

    await act(db, { action: 'set_next', rowKey: KEY, next: null }, ssRow({ stateKey: KEY }))
    expect(db.upserts[1].rows).toEqual([{ ...ROW_COLUMNS, next_step: null, next_step_by: null, next_step_at: null }])
    expect(db.inserts.map(i => i.rows[0].payload)).toEqual([{ next: 'collect' }, { next: null }])
    expect(db.inserts.every(i => i.rows[0].kind === 'next_set')).toBe(true)
  })

  it('close stores the reason and logs closed', async () => {
    const db = fakeDb({})
    await act(db, { action: 'close', rowKey: KEY, reason: 'Shipped without SS' })
    expect(db.upserts[0].rows).toEqual([{ ...ROW_COLUMNS, closed_reason: 'Shipped without SS', closed_by: 'user-1', closed_at: NOW }])
    expect(db.inserts).toEqual([event('closed', { reason: 'Shipped without SS' })])
  })

  it('reopen clears the close and sets kept_open_at', async () => {
    const db = fakeDb({ ss_tracker_rows: [stored(KEY, { closed_reason: 'No SS needed', closed_by: 'user-2', closed_at: '2026-12-19T12:00:00Z' })] })
    await act(db, { action: 'reopen', rowKey: KEY }, ssRow({ stateKey: KEY, finished: 'closed', closedReason: 'No SS needed' }))
    expect(db.upserts[0].rows).toEqual([{ ...ROW_COLUMNS, closed_reason: null, closed_by: null, closed_at: null, kept_open_at: NOW }])
    expect(db.rows.ss_tracker_rows).toHaveLength(1)
    expect(db.rows.ss_tracker_rows[0]).toMatchObject({ closed_reason: null, closed_at: null, kept_open_at: NOW })
    expect(db.inserts).toEqual([event('reopened', {})])
  })

  it('carries a state stored under an earlier key into the first write under the row\'s own key', async () => {
    const legacy = stored('c:k1|none', {
      stuffing_date: '2026-12-20', stuffing_time: '08:00', stuffing_source: 'reply', confirmed_by: 'user-2',
      confirmed_at: '2026-12-18T12:00:00Z', kept_open_at: '2026-12-17T12:00:00Z',
    })
    const db = fakeDb({ ss_tracker_rows: [legacy] })
    await act(db, { action: 'set_next', rowKey: KEY, next: 'collect' }, ssRow({ stateKey: 'c:k1|none' }))
    // The earlier state seeds the own key only if it has no row; the action then writes its own columns only.
    expect(db.upserts).toEqual([
      { table: 'ss_tracker_rows', ignoreDuplicates: true, rows: [{ ...legacy, ...ROW_COLUMNS }] },
      { table: 'ss_tracker_rows', rows: [{ ...ROW_COLUMNS, next_step: 'collect', next_step_by: 'user-1', next_step_at: NOW }] },
    ])
    expect(db.rows.ss_tracker_rows.find(r => r.row_key === KEY)).toEqual({
      ...ROW_COLUMNS,
      stuffing_date: '2026-12-20', stuffing_time: '08:00', stuffing_place: null, stuffing_source: 'reply',
      confirmed_by: 'user-2', confirmed_at: '2026-12-18T12:00:00Z',
      next_step: 'collect', next_step_by: 'user-1', next_step_at: NOW,
      closed_reason: null, closed_by: null, closed_at: null, kept_open_at: '2026-12-17T12:00:00Z',
    })
    // The earlier row stays as it was.
    expect(db.rows.ss_tracker_rows.find(r => r.row_key === 'c:k1|none')).toEqual(legacy)
  })

  it('carries a state saved under an earlier number key (before the PSS was linked to sys) the same way', async () => {
    const legacy = stored('n:cl1:PO-7|none', {
      contract_key: 'n:cl1:PO-7', stuffing_date: '2026-12-28', stuffing_source: 'typed', confirmed_by: 'user-2', confirmed_at: '2026-12-18T12:00:00Z',
    })
    const db = fakeDb({ ss_tracker_rows: [legacy] })
    await act(db, { action: 'set_next', rowKey: KEY, next: 'send' }, ssRow({ stateKey: 'n:cl1:PO-7|none' }))
    expect(db.rows.ss_tracker_rows.find(r => r.row_key === KEY)).toMatchObject({
      ...ROW_COLUMNS, stuffing_date: '2026-12-28', confirmed_by: 'user-2', next_step: 'send',
    })
    expect(db.rows.ss_tracker_rows.find(r => r.row_key === 'n:cl1:PO-7|none')).toEqual(legacy)
  })

  it('never copies the earlier state over a row saved under the own key since the row was loaded', async () => {
    // Loaded while the state was still under 'c:k1|none'; the stuffing date typed since went to the own key.
    const legacy = stored('c:k1|none', { stuffing_date: '2026-12-20', stuffing_source: 'reply', confirmed_at: '2026-12-18T12:00:00Z' })
    const typed = stored(KEY, {
      shipment_id: 'l1', stuffing_date: '2026-12-23', stuffing_source: 'typed', confirmed_by: 'user-1', confirmed_at: '2026-12-21T12:59:00Z',
    })
    const db = fakeDb({ ss_tracker_rows: [legacy, { ...typed }] })
    await act(db, { action: 'set_next', rowKey: KEY, next: 'collect' }, ssRow({ stateKey: 'c:k1|none' }))
    expect(db.rows.ss_tracker_rows).toHaveLength(2)
    expect(db.rows.ss_tracker_rows.find(r => r.row_key === KEY)).toEqual({
      ...typed, updated_at: NOW, next_step: 'collect', next_step_by: 'user-1', next_step_at: NOW,
    })
  })

  it('reads no earlier state when the row\'s state is its own or there is none', async () => {
    const db = fakeDb({ ss_tracker_rows: [stored('c:k1|none', { stuffing_date: '2026-12-20' })] })
    await act(db, { action: 'close', rowKey: KEY, reason: 'Contract cancelled' }, ssRow({ stateKey: KEY }))
    await act(db, { action: 'close', rowKey: KEY, reason: 'Contract cancelled' }, ssRow({ stateKey: null }))
    expect(db.selects.filter(s => s.table === 'ss_tracker_rows')).toEqual([])
    expect(db.upserts.map(u => u.rows[0].stuffing_date)).toEqual([undefined, undefined])
  })

  it('writes nothing more after a failed write: the error is thrown, no event logged', async () => {
    const db = fakeDb({}, { failWrite: t => t === 'ss_tracker_rows' })
    await expect(act(db, { action: 'reopen', rowKey: KEY })).rejects.toThrow(/ss_tracker_rows write failed/)
    expect(db.inserts).toEqual([])
  })
})

describe('applyRowAction match_ss', () => {
  const match = (db: ReturnType<typeof fakeDb>, ssSampleId: string, row?: SsRow) =>
    act(db, { action: 'match_ss', rowKey: KEY, ssSampleId }, row)

  it('links an unlinked SS to the row\'s PSS, logs ss_matched, and refuses it once linked', async () => {
    const db = fakeDb({ samples: [ss(SS1)] })
    await match(db, SS1)
    expect(db.updates).toEqual([{ table: 'samples', values: { linked_pss_sample_id: 'p1' }, ids: [SS1] }])
    expect(db.inserts).toEqual([event('ss_matched', { ssSampleId: SS1 })])
    expect(db.upserts).toEqual([])
    expect(db.selects.every(s => !/\*/.test(s.columns))).toBe(true)

    await expect(match(db, SS1, ssRow({ pssSampleId: 'p2' }))).rejects.toMatchObject({ code: 'already_linked' })
    expect(db.rows.samples[0].linked_pss_sample_id).toBe('p1')
    expect(db.inserts).toHaveLength(1)
  })

  it('refuses a sample that is not a live SS', async () => {
    const db = fakeDb({ samples: [ss(SS1, { sample_type: 'pss' }), ss(SS2, { deleted_at: '2026-12-01T12:00:00Z' })] })
    for (const id of [SS1, SS2, '3b9d0c8e-1f2a-4b3c-8d4e-5f6a7b8c9d0e']) {
      const refused = await match(db, id).catch((e: unknown) => e)
      expect(refused).toBeInstanceOf(RowActionRefused)
      expect(refused).toMatchObject({ code: 'not_an_ss' })
    }
    expect([db.updates, db.inserts]).toEqual([[], []])
  })

  it('refuses an SS of another client; an SS without a client may be matched', async () => {
    const db = fakeDb({ samples: [ss(SS1, { client_id: 'cl2' }), ss(SS2, { client_id: null })] })
    await expect(match(db, SS1)).rejects.toMatchObject({ code: 'other_client' })
    expect(db.updates).toEqual([])
    await match(db, SS2)
    expect(db.rows.samples[1].linked_pss_sample_id).toBe('p1')
  })

  it('does not overwrite a link written between the read and the write', async () => {
    const db = fakeDb({ samples: [ss(SS1)] })
    // Another user links the SS right after this action read it.
    const racing = {
      ...db,
      from(table: string) {
        const chain = db.from(table)
        const read = chain.maybeSingle
        chain.maybeSingle = async () => {
          const out = await read()
          db.rows.samples[0].linked_pss_sample_id = 'p-other'
          return out
        }
        return chain
      },
    }
    await expect(match(racing as any, SS1)).rejects.toMatchObject({ code: 'already_linked' })
    expect(db.rows.samples[0].linked_pss_sample_id).toBe('p-other')
    expect(db.inserts).toEqual([])
  })
})
