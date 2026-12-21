import { NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ staff: true, draft: null as unknown }))

vi.mock('@/lib/calibration/server', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/server')>()),
  db: () => ({}),
  requireStaff: async () => (h.staff ? { userId: 'u1', name: 'S', laboratoryId: null } : NextResponse.json({ error: 'Forbidden' }, { status: 403 })),
}))
vi.mock('@/lib/calibration/trip-link', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/trip-link')>()),
  loadTripDraft: async () => h.draft,
}))

import { GET } from './route'
const call = (q = '?visit=11111111-1111-4111-8111-111111111111') => GET(new Request(`http://x/api/calibration/trip-draft${q}`) as never)

describe('GET /api/calibration/trip-draft', () => {
  beforeEach(() => { h.staff = true; h.draft = null })
  it('refuses non-staff', async () => {
    h.staff = false
    expect((await call()).status).toBe(403)
  })
  it('404s on a missing or non-visit item', async () => {
    const r = await call()
    expect(r.status).toBe(404)
    expect((await r.json()).error).toBe('That trip visit could not be found')
    expect((await call('')).status).toBe(404)
  })
  it('returns the draft', async () => {
    h.draft = { title: 'Cooxupé' }
    const r = await call()
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ draft: { title: 'Cooxupé' } })
  })
})
