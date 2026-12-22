import { describe, expect, it, vi } from 'vitest'
import { routeScan, type ScanLot } from './route-scan'

const LOT = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b'
const OTHER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'
const SESSION = '0d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a'
const here: ScanLot[] = [
  { id: OTHER, label: '1 · PSS 5148/26' },
  { id: LOT, label: '3 · PSS 5149/26' },
]
const link = (id: string, origin = 'https://qc.wolthers.com') => `${origin}/cupping?lot=${id}`

const none = () => vi.fn<(id: string) => Promise<string | null>>().mockResolvedValue(null)

describe('routeScan', () => {
  it('a link card in this screen is here', async () => {
    const find = none()
    expect(await routeScan(link(LOT), { here, findCvaSession: find })).toEqual({ kind: 'here', lot: here[1] })
    expect(find).not.toHaveBeenCalled()
  })

  it('an upper-case lot id from another host is still here', async () => {
    const raw = link(LOT.toUpperCase(), 'https://preview.example.app')
    expect(await routeScan(raw, { here, findCvaSession: none() })).toEqual({ kind: 'here', lot: here[1] })
  })

  it('an old WAQC paper form is read too', async () => {
    expect(await routeScan(`WAQC:${LOT}:x`, { here, findCvaSession: none() })).toEqual({ kind: 'here', lot: here[1] })
  })

  it('an old WAQC-CVA code and a random string are not cards', async () => {
    const find = none()
    expect(await routeScan(`WAQC-CVA:${LOT}`, { here, findCvaSession: find })).toEqual({ kind: 'not-card' })
    expect(await routeScan('hello there', { here, findCvaSession: find })).toEqual({ kind: 'not-card' })
    expect(await routeScan('WAQC:not-a-uuid:x', { here, findCvaSession: find })).toEqual({ kind: 'not-card' })
    expect(find).not.toHaveBeenCalled()
  })

  it('a lot in the commodity queue goes to /cupping?lot=', async () => {
    const queueIds = vi.fn(async () => [LOT])
    expect(await routeScan(link(LOT.toUpperCase()), { here: [], queueIds, findCvaSession: none() }))
      .toEqual({ kind: 'go', href: `/cupping?lot=${LOT}` })
  })

  it('the queue wins over a CVA list', async () => {
    const find = vi.fn(async () => SESSION)
    const result = await routeScan(link(LOT), { here: [], queueIds: async () => [LOT], findCvaSession: find })
    expect(result).toEqual({ kind: 'go', href: `/cupping?lot=${LOT}` })
    expect(find).not.toHaveBeenCalled()
  })

  it('a lot on a CVA list goes to /cupping/cva/<id>?lot=', async () => {
    const find = vi.fn(async () => SESSION)
    const result = await routeScan(link(LOT.toUpperCase()), { here: [here[0]], queueIds: async () => [OTHER], findCvaSession: find })
    expect(result).toEqual({ kind: 'go', href: `/cupping/cva/${SESSION}?lot=${LOT}` })
    expect(find).toHaveBeenCalledWith(LOT)
  })

  it('neither: missing', async () => {
    expect(await routeScan(link(LOT), { here: [], queueIds: async () => [OTHER], findCvaSession: none() }))
      .toEqual({ kind: 'missing' })
    expect(await routeScan(link(LOT), { here: [], findCvaSession: none() })).toEqual({ kind: 'missing' })
  })

  it('a failed lookup: failed', async () => {
    const boom = async () => { throw new Error('Could not look up the lot') }
    expect(await routeScan(link(LOT), { here: [], findCvaSession: boom })).toEqual({ kind: 'failed' })
    expect(await routeScan(link(LOT), { here: [], queueIds: boom, findCvaSession: none() })).toEqual({ kind: 'failed' })
  })
})
