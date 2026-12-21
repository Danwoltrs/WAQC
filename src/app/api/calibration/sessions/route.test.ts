import { NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ visit: true, inserted: [] as any[] }))

vi.mock('@/lib/calibration/server', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/server')>()),
  requireStaff: async () => ({ userId: 'u1', name: 'S', laboratoryId: null }) as never,
  db: () => ({
    from: () => ({
      insert: (row: any) => {
        h.inserted.push(row)
        return { select: () => ({ single: async () => ({ data: { id: 's1' }, error: null }) }), then: (r: any) => r({ error: null }) }
      },
    }),
  }),
}))
vi.mock('@/lib/calibration/session-input', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/session-input')>()),
  resolveForm: async () => ({ attributes: [] }),
}))
vi.mock('@/lib/calibration/trip-link', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/trip-link')>()),
  isTripVisit: async () => h.visit,
}))

import { POST } from './route'
const post = (body: unknown) => POST(new Request('http://x/api/calibration/sessions', { method: 'POST', body: JSON.stringify({ title: 'T', ...(body as object) }) }) as never)

describe('POST /api/calibration/sessions with a trip visit', () => {
  beforeEach(() => { h.visit = true; h.inserted = [] })
  it('needs both ids together', async () => {
    expect((await post({ trip_id: 't1' })).status).toBe(400)
    expect((await post({ trip_plan_item_id: 'i1' })).status).toBe(400)
    expect(h.inserted).toHaveLength(0)
  })
  it('refuses ids that are not a visit on that trip', async () => {
    h.visit = false
    const r = await post({ trip_id: 't1', trip_plan_item_id: 'i1' })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toBe('That trip visit could not be found')
  })
  it('stores both ids', async () => {
    const r = await post({ trip_id: 't1', trip_plan_item_id: 'i1' })
    expect(r.status).toBe(201)
    expect(h.inserted[0]).toMatchObject({ trip_id: 't1', trip_plan_item_id: 'i1' })
  })
  it('stores nulls for a plain session', async () => {
    await post({})
    expect(h.inserted[0]).toMatchObject({ trip_id: null, trip_plan_item_id: null })
  })
})
