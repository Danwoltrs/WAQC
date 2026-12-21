import { NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  staff: true,
  lot: { id: 'L', session_id: 'S' } as { id: string; session_id: string } | null,
  existing: 0,
  save: null as Error | null,
  saved: [] as unknown[][],
  writes: [] as string[],
}))

vi.mock('@/lib/calibration/server', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/server')>()),
  requireStaff: async () => (h.staff ? { userId: 'u1', name: 'Staff', laboratoryId: null } : NextResponse.json({ error: 'Forbidden' }, { status: 403 })),
  db: () => ({
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: h.lot, error: null }),
        update: () => { h.writes.push(`${table}:update`); return q },
        delete: () => { h.writes.push(`${table}:delete`); return q },
        then: (res: (v: unknown) => unknown) =>
          res({ data: Array.from({ length: h.existing }, (_, i) => ({ id: `p${i}`, session_id: 'S', sample_id: 'L', path: `S/L/p${i}.jpg`, position: i + 1 })), error: null }),
      }
      return q
    },
  }),
}))

vi.mock('@/lib/calibration/label-photos', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/label-photos')>()),
  saveLabelPhotos: async (...args: unknown[]) => {
    h.saved.push(args.slice(1))
    if (h.save) throw h.save
    return [{ id: 'p9', session_id: 'S', sample_id: 'L', path: 'S/L/p9.jpg', position: 1 }]
  },
  signedLabelPhotos: async () => ({ L: [{ id: 'p9', url: 'https://signed' }] }),
}))

import { POST } from './route'

const photo = { data: 'AA', type: 'image/jpeg' }
const call = (images: unknown[]) =>
  POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ images }) }) as never, { params: Promise.resolve({ id: 'S', sampleId: 'L' }) })

describe('POST lot photos', () => {
  beforeEach(() => {
    h.staff = true
    h.lot = { id: 'L', session_id: 'S' }
    h.existing = 0
    h.save = null
    h.saved = []
    h.writes = []
  })

  it('403 for non staff', async () => {
    h.staff = false
    expect((await call([photo])).status).toBe(403)
  })
  it('404 when the lot is in another session', async () => {
    h.lot = null
    expect((await call([photo])).status).toBe(404)
    expect(h.saved).toHaveLength(0)
  })
  it('400 past four photos', async () => {
    h.existing = 3
    const res = await call([photo, photo])
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('At most 4 photos per lot')
    expect(h.saved).toHaveLength(0)
  })
  it('201 with the lot photos', async () => {
    const res = await call([photo])
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ photos: [{ id: 'p9', url: 'https://signed' }] })
    expect(h.saved).toEqual([['S', 'L', [photo], 'u1']])
  })
  it('500 when saving throws, and the lot is untouched', async () => {
    h.save = new Error('boom')
    expect((await call([photo])).status).toBe(500)
    expect(h.writes).toEqual([])
  })
})
