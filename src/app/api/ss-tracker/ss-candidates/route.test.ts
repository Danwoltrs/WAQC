import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * GET /api/ss-tracker/ss-candidates: internal lab users with view_samples only, the caller's lab view, the row re-read on the
 * server. Lists the live SS samples of the row's client with no PSS link, newest first, each named
 * by its certificate number, else its container, else the exporter's sample number. The loader is
 * mocked; the samples and certificates are read from the in-memory database stand-in.
 */

const state = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  profile: { qc_role: 'lab_personnel', is_global_admin: false } as Record<string, unknown> | null,
  scope: { ownLabId: 'lab-santos' as string | null, isGlobal: false, isHq: true },
  rows: [] as unknown[],
  db: null as any,
}))

vi.mock('@supabase/supabase-js', () => ({ createClient: () => state.db }))
vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
    // The caller's own profile, as canViewSamples reads it.
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === 'profiles' ? state.profile : null, error: null }) }) }),
    }),
  }),
}))
vi.mock('@/lib/auth/lab-scope', async (orig) => ({
  ...(await orig<typeof import('@/lib/auth/lab-scope')>()),
  loadLabScope: async () => state.scope,
}))
vi.mock('@/lib/ss-tracker/load', () => ({ loadTrackerRows: vi.fn(async () => state.rows) }))

import { loadTrackerRows } from '@/lib/ss-tracker/load'
import { fakeDb, type Row } from '@/lib/ss-tracker/__fixtures__/fake-db'
import { ssRow } from '@/lib/ss-tracker/__fixtures__/ss-row'
import { GET } from './route'

const KEY = 'c:k1|leg1'
const get = (url: string) => GET({ nextUrl: new URL(url, 'http://localhost') } as any)
const url = (over = '') => `/api/ss-tracker/ss-candidates?rowKey=${encodeURIComponent(KEY)}${over}`

// Every seeded SS carries an internal number: none may reach the answer.
const ss = (id: string, createdAt: string, over: Row = {}): Row => ({
  id, tracking_number: `SAN-0${id.length}123/26`, sample_type: 'ss', deleted_at: null, linked_pss_sample_id: null,
  client_id: 'cl1', laboratory_id: 'lab-santos', container_nr: null, exporter_sample_number: null, created_at: createdAt, ...over,
})
const cert = (sampleId: string, number: string, over: Row = {}): Row => ({
  sample_id: sampleId, certificate_number: number, is_latest: true, status: 'issued', voided_at: null, issued_at: '2026-12-10T12:00:00Z', ...over,
})

beforeEach(() => {
  state.user = { id: 'user-1' }
  state.profile = { qc_role: 'lab_personnel', is_global_admin: false }
  state.scope = { ownLabId: 'lab-santos', isGlobal: false, isHq: true }
  state.rows = [ssRow({ rowKey: KEY, clientId: 'cl1' })]
  state.db = fakeDb({
    samples: [
      ss('s-cert', '2026-12-18T13:00:00Z', { container_nr: 'MSKU1111111', exporter_sample_number: 'EX-1' }),
      ss('s-cont', '2026-12-19T13:00:00Z', { container_nr: ' MSKU2222222 ', exporter_sample_number: 'EX-2' }),
      ss('s-exp', '2026-12-17T13:00:00Z', { exporter_sample_number: 'EX-3' }),
      ss('s-bare', '2026-12-21T01:30:00Z'),
      // Not offered: linked already, deleted, a PSS, another client, another lab.
      ss('s-linked', '2026-12-20T13:00:00Z', { linked_pss_sample_id: 'p9' }),
      ss('s-deleted', '2026-12-20T13:00:00Z', { deleted_at: '2026-12-20T14:00:00Z' }),
      ss('s-pss', '2026-12-20T13:00:00Z', { sample_type: 'pss' }),
      ss('s-other-client', '2026-12-20T13:00:00Z', { client_id: 'cl2' }),
      ss('s-other-lab', '2026-12-20T13:00:00Z', { laboratory_id: 'lab-bue' }),
    ],
    certificates: [
      cert('s-cert', 'SAG-012001/26', { issued_at: '2026-12-09T12:00:00Z' }),
      cert('s-cert', 'R-SAG-012002/26', { issued_at: '2026-12-11T12:00:00Z' }),
      // Not a name: an older version, a voided one, a standby draft, an internal number.
      cert('s-cont', 'SAG-099999/26', { is_latest: false }),
      cert('s-cont', 'SAG-099998/26', { voided_at: '2026-12-12T00:00:00Z' }),
      cert('s-exp', 'SAG-099997/26', { status: 'draft' }),
      cert('s-bare', 'SAN-01234/26'),
    ],
  })
  vi.mocked(loadTrackerRows).mockClear()
})

