import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * GET /api/ss-tracker: internal lab users with view_samples only (the real gate, on the caller's
 * profile as the session reads it), the caller's lab view (HQ may look at another
 * lab, read-only), rows read with the service role. The loader is mocked: what
 * it reads is covered by load.test.ts and the derive tests.
 */

const SERVICE = { service: true }

const state = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  profile: { qc_role: 'lab_personnel', is_global_admin: false } as Record<string, unknown> | null,
  scope: { ownLabId: 'lab-santos' as string | null, isGlobal: false, isHq: true },
  rows: [] as unknown[],
  fail: null as Error | null,
}))

vi.mock('@supabase/supabase-js', () => ({ createClient: () => SERVICE }))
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
vi.mock('@/lib/ss-tracker/load', () => ({
  loadTrackerRows: vi.fn(async () => {
    if (state.fail) throw state.fail
    return state.rows
  }),
}))

import { loadTrackerRows } from '@/lib/ss-tracker/load'
import { GET } from './route'

const req = (url: string) => ({ nextUrl: new URL(url, 'http://localhost') }) as any

// A row as the loader hands it back: named by certificate number and contract numbers only.
const ROW = {
  rowKey: 'c:k1|leg-1', contractKey: 'c:k1', shipmentId: 'leg-1', pssSampleId: 'p1', laboratoryId: 'lab-santos',
  legIndex: 1, legCount: 1, linkedToSys: true, shipMonth: '2026-12', contractLabel: '43163/26',
  clientId: 'cl1', clientName: 'Ahold', clientRef: '4500012345', sellerRef: 'S-77', quality: 'Brazil NY 2/3 17/18 fine cup',
  shipperId: 'sh1', shipperName: 'Cooxupe', bags: 320, containersExpected: 1, ssReceived: 0, ssRejected: 0,
  containerNumbers: ['MSCU1234567'], vessel: 'MSC Anna', etd: '2026-12-28', etdActual: false, booking: 'BK1',
  milestone: null, milestoneAt: null, logisticsAskedOn: null, otherLegs: [],
  pss: [{ certificateNumber: 'SAG-011995/26', rejected: false, cuppedOn: '2026-11-09T12:00:00Z', decidedOn: '2026-11-10T14:00:00Z', reason: null }],
  approvedOnNth: 1, stuffing: null, nextStep: null, requests: [], nextNth: { stuffing: 1, send_ss: 1 }, events: [],
  tab: 'ask', finished: null, finishedOn: null, closedReason: null,
}

beforeEach(() => {
  state.user = { id: 'user-1' }
  state.profile = { qc_role: 'lab_personnel', is_global_admin: false }
  state.scope = { ownLabId: 'lab-santos', isGlobal: false, isHq: true }
  state.rows = [ROW]
  state.fail = null
  vi.mocked(loadTrackerRows).mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('GET /api/ss-tracker', () => {
  it('401 without a user', async () => {
    state.user = null
    const res = await GET(req('/api/ss-tracker'))
    expect(res.status).toBe(401)
    expect(loadTrackerRows).not.toHaveBeenCalled()
  })

  it('403 for a portal client account', async () => {
    state.profile = { qc_role: 'client', is_global_admin: false }
    const res = await GET(req('/api/ss-tracker'))
    expect(res.status).toBe(403)
    expect(loadTrackerRows).not.toHaveBeenCalled()
  })

  it('403 for an internal account without view_samples, before anything is read', async () => {
    for (const profile of [{ qc_role: 'logistics_staff', is_global_admin: false }, { qc_role: null, is_global_admin: true }, null]) {
      state.profile = profile
      const res = await GET(req('/api/ss-tracker'))
      expect(res.status).toBe(403)
    }
    expect(loadTrackerRows).not.toHaveBeenCalled()
  })

  it('passes the resolved lab view to the loader and returns readOnly', async () => {
    // 01:30 UTC on 22 Dec is still 21 Dec in Brazil.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-22T01:30:00Z'))

    const res = await GET(req('/api/ss-tracker?lab=other'))
    expect(res.status).toBe(200)
    // HQ reads every lab: not confined.
    expect(loadTrackerRows).toHaveBeenCalledWith(SERVICE, { labId: 'other', confined: false, today: '2026-12-21' })
    const body = await res.json()
    expect(body).toEqual({ rows: [ROW], labId: 'other', readOnly: true, today: '2026-12-21' })
  })

  it('shows the own lab, not read-only, without a lab asked for', async () => {
    const res = await GET(req('/api/ss-tracker'))
    const body = await res.json()
    expect(loadTrackerRows).toHaveBeenCalledWith(SERVICE, expect.objectContaining({ labId: 'lab-santos', confined: false }))
    expect(body).toMatchObject({ labId: 'lab-santos', readOnly: false })
  })

  it('a confined lab asking for another lab gets its own, and the loader is told it is confined', async () => {
    state.scope = { ownLabId: 'lab-bue', isGlobal: false, isHq: false }
    const res = await GET(req('/api/ss-tracker?lab=lab-santos'))
    const body = await res.json()
    expect(loadTrackerRows).toHaveBeenCalledWith(SERVICE, expect.objectContaining({ labId: 'lab-bue', confined: true }))
    expect(body).toMatchObject({ labId: 'lab-bue', readOnly: false })
  })

  it('never returns a tracking number', async () => {
    const res = await GET(req('/api/ss-tracker'))
    const text = await res.text()
    expect(text).toContain('SAG-011995/26')
    expect(text).not.toContain('tracking_number')
    expect(text).not.toMatch(/SAN-\d/)
  })

  it('answers 500 with a short message when the read fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    state.fail = new Error('SS tracker: could not read certificates: timeout')
    const res = await GET(req('/api/ss-tracker'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Could not load the SS tracker' })
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })
})
