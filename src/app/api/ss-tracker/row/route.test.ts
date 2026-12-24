import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * PATCH /api/ss-tracker/row: sample managers only, the caller's own lab view
 * (another lab's is read-only), the row re-read on the server and its PSS
 * checked, and for a match the SS checked too. The loader is mocked; the row
 * actions run for real on the in-memory database stand-in.
 */

const state = vi.hoisted(() => ({
  user: { id: 'user-1', email: 'anderson@wolthers.com' } as { id: string; email: string } | null,
  manager: true,
  scope: { ownLabId: 'lab-santos' as string | null, isGlobal: false, isHq: true },
  rows: [] as unknown[],
  /** Samples the caller may not write in (labWriteBlock answers with a message). */
  blocked: new Set<string>(),
  db: null as any,
}))

vi.mock('@supabase/supabase-js', () => ({ createClient: () => state.db }))
vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user }, error: null }) } }),
}))
vi.mock('@/lib/auth/sample-access', () => ({
  isStaffSampleManager: async () => state.manager,
  canUserManageSample: vi.fn(async () => ({ allowed: state.manager })),
}))
vi.mock('@/lib/auth/lab-scope', async (orig) => {
  const real = await orig<typeof import('@/lib/auth/lab-scope')>()
  return {
    ...real,
    loadLabScope: async () => state.scope,
    labWriteBlock: vi.fn(async (_db: unknown, _user: string, sampleId: string) =>
      (state.blocked.has(sampleId) ? real.OTHER_LAB_WRITE_ERROR : null)),
  }
})
vi.mock('@/lib/ss-tracker/load', () => ({ loadTrackerRows: vi.fn(async () => state.rows) }))

import { canUserManageSample } from '@/lib/auth/sample-access'
import { labWriteBlock, OTHER_LAB_WRITE_ERROR } from '@/lib/auth/lab-scope'
import { loadTrackerRows } from '@/lib/ss-tracker/load'
import { fakeDb, type Row } from '@/lib/ss-tracker/__fixtures__/fake-db'
import type { SsRow } from '@/lib/ss-tracker/types'
import { PATCH } from './route'

const KEY = 'c:k1|leg-1'
const SS1 = '0f3c6a52-9a43-4c1e-8d0b-6a1e2f3b4c51'

