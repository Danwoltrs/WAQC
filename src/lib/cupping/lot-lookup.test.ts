import { describe, it, expect, vi, afterEach } from 'vitest'
import { findCvaSession, fetchCuppingQueueIds } from './lot-lookup'

const LOT = '22222222-2222-4222-8222-222222222222'
const reply = (status: number, body: unknown = {}) =>
  vi.fn().mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body })

afterEach(() => vi.unstubAllGlobals())

describe('findCvaSession', () => {
  it('200 gives the session id', async () => {
    const f = reply(200, { session_id: 'S1' }); vi.stubGlobal('fetch', f)
    expect(await findCvaSession(LOT)).toBe('S1')
    expect(f.mock.calls[0][0]).toBe('/api/cupping/cva/lot-session?lot=' + LOT)
  })
  it('404 gives null', async () => {
    vi.stubGlobal('fetch', reply(404, { error: 'x' }))
    expect(await findCvaSession(LOT)).toBeNull()
  })
  it('500 throws', async () => {
    vi.stubGlobal('fetch', reply(500))
    await expect(findCvaSession(LOT)).rejects.toThrow('Could not look up the lot')
  })
  it('a network error throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await expect(findCvaSession(LOT)).rejects.toThrow('Could not look up the lot')
  })
})

describe('fetchCuppingQueueIds', () => {
  it('the queue ids', async () => {
    const f = reply(200, { samples: [{ id: 'a' }, { id: 'b' }] }); vi.stubGlobal('fetch', f)
    expect(await fetchCuppingQueueIds()).toEqual(['a', 'b'])
    expect(f.mock.calls[0][0]).toBe('/api/cupping/my-samples?include_completed=true')
  })
  it('a failed load throws', async () => {
    vi.stubGlobal('fetch', reply(500))
    await expect(fetchCuppingQueueIds()).rejects.toThrow()
  })
})