describe('GET /api/ss-tracker/ss-candidates', () => {
  it('401 without a user', async () => {
    state.user = null
    expect((await get(url())).status).toBe(401)
  })

  it('403 for a portal client account', async () => {
    state.profile = { qc_role: 'client', is_global_admin: false }
    const res = await get(url())
    expect(res.status).toBe(403)
    expect(loadTrackerRows).not.toHaveBeenCalled()
  })

  it('403 for an internal account without view_samples, before anything is read', async () => {
    for (const profile of [{ qc_role: 'logistics_staff', is_global_admin: false }, { qc_role: null, is_global_admin: true }]) {
      state.profile = profile
      expect((await get(url())).status).toBe(403)
    }
    expect(loadTrackerRows).not.toHaveBeenCalled()
  })

  it('400 without a row key, 404 for a row not in the lab view', async () => {
    expect((await get('/api/ss-tracker/ss-candidates')).status).toBe(400)
    state.rows = []
    const res = await get(url())
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'unknown_row' })
  })

  it('names each SS by certificate, else container, else exporter sample number, newest first', async () => {
    const res = await get(url('&lab=lab-santos'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      candidates: [
        { id: 's-bare', label: 'SS received 20/12', receivedOn: '2026-12-20' },
        { id: 's-cont', label: 'MSKU2222222', receivedOn: '2026-12-19' },
        { id: 's-cert', label: 'R-SAG-012002/26', receivedOn: '2026-12-18' },
        { id: 's-exp', label: 'EX-3', receivedOn: '2026-12-17' },
      ],
    })
    expect(loadTrackerRows).toHaveBeenCalledWith(state.db, expect.objectContaining({ labId: 'lab-santos', confined: false }))
  })

  it('a confined lab user reads their own lab only, whatever lab is asked for', async () => {
    state.scope = { ownLabId: 'lab-bue', isGlobal: false, isHq: false }
    const res = await get(url('&lab=lab-santos'))
    const body = await res.json()
    expect(loadTrackerRows).toHaveBeenCalledWith(state.db, expect.objectContaining({ labId: 'lab-bue', confined: true }))
    expect(body.candidates.map((c: { id: string }) => c.id)).toEqual(['s-other-lab'])
  })

  it('offers nothing for a row with no client, and at most 50', async () => {
    state.rows = [ssRow({ rowKey: KEY, clientId: null })]
    expect(await (await get(url())).json()).toEqual({ candidates: [] })

    state.rows = [ssRow({ rowKey: KEY, clientId: 'cl1' })]
    state.db.rows.samples = Array.from({ length: 60 }, (_, i) =>
      ss(`s${String(i).padStart(2, '0')}`, `2026-12-${String(1 + (i % 28)).padStart(2, '0')}T12:00:00Z`))
    expect((await (await get(url())).json()).candidates).toHaveLength(50)
  })

  it('never returns the internal sample number, and never selects it', async () => {
    const text = await (await get(url())).text()
    expect(text).not.toContain('tracking_number')
    expect(text).not.toMatch(/SAN-\d/)
    expect(state.db.selects.map((s: { columns: string }) => s.columns).join(' ')).not.toContain('tracking_number')
  })
})
