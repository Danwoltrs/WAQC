import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ gate: null as any, list: vi.fn() }))
vi.mock('@/lib/portal/qc-portal-gate', async (orig) => ({ ...(await orig<any>()), requireQcPortal: async (...a: any[]) => { m.gate.args = a; return m.gate } }))
vi.mock('@/lib/calibration/portal', () => ({ portalCalibrations: (...a: any[]) => m.list(...a) }))

import { GET } from './route'

const CO = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  m.list.mockReset().mockResolvedValue([{ id: 'x' }])
  m.gate = { ok: true, ctx: { admin: {}, companyId: CO } }
})

describe('GET /api/portal/calibrations', () => {
  it('lists the company calibrations, asking for no view key', async () => {
    const res = await GET({ url: `http://x/?company=${CO}` } as any)
    expect(await res.json()).toEqual({ calibrations: [{ id: 'x' }] })
    expect(m.list).toHaveBeenCalledWith(m.gate.ctx.admin, CO)
    expect(m.gate.args[1]).toEqual({})
  })
  it('passes the gate refusal through', async () => {
    m.gate = { ok: false, response: new Response('no', { status: 403 }) }
    expect((await GET({ url: 'http://x/' } as any)).status).toBe(403)
    expect(m.list).not.toHaveBeenCalled()
  })
  it('500s on a read error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.list.mockRejectedValue(new Error('x'))
    expect((await GET({ url: `http://x/?company=${CO}` } as any)).status).toBe(500)
  })
})