const row = (rowKey: string, over: Partial<SsRow> = {}): SsRow => ({
  rowKey, contractKey: 'c:k1', shipmentId: 'leg-1', pssSampleId: 'p1', laboratoryId: 'lab-santos',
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

const ss = (id: string, over: Row = {}): Row => ({
  id, sample_type: 'ss', deleted_at: null, linked_pss_sample_id: null, client_id: 'cl1', laboratory_id: 'lab-santos', ...over,
})

const patch = (body: unknown, url = '/api/ss-tracker/row') =>
  PATCH({ nextUrl: new URL(url, 'http://localhost'), json: async () => body } as any)

const stuffingBody = (over: Record<string, unknown> = {}) =>
  ({ action: 'set_stuffing', rowKey: KEY, date: '2026-12-20', time: '08:00', place: 'Armazem 3', ...over })

/** Nothing reached the database: no upsert, update or insert. */
const nothingWritten = () => expect([state.db.upserts, state.db.updates, state.db.inserts]).toEqual([[], [], []])

beforeEach(() => {
  state.user = { id: 'user-1', email: 'anderson@wolthers.com' }
  state.manager = true
  state.scope = { ownLabId: 'lab-santos', isGlobal: false, isHq: true }
  state.rows = [row(KEY)]
  state.blocked = new Set()
  state.db = fakeDb({ samples: [ss(SS1)] })
  vi.mocked(loadTrackerRows).mockClear()
  vi.mocked(labWriteBlock).mockClear()
  vi.mocked(canUserManageSample).mockClear()
})

describe('PATCH /api/ss-tracker/row', () => {
  it('401 without a user, 403 for a user who does not manage samples', async () => {
    state.user = null
    expect((await patch(stuffingBody())).status).toBe(401)
    state.user = { id: 'user-1', email: 'anderson@wolthers.com' }
    state.manager = false
    expect((await patch(stuffingBody())).status).toBe(403)
    expect(loadTrackerRows).not.toHaveBeenCalled()
    nothingWritten()
  })

  it('rejects a date that is not YYYY-MM-DD', async () => {
    for (const date of ['20/12/2026', '2026-12-2', '2026-02-30']) {
      const res = await patch(stuffingBody({ date }))
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'invalid_body' })
    }
    expect(loadTrackerRows).not.toHaveBeenCalled()
    nothingWritten()
  })

  it('403 from another lab\'s read-only view, before anything is read', async () => {
    const res = await patch(stuffingBody(), '/api/ss-tracker/row?lab=lab-bue')
    expect(res.status).toBe(403)
    expect(loadTrackerRows).not.toHaveBeenCalled()
    nothingWritten()
  })

  it('404 unknown_row for a key that is not one of the caller\'s rows', async () => {
    state.scope = { ownLabId: 'lab-bue', isGlobal: false, isHq: false }
    state.rows = [row('c:k7|leg-7', { laboratoryId: 'lab-bue', pssSampleId: 'p-bue' })]
    const res = await patch(stuffingBody())
    expect(loadTrackerRows).toHaveBeenCalledWith(state.db, { labId: 'lab-bue', confined: true, today: expect.any(String) })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'unknown_row' })
    nothingWritten()
  })

  it('403 for a row of another lab', async () => {
    state.scope = { ownLabId: 'lab-bue', isGlobal: false, isHq: false }
    state.rows = [row(KEY, { pssSampleId: 'p-santos' })]
    state.blocked = new Set(['p-santos'])
    const res = await patch(stuffingBody())
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: OTHER_LAB_WRITE_ERROR })
    expect(labWriteBlock).toHaveBeenCalledWith(expect.anything(), 'user-1', 'p-santos')
    nothingWritten()
  })

  it('set_stuffing stores the typed date, logs stuffing_set and answers with the row reloaded', async () => {
    const reloaded = row(KEY, { tab: 'check', stateKey: KEY })
    vi.mocked(loadTrackerRows).mockResolvedValueOnce([row(KEY)]).mockResolvedValueOnce([reloaded])
    const res = await patch(stuffingBody())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, row: reloaded })
    expect(canUserManageSample).toHaveBeenCalledWith(expect.anything(), 'user-1', 'p1')
    expect(state.db.upserts[0]).toMatchObject({
      table: 'ss_tracker_rows',
      rows: [{ row_key: KEY, stuffing_date: '2026-12-20', stuffing_time: '08:00', stuffing_place: 'Armazem 3', stuffing_source: 'typed', confirmed_by: 'user-1' }],
    })
    expect(state.db.inserts).toEqual([{ table: 'ss_events', rows: [expect.objectContaining({ row_key: KEY, kind: 'stuffing_set', actor: 'user-1' })] }])
    // Read again with the same lab view after the write.
    expect(vi.mocked(loadTrackerRows).mock.calls[1][1]).toEqual(vi.mocked(loadTrackerRows).mock.calls[0][1])
  })

  it('row null when the row no longer appears after the change', async () => {
    vi.mocked(loadTrackerRows).mockResolvedValueOnce([row(KEY)]).mockResolvedValueOnce([])
    const res = await patch({ action: 'close', rowKey: KEY, reason: 'No SS needed' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, row: null })
  })

  it('match_ss links an unlinked SS and refuses one already linked', async () => {
    const body = { action: 'match_ss', rowKey: KEY, ssSampleId: SS1 }
    let res = await patch(body)
    expect(res.status).toBe(200)
    expect(state.db.rows.samples[0].linked_pss_sample_id).toBe('p1')
    expect(labWriteBlock).toHaveBeenCalledWith(expect.anything(), 'user-1', SS1)
    expect(canUserManageSample).toHaveBeenCalledWith(expect.anything(), 'user-1', SS1)

    res = await patch(body)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'already_linked' })
    expect(state.db.updates).toHaveLength(1)
  })

  it('match_ss: 409 for an SS of another client, 403 for an SS of another lab', async () => {
    state.db = fakeDb({ samples: [ss(SS1, { client_id: 'cl2' })] })
    let res = await patch({ action: 'match_ss', rowKey: KEY, ssSampleId: SS1 })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'other_client' })

    state.db = fakeDb({ samples: [ss(SS1, { laboratory_id: 'lab-bue' })] })
    state.blocked = new Set([SS1])
    res = await patch({ action: 'match_ss', rowKey: KEY, ssSampleId: SS1 })
    expect(res.status).toBe(403)
    nothingWritten()
  })

  it('500 with a short message when the database refuses the write', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    state.db = fakeDb({}, { failWrite: (t) => t === 'ss_tracker_rows' })
    const res = await patch({ action: 'reopen', rowKey: KEY })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not save the change' })
    expect(logged).toHaveBeenCalled()
    expect(state.db.inserts).toEqual([])
    logged.mockRestore()
  })
})
